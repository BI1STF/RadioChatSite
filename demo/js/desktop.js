/* ============================================================
 * RadioChat · 桌面端远程界面（演示页）
 * desktop.js —— 页面骨架、数据加载、演示台状态机
 *
 * 信息架构与手机端对齐：
 *   一级：会话 / 通讯录 / 地图 / 卫星 / 设置
 *   设置内：电台与 APRS / 设备与音频 / 关于与存储（含信号记录）/ 桌面界面
 *   CW 频道与会话同栈，从会话页进入
 * 所有数据经 Bridge 获取；地图瓦片全部由手机端缓存提供。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var t = function (key, params) { return RC.i18n.t(key, params); };

  var state = "unpaired";
  var phoneMode = "off";
  var skin = "instrument";
  var mode = "light";
  var view = "chat";
  var settingsPath = "root";
  var busy = null;
  var remoteBusy = null;
  var phoneMessageBusy = false;
  var phoneLinkBusy = false;

  var stations = [];
  var me = null;
  var messages = [];
  var contacts = [];
  var signals = [];
  var signalsLoaded = false;
  var satellites = [];
  var satelliteFilter = "amateur";
  var satelliteRefreshing = false;
  var config = null;
  var aprsSettings = null;
  var storage = null;
  var phrases = [];
  var cwMessages = [];
  var cwUnread = 0;
  var imageAssets = [];
  var route = null;
  var deviceInputs = [];
  var kiss = null;
  var kissLoading = false;
  var quansheng = null;
  var signalTagStates = {};
  var signalQuery = "";
  var signalRegexMode = false;
  var signalRegexInvalid = false;
  var signalAlwaysRaw = false;
  var signalRawOverrides = {};
  var signalView = null;
  var signalListObserver = null;
  var SIGNAL_FILTER_TAGS = ["tx", "rx", "rf", "aprsIs", "text", "position", "status", "relay", "micE", "other"];
  var formSubmit = null;
  var mapSettings = null;
  var approval = null;
  var offlineRegions = [];
  var offlineEstimateInfo = null;
  var offlineIncludeLabels = true;
  var regionLevels = { province: [], city: [], district: [] };
  var trackedNorad = null;
  var trackData = null;
  var mapQuota = null;
  var trackItems = {};
  var trackRange = "12h";
  var trackStyle = "fadeDots";
  var trackColors = {};
  var TRACK_RANGES = ["1h", "4h", "12h", "24h", "3d"];
  var TRACK_STYLES = ["line", "arrows", "dots", "fade", "fadeDots"];
  var TRACK_PALETTE = ["#e5484d", "#f76b15", "#f2b90c", "#46a758", "#12a594",
    "#0091ff", "#6e56cf", "#d6409f", "#8d6e63", "#5c7cfa", "#0ca678", "#d9480f"];
  var chatTarget = "ALL";
  var chatBase = "";
  var chatDevices = [];
  var chatContact = null;
  var selectedSatellite = null;
  var selftestOpen = false;
  var calibHintEl = null;
  var kissAdvancedOpen = false;
  var beaconAdvancedOpen = false;
  var tiandituExpandedLocal = false;
  var desktopMapMode = null;
  var tileProvider = "";
  var desktopOfflineProvider = null;
  var offlinePageData = null;
  var offlineNationEstimate = null;
  var offlineNationEstimatePending = "";
  var desktopCustomExpanded = {};
  var aprsServerPreset = null;
  var mapSel = { province: "", city: "", district: "", min: 12, max: 14 };
  var permissions = [];
  var legalState = null;
  var appVersion = null;
  var lockVisible = false;
  var lockBusy = false;
  var lockBiometricSupported = false;
  var lockBiometricRegistered = false;
  var lockPollTimer = null;
  var lockEnrollOffered = false;
  var authBusy = false;
  var authStatus = null;
  var authPasskeySupported = false;
  var authDeviceInfo = null;
  var authMethod = "pairing";
  var authMethodTouched = false;
  var authNameTouched = false;
  var authErrorText = "";
  var authPollTimer = null;
  var deviceMigrationAttempted = false;
  var deviceAutoLoginAttempted = false;
  var DEVICE_KICKED_KEY = "rc.desktop.kicked";

  function isDeviceKicked() {
    try {
      return !!(global.localStorage && global.localStorage.getItem(DEVICE_KICKED_KEY) === "1");
    } catch (e) {
      return false;
    }
  }

  function setDeviceKicked(kicked) {
    try {
      if (!global.localStorage) return;
      if (kicked) global.localStorage.setItem(DEVICE_KICKED_KEY, "1");
      else global.localStorage.removeItem(DEVICE_KICKED_KEY);
    } catch (e) { /* 隐私模式忽略 */ }
  }

  var mapZoom = 12;
  var zoomTarget = 12;
  var zoomAnchor = null;
  var zoomAnimTimer = null;
  var zoomAnimLast = 0;
  var mapCenter = null;
  var onlinePanelOpen = false;
  var layerPanelOpen = false;
  var mapLabelsVisible = false;
  var ONLINE_RANGES = [1, 3, 5, 12, 24];
  var tileNodes = {};
  var tileStats = { hits: 0, misses: 0, active: false, epoch: 0 };
  var tileStatsBase = { hits: 0, misses: 0 };
  var tileStatsHideTimer = null;

  var el = {};

  function $(id) {
    return document.getElementById(id);
  }

  function node(tag, className, text) {
    var item = document.createElement(tag);
    if (className) item.className = className;
    if (text != null) item.textContent = text;
    return item;
  }

  function clear(host) {
    host.innerHTML = "";
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function formatTime(value) {
    var date = value ? new Date(value) : new Date();
    return pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  /** 消息与记录时间：非当日附带日期前缀（当年 MM-DD，跨年 YYYY-MM-DD） */
  function formatMessageTime(value, withSeconds) {
    var date = value ? new Date(value) : new Date();
    if (isNaN(date.getTime())) return "";
    var now = new Date();
    var time = pad(date.getHours()) + ":" + pad(date.getMinutes()) +
      (withSeconds ? ":" + pad(date.getSeconds()) : "");
    var sameDay = date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    if (sameDay) return time;
    var prefix = date.getFullYear() === now.getFullYear()
      ? pad(date.getMonth() + 1) + "-" + pad(date.getDate())
      : date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
    return prefix + " " + time;
  }

  function formatSecondsTime(value) {
    return formatMessageTime(value, true);
  }

  function relative(value) {
    if (!value) return "—";
    var diff = Date.now() - new Date(value).getTime();
    var minutes = Math.round(diff / 60000);
    if (minutes < 1) return t("web.rel.just");
    if (minutes < 60) return t("web.rel.min", { n: minutes });
    if (minutes < 1440) return t("web.rel.hour", { n: Math.round(minutes / 60) });
    return t("web.rel.day", { n: Math.round(minutes / 1440) });
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 MB";
    var mb = bytes / (1024 * 1024);
    return mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(1) + " MB";
  }

  function percent(value) {
    return Math.round((value == null ? 0 : value) * 100) + "%";
  }

  // ---------------- 分段控件 ----------------

  function buildSeg(host, options, current, onPick) {
    host.innerHTML = "";
    options.forEach(function (option) {
      var btn = node("button", "", option.label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(option.value === current));
      btn.addEventListener("click", function () {
        buildSeg(host, options, option.value, onPick);
        onPick(option.value);
      });
      host.appendChild(btn);
    });
  }

  function renderSegs() {
    buildSeg(
      el.stateSeg,
      [
        { value: "unpaired", label: t("web.desktop.state.unpaired") },
        { value: "connecting", label: t("web.desktop.state.connecting") },
        { value: "connected", label: t("web.desktop.state.connected") },
        { value: "disconnected", label: t("web.desktop.state.disconnected") }
      ],
      state,
      setState
    );
    buildSeg(
      el.phoneSeg,
      [
        { value: "off", label: t("web.desktop.phone.off") },
        { value: "banner", label: t("web.desktop.phone.banner") },
        { value: "lock", label: t("web.desktop.phone.lock") },
        { value: "busyDesktop", label: t("web.desktop.phone.busyDesktop") },
        { value: "busyPhone", label: t("web.desktop.phone.busyPhone") }
      ],
      phoneMode,
      function (value) {
        phoneMode = value;
        renderPhone();
      }
    );
    buildSeg(
      el.langSeg,
      RC.i18n.languages.map(function (item) {
        return { value: item.id, label: item.label };
      }),
      RC.i18n.getLanguage(),
      function (value) {
        RC.i18n.setLanguage(value, { notifyBridge: false });
      }
    );
  }

  function setSkin(next) {
    skin = next;
    el.demo.dataset.skin = next;
    var isInstrument = next === "instrument";
    var skinLabel = t(isInstrument ? "web.desktop.skin.instrument" : "web.desktop.skin.paper");
    el.skinToggle.textContent = skinLabel.charAt(0);
    el.skinToggle.setAttribute(
      "aria-label",
      t(isInstrument ? "web.desktop.skin.toPaper" : "web.desktop.skin.toInstrument")
    );
  }

  function setMode(next) {
    mode = next;
    el.demo.dataset.mode = next;
    el.modeToggle.textContent = next === "dark" ? "☀" : "☾";
    el.modeToggle.setAttribute(
      "aria-label",
      t(next === "dark" ? "web.desktop.mode.toLight" : "web.desktop.mode.toDark")
    );
  }

  // ---------------- 连接状态 ----------------

  function linkStatusText(next) {
    return next === "connected" ? t("desktop.status.connected")
      : next === "connecting" ? t("desktop.status.connecting")
        : next === "locked" ? t("desktop.lock.title")
          : next === "disconnected" ? t("desktop.status.disconnected")
            : t("web.desktop.state.unpaired");
  }

  function setState(next) {
    state = next;
    el.app.dataset.state = next;
    el.pairView.hidden = next !== "unpaired";
    el.disconnectBar.hidden = next !== "disconnected";

    var tone = next === "connected" ? "ok" : (next === "connecting" || next === "locked") ? "warn" : "off";
    el.linkDot.dataset.tone = tone;
    el.linkText.textContent = linkStatusText(next);

    applyEnabled();
    if (next === "connected") {
      // 重连后丢弃本地瓦片节点，全部改由手机缓存重新提供
      tileNodes = {};
      el.tileLayer.innerHTML = "";
      // 演示台：file:// 下 localStorage 不可用，协议同意无法跨刷新保留；
      // 为便于验证写操作，连接成功后自动同意一次（真机以手机端同意状态为准）
      ensureDemoLegal();
      loadAll();
    }
    renderRadioStatus();
    renderPhone();
  }

  function ensureDemoLegal() {
    RC.bridge.call("legal.getState").then(function (state) {
      if (state && state.accepted) return null;
      return RC.bridge.call("legal.accept", { version: state.version });
    }).catch(function () {});
  }

  function applyEnabled() {
    var canSend = state === "connected" && !busy && !remoteBusy;
    el.composerInput.disabled = !canSend;
    el.sendBtn.disabled = !canSend;
    if (el.cardEntry) el.cardEntry.disabled = !canSend;
    syncImageEntry(canSend);
    if (el.busyHint) {
      if (remoteBusy) {
        el.busyHint.hidden = false;
        el.busyHint.textContent = t("desktop.busy.fromPhone");
      } else {
        el.busyHint.hidden = true;
      }
    }
  }

  /** SSTV / CW 仅在音频线链路可用：不支持时直接隐藏入口 */
  function syncImageEntry(canSend) {
    var audio = audioLinkAvailable();
    if (el.cwEntry) el.cwEntry.hidden = view !== "chat" || !audio;
    if (!el.imageEntry) return;
    el.imageEntry.hidden = view !== "chat" || !audio;
    var enabled = canSend === undefined
      ? state === "connected" && !busy && !remoteBusy
      : canSend;
    el.imageEntry.disabled = !enabled;
    el.imageEntry.title = t("desktop.chat.sendImage");
  }

  /** 桌面端发送占线：手机端通过 chat.onStatus busy=phone 或 voice.onState 占用链路 */
  function syncRemoteBusy() {
    var next = (phoneMessageBusy || phoneLinkBusy) ? "phone" : null;
    if (remoteBusy === next) return;
    remoteBusy = next;
    applyEnabled();
  }

  function setBusy(who) {
    busy = who;
    applyEnabled();
    renderPhone();
  }

  // ---------------- 页面切换 ----------------

  // 顶层导航图标与 iOS 主 Tab 的 SF Symbols 语义对齐（实心卡片式图标）
  var NAV_ICON_SVGS = {
    chat: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 3.2c-5.3 0-9.6 3.5-9.6 7.8 0 2.3 1.2 4.4 3.1 5.8L4.2 21l4.7-2.2c1 .3 2 .4 3.1.4 5.3 0 9.6-3.5 9.6-7.8S17.3 3.2 12 3.2Z"/></svg>',
    contacts: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M9 11.2a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2Zm6.8 1.2a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6ZM9 13.2c-3.8 0-6.8 2-6.8 4.6V20h13.6v-2.2c0-2.6-3-4.6-6.8-4.6Zm6.8 1.2c2.6.1 5.2 1.5 5.2 3.4V20h-3.4v-2.2c0-1.3-.6-2.5-1.8-3.4Z"/></svg>',
    map: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M3 5.6 8.2 3.5v13.8L3 19.6V5.6Zm6.2-1.9 5.6 2.1v13.8l-5.6-2.1V3.7Zm6.6 2.2L21 3.9v13.8l-5.2 2V5.9Z"/></svg>',
    satellite: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 10v9.5M8.7 20h6.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="8.2" r="1.6" fill="currentColor"/><path d="M8.6 6.2a5 5 0 0 0 0 4M15.4 6.2a5 5 0 0 1 0 4M5.8 3.4a9 9 0 0 0 0 9.6M18.2 3.4a9 9 0 0 1 0 9.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    settings: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.58.23-1.12.55-1.62.94l-2.39-.96a.5.5 0 0 0-.61.22L2.72 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.05.31-.08.65-.08.94s.02.63.07.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.43.34.68.22l2.39-.96c.5.39 1.04.7 1.62.94l.36 2.54c.04.24.25.42.5.42h3.84c.25 0 .46-.18.5-.42l.36-2.54c.58-.23 1.12-.55 1.62-.94l2.39.96c.25.12.54.02.68-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2Z"/></svg>'
  };

  var VIEWS = [
    { id: "chat" },
    { id: "contacts" },
    { id: "map" },
    { id: "satellite" },
    { id: "settings" }
  ];

  function setView(next) {
    view = next;
    settingsPath = "root";
    Array.prototype.forEach.call(el.navList.querySelectorAll("button"), function (btn) {
      if (btn.dataset.view === next) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    Array.prototype.forEach.call(el.views, function (section) {
      section.hidden = section.dataset.view !== next;
    });
    el.settingsList.hidden = false;
    el.settingsSubBody.hidden = true;
    el.pageBack.hidden = true;
    el.cwEntry.hidden = next !== "chat" || !audioLinkAvailable();
    el.cardEntry.hidden = next !== "chat";
    el.imageEntry.hidden = next !== "chat" || !audioLinkAvailable();
    syncImageEntry();
    if (el.satelliteRefreshEntry) el.satelliteRefreshEntry.hidden = next !== "satellite";
    if (el.satelliteDetail) el.satelliteDetail.hidden = true;
    renderSatelliteRefreshEntry();
    el.pageTitle.textContent = t("desktop.nav." + next);
    el.pageMeta.textContent = metaFor(next);
    renderChatTargetBar();
    if (state === "connected") loadView(next);
  }

  /** CW 与会话同栈：从会话页进来，返回会话 */
  function openPhrases() {
    view = "phrases";
    el.views.forEach(function (section) {
      section.hidden = section.dataset.view !== "phrases";
    });
    el.pageBack.hidden = false;
    el.cwEntry.hidden = true;
    el.cardEntry.hidden = true;
    el.imageEntry.hidden = true;
    if (el.satelliteRefreshEntry) el.satelliteRefreshEntry.hidden = true;
    if (el.satelliteDetail) el.satelliteDetail.hidden = true;
    el.pageTitle.textContent = t("desktop.phrases.manage");
    el.pageMeta.textContent = "";
    loadPhrases().then(renderPhraseList);
  }

  function renderPhraseList() {
    clear(el.phraseTools);
    var add = node("button", "", t("desktop.phrases.add"));
    add.type = "button";
    add.addEventListener("click", function () {
      editPhrase(null);
    });
    el.phraseTools.appendChild(add);

    clear(el.phraseList);
    var groups = {};
    phrases.forEach(function (phrase) {
      (groups[phrase.group] = groups[phrase.group] || []).push(phrase);
    });
    Object.keys(groups).forEach(function (group) {
      el.phraseList.appendChild(node("div", "desk-phrase-group", t("desktop.phrases.group." + group)));
      groups[group].forEach(function (phrase) {
        var row = node("div", "desk-row");
        var main = node("div", "desk-row-main");
        main.appendChild(node("div", "desk-row-title", phrase.text));
        main.appendChild(node("div", "desk-row-sub", phrase.isBuiltIn ? t("desktop.phrases.builtin") : t("desktop.phrases.custom")));
        row.appendChild(main);

        var field = node("div", "desk-field");
        if (!phrase.isBuiltIn) {
          var edit = node("button", "desk-msg-action", t("desktop.contacts.edit"));
          edit.type = "button";
          edit.addEventListener("click", function () { editPhrase(phrase); });
          field.appendChild(edit);
          var del = node("button", "desk-msg-action desk-danger", t("desktop.message.delete"));
          del.type = "button";
          del.addEventListener("click", function () {
            openConfirm(t("desktop.message.delete"), t("desktop.phrases.deleteConfirm"), function () {
              return RC.bridge.call("phrase.delete", { id: phrase.id }).then(function () {
                return loadPhrases();
              }).then(renderPhraseList);
            });
          });
          field.appendChild(del);
        }
        row.appendChild(field);
        el.phraseList.appendChild(row);
      });
    });
  }

  function editPhrase(phrase) {
    var groupOptions = [
      { value: "ham", label: t("desktop.phrases.group.ham") },
      { value: "emergency", label: t("desktop.phrases.group.emergency") },
      { value: "custom", label: t("desktop.phrases.group.custom") }
    ];
    openForm(phrase ? t("desktop.phrases.edit") : t("desktop.phrases.add"), [
      { key: "text", label: t("desktop.phrases.text"), value: phrase ? phrase.text : "", maxLength: 67 },
      { key: "group", label: t("desktop.phrases.group"), type: "select", value: phrase ? phrase.group : "custom", options: groupOptions }
    ], function (values) {
      var text = String(values.text || "").trim();
      if (!text) return Promise.reject({ message: t("desktop.phrases.empty") });
      var payload = { text: text, group: values.group };
      if (phrase) payload.id = phrase.id;
      return RC.bridge.call("phrase.save", { phrase: payload }).then(function () {
        return loadPhrases();
      }).then(function () {
        renderPhraseList();
        renderPhrases();
        toast(t("desktop.settings.saved"));
      });
    });
  }

  function openCw() {
    view = "cw";
    el.views.forEach(function (section) {
      section.hidden = section.dataset.view !== "cw";
    });
    Array.prototype.forEach.call(el.navList.querySelectorAll("button"), function (btn) {
      if (btn.dataset.view === "chat") btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    el.cwEntry.hidden = true;
    el.cardEntry.hidden = true;
    el.imageEntry.hidden = true;
    if (el.satelliteRefreshEntry) el.satelliteRefreshEntry.hidden = true;
    if (el.satelliteDetail) el.satelliteDetail.hidden = true;
    el.pageBack.hidden = false;
    el.pageTitle.textContent = t("desktop.nav.cw");
    el.pageMeta.textContent = metaFor("cw");
    loadCw();
  }

  function metaFor(id) {
    if (state !== "connected") return "";
    if (id === "chat") return t("desktop.meta.messages", { n: messages.length });
    if (id === "contacts") return t("desktop.meta.contacts", { n: contacts.length });
    if (id === "map") return t("desktop.meta.stations", { n: visibleMapStations().length });
    if (id === "cw") return cwUnread ? t("desktop.meta.cwUnread", { n: cwUnread }) : t("desktop.meta.cw", { n: cwMessages.length });
    if (id === "satellite") return t("desktop.meta.satellites", { n: visibleSatellites().length });
    if (id === "settings") return "";
    return "";
  }

  // ---------------- 数据加载 ----------------

  function loadAll() {
    RC.bridge.ready().then(function () {
      loadChat();
      loadStations();
      loadContacts();
      loadSatellites();
      loadSettings();
      loadDevices();
      loadPhrases();
      loadCw();
      loadImages();
    });
  }

  function loadView(id) {
    if (id === "chat") loadChat();
    else if (id === "contacts") loadContacts();
    else if (id === "map") loadStations();
    else if (id === "cw") loadCw();
    else if (id === "satellite") loadSatellites();
    else if (id === "settings") loadSettings();
  }

  function baseCallsign(value) {
    return String(value || "").trim().toUpperCase().split("-")[0];
  }

  /** 当前设备连接方式：audio（音频线）/ kiss / quanshengBle；config 为双端同步的权威值 */
  function currentLinkMode() {
    if (config && config.aprsLinkMode) return config.aprsLinkMode;
    if (quansheng && quansheng.config && quansheng.config.aprsLinkMode === "quanshengBle") return "quanshengBle";
    if (kiss && kiss.config && kiss.config.aprsLinkMode === "kiss") return "kiss";
    return "audio";
  }

  /** 设置首页「设备与音频」摘要：优先显示 APRS 连接方式（与移动端一致），音频线才显示音频连接模式 */
  function desktopDeviceSummary() {
    var mode = currentLinkMode();
    if (mode === "gateway") return t("settings.link.transport.gateway");
    if (mode === "quanshengBle") return t("settings.link.brand.quansheng");
    if (mode === "kiss") {
      var transport = (kiss && kiss.config && kiss.config.kissTransport) ||
        (config && config.kissTransport) || "usb";
      var key = transport === "usb" ? "usb"
        : transport === "bluetoothClassic" ? "btClassic" : "ble";
      return t("settings.link.mode." + key);
    }
    var conn = (config && config.connectionMode) ||
      (route && route.connectionMode) || "wired";
    return t("connection_mode." + conn);
  }

  function audioLinkAvailable() {
    return currentLinkMode() === "audio";
  }

  /** 当前是否为 APRS 网关仅网络方式（不连接射频设备） */
  function isGatewayMode() {
    return currentLinkMode() === "gateway";
  }

  /** 同步链路方式到页面根节点，供发送按钮与样式切换 */
  function syncLinkModeAttr() {
    if (el.demo) el.demo.dataset.linkMode = currentLinkMode();
  }

  /** APRS 网关模式下发送前检查网关是否允许发送；不允许时提示需要设置网关 */
  function gatewaySendAllowed() {
    if (!isGatewayMode()) return Promise.resolve(true);
    return RC.bridge.call("aprs.settings.get").then(function (res) {
      var ok = !!(res && res.enabled && res.sendPositionOnline !== false);
      if (!ok) toast(t("gateway.need_setup"));
      return ok;
    }).catch(function () {
      toast(t("gateway.need_setup"));
      return false;
    });
  }

  /** 电台链路状态：与手机端顶栏/锁屏同源（音频线看守听，数字链路看连接状态） */
  function radioLinkStatus() {
    var linkMode = currentLinkMode();
    if (linkMode === "gateway") {
      var gatewayState = (aprsSettings && aprsSettings.status) || "disconnected";
      return {
        text: t("settings.link.status." + gatewayState),
        tone: gatewayState === "connected" ? "ok"
          : gatewayState === "connecting" ? "warn"
            : gatewayState === "error" ? "error" : "off"
      };
    }
    if (linkMode === "kiss" || linkMode === "quanshengBle") {
      var source = linkMode === "kiss" ? kiss : quansheng;
      var linkState = (source && source.status && source.status.state) || "disconnected";
      return {
        text: t("settings.link.status." + linkState),
        tone: linkState === "connected" ? "ok"
          : linkState === "connecting" || linkState === "scanning" || linkState === "identifying" ? "warn"
            : linkState === "error" ? "error" : "off"
      };
    }
    var connected = config && typeof config.connected === "boolean"
      ? config.connected
      : !!(route && route.connected);
    var listening = config && typeof config.listening === "boolean"
      ? config.listening
      : connected;
    return {
      text: t(listening ? "chat.connected" : "chat.disconnected"),
      tone: listening ? "ok" : "off"
    };
  }

  function renderRadioStatus() {
    if (!el.radioDot || !el.radioText) return;
    if (state !== "connected" || !config) {
      el.radioDot.dataset.tone = "off";
      el.radioText.textContent = "—";
      return;
    }
    var status = radioLinkStatus();
    el.radioDot.dataset.tone = status.tone;
    el.radioText.textContent = t("desktop.radio.status", { status: status.text });
  }

  /** 与手机端 inSession 一致：广播会话只看群发消息，私聊会话只归属对方台站 */
  function inCurrentChat(message) {
    var addressee = String(message.addressee || "ALL").toUpperCase();
    if (chatTarget === "ALL") {
      return addressee === "ALL";
    }
    var target = baseCallsign(chatTarget);
    if (message.direction === "rx") {
      if (addressee === "ALL") return false;
      return baseCallsign(message.callsign || message.station || "") === target;
    }
    return baseCallsign(addressee) === target;
  }

  function visibleMessages() {
    return messages.filter(inCurrentChat);
  }

  function renderChatTargetBar() {
    if (!el.chatTargetBar) return;
    var active = chatTarget !== "ALL";
    el.chatTargetBar.hidden = !active;
    if (!active) return;
    var device = chatDevices.filter(function (item) {
      return String(item.callsign || "").toUpperCase() === chatTarget;
    })[0] || null;
    var targetLabel = chatTarget + (device && device.note ? " · " + device.note : "");
    el.chatTargetText.textContent = t("chat.target.sending_to", { target: targetLabel });
    if (el.chatTargetPick) el.chatTargetPick.hidden = chatDevices.length < 2;
  }

  function updateChatHeader() {
    el.pageTitle.textContent = chatContact && chatContact.nickname
      ? chatContact.nickname
      : (chatBase || chatTarget);
    el.pageMeta.textContent = chatTarget === "ALL"
      ? metaFor(view)
      : t("chat.session.private_hint", { callsign: chatTarget });
    renderChatTargetBar();
  }

  function resolvePrivateTarget(base, explicit) {
    var raw = String(explicit || "").trim().toUpperCase();
    if (raw && raw.indexOf("-") > 0) return raw;
    var preferred = RC.session && RC.session.preferred ? RC.session.preferred(base) : "";
    return preferred || base;
  }

  function applyChatTarget(value, remember) {
    var next = String(value || "").trim().toUpperCase();
    if (!next || next === "ALL") return;
    chatTarget = next;
    if (RC.session && RC.session.enter) RC.session.enter(chatBase, next);
    if (remember && RC.session && RC.session.setTarget) RC.session.setTarget(next);
    updateChatHeader();
    renderMessages();
  }

  function loadChatDevices(base) {
    if (!base || !RC.bridge.supports("contact.devices")) return Promise.resolve([]);
    return RC.bridge.call("contact.devices", { callsign: base }).then(function (res) {
      if (chatBase !== base) return [];
      chatDevices = (res && res.devices) || [];
      renderChatTargetBar();
      return chatDevices;
    }).catch(function () { return []; });
  }

  function openPrivateChat(callsign) {
    var raw = String(callsign || "").trim().toUpperCase();
    var base = baseCallsign(raw);
    if (!base) return;
    var contact = contacts.filter(function (item) {
      return baseCallsign(item.callsign) === base;
    })[0] || null;
    chatBase = base;
    chatContact = contact;
    chatDevices = [];
    chatTarget = resolvePrivateTarget(base, raw);
    if (RC.session && RC.session.enter) RC.session.enter(base, chatTarget);
    setView("chat");
    updateChatHeader();
    loadChatDevices(base).then(function (devices) {
      if (chatBase !== base) return;
      if (chatTarget === base && devices.length) {
        var withSsid = devices.filter(function (device) { return String(device.ssid || "") !== "0"; });
        var picked = (withSsid[0] || devices[0] || {}).callsign;
        if (picked) applyChatTarget(picked);
      }
    });
    loadChat();
  }

  function exitPrivateChat() {
    chatTarget = "ALL";
    chatBase = "";
    chatDevices = [];
    chatContact = null;
    if (RC.session && RC.session.reset) RC.session.reset();
    el.pageTitle.textContent = t("desktop.nav.chat");
    el.pageMeta.textContent = metaFor("chat");
    renderChatTargetBar();
    renderMessages();
    loadChat();
  }

  function pickChatTarget() {
    if (!chatBase) return;
    function showPicker() {
      var options = chatDevices.map(function (device) {
        return {
          value: device.callsign,
          label: device.callsign + (device.note ? " · " + device.note : "")
        };
      });
      if (!options.length) {
        toast(t("chat.target.empty"));
        return;
      }
      openForm(t("chat.target.title"), [
        { key: "target", label: t("desktop.chat.addressee"), type: "select", value: chatTarget, options: options }
      ], function (values) {
        applyChatTarget(values.target, true);
        return Promise.resolve();
      });
    }
    if (chatDevices.length) showPicker();
    else loadChatDevices(chatBase).then(showPicker);
  }

  function loadChat() {
    RC.bridge.call("chat.listMessages", { limit: 50 }).then(function (result) {
      messages = result.messages || [];
      // 与手机端一致：未指定 SSID 时优先取历史里最近一次收到的完整呼号
      if (chatBase && chatTarget === chatBase && RC.session && RC.session.resolve) {
        var resolved = RC.session.resolve(messages, chatBase);
        if (resolved && resolved !== chatTarget) {
          chatTarget = resolved;
          RC.session.enter(chatBase, resolved);
        }
      }
      renderMessages();
      renderChatTargetBar();
      el.pageMeta.textContent = chatTarget === "ALL"
        ? metaFor(view)
        : t("chat.session.private_hint", { callsign: chatTarget });
    }).catch(function () {});
  }

  function loadStations() {
    RC.bridge.call("station.list").then(function (result) {
      var previousMe = me;
      stations = result.stations || [];
      me = result.me || null;
      followMapSelf(previousMe, me);
      renderStations();
      renderMap();
      if (Object.keys(trackItems).length) scheduleTrackReload();
      el.pageMeta.textContent = metaFor(view);
    }).catch(function () {});
  }

  function loadSignals() {
    if (RC.aprsDevices && !RC.aprsDevices.isLoaded()) {
      RC.aprsDevices.loadOnce(RC.bridge).then(function () {
        if (settingsPath !== "signals") return;
        if (signalView) signalView.repaintPreservingScroll();
        else renderSignals();
      });
    }
    return RC.bridge.call("signal.list", { limit: 1000 }).then(function (result) {
      signals = result.items || [];
      signalsLoaded = true;
      if (settingsPath === "signals") {
        if (signalView) signalView.paintList();
        else renderSignals();
      }
    }).catch(function (err) {
      signalsLoaded = true;
      if (settingsPath === "signals") {
        if (signalView) signalView.paintList();
        else renderSignals();
      }
      toast((err && (err.message || err.code)) || t("signalLog.load_failed"));
    });
  }

  function loadContacts() {
    RC.bridge.call("contact.list").then(function (result) {
      contacts = result.contacts || [];
      renderContacts();
      el.pageMeta.textContent = metaFor(view);
    }).catch(function () {});
  }

  function satelliteFilterFromConfig(cfg) {
    if (cfg && (cfg.satelliteFilter === "all" || cfg.satelliteFilter === "aprs" || cfg.satelliteFilter === "amateur")) {
      return cfg.satelliteFilter;
    }
    return cfg && cfg.satelliteAmateurOnly === false ? "all" : "amateur";
  }

  function loadSatellites() {
    var requests = [RC.bridge.call("satellite.list")];
    if (!config) requests.push(RC.bridge.call("config.get").catch(function () { return null; }));
    Promise.all(requests).then(function (results) {
      var result = results[0] || {};
      satellites = result.satellites || [];
      if (results[1]) {
        config = results[1];
        satelliteFilter = satelliteFilterFromConfig(config);
      } else if (config) {
        satelliteFilter = satelliteFilterFromConfig(config);
      }
      renderSatellites();
      el.pageMeta.textContent = metaFor(view);
    }).catch(function () {});
  }

  function loadSettings() {
    Promise.all([
      RC.bridge.call("config.get"),
      RC.bridge.call("aprs.settings.get"),
      RC.bridge.call("storage.overview"),
      RC.bridge.call("permissions.status").catch(function () { return { permissions: [] }; }),
      RC.bridge.call("legal.getState").catch(function () { return null; }),
      RC.bridge.call("app.version").catch(function () { return null; }),
      RC.bridge.call("map.settings.get").catch(function () { return null; }),
      RC.bridge.call("map.cache.list").catch(function () { return null; }),
      RC.bridge.call("map.approval.get").catch(function () { return null; }),
      RC.bridge.call("map.cache.quota").catch(function () { return null; })
    ]).then(function (result) {
      config = result[0];
      loadTrackColorsFromConfig();
      syncLinkModeAttr();
      updateBrandCall();
      syncImageEntry();
      renderRadioStatus();
      if (view === "cw") renderCw();
      aprsSettings = result[1];
      storage = result[2];
      permissions = result[3].permissions || [];
      legalState = result[4];
      appVersion = result[5];
      mapSettings = result[6];
      mapLabelsVisible = !!(mapSettings && mapSettings.customLabelsVisible);
      offlineRegions = result[7] ? result[7].regions || [] : [];
      approval = result[8];
      mapQuota = result[9];
      renderMap();
      renderSettingsRoot();
      if (view === "map") renderStations();
      if (settingsPath !== "root") renderSettingsSub(settingsPath);
    }).catch(function () {});
  }

  function loadPhrases() {
    return RC.bridge.call("phrase.list").then(function (result) {
      phrases = result.phrases || [];
      renderPhrases();
    }).catch(function () {});
  }

  function loadCw() {
    RC.bridge.call("cw.listMessages", { limit: 100 }).then(function (result) {
      cwMessages = result.items || [];
      cwUnread = result.unread || 0;
      renderCw();
      el.pageMeta.textContent = metaFor(view);
    }).catch(function () {});
  }

  function loadDevices() {
    Promise.all([
      RC.bridge.call("device.listInputs"),
      RC.bridge.call("device.route.get"),
      RC.bridge.call("kiss.settings.get"),
      RC.bridge.call("quansheng.settings.get").catch(function () { return null; })
    ]).then(function (result) {
      deviceInputs = result[0].inputs || [];
      route = result[1];
      kiss = result[2];
      quansheng = result[3];
      syncLinkModeAttr();
      syncImageEntry();
      renderRadioStatus();
      if (view === "cw") renderCw();
      if (settingsPath === "device") renderDeviceDetail();
    }).catch(function () {});
  }

  function loadImages() {
    RC.bridge.call("sstv.history.list", { limit: 50 }).then(function (result) {
      imageAssets = result.items || [];
      renderMessages();
    }).catch(function () {});
  }

  // ---------------- 渲染：会话 ----------------

  function statusGlyph(status) {
    switch (status) {
      case "pending": return "◌";
      case "encoding": return "⋯";
      case "transmitting": return "⇪";
      case "sent": return "✓";
      case "awaitingAck": return "⏳";
      case "acked": return "✓✓";
      case "failed": return "✕";
      default: return "";
    }
  }

  function renderMessageBody(message) {
    var wrap = node("div", "desk-msg-body");
    var type = message.messageType || "text";
    if (type === "image") {
      wrap.appendChild(node("div", "desk-msg-type", t("desktop.chat.image")));
      if (message.imageDeleted || !message.mediaUrl) {
        wrap.appendChild(node("div", "", t("desktop.chat.imageDeleted")));
      } else {
        var img = document.createElement("img");
        img.className = "desk-msg-image";
        img.src = message.mediaUrl;
        img.alt = message.sstvMode || t("desktop.chat.image");
        wrap.appendChild(img);
        if (message.imageComplete === false) {
          wrap.appendChild(node("div", "desk-msg-warn", t("sstv.image.incomplete")));
        }
      }
      return wrap;
    }
    if (type === "position") {
      var matched = /Position:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)(?:\s*[·|]\s*(.+))?/.exec(message.content || "");
      var box = node("div", "desk-msg-position");
      box.appendChild(node("span", "desk-msg-pin", "📍"));
      var main = node("div");
      if (matched && matched[3]) main.appendChild(node("div", "desk-msg-pos-name", matched[3].trim()));
      var coordText = matched && matched[1]
        ? parseFloat(matched[1]).toFixed(4) + ", " + parseFloat(matched[2]).toFixed(4)
        : t("input.location.unavailable");
      main.appendChild(node("div", "desk-msg-pos-coord", coordText));
      box.appendChild(main);
      wrap.appendChild(box);
      return wrap;
    }
    if (type === "card") {
      var cardBox = node("div", "desk-msg-card");
      cardBox.appendChild(node("div", "desk-avatar", message.cardAvatarEmoji || "👤"));
      var cardMain = node("div", "desk-row-main");
      cardMain.appendChild(node("div", "desk-row-title", message.cardNickname || message.cardCallsign || "—"));
      cardMain.appendChild(node("div", "desk-row-sub", message.cardCallsign || ""));
      cardMain.appendChild(node("div", "desk-msg-card-label", t("cards.bubble.label")));
      cardBox.appendChild(cardMain);
      wrap.appendChild(cardBox);
      return wrap;
    }
    var fragment = /^RC1 F \d{5} \d+\/\d+ ([\s\S]*)$/.exec(message.content || "");
    wrap.appendChild(node("div", "", fragment ? fragment[1] : (message.content || "")));
    return wrap;
  }

  function renderMessages() {
    clear(el.msgList);
    var list = visibleMessages();
    if (!list.length) {
      el.msgList.appendChild(node("div", "desk-empty", t("desktop.chat.empty")));
      return;
    }
    list.forEach(function (message) {
      var row = node("div", "desk-msg");
      row.dataset.dir = message.direction === "tx" ? "tx" : "rx";
      row.dataset.via = message.via || "rf";
      row.dataset.status = message.status || "";
      row.appendChild(renderMessageBody(message));

      var meta = node("div", "desk-msg-meta");
      meta.appendChild(node("span", "", message.station || message.callsign || ""));
      if (message.direction === "tx" && message.addressee && String(message.addressee).toUpperCase() !== "ALL") {
        meta.appendChild(node("span", "desk-msg-target", t("chat.bubble.target", { callsign: message.addressee })));
      }
      meta.appendChild(node("span", "", formatMessageTime(message.timestamp, false)));
      var glyph = message.direction === "tx" ? statusGlyph(message.status) : "";
      if (glyph) {
        var status = node("span", "desk-msg-status", glyph);
        status.title = message.status || "";
        meta.appendChild(status);
      }
      if (message.direction === "tx" && message.status === "awaitingAck") {
        meta.appendChild(node("span", "desk-msg-status-text", t("chat.status.awaiting_ack")));
      }
      row.appendChild(meta);

      var reactions = (message.reactions || []).slice().sort(function (a, b) {
        return String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
      });
      if (reactions.length) {
        var reactBox = node("div", "desk-msg-reactions");
        reactions.forEach(function (item) {
          var label = item.code === 1 ? t("chat.react.received")
            : item.code === 2 ? "👍"
            : item.code === 3 ? "👎"
            : t("chat.react.unknown");
          reactBox.appendChild(node("div", "desk-msg-reaction", (item.reactor || "") + " " + label));
        });
        row.appendChild(reactBox);
      }

      row.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        event.stopPropagation();
        openMessageMenu(message, { x: event.clientX, y: event.clientY });
      });

      el.msgList.appendChild(row);
    });
    el.msgList.scrollTop = el.msgList.scrollHeight;
  }

  /** 消息右键菜单：原文 / 复制 / 重发 / 反馈 / 删除 */
  function openMessageMenu(message, point) {
    var items = [
      { label: t("desktop.message.raw"), onClick: function () { showRaw(message); } },
      { label: t("desktop.message.copy"), onClick: function () { copyText(message.content || message.rawText || ""); } }
    ];
    if (message.direction === "tx") {
      items.push({
        label: t("desktop.message.resend"),
        onClick: function () {
          gatewaySendAllowed().then(function (allowed) {
            if (!allowed) return;
            RC.bridge.call("chat.resend", { id: message.id })
              .then(loadChat)
              .catch(function () {});
          });
        }
      });
    }
    if (message.remoteId) {
      items.push({
        label: t("desktop.message.reactUp"),
        onClick: function () { reactMessage(message, 1); }
      });
      items.push({
        label: t("desktop.message.reactDown"),
        onClick: function () { reactMessage(message, 2); }
      });
    }
    items.push({
      label: t("desktop.message.delete"),
      danger: true,
      onClick: function () {
        RC.bridge.call("chat.delete", { id: message.id })
          .then(loadChat)
          .catch(function () {});
      }
    });
    openContextMenu(items, point);
  }

  function reactMessage(message, code) {
    RC.bridge.call("chat.react", {
      station: message.callsign || "",
      remoteId: message.remoteId,
      code: code
    }).then(loadChat).catch(function () {});
  }

  function copyText(text) {
    if (!text) return;
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); } catch (e) { /* 忽略 */ }
      area.remove();
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {}, fallback);
        return;
      }
    } catch (e) { /* 回退到 execCommand */ }
    fallback();
  }

  function showRaw(message) {
    var text = (message.rawText || "").trim();
    if (!text) {
      text = t("desktop.message.noRaw");
    }
    el.rawTitle.textContent = message.direction === "tx"
      ? t("desktop.message.rawTx")
      : t("desktop.message.rawRx");
    el.rawBody.textContent = text;
    el.rawModal.hidden = false;
  }

  // ---------------- 渲染：地图（瓦片来自手机缓存） ----------------

  function project(lat, lon, z) {
    var size = 256 * Math.pow(2, z);
    var sin = Math.sin((lat * Math.PI) / 180);
    return {
      x: ((lon + 180) / 360) * size,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size
    };
  }

  function unproject(x, y, z) {
    var size = 256 * Math.pow(2, z);
    var n = Math.PI - (2 * Math.PI * y) / size;
    return {
      lon: (x / size) * 360 - 180,
      lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
    };
  }

  function ensureCenter() {
    if (mapCenter) return;
    mapCenter = me
      ? { lat: me.latitude, lon: me.longitude }
      : { lat: 22.5431, lon: 114.0579 };
  }

  function desktopCustomSources() {
    return (mapSettings && mapSettings.customSources) || [];
  }

  function desktopCustomSource(id) {
    return desktopCustomSources().filter(function (item) { return item.id === id; })[0] || null;
  }

  function desktopProviderHasLabelLayer(modeName) {
    if (typeof modeName !== "string" || modeName.indexOf("custom:") !== 0) return false;
    var source = desktopCustomSource(modeName);
    return !!(source && source.labelUrlTemplate);
  }

  function desktopActiveDatum() {
    var mode = desktopResolveMapMode();
    // 演示副本：在线底图使用高德瓦片（GCJ-02）
    if (mode === "online") return "gcj02";
    if (typeof mode === "string" && mode.indexOf("custom:") === 0) {
      var source = desktopCustomSource(mode);
      var datum = source && source.datum;
      if (datum === "gcj02" || datum === "bd09") return datum;
    }
    return "wgs84";
  }

  function desktopToDisplay(lat, lon) {
    if (global.RC && global.RC.coord && global.RC.coord.toDisplay) {
      return global.RC.coord.toDisplay(lat, lon, desktopActiveDatum());
    }
    return { lat: lat, lon: lon };
  }

  function desktopFromDisplay(lat, lon) {
    if (global.RC && global.RC.coord && global.RC.coord.fromDisplay) {
      return global.RC.coord.fromDisplay(lat, lon, desktopActiveDatum());
    }
    return { lat: lat, lon: lon };
  }

  function desktopProviderAvailable(modeName) {
    if (modeName === "online") {
      var tdt = mapSettings && mapSettings.providers && mapSettings.providers.tianditu;
      return !!(tdt && tdt.enabled && tdt.hasKey);
    }
    if (typeof modeName === "string" && modeName.indexOf("custom:") === 0) {
      var source = desktopCustomSource(modeName);
      return !!(source && source.enabled && source.validatedAt);
    }
    return false;
  }

  function desktopMapModes() {
    var modes = ["grid"];
    if (desktopProviderAvailable("online")) modes.push("online");
    desktopCustomSources().forEach(function (source) {
      if (desktopProviderAvailable(source.id)) modes.push(source.id);
    });
    return modes;
  }

  function desktopResolveMapMode() {
    var modes = desktopMapModes();
    if (desktopMapMode && modes.indexOf(desktopMapMode) >= 0) return desktopMapMode;
    var preferred = mapSettings && mapSettings.activeProvider;
    if (preferred && modes.indexOf(preferred) >= 0) return preferred;
    return modes.indexOf("online") >= 0 ? "online" : "grid";
  }

  /** 记住用户手动选择的 PC 地图模式，下次打开沿用 */
  function rememberDesktopMapMode(modeName) {
    if (mapSettings) mapSettings.activeProvider = modeName;
    RC.bridge.call("map.settings.set", { activeProvider: modeName })
      .then(function (res) {
        if (res && res.activeProvider) mapSettings = res;
      })
      .catch(function () { /* 保持当前会话选择 */ });
  }

  function desktopProviderLabel(modeName) {
    if (modeName === "online") return t("map.mode.tianditu");
    if (modeName && modeName.indexOf("custom:") === 0) {
      var source = desktopCustomSource(modeName);
      return source ? source.name : modeName;
    }
    return t("map.mode.grid");
  }

  function fillTile(img, z, x, y, provider, urlTemplate, layer) {
    layer = layer === "label" ? "label" : "tile";
    var mock = RC.mockNative;
    if (!mock || typeof mock.tileFor !== "function") {
      img.remove();
      return;
    }
    var result = mock.tileFor({ z: z, x: x, y: y, provider: provider,
      urlTemplate: urlTemplate, layer: layer });
    img.onload = function () {
      img.dataset.loaded = "1";
      if (img.dataset.visible === "1") img.style.display = "";
      updateTileStats();
    };
    img.onerror = function () {
      img.style.display = "none";
      img.removeAttribute("src");
      img.dataset.loaded = "";
      updateTileStats();
    };
    img.src = result.url;
    updateTileStats();
  }

  function demoMockTileCounts() {
    var mock = RC.mockNative;
    if (!mock || typeof mock.tileStats !== "function") return null;
    var stats = mock.tileStats() || {};
    return { hits: stats.hits || 0, misses: stats.misses || 0 };
  }

  function tileStatsAvailable() {
    return desktopResolveMapMode() !== "grid";
  }

  function hideTileStats() {
    if (tileStatsHideTimer) {
      clearTimeout(tileStatsHideTimer);
      tileStatsHideTimer = null;
    }
    tileStats.active = false;
    if (el.tileStats) el.tileStats.hidden = true;
  }

  function scheduleTileStatsHide() {
    if (tileStatsHideTimer) clearTimeout(tileStatsHideTimer);
    tileStatsHideTimer = setTimeout(function () {
      tileStatsHideTimer = null;
      tileStats.active = false;
      if (el.tileStats) el.tileStats.hidden = true;
    }, 1800);
  }

  /** 本地拖动/缩放开始：清空上一次计数并临时显示瓦片「缓存 / 新取」chip */
  function beginTileStatsInteraction(reset) {
    if (!el.tileStats || !tileStatsAvailable()) return;
    if (reset || !tileStats.active) {
      tileStats.active = true;
      tileStats.epoch += 1;
      tileStats.hits = 0;
      tileStats.misses = 0;
      var base = demoMockTileCounts();
      tileStatsBase = base || { hits: 0, misses: 0 };
    }
    el.tileStats.hidden = false;
    el.tileStats.textContent = t("desktop.map.tiles", { hit: tileStats.hits, fresh: tileStats.misses });
    scheduleTileStatsHide();
  }

  function updateTileStats() {
    if (!el.tileStats || !tileStats.active) return;
    var counts = demoMockTileCounts();
    if (counts) {
      tileStats.hits = Math.max(0, counts.hits - tileStatsBase.hits);
      tileStats.misses = Math.max(0, counts.misses - tileStatsBase.misses);
      el.tileStats.textContent = t("desktop.map.tiles", { hit: tileStats.hits, fresh: tileStats.misses });
    }
    scheduleTileStatsHide();
  }

  function updateMapCount() {
    if (!el.mapCount) return;
    el.mapCount.textContent = t("desktop.meta.stations", { n: visibleMapStations().length }) + trackMetaSuffix();
  }

  function zoomText() {
    return "z" + (Math.round(mapZoom * 10) / 10).toFixed(1).replace(/\.0$/, "");
  }

  function renderMapProviderChips(activeMode) {
    if (!el.mapProviderChips) return;
    clear(el.mapProviderChips);
    var entries = [{ mode: "grid", label: desktopProviderLabel("grid"), disabled: false }];
    // 与移动端一致：天地图仅在可用时出现在模式切换中
    if (desktopProviderAvailable("online")) {
      entries.push({
        mode: "online",
        label: desktopProviderLabel("online"),
        disabled: false,
        title: t("map.mode.online_hint")
      });
    }
    desktopCustomSources().forEach(function (source) {
      if (source.enabled && source.validatedAt) {
        entries.push({ mode: source.id, label: source.name, disabled: false });
      }
    });
    // 仅剩网格可用时隐藏地图模式切换
    if (entries.length < 2) {
      el.mapProviderChips.hidden = true;
      return;
    }
    el.mapProviderChips.hidden = false;
    entries.forEach(function (entry) {
      var button = node("button", "", entry.label);
      button.type = "button";
      button.dataset.mode = entry.mode;
      button.disabled = !!entry.disabled;
      button.classList.toggle("is-active", entry.mode === activeMode);
      button.setAttribute("aria-pressed", String(entry.mode === activeMode));
      if (entry.title) button.title = entry.title;
      button.addEventListener("click", function () {
        if (entry.disabled) return;
        desktopMapMode = entry.mode;
        rememberDesktopMapMode(entry.mode);
        renderMap();
      });
      el.mapProviderChips.appendChild(button);
    });
  }

  function updateDesktopAttribution(modeName) {
    if (!el.mapAttribution) return;
    if (modeName === "online") {
      // 演示副本：在线底图直连高德瓦片
      el.mapAttribution.textContent = t("map.attribution.amap");
    } else if (modeName && modeName.indexOf("custom:") === 0) {
      el.mapAttribution.textContent = t("map.attribution.custom", { name: desktopProviderLabel(modeName) });
    } else {
      el.mapAttribution.textContent = t("map.grid.attribution");
    }
  }

  function updateMapRecenter() {
    if (!el.mapRecenter) return;
    var ready = !!(me && isFinite(me.latitude) && isFinite(me.longitude));
    el.mapRecenter.disabled = !ready;
    el.mapRecenter.classList.toggle("is-disabled", !ready);
    el.mapRecenter.setAttribute("aria-label", t("map.recenter"));
    el.mapRecenter.title = ready ? t("map.recenter") : t("desktop.map.noLocation");
  }

  function niceScaleMeters(mpp) {
    var raw = 90 * mpp;
    var pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var candidates = [1, 2, 5, 10];
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i] * pow >= raw) return candidates[i] * pow;
    }
    return 10 * pow;
  }

  function updateScaleBar() {
    if (!el.mapScaleText || !el.mapScaleLine || !mapCenter) return;
    var mpp = 156543.03392 *
      Math.cos(Math.max(-85, Math.min(85, mapCenter.lat)) * Math.PI / 180) /
      Math.pow(2, mapZoom);
    var meters = niceScaleMeters(mpp);
    var px = Math.max(28, Math.round(meters / mpp));
    el.mapScaleLine.style.width = px + "px";
    el.mapScaleText.textContent = meters >= 1000 ? (meters / 1000) + " km" : meters + " m";
  }

  function recenterMap() {
    if (!me || !isFinite(me.latitude) || !isFinite(me.longitude)) return;
    beginTileStatsInteraction(true);
    cancelZoomAnim();
    zoomAnchor = null;
    mapCenter = { lat: me.latitude, lon: me.longitude };
    mapZoom = clampZoom(Math.max(mapZoom, 14));
    zoomTarget = mapZoom;
    renderMap();
  }

  /** 本台定位位于地图中间区域时，随移动平移视野（与移动端规则一致） */
  var DESK_SELF_FOLLOW_RATIO = 0.25;

  function followMapSelf(previous, next) {
    if (!previous || !next || !mapCenter) return;
    if (!isFinite(previous.latitude) || !isFinite(previous.longitude) ||
        !isFinite(next.latitude) || !isFinite(next.longitude)) return;
    var rect = el.mapCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var centerDisplay = desktopToDisplay(mapCenter.lat, mapCenter.lon);
    var prevDisplay = desktopToDisplay(previous.latitude, previous.longitude);
    var nextDisplay = desktopToDisplay(next.latitude, next.longitude);
    var centerPoint = project(centerDisplay.lat, centerDisplay.lon, mapZoom);
    var prevPoint = project(prevDisplay.lat, prevDisplay.lon, mapZoom);
    if (Math.abs(prevPoint.x - centerPoint.x) > rect.width * DESK_SELF_FOLLOW_RATIO ||
        Math.abs(prevPoint.y - centerPoint.y) > rect.height * DESK_SELF_FOLLOW_RATIO) return;
    var dLat = nextDisplay.lat - prevDisplay.lat;
    var dLon = nextDisplay.lon - prevDisplay.lon;
    if (Math.abs(dLat) < 1e-8 && Math.abs(dLon) < 1e-8) return;
    var center = desktopFromDisplay(centerDisplay.lat + dLat, centerDisplay.lon + dLon);
    cancelZoomAnim();
    zoomAnchor = null;
    mapCenter = {
      lat: Math.max(-85, Math.min(85, center.lat)),
      lon: ((center.lon + 540) % 360) - 180
    };
  }

  var locationApplyTimer = null;
  function applyDesktopLocation(payload) {
    if (!payload) return;
    var granted = payload.granted !== false &&
      typeof payload.latitude === "number" && typeof payload.longitude === "number" &&
      isFinite(payload.latitude) && isFinite(payload.longitude) &&
      !(payload.latitude === 0 && payload.longitude === 0);
    if (!granted) return;
    var previousMe = me;
    me = {
      callsign: (me && me.callsign) || payload.callsign || "",
      latitude: payload.latitude,
      longitude: payload.longitude
    };
    followMapSelf(previousMe, me);
    if (locationApplyTimer) return;
    locationApplyTimer = setTimeout(function () {
      locationApplyTimer = null;
      updateMapRecenter();
      renderMap();
    }, 250);
  }

  /** 在线台站展示：与移动端一致，网关与在线接收同时开启才显示图层控制 */
  function onlineReceptionOn() {
    return aprsSettings
      ? (!!aprsSettings.enabled && aprsSettings.receiveOnline !== false)
      : true;
  }

  function currentOnlineRange() {
    var hours = aprsSettings ? parseInt(aprsSettings.onlineRangeHours, 10) : 3;
    return hours === 0 || ONLINE_RANGES.indexOf(hours) >= 0 ? hours : 3;
  }

  function onlineRangeLabel(hours) {
    return hours ? t("map.online.range.h" + hours) : t("map.online.local");
  }

  /** 当前地图应展示的台站：本地全量 + 在线按时间档；仅本地/关闭在线接收时隐藏在线台站 */
  function visibleMapStations() {
    var list = stations || [];
    var range = currentOnlineRange();
    if (!onlineReceptionOn() || !range) {
      return list.filter(function (station) { return station.source !== "aprsIs"; });
    }
    var cutoff = Date.now() - range * 3600 * 1000;
    return list.filter(function (station) {
      if (station.source !== "aprsIs") return true;
      var heard = station.lastHeard ? Date.parse(station.lastHeard) : NaN;
      return isFinite(heard) && heard >= cutoff;
    });
  }

  function renderMapOnlineControl() {
    if (!el.mapOnlineControl) return;
    // 按钮始终显示；是否展示在线台站由网关开关与时间档共同决定
    el.mapOnlineControl.hidden = false;
    if (!el.mapOnlineToggle || !el.mapOnlineToggleText || !el.mapOnlinePanel) return;
    var hours = currentOnlineRange();
    el.mapOnlineToggle.classList.toggle("is-active", hours > 0);
    el.mapOnlineToggle.setAttribute("aria-expanded", String(onlinePanelOpen));
    el.mapOnlineToggle.title = t("map.online.title");
    el.mapOnlineToggle.setAttribute("aria-label", t("map.online.toggle") + " · " + onlineRangeLabel(hours));
    el.mapOnlineToggleText.textContent = t("map.online.toggle") + " · " + onlineRangeLabel(hours);
    el.mapOnlinePanel.hidden = !onlinePanelOpen;
    if (!onlinePanelOpen) return;
    clear(el.mapOnlinePanel);
    el.mapOnlinePanel.appendChild(node("div", "desk-map-online-panel-title", t("map.online.title")));
    [0].concat(ONLINE_RANGES).forEach(function (range) {
      var option = node("button", "desk-map-online-option" + (range === hours ? " is-active" : ""), onlineRangeLabel(range));
      option.type = "button";
      option.setAttribute("role", "radio");
      option.setAttribute("aria-checked", String(range === hours));
      option.dataset.range = String(range);
      option.addEventListener("click", function (event) {
        event.stopPropagation();
        setOnlineRange(range);
      });
      el.mapOnlinePanel.appendChild(option);
    });
    el.mapOnlinePanel.appendChild(node("div", "desk-map-online-panel-hint",
      (onlineReceptionOn() && aprsSettings && aprsSettings.status === "connected")
        ? t("map.online.hint")
        : t("map.online.offline")));
  }

  function renderMapLayerControl() {
    if (!el.mapLayerControl) return;
    var mode = desktopResolveMapMode();
    var available = desktopProviderHasLabelLayer(mode);
    if (!available) layerPanelOpen = false;
    el.mapLayerControl.hidden = !available;
    if (!available || !el.mapLayerToggle || !el.mapLayerToggleText || !el.mapLayerPanel) return;
    el.mapLayerToggle.classList.toggle("is-active", mapLabelsVisible);
    el.mapLayerToggle.setAttribute("aria-expanded", String(layerPanelOpen));
    el.mapLayerToggle.title = t("map.layers.title");
    el.mapLayerToggle.setAttribute("aria-label", t("map.layers.toggle"));
    el.mapLayerToggleText.textContent = t("map.layers.toggle") + " · " +
      (mapLabelsVisible ? t("map.layers.both") : t("map.layers.base"));
    el.mapLayerPanel.hidden = !layerPanelOpen;
    if (!layerPanelOpen) return;
    clear(el.mapLayerPanel);
    el.mapLayerPanel.appendChild(node("div", "desk-map-layer-panel-title", t("map.layers.title")));
    [
      { value: true, key: "map.layers.both" },
      { value: false, key: "map.layers.base" }
    ].forEach(function (item) {
      var option = node("button", "desk-map-layer-option" +
        (item.value === mapLabelsVisible ? " is-active" : ""), t(item.key));
      option.type = "button";
      option.setAttribute("role", "radio");
      option.setAttribute("aria-checked", String(item.value === mapLabelsVisible));
      option.addEventListener("click", function (event) {
        event.stopPropagation();
        mapLabelsVisible = item.value;
        layerPanelOpen = false;
        tileProvider = "";
        renderMap();
        renderMapLayerControl();
        RC.bridge.call("map.settings.set", { customLabelsVisible: item.value })
          .then(function (res) {
            if (res) mapSettings = res;
          })
          .catch(function (err) { toast(formErrorText(err)); });
      });
      el.mapLayerPanel.appendChild(option);
    });
  }

  function setOnlineRange(hours) {
    if (hours !== 0 && ONLINE_RANGES.indexOf(hours) < 0) return;
    RC.bridge.call("aprs.settings.set", { onlineRangeHours: hours })
      .then(function (res) {
        aprsSettings = res || Object.assign({}, aprsSettings || {}, { onlineRangeHours: hours });
        onlinePanelOpen = false;
        renderStations();
        renderMap();
        renderMapOnlineControl();
      })
      .catch(function (err) {
        toast((err && (err.message || err.code)) || t("desktop.form.failed"));
      });
  }

  function renderMap() {
    ensureCenter();
    var rect = el.mapCanvas.getBoundingClientRect();
    if (!rect.width) return;

    var mapMode = desktopResolveMapMode();
    el.mapCanvas.dataset.provider = mapMode;
    renderMapProviderChips(mapMode);
    updateDesktopAttribution(mapMode);

    var tiandituOn = mapMode !== "grid";

    var z = mapZoom;
    var tileZ = Math.max(10, Math.min(16, Math.round(z)));
    var scale = Math.pow(2, z - tileZ);
    var tileSize = 256 * scale;

    var datum = desktopActiveDatum();
    var displayCenter = desktopToDisplay(mapCenter.lat, mapCenter.lon);
    var center = project(displayCenter.lat, displayCenter.lon, z);
    var originX = center.x - rect.width / 2;
    var originY = center.y - rect.height / 2;

    var activeSource = mapMode.indexOf("custom:") === 0 ? desktopCustomSource(mapMode) : null;
    var urlTemplate = activeSource ? activeSource.urlTemplate : "";
    var labelTemplate = activeSource ? (activeSource.labelUrlTemplate || "") : "";
    var showCustomLabels = !!(activeSource && labelTemplate && mapLabelsVisible);
    var tileKey = mapMode + "|" + datum + "|" + (showCustomLabels ? "labels" : "base");
    if (tileProvider !== tileKey) {
      clear(el.tileLayer);
      tileNodes = {};
      tileProvider = tileKey;
    }
    var tileLayers = [{ layer: "tile", template: urlTemplate }];
    if (showCustomLabels) tileLayers.push({ layer: "label", template: labelTemplate });

    // 网格画在瓦片下层：无缓存或切到网格/关闭在线底图时可见，瓦片加载后覆盖
    drawGrid(originX, originY, z, rect);

    if (!tiandituOn) {
      // 天地图关闭或用户切到网格：不请求瓦片，仅显示经纬网格概览
      hideTileStats();
      renderDots(originX, originY, z);
      drawTrack(originX, originY, z);
      el.mapClearTrack.hidden = !Object.keys(trackItems).length;
      el.mapZoomChip.textContent = zoomText();
      el.mapCount.textContent = t("desktop.meta.stations", { n: visibleMapStations().length }) + trackMetaSuffix();
      updateTileStats();
      updateScaleBar();
      updateMapRecenter();
      renderMapOnlineControl();
      renderMapLayerControl();
      return;
    }

    var maxIndex = Math.pow(2, tileZ) - 1;
    var minTx = Math.floor(originX / tileSize);
    var maxTx = Math.floor((originX + rect.width) / tileSize);
    var minTy = Math.floor(originY / tileSize);
    var maxTy = Math.floor((originY + rect.height) / tileSize);

    var visibleTileKeys = {};
    for (var tx = minTx; tx <= maxTx; tx++) {
      var wrappedX = ((tx % (maxIndex + 1)) + maxIndex + 1) % (maxIndex + 1);
      for (var ty = minTy; ty <= maxTy; ty++) {
        if (ty < 0 || ty > maxIndex) continue;
        tileLayers.forEach(function (layerSpec) {
          var key = mapMode + "/" + layerSpec.layer + "/" + tileZ + "/" + wrappedX + "/" + ty;
          visibleTileKeys[key] = true;
          var img = tileNodes[key];
          if (!img) {
            img = document.createElement("img");
            img.className = "desk-tile desk-tile-" + layerSpec.layer;
            img.alt = "";
            img.draggable = false;
            img.decoding = "async";
            img.dataset.loaded = "";
            img.dataset.visible = "1";
            img.style.display = "none";
            tileNodes[key] = img;
            el.tileLayer.appendChild(img);
            fillTile(img, tileZ, wrappedX, ty, mapMode, layerSpec.template, layerSpec.layer);
          }
          img.dataset.visible = "1";
          img.style.display = img.dataset.loaded === "1" ? "" : "none";
          img.style.width = tileSize + "px";
          img.style.height = tileSize + "px";
          img.style.left = tx * tileSize - originX + "px";
          img.style.top = ty * tileSize - originY + "px";
        });
      }
    }
    // 离开当前视野或缩放层级的瓦片必须隐藏，否则旧位置会形成边缘残留横条不随拖动更新
    Object.keys(tileNodes).forEach(function (key) {
      if (!visibleTileKeys[key]) {
        tileNodes[key].dataset.visible = "0";
        tileNodes[key].style.display = "none";
      }
    });

    renderDots(originX, originY, z);
    drawTrack(originX, originY, z);
    el.mapClearTrack.hidden = !Object.keys(trackItems).length;
    el.mapZoomChip.textContent = zoomText();
    el.mapCount.textContent = t("desktop.meta.stations", { n: visibleMapStations().length }) + trackMetaSuffix();
    updateTileStats();
    updateScaleBar();
    updateMapRecenter();
    renderMapOnlineControl();
    renderMapLayerControl();
  }

  var GRID_STEPS = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20];

  function clearGrid() {
    if (el.gridLines) el.gridLines.innerHTML = "";
    if (!el.gridLayer) return;
    var ctx = el.gridLayer.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.gridLayer.width, el.gridLayer.height);
    el.gridLayer.hidden = true;
  }

  function formatLon(lon) {
    return Math.abs(lon).toFixed(3).replace(/\.?0+$/, "") + "°" + (lon < 0 ? "W" : "E");
  }

  function formatLat(lat) {
    return Math.abs(lat).toFixed(3).replace(/\.?0+$/, "") + "°" + (lat < 0 ? "S" : "N");
  }

  /** 经纬网格：按当前缩放选步长，线随平移/缩放更新（对齐手机端网格概览） */
  function drawGrid(originX, originY, z, rect) {
    var canvas = el.gridLayer;
    if (!canvas) return;
    var dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.hidden = false;
    var pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    var pixelHeight = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = pixelWidth / dpr + "px";
      canvas.style.height = pixelHeight / dpr + "px";
    }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, pixelWidth / dpr, pixelHeight / dpr);

    var topLeft = unproject(originX, originY, z);
    var bottomRight = unproject(originX + rect.width, originY + rect.height, z);
    var lonSpan = bottomRight.lon - topLeft.lon;
    var targetDeg = (lonSpan / rect.width) * 110;
    var step = GRID_STEPS[GRID_STEPS.length - 1];
    for (var i = 0; i < GRID_STEPS.length; i++) {
      if (GRID_STEPS[i] >= targetDeg) { step = GRID_STEPS[i]; break; }
    }

    var styles = getComputedStyle(el.app || el.demo);
    var lineColor = styles.getPropertyValue("--desk-map-grid").trim() || "rgba(14,22,38,0.12)";
    var textColor = styles.getPropertyValue("--rc-text-3").trim() || "#93a1b5";

    // 网格线用 DOM 绘制并按物理像素取 1/dpr 宽：画布位图在页面缩放时会被浏览器重采样，导致线深浅不一
    var lineWidth = 1 / dpr;
    var lines = document.createDocumentFragment();
    function addLine(axis, pos, color) {
      var line = document.createElement("div");
      line.style.cssText = axis === "x"
        ? "position:absolute;top:0;bottom:0;left:" + pos + "px;width:" + lineWidth + "px;background:" + color
        : "position:absolute;left:0;right:0;top:" + pos + "px;height:" + lineWidth + "px;background:" + color;
      lines.appendChild(line);
    }

    ctx.fillStyle = textColor;
    ctx.font = "10px " + (styles.getPropertyValue("--rc-mono").trim() || "monospace");

    var firstLon = Math.floor(topLeft.lon / step) * step;
    for (var lon = firstLon; lon <= bottomRight.lon; lon += step) {
      var x = project(0, lon, z).x - originX;
      if (x < 0 || x > rect.width) continue;
      addLine("x", x, lineColor);
      ctx.fillText(formatLon(lon), Math.min(rect.width - 56, Math.max(4, x + 4)), 14);
    }

    var firstLat = Math.floor(bottomRight.lat / step) * step;
    for (var lat = firstLat; lat <= topLeft.lat; lat += step) {
      if (lat > 85 || lat < -85) continue;
      var y = project(lat, 0, z).y - originY;
      if (y < 0 || y > rect.height) continue;
      addLine("y", y, lineColor);
      if (y > 18 && y < rect.height - 8) {
        ctx.fillText(formatLat(lat), 6, Math.max(12, y - 4));
      }
    }
    if (el.gridLines) {
      el.gridLines.innerHTML = "";
      el.gridLines.appendChild(lines);
    }
  }

  function renderDots(originX, originY, z) {
    clear(el.dotLayer);
    var points = visibleMapStations().filter(function (station) {
      return typeof station.latitude === "number" && typeof station.longitude === "number";
    });
    if (me) {
      points = points.concat([{ callsign: t("desktop.map.me"), latitude: me.latitude, longitude: me.longitude, me: true }]);
    }

    var rect = el.mapCanvas.getBoundingClientRect();
    points.forEach(function (point) {
      var dp = desktopToDisplay(point.latitude, point.longitude);
      var p = project(dp.lat, dp.lon, z);
      var left = p.x - originX;
      var top = p.y - originY;
      if (left < -40 || top < -40 || left > rect.width + 40 || top > rect.height + 40) return;

      var dot = node("div", "desk-station-dot");
      dot.dataset.me = point.me ? "true" : "false";
      dot.dataset.source = point.source || "local";
      dot.style.left = left + "px";
      dot.style.top = top + "px";
      if (!point.me && point.symbolCode && global.RC && global.RC.aprsSymbols) {
        // 台站位置绘制 APRS 符号，与手机端地图保持一致
        var symbol = document.createElement("canvas");
        symbol.className = "desk-station-symbol";
        var dpr = Math.min(2, window.devicePixelRatio || 1);
        var size = 22;
        symbol.width = Math.round(size * dpr);
        symbol.height = Math.round(size * dpr);
        var ctx = symbol.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        global.RC.aprsSymbols.draw(
          ctx, point.symbolTable || "/", point.symbolCode || "",
          size / 2, size / 2, size, {}
        );
        dot.appendChild(symbol);
      } else {
        dot.appendChild(node("b"));
      }
      dot.appendChild(node("span", "", point.callsign));
      el.dotLayer.appendChild(dot);
    });
  }

  function hashTrackHue(text) {
    var h = 0;
    for (var i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
    return h;
  }

  function trackRangeHours() {
    return { "1h": 1, "4h": 4, "12h": 12, "24h": 24, "3d": 72 }[trackRange] || 12;
  }

  function trackColorOf(callsign) {
    return trackColors[callsign] ||
      TRACK_PALETTE[hashTrackHue(String(callsign || "")) % TRACK_PALETTE.length];
  }

  function loadTrackColorsFromConfig() {
    if (!config || typeof config.trackColors !== "string" || !config.trackColors) return;
    try {
      var stored = JSON.parse(config.trackColors);
      if (stored && typeof stored === "object") trackColors = stored;
    } catch (e) { /* 忽略损坏的轨迹颜色配置 */ }
  }

  function persistTrackColors() {
    var raw = JSON.stringify(trackColors);
    if (config) config.trackColors = raw;
    RC.bridge.call("config.set", { values: { trackColors: raw } }).catch(function () {});
  }

  function trackMetaSuffix() {
    var ids = Object.keys(trackItems);
    if (!ids.length) return "";
    return " · " + (ids.length === 1 ? ids[0] : t("map.track.title") + " " + ids.length);
  }


  /** 在线/离线轨迹公用：取时间进度（优先时间戳，缺失退回点序号） */
  function trackRatios(points) {
    if (RC.trackSegments && RC.trackSegments.ratios) return RC.trackSegments.ratios(points);
    var total = points.length;
    return points.map(function (_, index) { return total > 1 ? index / (total - 1) : 1; });
  }

  function trackOpacity(ratio, kind) {
    if (RC.trackSegments) {
      if (kind === "line" && RC.trackSegments.lineOpacity) return RC.trackSegments.lineOpacity(ratio);
      if (kind === "dot" && RC.trackSegments.dotOpacity) return RC.trackSegments.dotOpacity(ratio);
    }
    return kind === "dot" ? 0.15 + 0.6 * ratio : 0.12 + 0.7 * ratio;
  }

  /** 在折线上按固定间距取箭头位置（含末端），避免 SVG marker 在拐点处偏移 */
  function trackArrowPoints(points, includeEnd) {
    if (points.length < 2) return [];
    var spacing = 56;
    var arrows = [];
    var carry = 0;
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1];
      var b = points[i];
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len < 0.001) continue;
      var angle = Math.atan2(dy, dx);
      var pos = spacing - carry;
      while (pos <= len) {
        arrows.push({
          x: a.x + dx * (pos / len),
          y: a.y + dy * (pos / len),
          angle: angle
        });
        pos += spacing;
      }
      carry = (carry + len) % spacing;
    }
    var last = arrows[arrows.length - 1];
    var end = points[points.length - 1];
    if (includeEnd !== false && (!last || Math.hypot(last.x - end.x, last.y - end.y) > 12)) {
      var prev = points[points.length - 2];
      arrows.push({
        x: end.x,
        y: end.y,
        angle: Math.atan2(end.y - prev.y, end.x - prev.x)
      });
    }
    return arrows;
  }

  function drawTrack(originX, originY, z) {
    clear(el.trackLayer);
    var ids = Object.keys(trackItems);
    if (!ids.length) return;
    var ns = "http://www.w3.org/2000/svg";
    ids.forEach(function (callsign, index) {
      var item = trackItems[callsign];
      var rawPoints = item.points || [];
      if (!rawPoints.length) return;
      var color = trackColorOf(callsign);
      var style = trackStyle;
      var segments = (RC.trackSegments && RC.trackSegments.split
        ? RC.trackSegments.split(rawPoints, RC.trackSegments.DEFAULT_GAP_MS)
        : [{ points: rawPoints, ratios: trackRatios(rawPoints) }]
      ).map(function (segment) {
        return {
          points: segment.points.map(function (point, pointIndex) {
            var dp = desktopToDisplay(point.lat, point.lon);
            var p = project(dp.lat, dp.lon, z);
            return {
              x: p.x - originX,
              y: p.y - originY,
              ratio: segment.ratios[pointIndex]
            };
          }).filter(function (point) {
            return isFinite(point.x) && isFinite(point.y);
          })
        };
      }).filter(function (segment) { return segment.points.length > 0; });
      if (!segments.length) return;

      // 渐隐线：按整条轨迹的时间进度逐段描边，不再依赖首尾直线渐变
      if ((style === "fade" || style === "fadeDots") && segments.some(function (segment) {
        return segment.points.length >= 2;
      })) {
        segments.forEach(function (segment) {
          for (var i = 1; i < segment.points.length; i++) {
            var a = segment.points[i - 1];
            var b = segment.points[i];
            var lineSeg = document.createElementNS(ns, "line");
            lineSeg.setAttribute("class", "desk-track-line");
            lineSeg.setAttribute("x1", a.x.toFixed(1));
            lineSeg.setAttribute("y1", a.y.toFixed(1));
            lineSeg.setAttribute("x2", b.x.toFixed(1));
            lineSeg.setAttribute("y2", b.y.toFixed(1));
            lineSeg.style.stroke = color;
            lineSeg.style.strokeWidth = "2px";
            lineSeg.style.opacity = String(trackOpacity(b.ratio, "line"));
            lineSeg.style.strokeLinecap = "round";
            el.trackLayer.appendChild(lineSeg);
          }
        });
      } else {
        segments.forEach(function (segment) {
          if (segment.points.length < 2) return;
          var line = document.createElementNS(ns, "polyline");
          line.setAttribute("class", "desk-track-line");
          line.setAttribute("points", segment.points.map(function (point) {
            return point.x.toFixed(1) + "," + point.y.toFixed(1);
          }).join(" "));
          line.style.stroke = color;
          line.style.fill = "none";
          line.style.strokeWidth = "2px";
          line.style.opacity = String(style === "dots" ? 0.38 : style === "arrows" ? 0.35 : 0.85);
          line.style.strokeLinecap = "round";
          line.style.strokeLinejoin = "round";
          el.trackLayer.appendChild(line);
        });
      }

      // 点线 / 渐隐点线：只在有位置信息的轨迹点画圆点（与移动端一致）
      if (style === "dots" || style === "fadeDots") {
        segments.forEach(function (segment) {
          var lastDotX = null;
          var lastDotY = null;
          segment.points.forEach(function (point) {
            if (lastDotX != null && Math.abs(point.x - lastDotX) + Math.abs(point.y - lastDotY) < 9) return;
            var dot = document.createElementNS(ns, "circle");
            dot.setAttribute("class", "desk-track-dot");
            dot.setAttribute("cx", point.x.toFixed(1));
            dot.setAttribute("cy", point.y.toFixed(1));
            dot.setAttribute("r", "2.2");
            dot.style.fill = color;
            dot.style.opacity = style === "fadeDots"
              ? String(trackOpacity(point.ratio, "dot").toFixed(3))
              : "0.55";
            el.trackLayer.appendChild(dot);
            lastDotX = point.x;
            lastDotY = point.y;
          });
        });
      }

      if (style === "arrows") {
        segments.forEach(function (segment, segIndex) {
          if (segment.points.length < 2) return;
          trackArrowPoints(segment.points, segIndex === segments.length - 1).forEach(function (arrow) {
            var dx = Math.cos(arrow.angle);
            var dy = Math.sin(arrow.angle);
            var nx = -dy * 2.6;
            var ny = dx * 2.6;
            var tipX = arrow.x + dx * 5;
            var tipY = arrow.y + dy * 5;
            var baseX = arrow.x - dx * 3.4;
            var baseY = arrow.y - dy * 3.4;
            var head = document.createElementNS(ns, "polygon");
            head.setAttribute("class", "desk-track-arrow");
            head.setAttribute("points", [
              tipX.toFixed(1) + "," + tipY.toFixed(1),
              (baseX + nx).toFixed(1) + "," + (baseY + ny).toFixed(1),
              (baseX - nx).toFixed(1) + "," + (baseY - ny).toFixed(1)
            ].join(" "));
            head.style.fill = color;
            head.style.opacity = "0.92";
            el.trackLayer.appendChild(head);
          });
        });
      }
    });
  }

  var trackRefreshSeq = 0;

  function loadTrackFor(callsign, silent) {
    return RC.bridge.call("station.track", {
      callsign: callsign, rangeHours: trackRangeHours(), limit: 2000
    }).then(function (result) {
      if (!trackItems[callsign]) return;
      trackItems[callsign].points = (result && result.points) || [];
      renderMap();
      if (!silent) {
        toast(t("desktop.map.trackShown", { callsign: callsign, n: trackItems[callsign].points.length }));
      }
    }).catch(function (err) {
      if (!silent) toast(formErrorText(err));
    });
  }

  function refreshTracks() {
    var ids = Object.keys(trackItems);
    if (!ids.length) {
      trackRefreshSeq += 1;
      renderMap();
      return;
    }
    var seq = ++trackRefreshSeq;
    Promise.all(ids.map(function (callsign) {
      return RC.bridge.call("station.track", {
        callsign: callsign, rangeHours: trackRangeHours(), limit: 2000
      }).then(function (result) {
        return { callsign: callsign, points: (result && result.points) || [] };
      }).catch(function () { return null; });
    })).then(function (results) {
      if (seq !== trackRefreshSeq) return;
      results.forEach(function (item) {
        if (!item || !trackItems[item.callsign]) return;
        trackItems[item.callsign].points = item.points;
      });
      renderMap();
    });
  }

  function toggleTrack(callsign) {
    if (trackItems[callsign]) {
      delete trackItems[callsign];
      renderStations();
      renderMap();
      return;
    }
    if (Object.keys(trackItems).length >= 5) {
      toast(t("map.track.max"));
      return;
    }
    trackItems[callsign] = { callsign: callsign, points: [] };
    renderStations();
    loadTrackFor(callsign, false);
  }

  var trackReloadTimer = null;
  function scheduleTrackReload() {
    if (!Object.keys(trackItems).length || trackReloadTimer) return;
    trackReloadTimer = setTimeout(function () {
      trackReloadTimer = null;
      if (!Object.keys(trackItems).length) return;
      refreshTracks();
    }, 300);
  }

  function clearTrack() {
    if (trackReloadTimer) {
      clearTimeout(trackReloadTimer);
      trackReloadTimer = null;
    }
    trackRefreshSeq += 1;
    trackItems = {};
    renderStations();
    renderMap();
  }

  /** 轨迹设置弹窗：范围 / 样式 / 颜色（对齐移动端台站详情与样式编辑） */
  /** 轨迹样式 SVG 参考图（与地图实际样式一致，随当前选色实时更新） */
  /** 在折线各段中点生成顺线方向的三角箭头，保证预览箭头位置与绘制一致 */
  function trackPreviewArrowsSvg(points, color) {
    return points.slice(1).map(function (b, index) {
      var a = points[index];
      var dx = b[0] - a[0];
      var dy = b[1] - a[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var ux = dx / len;
      var uy = dy / len;
      var mx = (a[0] + b[0]) / 2;
      var my = (a[1] + b[1]) / 2;
      var tipX = mx + ux * 3.4;
      var tipY = my + uy * 3.4;
      var bx = mx - ux * 1.6;
      var by = my - uy * 1.6;
      var nx = -uy * 2.4;
      var ny = ux * 2.4;
      return '<path d="M' + tipX.toFixed(2) + ' ' + tipY.toFixed(2) +
        ' L' + (bx + nx).toFixed(2) + ' ' + (by + ny).toFixed(2) +
        ' L' + (bx - nx).toFixed(2) + ' ' + (by - ny).toFixed(2) +
        ' Z" fill="' + color + '"/>';
    }).join("");
  }

  function trackStylePreviewSvg(style, color, suffix) {
    var c = /^#[0-9a-fA-F]{6}$/.test(String(color || "")) ? color : "#3b82f6";
    var points = [[6, 30], [18, 14], [30, 28], [42, 12], [54, 26], [68, 14]];
    var defs = "";
    var attrs;
    var extra = "";
    var d = "M6 30 L18 14 L30 28 L42 12 L54 26 L68 14";
    var dotsSvg = points.map(function (p, index) {
      var opacity = style === "fadeDots"
        ? (0.15 + 0.6 * (index / (points.length - 1))).toFixed(3)
        : "0.55";
      return '<circle class="desk-track-preview-dot" cx="' + p[0] + '" cy="' + p[1] +
        '" r="2.2" fill="' + c + '" opacity="' + opacity + '"/>';
    }).join("");
    if (style === "dots") {
      attrs = 'fill="none" stroke="' + c + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" opacity="0.35"';
      extra = dotsSvg;
    } else if (style === "fade" || style === "fadeDots") {
      var gradId = "deskTrackPreviewGrad" + suffix;
      defs = '<defs><linearGradient id="' + gradId + '" gradientUnits="userSpaceOnUse" x1="6" y1="30" x2="68" y2="14">' +
        '<stop offset="0" stop-color="' + c + '" stop-opacity="0.15"/>' +
        '<stop offset="1" stop-color="' + c + '" stop-opacity="0.95"/></linearGradient></defs>';
      attrs = 'fill="none" stroke="url(#' + gradId + ')" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4"';
      if (style === "fadeDots") {
        extra = dotsSvg;
      }
    } else if (style === "arrows") {
      attrs = 'fill="none" stroke="' + c + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" opacity="0.35"';
      extra = trackPreviewArrowsSvg(points, c);
    } else {
      attrs = 'fill="none" stroke="' + c + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"';
    }
    return '<svg class="desk-track-style-preview" viewBox="0 0 76 40" aria-hidden="true">' + defs +
      '<path d="' + d + '" ' + attrs + '/>' + extra + '</svg>';
  }

  /** 轨迹设置弹窗：范围 / 样式参考卡 / 颜色快速色块（对齐移动端） */
  function openTrackSettings(station) {
    if (!station || !station.callsign) return;
    var callsign = station.callsign;
    var active = !!trackItems[callsign];
    var draft = {
      range: active ? trackRange : "off",
      style: trackStyle,
      color: trackColors[callsign] || "default"
    };
    var defaultColor = TRACK_PALETTE[hashTrackHue(callsign) % TRACK_PALETTE.length];
    function draftColor() {
      return draft.color === "default" ? defaultColor : draft.color;
    }

    el.formTitle.textContent = t("desktop.map.trackSettings") + " · " + callsign;
    clear(el.formFields);
    el.formError.textContent = "";
    var submit = el.formCard.querySelector('button[type="submit"]');
    if (submit) submit.textContent = t("desktop.form.save");
    var modalActions = el.formCard.querySelector(".desk-modal-actions");
    Array.prototype.forEach.call(modalActions.querySelectorAll(".desk-form-extra"), function (btn) {
      btn.remove();
    });

    var root = node("div", "desk-track-settings-form");

    // 时间范围：6 档快捷按钮
    var rangeBlock = node("div", "desk-track-setting-block");
    rangeBlock.appendChild(node("div", "desk-track-setting-title", t("map.track.range")));
    var rangeRow = node("div", "desk-track-range-row");
    var rangeButtons = {};
    function paintRange() {
      Object.keys(rangeButtons).forEach(function (key) {
        rangeButtons[key].setAttribute("aria-pressed", String(key === draft.range));
      });
    }
    [{ value: "off", label: t("map.track.off") }].concat(
      TRACK_RANGES.map(function (range) { return { value: range, label: range }; })
    ).forEach(function (opt) {
      var btn = node("button", "desk-chip desk-track-choice", opt.label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(opt.value === draft.range));
      btn.addEventListener("click", function () {
        draft.range = opt.value;
        paintRange();
      });
      rangeButtons[opt.value] = btn;
      rangeRow.appendChild(btn);
    });
    rangeBlock.appendChild(rangeRow);
    root.appendChild(rangeBlock);

    // 样式：带轨迹图案参考的选择卡
    var styleBlock = node("div", "desk-track-setting-block");
    styleBlock.appendChild(node("div", "desk-track-setting-title", t("map.track.style_title")));
    var styleGrid = node("div", "desk-track-style-grid");
    var styleCards = {};
    function paintStyles() {
      Object.keys(styleCards).forEach(function (style) {
        var card = styleCards[style];
        card.setAttribute("aria-pressed", String(style === draft.style));
        card.querySelector(".desk-track-style-preview-host").innerHTML =
          trackStylePreviewSvg(style, draftColor(), style);
      });
    }
    TRACK_STYLES.forEach(function (style) {
      var card = node("button", "desk-track-style-card");
      card.type = "button";
      card.setAttribute("aria-pressed", String(style === draft.style));
      card.appendChild(node("div", "desk-track-style-preview-host"));
      card.appendChild(node("span", "desk-track-style-name", t("map.track.style." + style)));
      card.addEventListener("click", function () {
        draft.style = style;
        paintStyles();
      });
      styleCards[style] = card;
      styleGrid.appendChild(card);
    });
    styleBlock.appendChild(styleGrid);
    root.appendChild(styleBlock);

    // 颜色：默认 + 调色板快速色块
    var colorBlock = node("div", "desk-track-setting-block");
    colorBlock.appendChild(node("div", "desk-track-setting-title", t("map.track.color")));
    var colorGrid = node("div", "desk-track-color-grid");
    var colorButtons = {};
    function paintColors() {
      Object.keys(colorButtons).forEach(function (key) {
        colorButtons[key].setAttribute("aria-pressed", String(key === draft.color));
      });
    }
    var defaultBtn = node("button", "desk-track-color-swatch is-default");
    defaultBtn.type = "button";
    defaultBtn.title = t("map.track.color.default") + " (" + defaultColor + ")";
    defaultBtn.setAttribute("aria-label", defaultBtn.title);
    var defaultDot = node("span", "desk-track-color-swatch-default");
    defaultDot.style.background = "linear-gradient(135deg, " + defaultColor + " 0 50%, var(--desk-card-bg) 50% 100%)";
    defaultBtn.appendChild(defaultDot);
    defaultBtn.appendChild(node("span", "desk-track-color-swatch-label", t("map.track.color.default")));
    defaultBtn.addEventListener("click", function () {
      draft.color = "default";
      paintColors();
      paintStyles();
    });
    colorButtons["default"] = defaultBtn;
    colorGrid.appendChild(defaultBtn);
    TRACK_PALETTE.forEach(function (hex) {
      var swatch = node("button", "desk-track-color-swatch");
      swatch.type = "button";
      swatch.title = hex;
      swatch.setAttribute("aria-label", hex);
      swatch.style.background = hex;
      swatch.addEventListener("click", function () {
        draft.color = hex;
        paintColors();
        paintStyles();
      });
      colorButtons[hex] = swatch;
      colorGrid.appendChild(swatch);
    });
    colorBlock.appendChild(colorGrid);
    root.appendChild(colorBlock);

    paintRange();
    paintStyles();
    paintColors();

    formSubmit = function () {
      var range = draft.range;
      if (range !== "off" && TRACK_RANGES.indexOf(range) < 0) {
        return Promise.reject({ message: t("desktop.form.failed") });
      }
      var wasActive = !!trackItems[callsign];
      if (range !== "off" && !wasActive && Object.keys(trackItems).length >= 5) {
        return Promise.reject({ message: t("map.track.max") });
      }
      if (TRACK_STYLES.indexOf(draft.style) >= 0) trackStyle = draft.style;
      if (draft.color && draft.color !== "default") trackColors[callsign] = draft.color;
      else delete trackColors[callsign];
      persistTrackColors();
      if (range === "off") {
        delete trackItems[callsign];
        renderStations();
        renderMap();
        return Promise.resolve();
      }
      var rangeChanged = range !== trackRange;
      if (rangeChanged) trackRange = range;
      if (!wasActive) {
        trackItems[callsign] = { callsign: callsign, points: [] };
      }
      renderStations();
      renderMap();
      if (rangeChanged) refreshTracks();
      else if (!wasActive) loadTrackFor(callsign, false);
      return Promise.resolve();
    };

    el.formFields.appendChild(root);
    el.formModal.hidden = false;
  }

  // ---------------- 地图：平移与平滑缩放 ----------------

  function clampZoom(value) {
    return Math.max(10, Math.min(16, value));
  }

  function applyZoomAnchor() {
    if (!zoomAnchor) return;
    var rect = el.mapCanvas.getBoundingClientRect();
    if (!rect.width) return;
    var p = project(zoomAnchor.lat, zoomAnchor.lon, mapZoom);
    var cx = p.x - zoomAnchor.sx + rect.width / 2;
    var cy = p.y - zoomAnchor.sy + rect.height / 2;
    var center = unproject(cx, cy, mapZoom);
    var wgs = desktopFromDisplay(Math.max(-85, Math.min(85, center.lat)), center.lon);
    mapCenter = { lat: Math.max(-85, Math.min(85, wgs.lat)), lon: wgs.lon };
  }

  function animateZoom() {
    if (zoomAnimTimer) return;
    zoomAnimLast = performance.now();
    var step = function () {
      var now = performance.now();
      var dt = Math.min(0.1, Math.max(0.008, (now - zoomAnimLast) / 1000));
      zoomAnimLast = now;
      var diff = zoomTarget - mapZoom;
      if (Math.abs(diff) < 0.004) {
        mapZoom = zoomTarget;
        applyZoomAnchor();
        zoomAnimTimer = null;
        renderMap();
        return;
      }
      // 时间常数约 80ms：约 250ms 内平滑到位，不依赖帧率
      var k = 1 - Math.exp(-dt / 0.08);
      mapZoom += diff * k;
      applyZoomAnchor();
      renderMap();
      zoomAnimTimer = setTimeout(step, 16);
    };
    zoomAnimTimer = setTimeout(step, 16);
  }

  /** 平滑缩放到目标级别，并让光标/两指中点下的地理位置保持不动 */
  function zoomTo(target, clientX, clientY, keepAnchor) {
    ensureCenter();
    zoomTarget = clampZoom(target);
    if (!keepAnchor) {
      var rect = el.mapCanvas.getBoundingClientRect();
      var sx = clientX - rect.left;
      var sy = clientY - rect.top;
      var zc = desktopToDisplay(mapCenter.lat, mapCenter.lon);
      var center = project(zc.lat, zc.lon, mapZoom);
      var originX = center.x - rect.width / 2;
      var originY = center.y - rect.height / 2;
      var geo = unproject(originX + sx, originY + sy, mapZoom);
      zoomAnchor = { lat: geo.lat, lon: geo.lon, sx: sx, sy: sy };
    }
    animateZoom();
  }

  function cancelZoomAnim() {
    if (zoomAnimTimer) {
      clearTimeout(zoomAnimTimer);
      zoomAnimTimer = null;
    }
    zoomTarget = mapZoom;
  }

  function bindMap() {
    if (el.mapOnlineToggle) {
      el.mapOnlineToggle.addEventListener("click", function (event) {
        event.stopPropagation();
        onlinePanelOpen = !onlinePanelOpen;
        if (onlinePanelOpen && layerPanelOpen) {
          layerPanelOpen = false;
          renderMapLayerControl();
        }
        renderMapOnlineControl();
      });
    }
    if (el.mapLayerToggle) {
      el.mapLayerToggle.addEventListener("click", function (event) {
        event.stopPropagation();
        if (!desktopProviderHasLabelLayer(desktopResolveMapMode())) return;
        layerPanelOpen = !layerPanelOpen;
        if (layerPanelOpen && onlinePanelOpen) {
          onlinePanelOpen = false;
          renderMapOnlineControl();
        }
        renderMapLayerControl();
      });
    }
    document.addEventListener("click", function (event) {
      if (onlinePanelOpen) {
        if (!el.mapOnlineControl || !el.mapOnlineControl.contains(event.target)) {
          onlinePanelOpen = false;
          renderMapOnlineControl();
        }
      }
      if (layerPanelOpen) {
        if (!el.mapLayerControl || !el.mapLayerControl.contains(event.target)) {
          layerPanelOpen = false;
          renderMapLayerControl();
        }
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (onlinePanelOpen) {
        onlinePanelOpen = false;
        renderMapOnlineControl();
      }
      if (layerPanelOpen) {
        layerPanelOpen = false;
        renderMapLayerControl();
      }
    });
    var clearBtn = document.getElementById("mapClearTrack");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        clearTrack();
      });
    }

    var pointers = {};
    var dragging = false;
    var dragMoved = false;
    var startX = 0;
    var startY = 0;
    var startCenter = null;
    var pinchBase = 0;
    var pinchStartZoom = 12;

    function pointerList() {
      return Object.keys(pointers).map(function (id) { return pointers[id]; });
    }

    function distance(a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y);
    }

    // Windows 等桌面浏览器中，图片默认拖拽会中断地图平移；显式阻止原生拖拽
    el.mapCanvas.addEventListener("dragstart", function (event) {
      event.preventDefault();
    });

    el.mapCanvas.addEventListener("pointerdown", function (event) {
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      try {
        el.mapCanvas.setPointerCapture(event.pointerId);
      } catch (err) { /* 合成事件或已释放的指针忽略捕获失败 */ }
      if (Object.keys(pointers).length === 2) {
        dragging = false;
        dragMoved = false;
        var list = pointerList();
        pinchBase = distance(list[0], list[1]);
        pinchStartZoom = zoomTarget;
        return;
      }
      cancelZoomAnim();
      dragging = true;
      dragMoved = false;
      startX = event.clientX;
      startY = event.clientY;
      ensureCenter();
      startCenter = desktopToDisplay(mapCenter.lat, mapCenter.lon);
    });

    el.mapCanvas.addEventListener("pointermove", function (event) {
      if (pointers[event.pointerId]) {
        pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      }
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        // 双指捏合：连续无极缩放，两指距离每翻倍对应 +1 级
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var dist = distance(a, b);
        if (!pinchBase) return;
        var midX = (a.x + b.x) / 2;
        var midY = (a.y + b.y) / 2;
        if (!dragMoved) {
          dragMoved = true;
          beginTileStatsInteraction(true);
        } else {
          beginTileStatsInteraction(false);
        }
        zoomTo(pinchStartZoom + Math.log2(dist / pinchBase), midX, midY, false);
        return;
      }
      if (!dragging || !startCenter) return;
      if (!dragMoved) {
        dragMoved = true;
        beginTileStatsInteraction(true);
      } else {
        beginTileStatsInteraction(false);
      }
      var p = project(startCenter.lat, startCenter.lon, mapZoom);
      var next = unproject(p.x - (event.clientX - startX), p.y - (event.clientY - startY), mapZoom);
      var wgs = desktopFromDisplay(Math.max(-85, Math.min(85, next.lat)), next.lon);
      mapCenter = { lat: Math.max(-85, Math.min(85, wgs.lat)), lon: wgs.lon };
      renderMap();
    });

    ["pointerup", "pointercancel"].forEach(function (name) {
      el.mapCanvas.addEventListener(name, function (event) {
        delete pointers[event.pointerId];
        if (Object.keys(pointers).length < 2) pinchBase = 0;
        if (!Object.keys(pointers).length) {
          dragging = false;
          dragMoved = false;
          if (tileStats.active) scheduleTileStatsHide();
        }
      });
    });

    // 滚轮 / 触控板缩放：连续比例缩放，带平滑动画，锚定光标位置
    el.mapCanvas.addEventListener("wheel", function (event) {
      event.preventDefault();
      if (!event.deltaY) return;
      var delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= 100;
      var step;
      if (event.ctrlKey) step = -delta * 0.02; // 触控板捏合
      else if (Math.abs(delta) >= 40) step = delta < 0 ? 1 : -1; // 鼠标滚轮刻度：一格一级（带平滑动画）
      else step = -delta * 0.008; // 触控板轻扫：连续无极
      beginTileStatsInteraction(false);
      zoomTo(Math.round((zoomTarget + step) * 100) / 100, event.clientX, event.clientY, false);
    }, { passive: false });

    // 双击平滑放大
    el.mapCanvas.addEventListener("dblclick", function (event) {
      event.preventDefault();
      beginTileStatsInteraction(true);
      zoomTo(Math.round(zoomTarget) + 1, event.clientX, event.clientY, false);
    });

    el.zoomIn.addEventListener("click", function () {
      var rect = el.mapCanvas.getBoundingClientRect();
      beginTileStatsInteraction(true);
      zoomTo(Math.round(zoomTarget) + 1, rect.left + el.mapCanvas.clientWidth / 2,
        rect.top + el.mapCanvas.clientHeight / 2, false);
    });

    el.zoomOut.addEventListener("click", function () {
      var rect = el.mapCanvas.getBoundingClientRect();
      beginTileStatsInteraction(true);
      zoomTo(Math.round(zoomTarget) - 1, rect.left + el.mapCanvas.clientWidth / 2,
        rect.top + el.mapCanvas.clientHeight / 2, false);
    });

    if (el.mapRecenter) {
      el.mapRecenter.addEventListener("click", recenterMap);
    }
  }

  // ---------------- 渲染：台站 ----------------

  function openSmartBeaconSettings() {
    if (!config) {
      toast(t("desktop.settings.loading"));
      return;
    }
    setView("settings");
    openSettings("beacon");
  }

  /** 立即发送一次标准 APRS 信标：与移动端共用网关检查、确认与结果提示 */
  function sendDesktopBeacon() {
    gatewaySendAllowed().then(function (allowed) {
      if (!allowed) return;
      openConfirm(t("beacon.confirm.title"), t("beacon.confirm.message"), function () {
        return RC.bridge.call("location.sendBeacon").then(function (res) {
          toast(t(res && res.sent ? "beacon.sent" : "beacon.failed"));
        }).catch(function (err) {
          toast(t(err && err.code === "PERMISSION_DENIED" ? "beacon.no_fix" : "beacon.failed"));
        });
      }, t("beacon.send"));
    });
  }

  /** 地图页顶部智能信标分组：开关 + 设置入口 + 立即发送一次（对齐移动端地图页） */
  function buildMapBeaconCard() {
    var card = node("div", "desk-settings-group desk-map-beacon");
    var row = node("div", "desk-setting-row");
    var labelWrap = node("div", "desk-setting-label-wrap");
    labelWrap.appendChild(node("span", "desk-setting-label", t("map.smart_beaconing")));
    labelWrap.appendChild(node("span", "desk-setting-desc", t("map.smart_beaconing.hint")));
    row.appendChild(labelWrap);

    var switchBtn = node("button", "desk-switch");
    switchBtn.type = "button";
    switchBtn.setAttribute("role", "switch");
    switchBtn.setAttribute("aria-label", t("map.smart_beaconing"));
    switchBtn.setAttribute("aria-checked", String(!!(config && config.smartBeaconing)));
    switchBtn.addEventListener("click", function () {
      if (state !== "connected") return;
      var next = switchBtn.getAttribute("aria-checked") !== "true";
      switchBtn.setAttribute("aria-checked", String(next));
      RC.bridge.call("location.setSmartBeaconing", { enabled: next }).then(function (res) {
        if (config) {
          config.smartBeaconing = res && typeof res.smartBeaconing === "boolean"
            ? res.smartBeaconing : next;
        }
        renderStations();
      }).catch(function (err) {
        switchBtn.setAttribute("aria-checked", String(!next));
        toast(formErrorText(err));
      });
    });
    row.appendChild(switchBtn);

    var settingsBtn = node("button", "desk-msg-action desk-map-beacon-settings", "›");
    settingsBtn.type = "button";
    settingsBtn.setAttribute("aria-label", t("settings.section.smart_beacon"));
    settingsBtn.title = t("settings.section.smart_beacon");
    settingsBtn.addEventListener("click", openSmartBeaconSettings);
    row.appendChild(settingsBtn);
    card.appendChild(row);

    var sendRow = node("button", "desk-setting-row desk-nav-row desk-map-beacon-send");
    sendRow.type = "button";
    sendRow.appendChild(node("span", "desk-setting-label", t("settings.beacon.send_now")));
    sendRow.appendChild(node("span", "desk-row-arrow", "›"));
    sendRow.addEventListener("click", sendDesktopBeacon);
    card.appendChild(sendRow);
    return card;
  }

  function renderStations() {
    clear(el.stationList);
    el.stationList.appendChild(buildMapBeaconCard());
    var list = visibleMapStations();
    if (!list.length) {
      el.stationList.appendChild(node("div", "desk-empty", t("desktop.stations.empty")));
      return;
    }
    list.forEach(function (station) {
      var row = node("div", "desk-row desk-station-item");
      row.appendChild(node("div", "desk-avatar", station.source === "aprsIs" ? "◉" : "▲"));

      var main = node("div", "desk-row-main");
      var titleLine = node("div", "desk-station-title-line");
      titleLine.appendChild(node("span", "desk-row-title", station.callsign));
      var meta = node("span", "desk-station-meta");
      meta.appendChild(node("span", "desk-tag", station.source === "aprsIs" ? "APRS-IS" : "RF"));
      meta.appendChild(node("span", "desk-station-time", relative(station.lastHeard)));
      titleLine.appendChild(meta);
      main.appendChild(titleLine);
      main.appendChild(node("div", "desk-row-sub", station.statusText || "—"));
      row.appendChild(main);

      var trackOn = !!trackItems[station.callsign];
      var trackActions = node("div", "desk-track-actions");
      var trackBtn = node("button", "desk-track-toggle");
      trackBtn.type = "button";
      trackBtn.setAttribute("aria-pressed", String(trackOn));
      trackBtn.setAttribute("aria-label", t("desktop.map.track") + (trackOn ? " · " + trackRange : ""));
      trackBtn.appendChild(node("span", "desk-track-toggle-label", t("desktop.map.track")));
      if (trackOn) {
        trackBtn.appendChild(node("span", "desk-track-range-badge", trackRange));
      }
      trackBtn.addEventListener("click", function (event) {
        event.stopPropagation();
        toggleTrack(station.callsign);
      });
      trackActions.appendChild(trackBtn);
      var trackSettingsBtn = node("button", "desk-track-settings", t("desktop.nav.settings"));
      trackSettingsBtn.type = "button";
      trackSettingsBtn.setAttribute("aria-label", t("desktop.map.trackSettings"));
      trackSettingsBtn.title = t("desktop.map.trackSettings");
      trackSettingsBtn.addEventListener("click", function (event) {
        event.stopPropagation();
        openTrackSettings(station);
      });
      trackActions.appendChild(trackSettingsBtn);
      row.appendChild(trackActions);

      el.stationList.appendChild(row);
    });
  }

  // ---------------- 渲染：通讯录 ----------------

  function renderContactTools() {
    clear(el.contactTools);
    var add = node("button", "", t("desktop.contacts.new"));
    add.type = "button";
    add.addEventListener("click", function () {
      openForm(t("desktop.contacts.new"), [
        { key: "callsign", label: t("desktop.contacts.callsign"), placeholder: "BI1STF-7", maxLength: 10 },
        { key: "nickname", label: t("desktop.contacts.nickname"), maxLength: 24 },
        { key: "avatar", label: t("desktop.contacts.avatar"), maxLength: 4 }
      ], function (values) {
        return RC.bridge.call("contact.save", {
          callsign: values.callsign.trim().toUpperCase(),
          nickname: values.nickname.trim(),
          avatarEmoji: values.avatar.trim()
        }).then(function () {
          loadContacts();
          toast(t("desktop.contacts.saved"));
        });
      });
    });
    el.contactTools.appendChild(add);
  }

  function renderContacts() {
    renderContactTools();
    clear(el.contactList);
    el.contactList.hidden = false;
    el.contactDetail.hidden = true;

    if (config) {
      var meRow = node("button", "desk-row desk-me-row");
      meRow.type = "button";
      meRow.appendChild(node("div", "desk-avatar", config.myAvatarEmoji || "👤"));
      var meMain = node("div", "desk-row-main");
      meMain.appendChild(node("div", "desk-row-title", config.myNickname || config.myCallsign || "—"));
      meMain.appendChild(node("div", "desk-row-sub", t("desktop.contacts.meHint")));
      meRow.appendChild(meMain);
      meRow.appendChild(node("div", "desk-row-side", t("desktop.contacts.me")));
      meRow.addEventListener("click", editMyProfile);
      meRow.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        event.stopPropagation();
        openContextMenu([
          { label: t("desktop.contacts.edit"), onClick: editMyProfile }
        ], { x: event.clientX, y: event.clientY });
      });
      el.contactList.appendChild(meRow);
    }

    if (!contacts.length) {
      el.contactList.appendChild(node("div", "desk-empty", t("desktop.contacts.empty")));
      return;
    }
    contacts.forEach(function (contact) {
      var row = node("div", "desk-row");
      row.style.cursor = "pointer";
      row.appendChild(node("div", "desk-avatar", contact.avatarEmoji || "👤"));

      var main = node("div", "desk-row-main");
      var title = contact.nickname ? contact.nickname + "（" + contact.callsign + "）" : contact.callsign;
      main.appendChild(node("div", "desk-row-title", title));
      main.appendChild(node("div", "desk-row-sub", contact.callsign));
      row.appendChild(main);

      row.appendChild(node("div", "desk-row-side", relative(contact.lastHeard)));
      row.addEventListener("click", function () {
        openPrivateChat(contact.callsign);
      });
      row.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        event.stopPropagation();
        openContextMenu([
          { label: t("desktop.contacts.details"), onClick: function () { openContact(contact.callsign); } },
          { label: t("desktop.contacts.edit"), onClick: function () { editContactProfile(contact); } },
          { label: t("desktop.contacts.share"), onClick: function () { shareContact(contact); } },
          {
            label: t("desktop.contacts.delete"),
            danger: true,
            onClick: function () { deleteContact(contact); }
          }
        ], { x: event.clientX, y: event.clientY });
      });
      el.contactList.appendChild(row);
    });
  }

  function editContactProfile(contact, afterSave) {
    openForm(t("desktop.contacts.edit"), [
      { key: "nickname", label: t("desktop.contacts.nickname"), value: contact.nickname || "", maxLength: 24 },
      { key: "avatar", label: t("desktop.contacts.avatar"), value: contact.avatarEmoji || "", maxLength: 4 }
    ], function (values) {
      return RC.bridge.call("contact.save", {
        callsign: contact.callsign,
        nickname: values.nickname.trim(),
        avatarEmoji: values.avatar.trim()
      }).then(function () {
        loadContacts();
        if (afterSave) afterSave();
        toast(t("desktop.contacts.saved"));
      });
    });
  }

  function shareContact(contact) {
    gatewaySendAllowed().then(function (allowed) {
      if (!allowed) return;
      RC.bridge.call("chat.sendCard", { kind: "contact", addressee: "ALL", callsign: contact.callsign })
        .then(function () {
          toast(t("desktop.contacts.shared"));
        })
        .catch(function (err) { toast(formErrorText(err)); });
    });
  }

  function deleteContact(contact) {
    openConfirm(t("desktop.contacts.delete"), t("desktop.contacts.deleteConfirm", { name: contact.callsign }), function () {
      return RC.bridge.call("contact.delete", { callsign: contact.callsign }).then(function () {
        if (RC.session && RC.session.remember) RC.session.remember(contact.callsign, "");
        loadContacts();
        toast(t("desktop.contacts.deleted"));
      });
    }, t("desktop.contacts.delete"));
  }

  function editMyProfile() {
    if (!config) return;
    openForm(t("desktop.contacts.me"), [
      { key: "nickname", label: t("desktop.settings.nickname"), value: config.myNickname || "", maxLength: 24 },
      { key: "avatar", label: t("desktop.settings.avatar"), value: config.myAvatarEmoji || "", maxLength: 4 }
    ], function (values) {
      return RC.bridge.call("config.set", {
        values: {
          myNickname: values.nickname.trim(),
          myAvatarEmoji: values.avatar.trim()
        }
      }).then(function () {
        config.myNickname = values.nickname.trim();
        config.myAvatarEmoji = values.avatar.trim();
        loadContacts();
        updateBrandCall();
        toast(t("desktop.contacts.saved"));
      });
    });
  }

  function openContact(callsign) {
    Promise.all([
      RC.bridge.call("contact.get", { callsign: callsign }),
      RC.bridge.call("contact.devices", { callsign: callsign })
    ]).then(function (result) {
      renderContactDetail(result[0].contact, result[1].devices || []);
    }).catch(function () {});
  }

  function renderContactDetail(contact, devices) {
    el.contactList.hidden = true;
    el.contactDetail.hidden = false;
    clear(el.contactDetail);

    var back = node("button", "desk-back", t("desktop.contacts.back"));
    back.type = "button";
    back.addEventListener("click", function () {
      el.contactDetail.hidden = true;
      el.contactList.hidden = false;
    });
    el.contactDetail.appendChild(back);

    var head = node("div", "desk-detail-head");
    head.appendChild(node("div", "desk-avatar", contact.avatarEmoji || "👤"));
    var headText = node("div");
    headText.appendChild(node("div", "desk-detail-name", contact.nickname || contact.callsign));
    headText.appendChild(node("div", "desk-detail-call", contact.callsign));
    head.appendChild(headText);
    el.contactDetail.appendChild(head);

    var actions = node("div", "desk-toolbar");
    var edit = node("button", "", t("desktop.contacts.edit"));
    edit.type = "button";
    edit.addEventListener("click", function () {
      editContactProfile(contact, function () { openContact(contact.callsign); });
    });
    actions.appendChild(edit);

    var share = node("button", "", t("desktop.contacts.share"));
    share.type = "button";
    share.addEventListener("click", function () { shareContact(contact); });
    actions.appendChild(share);

    var remove = node("button", "desk-danger", t("desktop.contacts.delete"));
    remove.type = "button";
    remove.addEventListener("click", function () { deleteContact(contact); });
    actions.appendChild(remove);
    el.contactDetail.appendChild(actions);

    el.contactDetail.appendChild(buildSettingsGroup(t("desktop.contacts.group.info"), [
      [t("desktop.contacts.lastHeard"), relative(contact.lastHeard)],
      [t("desktop.contacts.devices"), String(devices.length)]
    ]));

    if (devices.length) {
      var group = buildSettingsGroup(t("desktop.contacts.group.devices"), []);
      devices.forEach(function (device) {
        var row = node("button", "desk-setting-row desk-nav-row");
        row.type = "button";
        row.appendChild(node("span", "desk-setting-label", device.callsign));
        row.appendChild(node("span", "desk-setting-value", device.note || relative(device.lastAt)));
        row.addEventListener("click", function () {
          openForm(device.callsign + " · " + t("desktop.contacts.note"), [
            { key: "note", label: t("desktop.contacts.note"), value: device.note || "", maxLength: 16 }
          ], function (values) {
            return RC.bridge.call("contact.saveDeviceNote", {
              callsign: device.callsign,
              note: values.note.trim()
            }).then(function () {
              openContact(contact.callsign);
              toast(t("desktop.contacts.saved"));
            });
          });
        });
        group.appendChild(row);
      });
      el.contactDetail.appendChild(group);
    }
  }

  // ---------------- 渲染：CW ----------------

  function renderCw() {
    clear(el.cwList);
    if (!cwMessages.length) {
      el.cwList.appendChild(node("div", "desk-empty", t("desktop.cw.empty")));
      return;
    }
    cwMessages.forEach(function (message) {
      var item = node("div", "desk-cw-item");
      item.dataset.dir = message.direction === "tx" ? "tx" : "rx";
      item.appendChild(node("div", "", message.content || ""));

      var meta = node("div", "desk-cw-meta");
      meta.appendChild(node("span", "", message.direction === "tx" ? t("desktop.cw.tx") : t("desktop.cw.rx")));
      meta.appendChild(node("span", "", formatTime(message.timestamp)));
      if (message.lowConfidence && message.lowConfidence.length) {
        meta.appendChild(node("span", "desk-cw-warn", t("desktop.cw.lowConfidence")));
      }
      item.appendChild(meta);
      el.cwList.appendChild(item);
    });
  }

  // ---------------- 渲染：卫星 ----------------

  function directoryWarningText(warning) {
    if (warning === "rateLimited") return t("satellite.directory.rate_limited");
    if (warning === "retryLater") return t("satellite.directory.retry_later");
    if (warning === "invalidData") return t("satellite.directory.invalid");
    if (warning === "cacheWriteFailed") return t("satellite.directory.cache_failed");
    return t("satellite.directory.refresh_failed");
  }

  function hasAmateurBand(sat) {
    var values = [sat && sat.uplink, sat && sat.downlink]
      .map(Number)
      .filter(function (value) { return isFinite(value) && value > 0; });
    return values.some(function (value) {
      return (value >= 144 && value <= 148) || (value >= 430 && value <= 440);
    });
  }

  function hasAprs(sat) {
    return String(sat && sat.mode || "").toUpperCase() === "APRS";
  }

  function visibleSatellites() {
    if (satelliteFilter === "all") return satellites;
    if (satelliteFilter === "aprs") return satellites.filter(hasAprs);
    return satellites.filter(hasAmateurBand);
  }

  function applySatelliteFilter(next) {
    satelliteFilter = next === "all" || next === "aprs" || next === "amateur" ? next : "amateur";
    if (config) {
      config.satelliteFilter = satelliteFilter;
      config.satelliteAmateurOnly = satelliteFilter === "amateur";
    }
    if (selectedSatellite && visibleSatellites().indexOf(selectedSatellite) < 0) {
      selectedSatellite = null;
    }
    RC.bridge.call("config.set", {
      values: {
        satelliteFilter: satelliteFilter,
        satelliteAmateurOnly: satelliteFilter === "amateur"
      }
    }).catch(function (err) {
      toast(err && (err.message || err.code) || formErrorText(err));
    });
    renderSatellites();
    el.pageMeta.textContent = metaFor(view);
  }

  function renderSatelliteRefreshEntry() {
    if (!el.satelliteRefreshEntry) return;
    el.satelliteRefreshEntry.textContent = satelliteRefreshing
      ? t("satellite.data.refreshing")
      : t("satellite.data.refresh");
    el.satelliteRefreshEntry.disabled = satelliteRefreshing;
  }

  function refreshSatellites() {
    if (satelliteRefreshing) return;
    satelliteRefreshing = true;
    renderSatelliteRefreshEntry();
    RC.bridge.call("satellite.refresh").then(function (res) {
      satelliteRefreshing = false;
      renderSatelliteRefreshEntry();
      var directory = res && res.directory;
      if (directory && directory.warning) toast(directoryWarningText(directory.warning));
      else if (res && res.warning === "rateLimited") toast(t("satellite.data.rate_limited"));
      else if (res && res.warning === "retryLater") toast(t("satellite.data.retry_later"));
      else if (res && res.warning) toast(t("satellite.data.refresh_failed"));
      return loadSatellites();
    }).catch(function (err) {
      satelliteRefreshing = false;
      renderSatelliteRefreshEntry();
      toast(err && (err.message || err.code) || t("satellite.data.refresh_failed"));
    });
  }

  function renderSatelliteTools() {
    if (!el.satelliteTools) return;
    clear(el.satelliteTools);
    [
      { value: "all", key: "satellite.filter.all" },
      { value: "amateur", key: "satellite.filter.amateur" },
      { value: "aprs", key: "satellite.filter.aprs" }
    ].forEach(function (item) {
      var button = node("button", "", t(item.key));
      button.type = "button";
      button.setAttribute("aria-pressed", String(satelliteFilter === item.value));
      button.title = t("satellite.filter." + item.value + "_hint");
      button.addEventListener("click", function () { applySatelliteFilter(item.value); });
      el.satelliteTools.appendChild(button);
    });
  }

  function renderSatelliteDetailPanel() {
    if (!el.satelliteDetail) return;
    clear(el.satelliteDetail);
    if (trackData) {
      el.satelliteDetail.appendChild(buildTrackCard(trackData));
    }
    if (selectedSatellite) {
      el.satelliteDetail.appendChild(buildSatelliteDetail(selectedSatellite));
    }
    el.satelliteDetail.hidden = !trackData && !selectedSatellite;
  }

  function renderSatellites() {
    renderSatelliteTools();
    renderSatelliteRefreshEntry();
    renderSatelliteDetailPanel();
    clear(el.satelliteList);

    var visible = visibleSatellites();
    if (!visible.length) {
      el.satelliteList.appendChild(node("div", "desk-empty",
        t(satelliteFilter === "all" ? "desktop.satellite.empty" : "satellite.filter.empty")));
      return;
    }

    visible.forEach(function (sat) {
      var row = node("div", "desk-row");
      row.style.cursor = "pointer";
      row.appendChild(node("div", "desk-avatar", sat.inPass ? "◍" : "◌"));

      var main = node("div", "desk-row-main");
      main.appendChild(node("div", "desk-row-title", sat.displayName || sat.name));

      var freq = (sat.uplink || "—") + " / " + (sat.downlink || "—");
      main.appendChild(node("div", "desk-row-sub", freq + (sat.mode ? " · " + sat.mode : "")));

      var tags = node("div", "desk-row-sub");
      if (sat.inPass) {
        var live = node("span", "desk-tag", t("desktop.satellite.inPass"));
        live.dataset.tone = "live";
        tags.appendChild(live);
        tags.appendChild(document.createTextNode("  " + t("desktop.satellite.elevation") + " " + Math.round(sat.elevation || 0) + "°"));
      } else if (sat.aos) {
        tags.appendChild(node("span", "desk-tag", t("desktop.satellite.nextPass")));
        tags.appendChild(document.createTextNode("  " + formatTime(sat.aos) + " · " + t("satellite.max_elev") + " " + Math.round(sat.maxElev || 0) + "°"));
      } else {
        tags.appendChild(node("span", "desk-tag", t("desktop.satellite.noGp")));
      }
      main.appendChild(tags);
      row.appendChild(main);

      if (trackedNorad === sat.noradId) {
        var badge = node("span", "desk-tag", t("desktop.satellite.tracking"));
        badge.dataset.tone = "ok";
        row.appendChild(badge);
      }

      row.addEventListener("click", function () {
        selectedSatellite = sat;
        renderSatellites();
      });
      el.satelliteList.appendChild(row);
    });
  }

  function buildSatelliteDetail(sat) {
    var group = node("div", "desk-settings-group desk-satellite-detail");
    var head = node("div", "desk-settings-title", t("desktop.satellite.details") + " · " + (sat.displayName || sat.name));
    group.appendChild(head);
    var detailRows = [
      ["Uplink / Downlink", (sat.uplink || "—") + " / " + (sat.downlink || "—")],
      ["Mode", sat.mode || "—"],
      [t("desktop.satellite.azimuth"), sat.azimuth == null ? "—" : Math.round(sat.azimuth) + "°"],
      [t("desktop.satellite.elevation"), sat.elevation == null ? "—" : Math.round(sat.elevation) + "°"],
      [t("desktop.satellite.range"), sat.rangeKm == null ? "—" : Math.round(sat.rangeKm) + " km"]
    ];
    if (sat.mode === "APRS") {
      detailRows.push(
        [t("satellite.aprs.modulation"), sat.modulation || t("satellite.frequency.unset")],
        [t("satellite.aprs.baud"), sat.baud == null ? t("satellite.frequency.unset") : sat.baud + " bps"],
        [t("satellite.aprs.digi_path"), sat.digiPath || t("satellite.frequency.unset")]
      );
    }
    group.appendChild(buildSettingsGroup("", detailRows));
    var bar = node("div", "desk-toolbar");
    var track = node("button", "", t("desktop.satellite.startTracking"));
    track.type = "button";
    track.addEventListener("click", function () { startTrack(sat); });
    bar.appendChild(track);
    var close = node("button", "", t("desktop.satellite.closeDetails"));
    close.type = "button";
    close.addEventListener("click", function () {
      selectedSatellite = null;
      renderSatellites();
    });
    bar.appendChild(close);
    group.appendChild(bar);
    return group;
  }

  function startTrack(sat) {
    RC.bridge.call("satellite.track.start", { noradId: sat.noradId }).then(function (info) {
      trackedNorad = sat.noradId;
      trackData = {
        name: sat.displayName || sat.name,
        noradId: sat.noradId,
        info: info,
        azimuth: sat.azimuth || 0,
        elevation: sat.elevation || 0,
        rangeKm: sat.rangeKm || 0,
        dopplerHz: sat.doppler || 0,
        los: info.los
      };
      renderSatellites();
    }).catch(function (err) {
      toast(err && err.code === "NATIVE_ERROR" ? t("desktop.satellite.needLocation") : formErrorText(err));
    });
  }

  function stopTrack() {
    RC.bridge.call("satellite.track.stop").catch(function () {}).then(function () {
      trackedNorad = null;
      trackData = null;
      renderSatellites();
    });
  }

  function buildTrackCard(data) {
    var group = node("div", "desk-settings-group desk-track-card");
    var head = node("div", "desk-settings-title");
    head.appendChild(node("span", "", t("desktop.satellite.tracking") + " · " + data.name));
    group.appendChild(head);

    var body = node("div", "desk-track-body");

    // 极坐标小图：上为北，半径表示仰角
    var plot = node("div", "desk-sky-plot");
    var dot = node("i", "desk-sky-dot");
    var az = (data.azimuth || 0) * Math.PI / 180;
    var radius = ((90 - Math.max(0, Math.min(90, data.elevation || 0))) / 90) * 46;
    dot.style.left = (50 + radius * Math.sin(az)) + "%";
    dot.style.top = (50 - radius * Math.cos(az)) + "%";
    plot.appendChild(dot);
    ["N", "E", "S", "W"].forEach(function (dir, index) {
      var label = node("span", "desk-sky-label", dir);
      label.dataset.dir = dir;
      plot.appendChild(label);
    });
    body.appendChild(plot);

    var metrics = node("div", "desk-track-metrics");
    [
      [t("desktop.satellite.azimuth"), Math.round(data.azimuth || 0) + "°"],
      [t("desktop.satellite.elevation"), Math.round(data.elevation || 0) + "°"],
      [t("desktop.satellite.range"), Math.round(data.rangeKm || 0) + " km"],
      [t("desktop.satellite.doppler"), Math.round(data.dopplerHz || 0) + " Hz"],
      [t("desktop.satellite.los"), data.los ? formatTime(data.los) : "—"]
    ].forEach(function (pair) {
      var cell = node("div", "desk-device-cell");
      cell.appendChild(node("div", "desk-device-key", pair[0]));
      cell.appendChild(node("div", "desk-device-val", String(pair[1])));
      metrics.appendChild(cell);
    });
    body.appendChild(metrics);
    group.appendChild(body);

    var bar = node("div", "desk-toolbar");
    var stop = node("button", "desk-danger", t("desktop.satellite.stop"));
    stop.type = "button";
    stop.addEventListener("click", function (event) {
      event.stopPropagation();
      stopTrack();
    });
    bar.appendChild(stop);
    group.appendChild(bar);
    return group;
  }

  // ---------------- 渲染：设置（多级） ----------------

  function renderSettingsRoot() {
    clear(el.settingsList);
    if (!config) {
      el.settingsList.appendChild(node("div", "desk-empty", t("desktop.settings.loading")));
      return;
    }

    var features = node("div", "desk-settings-group");
    features.appendChild(node("div", "desk-settings-title", t("desktop.settings.section.features")));
    [
      ["station", t("desktop.settings.group.station"), (config.myCallsign || "—") + (config.ssid ? "-" + config.ssid : "")],
      ["map", t("desktop.settings.group.map"), desktopProviderLabel(desktopResolveMapMode())],
      ["device", t("desktop.settings.group.device"), desktopDeviceSummary()],
      ["permissions", t("desktop.settings.group.permissions"), permissionSummary()]
    ].forEach(function (item) {
      features.appendChild(navRow(item[0], item[1], item[2]));
    });
    el.settingsList.appendChild(features);

    // 界面语言：与手机端一致，直接放在设置首页
    var languageGroup = node("div", "desk-settings-group");
    var languageRow = node("div", "desk-setting-row");
    languageRow.appendChild(node("span", "desk-setting-label", t("desktop.settings.language")));
    var field = node("div", "desk-field");
    var select = document.createElement("select");
    RC.i18n.languages.forEach(function (item) {
      var option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.label;
      if (item.id === RC.i18n.getLanguage()) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener("change", function () {
      RC.i18n.setLanguage(select.value, { notifyBridge: false });
    });
    field.appendChild(select);
    languageRow.appendChild(field);
    languageGroup.appendChild(languageRow);
    languageGroup.appendChild(navRow("signals", t("signalLog.title"), t("settings.item.signalLog.sub")));
    el.settingsList.appendChild(languageGroup);

    if (config.experimentalEnabled) {
      var lab = node("div", "desk-settings-group");
      lab.appendChild(node("div", "desk-settings-title", t("desktop.settings.section.experimental")));
      lab.appendChild(navRow("qr", t("desktop.settings.qr"), ""));
      lab.appendChild(navRow("passcode", t("desktop.settings.passcode"), ""));
      el.settingsList.appendChild(lab);
    }

    var about = node("div", "desk-settings-group");
    about.appendChild(node("div", "desk-settings-title", t("desktop.settings.section.about")));
    var versionRow = navRow("version", t("desktop.settings.version"),
      appVersion ? appVersion.appVersion + " (" + appVersion.build + ")" : "—");
    bindVersionTap(versionRow);
    about.appendChild(versionRow);
    var contactRow = node("div", "desk-setting-row");
    contactRow.appendChild(node("span", "desk-setting-label", t("legal.contact.title")));
    contactRow.appendChild(node("span", "desk-setting-value", t("legal.contact.info")));
    about.appendChild(contactRow);
    about.appendChild(navRow("legal", t("desktop.settings.legal"),
      legalState && legalState.accepted ? t("desktop.settings.accepted") : t("desktop.settings.notAccepted")));
    about.appendChild(navRow("storage", t("desktop.settings.group.storage"),
      storage ? formatBytes(storage.totalBytes) : "—"));
    el.settingsList.appendChild(about);

  }

  function navRow(path, label, value) {
    var row = node("button", "desk-setting-row desk-nav-row");
    row.type = "button";
    row.appendChild(node("span", "desk-setting-label", label));
    if (value) row.appendChild(node("span", "desk-setting-value", value));
    row.appendChild(node("span", "desk-row-arrow", "›"));
    row.addEventListener("click", function () {
      if (row._stopClick) return;
      openSettings(path);
    });
    return row;
  }

  /** 与手机端一致：连点「版本」10 次切换实验功能，不再放显式开关 */
  function bindVersionTap(row) {
    var taps = 0;
    var timer = null;
    row.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      taps += 1;
      clearTimeout(timer);
      timer = setTimeout(function () { taps = 0; }, 1500);
      if (taps < 10) return;
      taps = 0;
      clearTimeout(timer);
      var next = !config.experimentalEnabled;
      writeConfig({ experimentalEnabled: next }, function (ok, message) {
        if (!ok) {
          toast(message);
          return;
        }
        config.experimentalEnabled = next;
        renderSettingsRoot();
        toast(t(next ? "desktop.settings.experimentalOn" : "desktop.settings.experimentalOff"));
      });
    }, true);
    row._stopClick = true;
  }

  function permissionSummary() {
    if (!permissions.length) return t("desktop.settings.permissions.unknown");
    var missing = permissions.filter(function (item) {
      return item.status !== "granted" && item.status !== "unavailable";
    }).length;
    return missing
      ? t("desktop.settings.permissions.missing", { n: missing })
      : t("desktop.settings.permissions.ok");
  }

  function openSettings(path) {
    settingsPath = path;
    if (path === "device") loadDevices();
    el.settingsList.hidden = true;
    el.settingsSubBody.hidden = false;
    el.pageBack.hidden = false;
    var titles = {
      station: "desktop.settings.group.station",
      map: "desktop.settings.group.map",
      device: "desktop.settings.group.device",
      permissions: "desktop.settings.group.permissions",
      storage: "desktop.settings.group.storage",
      legal: "desktop.settings.legal",
      version: "desktop.settings.version",
      signals: "signalLog.title",
      passcode: "desktop.settings.passcode",
      qr: "desktop.settings.qr",
      beacon: "desktop.settings.smartBeacon",
      "map-offline": "settings.map.offline.manage"
    };
    el.pageTitle.textContent = path === "map-offline"
      ? offlineProviderTitle(desktopOfflineProvider)
      : t(titles[path] || "desktop.nav.settings");
    el.pageMeta.textContent = "";
    renderSettingsSub(path);
    if (path === "signals") loadSignals();
  }

  function closeSettings() {
    settingsPath = "root";
    el.settingsList.hidden = false;
    el.settingsSubBody.hidden = true;
    el.pageBack.hidden = true;
    el.pageTitle.textContent = t("desktop.nav.settings");
    el.pageMeta.textContent = "";
  }

  function renderSettingsSub(path) {
    if (path === "device") return renderDeviceDetail();
    if (path === "storage") return renderStorage();
    if (path === "signals") return renderSignals();
    if (path === "map") return renderMapSettings();
    if (path === "map-offline") return renderMapOfflineSettings();
    if (path === "permissions") return renderPermissions();
    if (path === "passcode") return renderPasscode();
    if (path === "qr") return renderQr();
    if (path === "beacon") return renderBeacon();
    if (path === "legal") return renderLegal();
    if (path === "version") return renderVersion();
    return renderStationSettings();
  }

  function makeObject(key, value) {
    var values = {};
    values[key] = value;
    return values;
  }

  function writeConfig(values, done) {
    RC.bridge.call("config.set", { values: values })
      .then(function () { done(true); })
      .catch(function (err) { done(false, writeError(err)); });
  }

  function writeError(err) {
    return err && err.code === "EULA_REQUIRED"
      ? t("desktop.settings.writeBlocked")
      : t("desktop.settings.writeFailed");
  }

  function actionError(err) {
    return err && err.code === "EULA_REQUIRED"
      ? t("desktop.device.actionBlocked")
      : t("desktop.device.actionFailed");
  }

  function buildEditRow(label, control, onCommit, extra) {
    var row = node("div", "desk-setting-row");
    row.appendChild(node("span", "desk-setting-label", label));
    var field = node("div", "desk-field");
    field.appendChild(control);
    if (extra) field.appendChild(extra);
    row.appendChild(field);

    var hint = node("div", "desk-setting-hint");
    hint.hidden = true;
    row.appendChild(hint);

    control.addEventListener("change", function () {
      onCommit(control, function (ok, message) {
        hint.textContent = ok ? "" : message || "";
        hint.hidden = !!ok;
      });
    });
    return row;
  }

  var aprsDeviceDbUpdating = false;

  function aprsDeviceDbStatusText() {
    if (aprsDeviceDbUpdating) return t("settings.aprsDevices.updating");
    var registry = RC.aprsDevices ? RC.aprsDevices.status() : { count: 0, updatedAt: "" };
    var date = registry.updatedAt ? String(registry.updatedAt).slice(0, 10) : "—";
    return t("settings.aprsDevices.value", {
      count: registry.count || 0,
      date: date
    });
  }

  function updateAprsDeviceDb() {
    if (aprsDeviceDbUpdating || !RC.aprsDevices) return;
    aprsDeviceDbUpdating = true;
    renderStationSettings();
    RC.aprsDevices.refresh(RC.bridge).then(function (outcome) {
      aprsDeviceDbUpdating = false;
      if (settingsPath === "station") renderStationSettings();
      var state = outcome && outcome.state;
      toast(t("settings.aprsDevices.done", { count: (state && state.count) || 0 }));
    }).catch(function (err) {
      aprsDeviceDbUpdating = false;
      if (settingsPath === "station") renderStationSettings();
      toast((err && (err.message || err.code)) || t("settings.aprsDevices.failed"));
    });
  }

  function renderStationSettings() {
    clear(el.settingsSubBody);
    if (RC.aprsDevices && !RC.aprsDevices.isLoaded()) {
      RC.aprsDevices.loadOnce(RC.bridge).then(function () {
        if (settingsPath === "station") renderStationSettings();
      });
    }

    // 电台：呼号、SSID
    var stationGroup = buildSettingsGroup(t("desktop.settings.section.radio"), []);
    var callsignRow = node("button", "desk-setting-row desk-nav-row");
    callsignRow.type = "button";
    callsignRow.appendChild(node("span", "desk-setting-label", t("desktop.settings.callsign")));
    callsignRow.appendChild(node("span", "desk-setting-value", (config.myCallsign || "—") + (config.ssid ? "-" + config.ssid : "")));
    callsignRow.appendChild(node("span", "desk-row-arrow", "›"));
    callsignRow.addEventListener("click", editCallsignFlow);
    stationGroup.appendChild(callsignRow);
    var ssidNamed = { 0: true, 1: true, 2: true, 5: true, 7: true, 9: true, 14: true, 15: true };
    var ssidOptions = [];
    for (var i = 0; i < 16; i++) {
      var ssidKey = ssidNamed[i] ? "ssid." + i : "ssid.other";
      ssidOptions.push({ value: String(i), label: i + " · " + t(ssidKey) });
    }
    stationGroup.appendChild(buildSelectRow("SSID", ssidOptions, String(config.ssid || 0), function (value) {
      writeConfig({ ssid: parseInt(value, 10) }, function (ok, message) {
        if (ok) { config.ssid = parseInt(value, 10); toast(t("desktop.settings.saved")); }
        else toast(message);
      });
    }));
    el.settingsSubBody.appendChild(stationGroup);

    // APRS：符号、信标模式、中继路径、智能信标子页
    var aprsGroup = buildSettingsGroup(t("desktop.settings.section.aprs"), []);
    var symbolRow = navRowBy("desk-symbol-row-btn", t("desktop.settings.symbol"), "");
    var symbolField = node("div", "desk-symbol-row");
    var symbolPreview = document.createElement("canvas");
    symbolPreview.width = 48;
    symbolPreview.height = 48;
    symbolField.appendChild(symbolPreview);
    var symbolName = node("span", "desk-setting-value", symbolLabel(config.symbolTable || "/", config.symbolCode || ">"));
    symbolField.appendChild(symbolName);
    symbolRow.appendChild(symbolField);
    symbolRow.addEventListener("click", openSymbolPicker);
    aprsGroup.appendChild(symbolRow);
    drawSymbolPreview(symbolPreview, config.symbolTable || "/", config.symbolCode || ">");
    if (global.RC && global.RC.aprsSymbols && global.RC.aprsSymbols.onReady) {
      global.RC.aprsSymbols.onReady(function () {
        drawSymbolPreview(symbolPreview, config.symbolTable || "/", config.symbolCode || ">");
      });
    }

    aprsGroup.appendChild(buildSelectRow(t("desktop.settings.beacon"), [
      { value: "smart", label: t("desktop.settings.beaconMode.smart") },
      { value: "fixed", label: t("desktop.settings.beaconMode.fixed") },
      { value: "manual", label: t("desktop.settings.beaconMode.manual") }
    ], config.beaconMode || "smart", function (value) {
      writeConfig({ beaconMode: value }, function (ok, message) {
        if (ok) { config.beaconMode = value; toast(t("desktop.settings.saved")); }
        else toast(message);
      });
    }));

    var pathValue = String(config.digiPath || "").toUpperCase();
    var pathOptions = [
      { value: "", label: t("settings.digi.path.none") },
      { value: "WIDE1-1", label: t("settings.digi.path.w1") },
      { value: "WIDE1-1,WIDE2-1", label: t("settings.digi.path.w1w2") }
    ];
    var isPresetPath = pathOptions.some(function (item) { return item.value === pathValue; });
    if (!isPresetPath) {
      pathOptions.push({ value: "__custom", label: t("settings.digi.path.custom") + " · " + pathValue });
    }
    aprsGroup.appendChild(buildSelectRow(t("desktop.settings.digiPath"), pathOptions,
      isPresetPath ? pathValue : "__custom", function (value) {
        if (value === "__custom") return;
        writeConfig({ digiPath: value }, function (ok, message) {
          if (ok) { config.digiPath = value; toast(t("desktop.settings.saved")); }
          else toast(message);
        });
      }));
    aprsGroup.appendChild(navRow("beacon", t("desktop.settings.smartBeacon"), ""));
    var deviceDbRow = node("button", "desk-setting-row desk-device-db-row");
    deviceDbRow.type = "button";
    deviceDbRow.disabled = aprsDeviceDbUpdating;
    var deviceDbLabelWrap = node("div", "desk-setting-label-wrap");
    deviceDbLabelWrap.appendChild(node("span", "desk-setting-label", t("settings.aprsDevices.title")));
    deviceDbLabelWrap.appendChild(node("span", "desk-setting-desc", t("settings.aprsDevices.desc")));
    deviceDbRow.appendChild(deviceDbLabelWrap);
    deviceDbRow.appendChild(node("span", "desk-setting-value", aprsDeviceDbStatusText()));
    deviceDbRow.appendChild(node("span", "desk-row-arrow", "↻"));
    deviceDbRow.addEventListener("click", updateAprsDeviceDb);
    aprsGroup.appendChild(deviceDbRow);
    el.settingsSubBody.appendChild(aprsGroup);

    // 数字中继：与手机端一致，开关 + WIDE1/WIDE2 可转发路径
    var relayGroup = buildSettingsGroup(t("desktop.settings.group.relay"), []);
    var legacyHops = parseInt(config.digipeaterMaxHops, 10);
    if (!(legacyHops >= 1 && legacyHops <= 2)) legacyHops = 2;
    var wide1 = config.digipeaterWide1 !== false;
    var wide2 = config.digipeaterWide2 === true ||
      (config.digipeaterWide2 === undefined && legacyHops >= 2);
    if (!wide1 && !wide2) wide1 = true;
    function saveRelayPaths(nextWide1, nextWide2) {
      if (!nextWide1 && !nextWide2) {
        toast(t("settings.digipeater.path_required"));
        renderStationSettings();
        return;
      }
      writeConfig({
        digipeaterWide1: nextWide1,
        digipeaterWide2: nextWide2,
        digipeaterMaxHops: nextWide2 ? 2 : 1
      }, function (ok, message) {
        if (ok) {
          config.digipeaterWide1 = nextWide1;
          config.digipeaterWide2 = nextWide2;
          config.digipeaterMaxHops = nextWide2 ? 2 : 1;
          renderStationSettings();
        } else {
          toast(message);
          renderStationSettings();
        }
      });
    }
    relayGroup.appendChild(buildSwitchRow(t("desktop.settings.digipeater"), config.digipeaterEnabled, function (next, report) {
      if (next) {
        var callsign = String(config.myCallsign || "").trim().toUpperCase();
        if (!callsign || callsign === "N0CALL") {
          report(false, t("settings.digipeater.callsign_required"));
          return;
        }
      }
      writeConfig({ digipeaterEnabled: next }, function (ok, message) {
        if (ok) {
          config.digipeaterEnabled = next;
          renderStationSettings();
          report(true);
        } else {
          report(false, message);
        }
      });
    }));
    if (config.digipeaterEnabled) {
      relayGroup.appendChild(buildSwitchRow(t("settings.digipeater.wide1"), wide1, function (next, report) {
        if (!next && !wide2) { report(false, t("settings.digipeater.path_required")); return; }
        saveRelayPaths(next, wide2);
        report(true);
      }));
      relayGroup.appendChild(buildSwitchRow(t("settings.digipeater.wide2"), wide2, function (next, report) {
        if (!next && !wide1) { report(false, t("settings.digipeater.path_required")); return; }
        saveRelayPaths(wide1, next);
        report(true);
      }));
      var digiRate = parseInt(config.digipeaterMaxPerMinute, 10);
      if (!(digiRate >= 1 && digiRate <= 120)) digiRate = 30;
      var digiRegex = typeof config.digipeaterFilterRegex === "string"
        ? config.digipeaterFilterRegex : "";
      var limitsRow = node("button", "desk-setting-row desk-nav-row");
      limitsRow.type = "button";
      limitsRow.appendChild(node("span", "desk-setting-label", t("settings.digipeater.limits.title")));
      limitsRow.appendChild(node("span", "desk-setting-value desk-limits-summary",
        t("settings.digipeater.max_per_minute.value", { n: digiRate }) + " · " +
        (digiRegex || t("settings.digipeater.filter_regex.unset"))));
      limitsRow.appendChild(node("span", "desk-row-arrow", "›"));
      limitsRow.addEventListener("click", function () {
        openDigiLimitsForm({ maxPerMinute: digiRate, regex: digiRegex });
      });
      relayGroup.appendChild(limitsRow);
      relayGroup.appendChild(node("div", "desk-setting-note", t("settings.digipeater.footer")));
    }
    el.settingsSubBody.appendChild(relayGroup);

    // 在线 APRS（设置项与顺序对齐手机端 APRS 网关）
    var onlineEnabled = !!(aprsSettings ? aprsSettings.enabled : config.aprsIsEnabled);
    var onlineStatus = (aprsSettings && aprsSettings.status) || "disconnected";
    var onlineGroup = buildSettingsGroup(t("settings.section.aprsIs"), []);
    if (onlineEnabled) {
      var onlineHead = onlineGroup.firstChild;
      onlineHead.classList.add("is-status-row");
      onlineHead.appendChild(node("span",
        "desk-settings-status is-" + onlineStatus,
        t("settings.aprsIs.status." + onlineStatus)));
    }
    var aprsHost = (aprsSettings && aprsSettings.host) || "china.aprs2.net";
    var aprsPort = (aprsSettings && aprsSettings.port) || 14580;
    var aprsTls = aprsSettings ? !!aprsSettings.tls : false;
    var receiveOnline = aprsSettings ? aprsSettings.receiveOnline !== false : true;
    var sendOnline = aprsSettings ? aprsSettings.sendPositionOnline !== false : config.sendPositionOnline !== false;
    var igateEnabled = (aprsSettings ? !!aprsSettings.igateEnabled : !!config.igateEnabled) && sendOnline;
    var igateTwoWay = (aprsSettings ? !!aprsSettings.igateTwoWay : !!config.igateTwoWay) && receiveOnline;
    var igateCounts = (aprsSettings && aprsSettings.igateCounts) || {};
    var igateMissing = (aprsSettings && aprsSettings.igateMissing) || [];
    var privateContact = config.privateMessageRecordsContact !== false;
    var hasPasscode = aprsSettings && aprsSettings.hasPasscode !== undefined
      ? !!aprsSettings.hasPasscode
      : true;
    var licenseDeclared = aprsSettings && aprsSettings.licenseDeclared !== undefined
      ? !!aprsSettings.licenseDeclared
      : !!config.licenseDeclaredAt;
    var canEnable = hasPasscode && licenseDeclared;

    onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.enabled"), onlineEnabled, function (next, report) {
      RC.bridge.call("aprs.settings.set", { enabled: next })
        .then(function (res) {
          aprsSettings = res || aprsSettings;
          config.aprsIsEnabled = next;
          renderStationSettings();
          report(true);
          if (next) toast(t("settings.aprsIs.upload"));
        })
        .catch(function (err) {
          report(false, err && err.code === "PASSCODE_REQUIRED"
            ? t("desktop.settings.passcodeRequiredForOnline")
            : err && err.code === "LICENSE_REQUIRED"
              ? t("desktop.settings.licenseRequired")
              : writeError(err));
        });
    }, {
      disabled: !canEnable && !onlineEnabled,
      disabledHint: !hasPasscode
        ? t("desktop.settings.passcodeRequiredForOnline")
        : t("desktop.settings.licenseRequired")
    }));

    if (onlineEnabled) {
      onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.receive"), receiveOnline, function (next, report) {
        RC.bridge.call("aprs.settings.set", { receiveOnline: next })
          .then(function (res) {
            aprsSettings = res || Object.assign({}, aprsSettings, { receiveOnline: next });
            // 关闭在线接收会同步关闭并隐藏「转发互联网到附近频道」
            renderStationSettings();
            report(true);
          })
          .catch(function (err) { report(false, writeError(err)); });
      }, { hint: t("settings.aprsIs.receive.hint") }));

      if (receiveOnline) {
        var twoWayMissing = igateTwoWay ? [] : igateMissing;
        var twoWayMissingHints = twoWayMissing.filter(function (key) {
          return key !== "receiveOnline";
        });
        function setIgateTwoWay(next, report) {
          RC.bridge.call("aprs.settings.set", { igateTwoWay: next })
            .then(function (res) {
              aprsSettings = res || Object.assign({}, aprsSettings, { igateTwoWay: next });
              renderStationSettings();
              report(true);
            })
            .catch(function (err) { report(false, writeError(err)); });
        }
        onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.igateTwoWay"), igateTwoWay, function (next, report) {
          if (!next) {
            setIgateTwoWay(false, report);
            return;
          }
          // 先收起开关，确认后再写入
          report(false, "");
          openConfirm(
            t("settings.aprsIs.igateTwoWay.confirm.title"),
            t("settings.aprsIs.igateTwoWay.confirm.message"),
            function () { setIgateTwoWay(true, function () {}); },
            t("settings.aprsIs.igateTwoWay.confirm.ok")
          );
        }, {
          hint: t("settings.aprsIs.igateTwoWay.hint"),
          className: "desk-setting-row-forward",
          disabled: twoWayMissing.length > 0,
          disabledHint: twoWayMissingHints.length
            ? t("settings.aprsIs.igate.missing." + twoWayMissingHints[0])
            : ""
        }));
        twoWayMissingHints.forEach(function (key) {
          onlineGroup.appendChild(node("div", "desk-setting-note", t("settings.aprsIs.igate.missing." + key)));
        });
      }

      onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.send"), sendOnline,
        function (next, report) {
          RC.bridge.call("aprs.settings.set", { sendPositionOnline: next })
            .then(function (res) {
              aprsSettings = res || Object.assign({}, aprsSettings, { sendPositionOnline: next });
              config.sendPositionOnline = next;
              // 关闭在线发送会同步关闭并隐藏「转发射频帧到互联网」
              renderStationSettings();
              report(true);
            })
            .catch(function (err) { report(false, writeError(err)); });
        }, { hint: t("settings.aprsIs.send.hint") }));

      if (sendOnline) {
        onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.igate"), igateEnabled, function (next, report) {
          RC.bridge.call("aprs.settings.set", { igateEnabled: next })
            .then(function (res) {
              aprsSettings = res || Object.assign({}, aprsSettings, { igateEnabled: next });
              renderStationSettings();
              report(true);
            })
            .catch(function (err) { report(false, writeError(err)); });
        }, { hint: t("settings.aprsIs.igate.hint"), className: "desk-setting-row-forward" }));
      }
      var rfReceived = Number(igateCounts.rfReceived) || 0;
      if (rfReceived > 0) {
        var countLine = [
          ["rfReceived", "settings.aprsIs.igate.count.rfReceived"],
          ["injected", "settings.aprsIs.igate.count.injected"],
          ["loopDropped", "settings.aprsIs.igate.count.loopDropped"],
          ["dedupeDropped", "settings.aprsIs.igate.count.dedupeDropped"],
          ["injectFailed", "settings.aprsIs.igate.count.injectFailed"]
        ].map(function (item) {
          return t(item[1]) + " " + (Number(igateCounts[item[0]]) || 0);
        }).join(" · ");
        onlineGroup.appendChild(node("div", "desk-setting-note", countLine));
      }

      onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.private_contact"), privateContact, function (next, report) {
        writeConfig({ privateMessageRecordsContact: next }, function (ok, message) {
          if (ok) { config.privateMessageRecordsContact = next; report(true); }
          else report(false, message);
        });
      }, { hint: t("settings.aprsIs.private_contact.hint") }));

      var serverChoice0 = aprsServerPreset || (aprsHost === "china.aprs2.net" ? "china" : "custom");
      var serverSelect = document.createElement("select");
      [["china", "china.aprs2.net"], ["custom", t("settings.aprsIs.custom")]].forEach(function (item) {
        var option = document.createElement("option");
        option.value = item[0];
        option.textContent = item[1];
        if (serverChoice0 === item[0]) option.selected = true;
        serverSelect.appendChild(option);
      });
      onlineGroup.appendChild(buildEditRow(t("settings.aprsIs.server"), serverSelect, function (control, report) {
        if (control.value !== "china") {
          aprsServerPreset = "custom";
          renderStationSettings();
          report(true);
          return;
        }
        aprsServerPreset = "china";
        RC.bridge.call("aprs.settings.set", { host: "china.aprs2.net" })
          .then(function (res) {
            aprsSettings = res || aprsSettings;
            renderStationSettings();
            report(true);
          })
          .catch(function (err) { report(false, writeError(err)); });
      }));

      var serverChoice = aprsServerPreset || (aprsHost === "china.aprs2.net" ? "china" : "custom");
      if (serverChoice === "custom") {
        var host = document.createElement("input");
        host.type = "text";
        host.value = aprsHost;
        onlineGroup.appendChild(buildEditRow(t("settings.aprsIs.host"), host, function (control, report) {
          var value = control.value.trim();
          if (!value || /\s/.test(value)) {
            control.value = aprsHost;
            report(false, t("settings.aprsIs.host_invalid"));
            return;
          }
          RC.bridge.call("aprs.settings.set", { host: value })
            .then(function (res) {
              aprsSettings = res || aprsSettings;
              renderStationSettings();
              report(true);
            })
            .catch(function (err) { control.value = aprsHost; report(false, writeError(err)); });
        }));
        var port = document.createElement("input");
        port.type = "number";
        port.min = "1";
        port.max = "65535";
        port.value = String(aprsPort);
        onlineGroup.appendChild(buildEditRow(t("settings.aprsIs.port"), port, function (control, report) {
          var value = parseInt(control.value, 10);
          if (!(value >= 1 && value <= 65535)) {
            control.value = String(aprsPort);
            report(false, t("settings.aprsIs.port_invalid"));
            return;
          }
          RC.bridge.call("aprs.settings.set", { port: value })
            .then(function (res) {
              aprsSettings = res || aprsSettings;
              report(true);
            })
            .catch(function (err) { control.value = String(aprsPort); report(false, writeError(err)); });
        }));
      }

      onlineGroup.appendChild(buildSwitchRow(t("settings.aprsIs.tls"), aprsTls, function (next, report) {
        RC.bridge.call("aprs.settings.set", { tls: next })
          .then(function (res) {
            aprsSettings = res || aprsSettings;
            renderStationSettings();
            report(true);
          })
          .catch(function (err) { report(false, writeError(err)); });
      }, { hint: t("settings.aprsIs.tls.hint") }));

    }
    el.settingsSubBody.appendChild(onlineGroup);
    if (onlineEnabled) {
      el.settingsSubBody.appendChild(node("div", "desk-setting-note", t("settings.aprsIs.footer")));
    }
  }

  function symbolLabel(table, code) {
    var names = (global.RC && global.RC.aprsSymbolNames) || {};
    var prefix = table === "\\" ? "\\" : "/";
    return names[prefix + code] || code;
  }

  function drawSymbolPreview(canvas, table, code) {
    if (!global.RC || !global.RC.aprsSymbols) return;
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var size = Math.min(canvas.width, canvas.height) * 0.8;
    global.RC.aprsSymbols.draw(ctx, table, code, canvas.width / 2, canvas.height / 2, size, {});
  }

  function openSymbolPicker() {
    el.symbolModal.hidden = false;
    var table = config.symbolTable === "\\" ? "\\" : "/";
    renderSymbolGrid(table);
  }

  function renderSymbolGrid(table) {
    el.symTabPrimary.setAttribute("aria-pressed", String(table === "/"));
    el.symTabAlternate.setAttribute("aria-pressed", String(table === "\\"));
    clear(el.symbolGrid);

    var symbols = global.RC && global.RC.aprsSymbols;
    if (!symbols) {
      el.symbolGrid.appendChild(node("div", "desk-empty", t("desktop.settings.symbolEmpty")));
      return;
    }
    var items = symbols.list(table) || [];
    if (!items.length) {
      el.symbolGrid.appendChild(node("div", "desk-empty", t("desktop.settings.symbolEmpty")));
      return;
    }
    var currentCode = config.symbolCode || ">";
    items.forEach(function (item) {
      var cell = node("button", "desk-symbol-cell");
      cell.type = "button";
      cell.title = item.name || item.code;
      cell.setAttribute("aria-pressed", String(table === (config.symbolTable === "\\" ? "\\" : "/") && item.code === currentCode));
      var canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      cell.appendChild(canvas);
      cell.appendChild(node("span", "", item.name || item.code));
      cell.addEventListener("click", function () {
        selectSymbol(table, item.code);
      });
      el.symbolGrid.appendChild(cell);
      drawSymbolPreview(canvas, table, item.code);
    });

    if (symbols.onReady) {
      symbols.onReady(function () {
        if (el.symbolModal.hidden) return;
        var canvases = el.symbolGrid.querySelectorAll(".desk-symbol-cell");
        Array.prototype.forEach.call(canvases, function (cell, index) {
          var canvas = cell.querySelector("canvas");
          if (canvas) drawSymbolPreview(canvas, table, items[index].code);
        });
      });
    }
  }

  function selectSymbol(table, code) {
    writeConfig({ symbolTable: table, symbolCode: code }, function (ok, message) {
      if (ok) {
        config.symbolTable = table;
        config.symbolCode = code;
        el.symbolModal.hidden = true;
        renderStationSettings();
        toast(t("desktop.settings.saved"));
      } else {
        toast(message);
      }
    });
  }

  function editCallsignFlow() {
    openForm(t("desktop.settings.callsign"), [
      { key: "callsign", label: t("desktop.settings.callsign"), value: config.myCallsign || "", maxLength: 6 },
      { key: "passcode", label: t("desktop.settings.passcode"), placeholder: t("desktop.settings.passcodeHint"), maxLength: 5 },
      { key: "declare", label: t("desktop.settings.callsignDeclare"), type: "checkbox", value: !!config.licenseDeclaredAt }
    ], function (values) {
      var call = String(values.callsign || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      var passcode = String(values.passcode || "").trim();
      if (!call) return Promise.reject({ message: t("desktop.settings.callsignInvalid") });
      if (!passcode) return Promise.reject({ message: t("desktop.settings.passcodeRequired") });
      if (!values.declare) return Promise.reject({ message: t("desktop.settings.declareRequired") });
      return RC.bridge.call("aprs.passcode.verify", { callsign: call, passcode: passcode })
        .then(function (res) {
          if (!res.ok) throw { message: t("desktop.settings.passcodeWrong") };
          return RC.bridge.call("aprs.license.declare", { accepted: true });
        })
        .then(function () {
          return RC.bridge.call("config.set", { values: { myCallsign: call } });
        })
        .then(function () {
          config.myCallsign = call;
          config.licenseDeclaredAt = new Date().toISOString();
          renderStationSettings();
          loadDevices();
          toast(t("desktop.settings.callsignSaved"));
        });
    });
  }

  function renderBeacon() {
    clear(el.settingsSubBody);
    var modeValue = config.beaconMode || "smart";

    // 信标模式
    var modeGroup = buildSettingsGroup(t("settings.beacon.mode"), []);
    modeGroup.appendChild(buildSelectRow(t("desktop.settings.beacon"), [
      { value: "smart", label: t("desktop.settings.beaconMode.smart") },
      { value: "fixed", label: t("desktop.settings.beaconMode.fixed") },
      { value: "manual", label: t("desktop.settings.beaconMode.manual") }
    ], modeValue, function (value) {
      writeConfig({ beaconMode: value }, function (ok, message) {
        if (ok) { config.beaconMode = value; toast(t("desktop.settings.saved")); renderBeacon(); }
        else toast(message);
      });
    }));
    el.settingsSubBody.appendChild(modeGroup);

    // 位置与网络：通过网络发送位置
    var networkGroup = buildSettingsGroup(t("settings.section.position_network"), []);
    networkGroup.appendChild(buildSwitchRow(t("desktop.settings.aprsSendPosition"),
      config.sendPositionOnline !== false, function (next, report) {
        RC.bridge.call("aprs.settings.set", { sendPositionOnline: next })
          .then(function () { config.sendPositionOnline = next; report(true); })
          .catch(function (err) { report(false, writeError(err)); });
      }));
    el.settingsSubBody.appendChild(networkGroup);

    // 智能信标：按模式显示不同内容（与手机端一致）
    var beaconGroup = buildSettingsGroup(t("settings.section.smart_beacon"), []);
    if (modeValue === "manual") {
      beaconGroup.appendChild(node("div", "desk-setting-note", t("settings.beacon.manual_hint")));
    } else if (modeValue === "fixed") {
      beaconGroup.appendChild(sliderField("beaconFixedInterval", t("settings.beacon.fixed_interval"), 60, 7200, 60));
    } else {
      var presets = {
        drive: { beaconPreset: "drive", beaconSlowSpeed: 5, beaconSlowInterval: 1800, beaconFastSpeed: 100, beaconFastInterval: 90 },
        hike: { beaconPreset: "hike", beaconSlowSpeed: 2, beaconSlowInterval: 1800, beaconFastSpeed: 10, beaconFastInterval: 300 },
        station: { beaconPreset: "station", beaconSlowSpeed: 1, beaconSlowInterval: 3600, beaconFastSpeed: 1, beaconFastInterval: 3600 }
      };
      var presetField = node("div", "desk-field");
      Object.keys(presets).forEach(function (name) {
        var btn = node("button", "desk-msg-action", t("settings.beacon.preset." + name));
        btn.type = "button";
        if (config.beaconPreset === name) btn.setAttribute("aria-pressed", "true");
        btn.addEventListener("click", function () {
          writeConfig(presets[name], function (ok, message) {
            if (ok) {
              Object.assign(config, presets[name]);
              renderBeacon();
              toast(t("desktop.settings.saved"));
            } else {
              toast(message);
            }
          });
        });
        presetField.appendChild(btn);
      });
      var presetRow = node("div", "desk-setting-row");
      presetRow.appendChild(node("span", "desk-setting-label", t("desktop.settings.beaconPresetTitle")));
      presetRow.appendChild(presetField);
      beaconGroup.appendChild(presetRow);

      // 高级：默认收起，点击展开
      var advBtn = node("button", "desk-setting-row desk-nav-row");
      advBtn.type = "button";
      advBtn.setAttribute("aria-expanded", String(beaconAdvancedOpen));
      advBtn.appendChild(node("span", "desk-setting-label", t("settings.beacon.advanced")));
      advBtn.appendChild(node("span", "desk-row-arrow", beaconAdvancedOpen ? "▾" : "›"));
      advBtn.addEventListener("click", function () {
        beaconAdvancedOpen = !beaconAdvancedOpen;
        renderBeacon();
      });
      beaconGroup.appendChild(advBtn);

      if (beaconAdvancedOpen) {
        [
          ["beaconSlowSpeed", t("settings.beacon.slow_speed"), 1, 20, 1, " km/h", 1],
          ["beaconSlowInterval", t("settings.beacon.slow_interval"), 5, 60, 1, " min", 60],
          ["beaconFastSpeed", t("settings.beacon.fast_speed"), 10, 200, 5, " km/h", 1],
          ["beaconFastInterval", t("settings.beacon.fast_interval"), 60, 300, 10, " s", 1],
          ["beaconTurnAngle", t("settings.beacon.turn_angle"), 10, 60, 1, "°", 1],
          ["beaconTurnMinInterval", t("settings.beacon.turn_min_interval"), 15, 60, 5, " s", 1],
          ["beaconMinDistance", t("settings.beacon.min_distance"), 10, 500, 10, " m", 1]
        ].forEach(function (item) {
          beaconGroup.appendChild(beaconSlider(item[0], item[1], item[2], item[3], item[4], item[5], item[6]));
        });
      }
    }
    beaconGroup.appendChild(node("div", "desk-setting-note", t("settings.beacon.footer")));
    el.settingsSubBody.appendChild(beaconGroup);
  }

  function beaconSlider(key, label, min, max, step, suffix, divide) {
    var raw = config[key];
    var scale = divide || 1;
    var range = document.createElement("input");
    range.type = "range";
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    var shown = raw == null ? min : Math.round(raw / scale);
    range.value = String(shown);
    var valueLabel = node("span", "desk-field-value", shown + suffix);
    range.addEventListener("input", function () {
      valueLabel.textContent = range.value + suffix;
    });
    return buildEditRow(label, range, function (control, report) {
      var value = parseInt(control.value, 10) * scale;
      writeConfig(makeObject(key, value), function (ok, message) {
        if (ok) {
          config[key] = value;
          config.beaconPreset = "custom";
          valueLabel.textContent = parseInt(control.value, 10) + suffix;
        } else {
          control.value = String(Math.round((config[key] || min) / scale));
          valueLabel.textContent = Math.round((config[key] || min) / scale) + suffix;
        }
        report(ok, message);
      });
    }, valueLabel);
  }

  function sliderField(key, label, min, max, step) {
    var range = document.createElement("input");
    range.type = "range";
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    range.value = String(config[key] == null ? min : config[key]);
    var valueLabel = node("span", "desk-field-value", String(range.value));
    range.addEventListener("input", function () {
      valueLabel.textContent = range.value;
    });
    return buildEditRow(label, range, function (control, report) {
      var value = parseInt(control.value, 10);
      writeConfig(makeObject(key, value), function (ok, message) {
        if (ok) {
          config[key] = value;
          valueLabel.textContent = String(value);
        } else {
          control.value = String(config[key]);
          valueLabel.textContent = String(config[key]);
        }
        report(ok, message);
      });
    }, valueLabel);
  }

  function renderDeviceDetail() {
    clear(el.settingsSubBody);
    if (!route) {
      loadDevices();
      el.settingsSubBody.appendChild(node("div", "desk-empty", t("desktop.device.empty")));
      return;
    }
    if (!kiss && !kissLoading) {
      kissLoading = true;
      RC.bridge.call("kiss.settings.get").then(function (res) {
        kiss = res;
      }).catch(function () {}).then(function () {
        kissLoading = false;
        if (settingsPath === "device") renderDeviceDetail();
      });
    }

    var grid = node("div", "desk-device-grid");
    [
      [t("desktop.device.inputs"), String(deviceInputs.length)],
      [t("desktop.device.connected"), route.connected ? t("desktop.settings.on") : t("desktop.settings.off")],
      [t("desktop.device.voice"), route.supportsVoice ? t("desktop.settings.on") : t("desktop.settings.off")]
    ].forEach(function (pair) {
      var cell = node("div", "desk-device-cell");
      cell.appendChild(node("div", "desk-device-key", pair[0]));
      cell.appendChild(node("div", "desk-device-val", String(pair[1])));
      grid.appendChild(cell);
    });
    if (mode === "audio") el.settingsSubBody.appendChild(grid);

    // 连接：传输方式（音频线 / 蓝牙 LE / 蓝牙 SPP / USB），蓝牙 LE 再选品牌
    var linkGroup = buildSettingsGroup(t("device.section.link"), []);
    var supported = (kiss && kiss.supportedTransports) ? kiss.supportedTransports : ["bluetoothLE", "bluetoothClassic", "usb"];
    var hasQuansheng = !!(quansheng && quansheng.supported !== false);
    var transportOptions = [{ value: "audio", label: t("settings.link.transport.audio") }];
    if (supported.indexOf("bluetoothLE") >= 0 || hasQuansheng) {
      transportOptions.push({ value: "bluetoothLE", label: t("settings.link.transport.ble") });
    }
    if (supported.indexOf("bluetoothClassic") >= 0) {
      transportOptions.push({ value: "bluetoothClassic", label: t("settings.link.transport.spp") });
    }
    if (supported.indexOf("usb") >= 0) {
      transportOptions.push({ value: "usb", label: t("settings.link.transport.usb") });
    }
    transportOptions.push({ value: "gateway", label: t("settings.link.transport.gateway") });

    var rawMode = (quansheng && quansheng.config && quansheng.config.aprsLinkMode) ||
      (kiss && kiss.config && kiss.config.aprsLinkMode) || currentLinkMode();
    var mode = ["quanshengBle", "kiss", "gateway"].indexOf(rawMode) >= 0 ? rawMode : "audio";
    var transport = mode === "kiss" ? (kiss.config.kissTransport || "bluetoothLE")
      : mode === "quanshengBle" ? "bluetoothLE"
        : mode === "gateway" ? "gateway"
          : "audio";
    var brand = mode === "quanshengBle" ? "quansheng" : "kiss";

    function applyLink(aprsLinkMode, transportValue) {
      var call;
      if (aprsLinkMode === "quanshengBle") {
        call = RC.bridge.call("quansheng.settings.set", { aprsLinkMode: "quanshengBle" });
      } else if (aprsLinkMode === "kiss") {
        call = RC.bridge.call("kiss.settings.set", { aprsLinkMode: "kiss", kissTransport: transportValue });
      } else if (aprsLinkMode === "gateway") {
        call = RC.bridge.call("kiss.settings.set", { aprsLinkMode: "gateway" });
      } else {
        call = RC.bridge.call("kiss.settings.set", { aprsLinkMode: "audio" });
      }
      call.then(function () {
        if (config) config.aprsLinkMode = aprsLinkMode;
        syncLinkModeAttr();
        loadDevices();
        syncImageEntry();
        if (view === "cw") {
          if (audioLinkAvailable()) renderCw();
          else setView("chat");
        }
        toast(t("desktop.device.linkSaved"));
        if (aprsLinkMode === "gateway") {
          openConfirm(t("device.link.gatewayTitle"), t("device.link.gatewayAlert"), function () {},
            t("device.link.gatewayOk"));
        }
        setTimeout(function () {
          if (aprsLinkMode === "kiss" && (!kiss || !kiss.device)) openKissPicker();
          if (aprsLinkMode === "quanshengBle" && (!quansheng || !quansheng.device)) openQuanshengPicker();
        }, 400);
      }).catch(function (err) { loadDevices(); toast(formErrorText(err)); });
    }

    linkGroup.appendChild(buildSelectRow(t("desktop.device.transport"), transportOptions, transport, function (value) {
      if (value === "audio") {
        applyLink("audio");
        return;
      }
      if (value === "gateway") {
        applyLink("gateway");
        return;
      }
      if (value === "bluetoothLE") {
        // 与手机端一致：选蓝牙 LE 后先选品牌（通用 BLE KISS / 泉盛）
        openForm(t("desktop.device.pickBrand"), [{
          key: "brand",
          label: t("desktop.device.linkBrand"),
          type: "select",
          value: brand,
          options: [
            { value: "kiss", label: t("settings.link.brand.kiss") },
            { value: "quansheng", label: t("settings.link.brand.quansheng") }
          ]
        }], function (values) {
          applyLink(values.brand === "quansheng" ? "quanshengBle" : "kiss", "bluetoothLE");
          return Promise.resolve();
        });
        return;
      }
      applyLink("kiss", value);
    }));

    if (transport === "bluetoothLE" && mode !== "audio") {
      linkGroup.appendChild(buildSelectRow(t("desktop.device.linkBrand"), [
        { value: "kiss", label: t("settings.link.brand.kiss") },
        { value: "quansheng", label: t("settings.link.brand.quansheng") }
      ], brand, function (value) {
        applyLink(value === "quansheng" ? "quanshengBle" : "kiss", "bluetoothLE");
      }));
    }
    el.settingsSubBody.appendChild(linkGroup);
    if (transport === "gateway") {
      el.settingsSubBody.appendChild(node("div", "desk-setting-note", t("settings.link.footer.gateway")));
    }

    var inputs = deviceInputs.map(function (input) {
      return { value: input.uid, label: input.name || input.portName || input.uid };
    });
    var routeGroup = buildSettingsGroup(t("desktop.device.groupRoute"), [
      [t("desktop.device.linkStatus"), route.connected ? t("desktop.settings.on") : t("desktop.settings.off")]
    ]);
    var routeHint = node("div", "desk-setting-hint");
    routeHint.hidden = true;
    function routeReport(ok, message) {
      routeHint.textContent = ok ? "" : message || "";
      routeHint.hidden = !!ok;
    }

    routeGroup.appendChild(buildSelectRow(t("device.connection_mode"), [
      { value: "wired", label: t("connection_mode.wired") },
      { value: "bluetooth", label: t("connection_mode.bluetooth") },
      { value: "speaker", label: t("connection_mode.speaker") },
      { value: "custom", label: t("connection_mode.custom") }
    ], route.connectionMode || "wired", function (value) {
      applyRoute({ connectionMode: value, rxPortUID: route.rxPortUID || null }, routeReport);
    }));

    routeGroup.appendChild(buildSelectRow(t("desktop.device.rx"), inputs, route.rxPortUID, function (value) {
      applyRoute({ rxPortUID: value || null }, routeReport);
    }));
    routeGroup.appendChild(buildSelectRow(t("desktop.device.tx"),
      [{ value: "", label: t("desktop.device.followRx") }].concat(inputs),
      route.txPortUID || "", function (value) {
        applyRoute({ txPortUID: value || null }, routeReport);
      }));
    routeGroup.appendChild(buildSelectRow(t("desktop.device.ptt"),
      [{ value: "", label: t("desktop.device.followRx") }].concat(inputs),
      route.pttPortUID || "", function (value) {
        applyRoute({ pttPortUID: value || null }, routeReport);
      }));
    if ((route.connectionMode || "wired") === "speaker") {
      var speakerHint = node("div", "desk-setting-hint");
      speakerHint.textContent = t("desktop.device.speakerHint");
      routeGroup.appendChild(speakerHint);
    }
    var routeBar = node("div", "desk-toolbar");
    var refresh = node("button", "", t("desktop.device.refresh"));
    refresh.type = "button";
    refresh.addEventListener("click", function () {
      loadDevices();
      toast(t("desktop.device.refreshed"));
    });
    routeBar.appendChild(refresh);
    routeGroup.appendChild(routeBar);

    // KISS / TNC：按当前链路方式显隐（与手机端一致）
    if (kiss && mode === "kiss") {
      var kissGroup = buildSettingsGroup(t("desktop.device.kiss"), []);
      var kissDeviceRow = navRowBy("desk-device-row", t("desktop.device.kissDevice"),
        kiss.device ? kiss.device.name : t("desktop.device.deviceNone"));
      kissDeviceRow.addEventListener("click", openKissPicker);
      kissGroup.appendChild(kissDeviceRow);

      var kissBaudRow = null;
      if (kiss.config.kissTransport === "usb") {
        var kissBaud = ["9600", "19200", "38400", "57600", "115200", "230400"].map(function (rate) {
          return { value: rate, label: rate + " bps" };
        });
        kissGroup.appendChild(buildSelectRow(t("desktop.device.kissBaud"), kissBaud,
          String(kiss.config.kissBaudRate || 115200), function (value) {
            RC.bridge.call("kiss.settings.set", { kissBaudRate: parseInt(value, 10) })
              .then(function () { loadDevices(); toast(t("desktop.settings.saved")); })
              .catch(function (err) { toast(formErrorText(err)); });
          }));
      }

      var advBtn = node("button", "desk-setting-row desk-nav-row");
      advBtn.type = "button";
      advBtn.setAttribute("aria-expanded", String(kissAdvancedOpen));
      advBtn.appendChild(node("span", "desk-setting-label", t("desktop.device.advanced")));
      advBtn.appendChild(node("span", "desk-row-arrow", kissAdvancedOpen ? "▾" : "›"));
      advBtn.addEventListener("click", function () {
        kissAdvancedOpen = !kissAdvancedOpen;
        renderDeviceDetail();
      });
      kissGroup.appendChild(advBtn);

      if (kissAdvancedOpen) {
        var initInput = document.createElement("input");
        initInput.type = "text";
        initInput.value = kiss.config.kissInitString || "";
        initInput.placeholder = t("desktop.device.kissInitHint");
        kissGroup.appendChild(buildEditRow(t("desktop.device.kissInit"), initInput, function (control, report) {
          RC.bridge.call("kiss.settings.set", { kissInitString: control.value })
            .then(function () { loadDevices(); report(true); toast(t("desktop.settings.saved")); })
            .catch(function (err) { report(false, formErrorText(err)); });
        }));
      }

      var kissStatus = kiss.status || {};
      var kissState = kissStatus.state || "disconnected";
      var kissDetail = kissState === "connected" && (kissStatus.framesTx || kissStatus.framesRx)
        ? " · TX " + (kissStatus.framesTx || 0) + " / RX " + (kissStatus.framesRx || 0)
        : kissStatus.lastError ? " · " + kissStatus.lastError : "";
      kissGroup.appendChild(buildSettingRow(t("desktop.device.kissState"), kissState + kissDetail));
      kissGroup.appendChild(node("div", "desk-setting-note", t("desktop.device.kissHint." + (kiss.config.kissTransport || "bluetoothLE"))));
      el.settingsSubBody.appendChild(kissGroup);
    }

    // 泉盛蓝牙
    if (quansheng && mode === "quanshengBle") {
      var qsGroup = buildSettingsGroup(t("desktop.device.quansheng"), []);
      var qsDeviceRow = navRowBy("desk-device-row", t("desktop.device.quanshengDevice"),
        quansheng.device ? quansheng.device.name : t("desktop.device.deviceNone"));
      qsDeviceRow.addEventListener("click", openQuanshengPicker);
      qsGroup.appendChild(qsDeviceRow);

      var qsStatus = quansheng.status || {};
      qsGroup.appendChild(buildSettingRow(t("desktop.device.quanshengState"), qsStatus.state || "disconnected"));
      qsGroup.appendChild(buildSettingRow(t("desktop.device.quanshengFirmware"),
        qsStatus.firmware || t("desktop.device.quanshengFirmwareUnverified")));
      qsGroup.appendChild(node("div", "desk-setting-note", t("desktop.device.quanshengHint")));
      el.settingsSubBody.appendChild(qsGroup);
    }

    var selftestRow = navRowBy("desk-selftest-row", t("desktop.device.selftestEntry"),
      route.connected ? t("desktop.settings.on") : t("desktop.settings.off"));
    selftestRow.addEventListener("click", openSelftest);
    routeGroup.appendChild(selftestRow);
    routeGroup.appendChild(routeHint);
    if (mode === "audio") el.settingsSubBody.appendChild(routeGroup);

    var audioGroup = buildSettingsGroup(t("desktop.settings.group.audio"), []);
    audioGroup.appendChild(gainRow("txGain", t("desktop.settings.txGain")));
    audioGroup.appendChild(gainRow("rxGain", t("desktop.settings.rxGain")));

    var vox = document.createElement("input");
    vox.type = "number";
    vox.min = "100";
    vox.max = "2000";
    vox.step = "10";
    vox.value = String(config.voxPreambleDuration == null ? 300 : config.voxPreambleDuration);
    audioGroup.appendChild(buildEditRow(t("desktop.device.vox"), vox, function (control, report) {
      var value = Math.max(100, Math.min(2000, parseInt(control.value, 10) || 300));
      writeConfig({ voxPreambleDuration: value }, function (ok, message) {
        if (ok) config.voxPreambleDuration = value;
        else control.value = String(config.voxPreambleDuration);
        report(ok, message);
      });
    }));

    var tail = document.createElement("input");
    tail.type = "number";
    tail.min = "10";
    tail.max = "600";
    tail.step = "10";
    tail.value = String(config.txTailDuration == null ? 50 : config.txTailDuration);
    audioGroup.appendChild(buildEditRow(t("desktop.device.txTail"), tail, function (control, report) {
      var value = Math.max(10, Math.min(600, parseInt(control.value, 10) || 50));
      writeConfig({ txTailDuration: value }, function (ok, message) {
        if (ok) config.txTailDuration = value;
        else control.value = String(config.txTailDuration);
        report(ok, message);
      });
    }));
    if (mode === "audio") el.settingsSubBody.appendChild(audioGroup);

    var presetGroup = buildSettingsGroup(t("desktop.device.preset"), []);
    var presetRow = node("div", "desk-setting-row");
    presetRow.appendChild(node("span", "desk-setting-label", t("desktop.device.presetPick")));
    var presetField = node("div", "desk-field");
    [
      { name: "Kenwood TH-D75", params: { voxPreambleDuration: 300, txGain: 0.8, rxGain: 0.75, connectionMode: "bluetooth" } },
      { name: "Yaesu FT-3DR", params: { voxPreambleDuration: 400, txGain: 0.7, rxGain: 0.85, connectionMode: "wired" } },
      { name: "Baofeng UV-5R", params: { voxPreambleDuration: 500, txGain: 0.9, rxGain: 0.6, connectionMode: "wired" } }
    ].forEach(function (preset) {
      var btn = node("button", "desk-msg-action", preset.name);
      btn.type = "button";
      btn.addEventListener("click", function () {
        openConfirm(t("desktop.device.preset"), t("desktop.device.presetConfirm", { name: preset.name }), function () {
          return new Promise(function (resolve) {
            writeConfig(preset.params, function (ok, message) {
              if (ok) {
                Object.assign(config, preset.params);
                loadDevices();
                showCheckHint(presetRow, t("desktop.device.presetApplied", { name: preset.name }));
              } else {
                showCheckHint(presetRow, message);
              }
              resolve();
            });
          });
        });
      });
      presetField.appendChild(btn);
    });
    presetRow.appendChild(presetField);
    var presetHint = node("div", "desk-setting-hint");
    presetHint.hidden = true;
    presetRow.appendChild(presetHint);
    presetGroup.appendChild(presetRow);
    if (mode === "audio") el.settingsSubBody.appendChild(presetGroup);

    // 校准（与手机端一致，单独成组）
    var calibGroup = buildSettingsGroup(t("desktop.device.groupCalibration"), []);
    var calibRow = node("div", "desk-setting-row");
    var calibHint = node("div", "desk-setting-hint");
    calibHint.hidden = true;
    calibRow.appendChild(calibHint);

    var calibrate = node("button", "desk-msg-action", t("desktop.device.calibrate"));
    calibrate.type = "button";
    calibrate.addEventListener("click", function () {
      RC.bridge.call("device.calibrationTone", { on: true })
        .then(function () {
          calibHintEl = calibRow.querySelector(".desk-setting-hint");
          showCheckHint(calibRow, t("desktop.device.calibrating"));
          setTimeout(function () {
            RC.bridge.call("device.calibrationTone", { on: false }).catch(function () {});
            calibHintEl = null;
            showCheckHint(calibRow, t("desktop.device.calibrated"));
          }, 2000);
        })
        .catch(function (err) { showCheckHint(calibRow, actionError(err)); });
    });
    var calibField = node("div", "desk-field");
    calibField.appendChild(calibrate);
    calibRow.appendChild(calibField);
    calibGroup.appendChild(calibRow);
    if (mode === "audio") el.settingsSubBody.appendChild(calibGroup);


  }

  function openKissPicker() {
    if (!kiss) return;
    RC.bridge.call("kiss.devices.list", { transport: kiss.config.kissTransport }).then(function (result) {
      var devices = result.devices || [];
      if (!devices.length) {
        toast(t("desktop.device.noneFound"));
        return;
      }
      var connect = function (device) {
        return RC.bridge.call("kiss.connect", {
          transport: kiss.config.kissTransport,
          deviceId: device.id
        }).then(function () {
          loadDevices();
          toast(t("desktop.device.connectedTo", { name: device.name }));
        });
      };
      if (devices.length === 1) {
        connect(devices[0]).catch(function (err) { toast(formErrorText(err)); });
        return;
      }
      openForm(t("desktop.device.pickDevice", { n: devices.length }), [{
        key: "device",
        label: t("desktop.device.pickDeviceLabel"),
        type: "select",
        value: (kiss.device && kiss.device.id) || devices[0].id,
        options: devices.map(function (item) {
          return { value: item.id, label: item.name + (item.detail ? " · " + item.detail : "") };
        })
      }], function (values) {
        var picked = devices.filter(function (item) { return item.id === values.device; })[0] || devices[0];
        return connect(picked);
      });
    }).catch(function (err) { toast(formErrorText(err)); });
  }

  function openQuanshengPicker() {
    RC.bridge.call("quansheng.devices.scan").then(function (result) {
      var list = result.devices || [];
      if (!list.length) {
        toast(t("desktop.device.noneFound"));
        return;
      }
      var connect = function (device) {
        return RC.bridge.call("quansheng.connect", { deviceId: device.id }).then(function () {
          loadDevices();
          toast(t("desktop.device.connectedToast"));
        });
      };
      if (list.length === 1) {
        connect(list[0]).catch(function (err) { toast(formErrorText(err)); });
        return;
      }
      openForm(t("desktop.device.pickDevice", { n: list.length }), [{
        key: "device",
        label: t("desktop.device.pickDeviceLabel"),
        type: "select",
        value: (quansheng && quansheng.device && quansheng.device.id) || list[0].id,
        options: list.map(function (item) {
          return { value: item.id, label: item.name + (item.detail ? " · " + item.detail : "") };
        })
      }], function (values) {
        var picked = list.filter(function (item) { return item.id === values.device; })[0] || list[0];
        return connect(picked);
      });
    }).catch(function (err) { toast(formErrorText(err)); });
  }

  function gainRow(key, label) {
    var range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = "1";
    range.step = "0.05";
    range.value = String(config[key] == null ? 0.8 : config[key]);
    var valueLabel = node("span", "desk-field-value", percent(config[key]));
    range.addEventListener("input", function () {
      valueLabel.textContent = percent(parseFloat(range.value));
    });
    return buildEditRow(label, range, function (control, report) {
      var value = parseFloat(control.value);
      writeConfig(makeObject(key, value), function (ok, message) {
        if (ok) {
          config[key] = value;
          valueLabel.textContent = percent(value);
        } else {
          control.value = String(config[key] == null ? 0.8 : config[key]);
          valueLabel.textContent = percent(config[key]);
        }
        report(ok, message);
      });
    }, valueLabel);
  }

  function showCheckHint(row, message) {
    var hint = row.querySelector(".desk-setting-hint");
    if (!hint) return;
    hint.textContent = message;
    hint.hidden = !message;
  }

  function buildSelectRow(label, options, current, onChange) {
    var select = document.createElement("select");
    options.forEach(function (item) {
      var option = document.createElement("option");
      option.value = item.value;
      option.textContent = item.label;
      if (item.value === current) option.selected = true;
      select.appendChild(option);
    });
    var row = node("div", "desk-setting-row");
    row.appendChild(node("span", "desk-setting-label", label));
    var field = node("div", "desk-field");
    field.appendChild(select);
    row.appendChild(field);
    select.addEventListener("change", function () {
      onChange(select.value);
    });
    return row;
  }

  function applyRoute(patch, done) {
    RC.bridge.call("device.route.set", patch)
      .then(function (result) {
        if (result && result.route) route = result.route;
        loadDevices();
        if (done) done(true);
      })
      .catch(function (err) {
        loadDevices();
        if (done) done(false, actionError(err));
      });
  }

  function navRowBy(className, label, value) {
    var row = node("button", "desk-setting-row desk-nav-row " + (className || ""));
    row.type = "button";
    row.appendChild(node("span", "desk-setting-label", label));
    if (value) row.appendChild(node("span", "desk-setting-value", value));
    row.appendChild(node("span", "desk-row-arrow", "›"));
    return row;
  }

  function buildSettingRow(label, value) {
    var row = node("div", "desk-setting-row");
    row.appendChild(node("span", "desk-setting-label", label));
    row.appendChild(node("span", "desk-setting-value", value));
    return row;
  }

  function renderStorage() {
    clear(el.settingsSubBody);
    if (!storage) {
      loadSettings();
      el.settingsSubBody.appendChild(node("div", "desk-empty", t("desktop.settings.loading")));
      return;
    }
    var storageGroup = buildSettingsGroup(t("desktop.settings.group.storage"), [
      [t("desktop.settings.storageUsed"), formatBytes(storage.totalBytes)],
      [t("desktop.settings.storageItems"), String((storage.providers || []).length)]
    ]);
    (storage.providers || []).forEach(function (provider) {
      var key = "storage.provider." + provider.id;
      var label = t(key);
      if (label === key) label = provider.id;
      var row = buildSettingRow(label,
        formatBytes(provider.bytes) + " · " + t("desktop.settings.storageCount", { n: provider.itemCount || 0 }));
      if (provider.purge && provider.purge.style !== "custom") {
        var field = node("div", "desk-field");
        var rangeSelect = null;
        if (provider.purge.style === "ranges") {
          rangeSelect = document.createElement("select");
          (provider.purge.ranges || ["all"]).forEach(function (range) {
            var option = document.createElement("option");
            option.value = range;
            option.textContent = t("storage.range." + range);
            rangeSelect.appendChild(option);
          });
          rangeSelect.value = "all";
          field.appendChild(rangeSelect);
        }
        var purge = node("button", "desk-msg-action", t("desktop.settings.storageClear"));
        purge.type = "button";
        purge.addEventListener("click", function () {
          var range = rangeSelect ? rangeSelect.value : "all";
          openConfirm(t("desktop.settings.storageClear"), t("desktop.settings.storageClearConfirm", { name: label }), function () {
            return RC.bridge.call("storage.purge", { provider: provider.id, range: range }).then(function (res) {
              storage = res.overview;
              renderStorage();
              toast(t("desktop.settings.storageCleared", { n: res.purged || 0 }));
            });
          });
        });
        field.appendChild(purge);
        row.appendChild(field);
      }
      storageGroup.appendChild(row);
    });
    el.settingsSubBody.appendChild(storageGroup);

    var entry = buildSettingsGroup(t("desktop.settings.group.records"), []);
    var row = node("button", "desk-setting-row desk-nav-row");
    row.type = "button";
    row.appendChild(node("span", "desk-setting-label", t("signalLog.title")));
    row.appendChild(node("span", "desk-setting-value", t("settings.item.signalLog.sub")));
    row.appendChild(node("span", "desk-row-arrow", "›"));
    row.addEventListener("click", function () {
      settingsPath = "signals";
      signalTagStates = {};
      el.pageTitle.textContent = t("signalLog.title");
      renderSignals();
      loadSignals();
    });
    entry.appendChild(row);
    el.settingsSubBody.appendChild(entry);
  }

  function signalKindLabel(kind) {
    return t("signalLog.kind." + (kind || "unknown"));
  }

  function signalSourceLabel(source) {
    return t("signalLog.source." + (source || "rf"));
  }

  /** 兼容旧记录：摘要里不再重复显示「中继转发/已中继 → 路径 ·」前缀（徽标与路由行已展示） */
  function signalDisplaySummary(record) {
    var summary = String((record && record.summary) || "");
    if (!record || !record.relayed || !summary) return summary;
    var labels = [
      t("signalLog.relayForward"),
      t("signalLog.relayed"),
      "中继转发",
      "已中继"
    ];
    for (var i = 0; i < labels.length; i += 1) {
      var prefix = labels[i] + " → ";
      if (summary.indexOf(prefix) === 0) {
        var sep = summary.indexOf(" · ", prefix.length);
        if (sep >= 0) return summary.slice(sep + 3);
      }
    }
    return summary;
  }

  /** 消息记录筛选标签谓词：方向与链路可组合，中继命中已中继或中继转发 */
  function matchesSignalTag(record, tag) {
    var source = record.source || "rf";
    if (tag === "tx") return source === "tx";
    if (tag === "rx") return source === "rf" || source === "aprsIs" || source === "relay";
    if (tag === "rf") return source === "tx" || source === "rf" || source === "relay";
    if (tag === "aprsIs") return source === "aprsIs";
    if (tag === "relay") return source === "relay" || record.relayed === true;
    if (tag === "micE") return !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
    if (tag === "other") return ["text", "position", "status"].indexOf(record.kind) < 0;
    return record.kind === tag;
  }

  function signalHasActiveFilter() {
    return SIGNAL_FILTER_TAGS.some(function (tag) { return !!signalTagStates[tag]; });
  }

  function signalFilterAriaLabel(tag) {
    var label = t("signalLog.filter." + tag);
    var state = signalTagStates[tag];
    return state ? label + " · " + t("signalLog.filter.state." + state) : label;
  }

  function toggleSignalTag(tag) {
    var state = signalTagStates[tag];
    if (!state) signalTagStates[tag] = "selected";
    else if (state === "selected") signalTagStates[tag] = "excluded";
    else delete signalTagStates[tag];
  }

  /** 多标签约束之间为「且」：选中必须命中，排除必须不命中 */
  function signalMatches(record) {
    var tagsOk = SIGNAL_FILTER_TAGS.every(function (tag) {
      var state = signalTagStates[tag];
      if (!state) return true;
      var hit = matchesSignalTag(record, tag);
      return state === "selected" ? hit : !hit;
    });
    if (!tagsOk) return false;
    if (!signalQuery) return true;
    if (signalRegexMode) {
      try {
        return new RegExp(signalQuery).test(String(record.raw || ""));
      } catch (e) {
        return false;
      }
    }
    var isMicE = !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
    var deviceName = !isMicE && record.to && RC.aprsDevices
      ? RC.aprsDevices.deviceLabel(record.to) : "";
    var haystack = [
      record.from, record.to, deviceName, record.path, signalDisplaySummary(record), record.raw,
      signalKindLabel(record.kind), signalSourceLabel(record.source)
    ].join("\n").toLowerCase();
    return haystack.indexOf(signalQuery.toLowerCase()) >= 0;
  }

  /** 原文着色：区分呼号、目的、路径、已用中继、分隔符、地址、坐标与消息号 */
  function appendSignalRawToken(host, cls, text) {
    if (!text) return;
    var span = document.createElement("span");
    span.className = cls;
    span.textContent = text;
    host.appendChild(span);
  }

  function appendSignalRawBody(host, body) {
    if (!body) return;
    var tail = "";
    var brace = body.match(/^(.*?)(\{[A-Za-z0-9]+\})$/);
    if (brace) {
      body = brace[1];
      tail = brace[2];
    }
    var coord = body.match(/^(\d{2,3}\d{2}\.\d{2}[NS]\/\d{3,4}\d{2}\.\d{2}[EW])(.*)$/);
    if (coord) {
      appendSignalRawToken(host, "raw-coord", coord[1]);
      appendSignalRawToken(host, "raw-info", coord[2]);
    } else {
      appendSignalRawToken(host, "raw-info", body);
    }
    appendSignalRawToken(host, "raw-msgid", tail);
  }

  function appendSignalRawInfo(host, info) {
    if (!info) return;
    if (info.charAt(0) === ":") {
      var rest = info.slice(1);
      var sep = rest.indexOf(":");
      if (sep >= 0) {
        appendSignalRawToken(host, "raw-sep", ":");
        appendSignalRawToken(host, "raw-address", rest.slice(0, sep));
        appendSignalRawToken(host, "raw-sep", ":");
        appendSignalRawBody(host, rest.slice(sep + 1));
        return;
      }
    }
    appendSignalRawBody(host, info);
  }

  function appendSignalRaw(host, raw) {
    host.textContent = "";
    var text = String(raw == null ? "" : raw);
    if (!text) return;
    var colon = text.indexOf(":");
    if (colon < 0) {
      appendSignalRawToken(host, "raw-hex", text);
      return;
    }
    var header = text.slice(0, colon);
    var info = text.slice(colon + 1);
    var gt = header.indexOf(">");
    if (gt < 0) {
      appendSignalRawToken(host, "raw-info", text);
      return;
    }
    var from = header.slice(0, gt);
    var parts = header.slice(gt + 1).split(",");
    appendSignalRawToken(host, "raw-callsign", from);
    appendSignalRawToken(host, "raw-sep", ">");
    appendSignalRawToken(host, "raw-dest", parts[0]);
    for (var i = 1; i < parts.length; i += 1) {
      var digi = parts[i];
      var used = /\*$/.test(digi);
      appendSignalRawToken(host, "raw-sep", ",");
      appendSignalRawToken(host, "raw-digi" + (used ? " is-used" : ""), digi);
    }
    appendSignalRawToken(host, "raw-sep", ":");
    appendSignalRawInfo(host, info);
  }

  var contextMenu = null;

  function closeContextMenu() {
    if (!contextMenu) return;
    contextMenu.remove();
    contextMenu = null;
    document.removeEventListener("pointerdown", onContextMenuPointerDown, true);
    document.removeEventListener("keydown", onContextMenuKeyDown, true);
    document.removeEventListener("scroll", onContextMenuScroll, true);
  }

  function onContextMenuPointerDown(event) {
    if (contextMenu && contextMenu.contains(event.target)) return;
    closeContextMenu();
  }

  function onContextMenuKeyDown(event) {
    if (event.key === "Escape") closeContextMenu();
  }

  function onContextMenuScroll() {
    closeContextMenu();
  }

  /** 统一右键菜单：消息、通讯录与消息记录共用 */
  function openContextMenu(items, point) {
    if (!items || !items.length) return;
    closeContextMenu();
    var menu = node("div", "desk-context-menu");
    items.forEach(function (item) {
      var button = node("button", "desk-context-menu-item" + (item.danger ? " is-danger" : ""), item.label);
      button.type = "button";
      button.addEventListener("click", function () {
        closeContextMenu();
        if (item.onClick) item.onClick();
      });
      menu.appendChild(button);
    });
    el.app.appendChild(menu);
    var rect = el.app.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(point.x - rect.left, rect.width - menu.offsetWidth - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(point.y - rect.top, rect.height - menu.offsetHeight - 8)) + "px";
    contextMenu = menu;
    document.addEventListener("pointerdown", onContextMenuPointerDown, true);
    document.addEventListener("keydown", onContextMenuKeyDown, true);
    document.addEventListener("scroll", onContextMenuScroll, true);
  }

  function renderSignals() {
    clear(el.settingsSubBody);
    signalView = null;
    if (signalListObserver) {
      signalListObserver.disconnect();
      signalListObserver = null;
    }
    if (!signalsLoaded) {
      el.settingsSubBody.appendChild(node("div", "desk-empty", t("desktop.settings.loading")));
      return;
    }
    if (config) signalAlwaysRaw = config.signalRawAlways === true;

    var tools = node("div", "desk-signal-tools");
    var searchBox = node("div", "desk-signal-search");
    var searchInput = document.createElement("input");
    searchInput.className = "desk-signal-search-input";
    searchInput.type = "search";
    searchInput.value = signalQuery;
    searchInput.placeholder = t("signalLog.search");
    searchInput.setAttribute("aria-label", t("signalLog.search"));
    var searchClear = node("button", "desk-signal-search-clear", "✕");
    searchClear.type = "button";
    searchClear.hidden = !signalQuery;
    searchClear.title = t("signalLog.search.clear");
    searchClear.setAttribute("aria-label", t("signalLog.search.clear"));
    var regexToggle = node("button", "desk-signal-regex-toggle", ".*");
    regexToggle.type = "button";
    regexToggle.setAttribute("aria-pressed", String(signalRegexMode));
    regexToggle.title = t("signalLog.search.regex.title");
    regexToggle.setAttribute("aria-label", t("signalLog.search.regex.title"));
    searchBox.appendChild(searchInput);
    searchBox.appendChild(regexToggle);
    searchBox.appendChild(searchClear);

    var meta = node("div", "desk-signal-meta");
    var countEl = node("span", "desk-signal-count");
    var actions = node("div", "desk-signal-actions");
    var alwaysBtn = node("button", "desk-signal-action", t("signalLog.rawAlways"));
    alwaysBtn.type = "button";
    alwaysBtn.setAttribute("aria-pressed", String(signalAlwaysRaw));
    alwaysBtn.addEventListener("click", function () {
      var next = !signalAlwaysRaw;
      signalAlwaysRaw = next;
      if (config) config.signalRawAlways = next;
      signalRawOverrides = {};
      alwaysBtn.setAttribute("aria-pressed", String(next));
      if (signalView) signalView.syncRawAll();
      RC.bridge.call("config.set", { values: { signalRawAlways: next } })
        .catch(function (err) {
          signalAlwaysRaw = !next;
          if (config) config.signalRawAlways = !next;
          signalRawOverrides = {};
          alwaysBtn.setAttribute("aria-pressed", String(!next));
          if (signalView) signalView.syncRawAll();
          toast(writeError(err));
        });
    });
    var clearBtn = node("button", "desk-signal-action desk-danger", t("signalLog.clear"));
    clearBtn.type = "button";
    clearBtn.addEventListener("click", function () {
      if (!signals.length) return;
      openConfirm(t("signalLog.clear.title"), t("signalLog.clear.message"), function () {
        return RC.bridge.call("signal.clear").then(function () {
          signals = [];
          signalRawOverrides = {};
          paintList();
          toast(t("signalLog.clear.done"));
        }).catch(function (err) {
          toast((err && (err.message || err.code)) || t("signalLog.load_failed"));
        });
      }, t("signalLog.clear"));
    });
    regexToggle.addEventListener("click", function () {
      signalRegexMode = !signalRegexMode;
      regexToggle.setAttribute("aria-pressed", String(signalRegexMode));
      searchInput.placeholder = t(signalRegexMode
        ? "signalLog.search.regex.placeholder"
        : "signalLog.search");
      updateSignalQuery();
    });
    actions.appendChild(alwaysBtn);
    actions.appendChild(clearBtn);
    meta.appendChild(countEl);
    meta.appendChild(actions);

    var filterRow = node("div", "desk-signal-filter-row");
    var filterChips = node("div", "desk-signal-filters");
    filterRow.appendChild(filterChips);

    tools.appendChild(searchBox);
    tools.appendChild(meta);
    tools.appendChild(filterRow);

    var list = node("div", "desk-signal-list");
    var listMore = node("button", "desk-signal-more", t("signalLog.loadMore"));
    listMore.type = "button";
    listMore.hidden = true;
    var empty = node("div", "desk-empty", "");

    function updateSignalQuery() {
      signalQuery = searchInput.value.trim();
      searchClear.hidden = !signalQuery;
      signalRegexInvalid = false;
      if (signalRegexMode && signalQuery) {
        try { new RegExp(signalQuery); }
        catch (e) { signalRegexInvalid = true; }
      }
      paintList();
    }
    searchInput.addEventListener("input", updateSignalQuery);
    searchClear.addEventListener("click", function () {
      searchInput.value = "";
      updateSignalQuery();
      searchInput.focus();
    });

    var SIGNAL_BATCH_SIZE = 50;
    var visibleCache = [];
    var renderedCount = 0;
    var itemsById = {};

    function findItem(id) {
      return itemsById[id] || null;
    }

    function signalRowOpen(record) {
      if (!record || !record.raw) return false;
      if (Object.prototype.hasOwnProperty.call(signalRawOverrides, record.id)) {
        return !!signalRawOverrides[record.id];
      }
      return signalAlwaysRaw;
    }

    function syncRaw(item, record) {
      var rawEl = item.querySelector(".desk-signal-raw");
      var routeEl = item.querySelector(".desk-signal-route");
      var summaryEl = item.querySelector(".desk-signal-summary");
      var hasRaw = !!(record.raw || "");
      var open = hasRaw && signalRowOpen(record);
      // 原文按需着色：未展开的条目不再预先构建高亮 DOM
      if (open && rawEl.getAttribute("data-filled") !== "1") {
        appendSignalRaw(rawEl, record.raw || "");
        rawEl.setAttribute("data-filled", "1");
      }
      rawEl.hidden = !open;
      // 展开原文时用原文替换「设备 / 解析摘要」两行，卡片高度保持接近
      if (routeEl) routeEl.hidden = open;
      if (summaryEl) summaryEl.hidden = open;
      item.setAttribute("aria-expanded", String(!!open));
    }

    function syncAllRaw() {
      for (var i = 0; i < list.children.length; i += 1) {
        var item = list.children[i];
        if (item.__record) syncRaw(item, item.__record);
      }
    }

    function toggleExpanded(record) {
      if (!record || !record.raw) return;
      signalRawOverrides[record.id] = !signalRowOpen(record);
      var item = findItem(record.id);
      if (item) syncRaw(item, record);
    }

    function copyRecord(record) {
      copyText(record.raw || record.summary || "");
      toast(t("signalLog.copied"));
    }

    function openRecordMenu(record, point) {
      if (!record) return;
      var items = [];
      if (record.raw) {
        var open = signalRowOpen(record);
        items.push({
          label: t(open ? "signalLog.collapse" : "signalLog.expand"),
          onClick: function () { toggleExpanded(record); }
        });
      }
      items.push({
        label: t("signalLog.copy"),
        onClick: function () { copyRecord(record); }
      });
      openContextMenu(items, point);
    }

    function makeItem(record) {
      var source = record.source || "rf";
      var relayed = record.source === "relay" || record.relayed === true;
      var relayLabel = record.source === "tx" && record.relayed === true
        ? t("signalLog.relayForward")
        : t("signalLog.relayed");
      var isMicE = !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
      var privateAddressee = RC.aprsDevices
        ? RC.aprsDevices.privateAddressee(record.raw)
        : "";
      var fromText = record.from || "";
      var item = node("div", "desk-signal-item");
      item.setAttribute("data-id", record.id || "");
      var head = node("div", "desk-signal-head");
      head.appendChild(node("span", "desk-signal-badge is-source is-" + source, signalSourceLabel(source)));
      head.appendChild(node("span", "desk-signal-badge is-kind is-" + (record.kind || "unknown"), signalKindLabel(record.kind)));
      if (isMicE) {
        head.appendChild(node("span", "desk-signal-badge is-kind is-mice", t("signalLog.filter.micE")));
      }
      if (relayed) head.appendChild(node("span", "desk-signal-relayed", relayLabel));
      if (!privateAddressee && fromText) {
        head.appendChild(node("span", "desk-signal-from", fromText));
      }
      head.appendChild(node("span", "desk-signal-time", formatSecondsTime(record.timestamp)));
      item.appendChild(head);

      var routeParts = [];
      if (privateAddressee) {
        routeParts.push(fromText ? fromText + " → " + privateAddressee : privateAddressee);
      } else if (!isMicE && record.to && RC.aprsDevices) {
        routeParts.push(t("signalLog.device", {
          name: RC.aprsDevices.deviceLabel(record.to)
        }));
      }
      if (record.path) routeParts.push(record.path);
      if (routeParts.length) {
        item.appendChild(node("div", "desk-signal-route", routeParts.join("  ·  ")));
      }
      item.appendChild(node("div", "desk-signal-summary", signalDisplaySummary(record)));
      var rawEl = document.createElement("pre");
      rawEl.className = "desk-signal-raw";
      rawEl.hidden = true;
      item.appendChild(rawEl);
      item.__record = record;

      var press = { x: 0, y: 0, timer: null };
      var suppressClick = false;
      var lastClick = { time: 0, x: 0, y: 0 };
      function cancelPress() {
        if (press.timer) clearTimeout(press.timer);
        press.timer = null;
      }
      item.addEventListener("pointerdown", function (event) {
        if (event.button != null && event.button !== 0) return;
        if (event.target.closest && event.target.closest("button")) return;
        cancelPress();
        suppressClick = false;
        press.x = event.clientX;
        press.y = event.clientY;
        press.timer = setTimeout(function () {
          cancelPress();
          suppressClick = true;
          openRecordMenu(record, { x: press.x, y: press.y });
        }, 480);
      });
      item.addEventListener("pointermove", function (event) {
        if (!press.timer) return;
        if (Math.abs(event.clientX - press.x) > 8 || Math.abs(event.clientY - press.y) > 8) cancelPress();
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (type) {
        item.addEventListener(type, cancelPress);
      });
      item.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        cancelPress();
        openRecordMenu(record, { x: event.clientX, y: event.clientY });
      });
      item.addEventListener("click", function (event) {
        if (event.target.closest && event.target.closest("button")) return;
        if (suppressClick) {
          suppressClick = false;
          return;
        }
        if (record.raw) toggleExpanded(record);
        var now = Date.now();
        if (now - lastClick.time < 350 &&
            Math.abs(event.clientX - lastClick.x) < 14 &&
            Math.abs(event.clientY - lastClick.y) < 14) {
          lastClick.time = 0;
          copyRecord(record);
        } else {
          lastClick = { time: now, x: event.clientX, y: event.clientY };
        }
      });
      item.addEventListener("dblclick", function (event) {
        event.preventDefault();
      });

      syncRaw(item, record);
      return item;
    }

    function appendNextPage() {
      if (renderedCount >= visibleCache.length) {
        listMore.hidden = true;
        return;
      }
      var end = Math.min(renderedCount + SIGNAL_BATCH_SIZE, visibleCache.length);
      var fragment = document.createDocumentFragment();
      for (; renderedCount < end; renderedCount += 1) {
        var record = visibleCache[renderedCount];
        var item = makeItem(record);
        itemsById[record.id] = item;
        fragment.appendChild(item);
      }
      list.appendChild(fragment);
      var hasMore = renderedCount < visibleCache.length;
      listMore.hidden = !hasMore;
      if (hasMore && signalListObserver) {
        signalListObserver.unobserve(listMore);
        signalListObserver.observe(listMore);
      }
    }

    listMore.addEventListener("click", appendNextPage);
    if (typeof IntersectionObserver === "function") {
      signalListObserver = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i += 1) {
          if (entries[i].isIntersecting) {
            appendNextPage();
            break;
          }
        }
      }, { root: el.settingsSubBody, rootMargin: "320px 0px" });
      signalListObserver.observe(listMore);
    }

    function updateCount() {
      if (signalRegexInvalid) {
        countEl.textContent = t("signalLog.search.regex.invalid");
        return;
      }
      if (!signalHasActiveFilter() && !signalQuery) {
        countEl.textContent = t("signalLog.count", { count: signals.length });
        return;
      }
      countEl.textContent = t("signalLog.count.filtered", {
        shown: signals.filter(signalMatches).length,
        total: signals.length
      });
    }

    function paintList() {
      var visible = signals.filter(signalMatches);
      visibleCache = visible;
      renderedCount = 0;
      itemsById = {};
      clear(list);
      appendNextPage();
      empty.textContent = signalRegexInvalid
        ? t("signalLog.search.regex.invalid")
        : t(signals.length ? "signalLog.empty.filtered" : "signalLog.empty");
      empty.hidden = visible.length > 0;
      updateCount();
    }

    function renderFilters() {
      clear(filterChips);
      SIGNAL_FILTER_TAGS.forEach(function (tag) {
        var state = signalTagStates[tag] || "none";
        var label = signalFilterAriaLabel(tag);
        var button = node("button",
          "desk-signal-filter" + (state === "excluded" ? " is-excluded" : ""),
          t("signalLog.filter." + tag));
        button.type = "button";
        button.setAttribute("data-state", state);
        button.setAttribute("aria-pressed", String(state === "selected"));
        button.setAttribute("aria-label", label);
        button.title = label;
        button.addEventListener("click", function () {
          toggleSignalTag(tag);
          renderFilters();
          paintList();
        });
        filterChips.appendChild(button);
      });
    }

    signalView = {
      paintList: paintList,
      updateCount: updateCount,
      syncRawAll: syncAllRaw,
      prepend: function (record) {
        var item = makeItem(record);
        itemsById[record.id] = item;
        list.insertBefore(item, list.firstChild);
        visibleCache.unshift(record);
        renderedCount += 1;
        listMore.hidden = renderedCount >= visibleCache.length;
        if (!listMore.hidden && signalListObserver) {
          signalListObserver.unobserve(listMore);
          signalListObserver.observe(listMore);
        }
        empty.hidden = true;
      },
      updateRecord: function (record) {
        var visibleIndex = -1;
        for (var i = 0; i < visibleCache.length; i += 1) {
          if (visibleCache[i].id === record.id) { visibleIndex = i; break; }
        }
        var nowMatches = signalMatches(record);
        var wasVisible = visibleIndex >= 0;
        if (wasVisible && nowMatches) visibleCache[visibleIndex] = record;
        if (wasVisible !== nowMatches) {
          signalView.repaintPreservingScroll();
          return;
        }
        if (!nowMatches) return;
        var item = itemsById[record.id];
        if (item) {
          var nextItem = makeItem(record);
          itemsById[record.id] = nextItem;
          if (item.parentNode) item.parentNode.replaceChild(nextItem, item);
        }
      },
      repaintPreservingScroll: function () {
        var top = el.settingsSubBody.scrollTop;
        paintList();
        el.settingsSubBody.scrollTop = top;
      }
    };

    el.settingsSubBody.appendChild(tools);
    el.settingsSubBody.appendChild(list);
    el.settingsSubBody.appendChild(listMore);
    el.settingsSubBody.appendChild(empty);
    renderFilters();
    paintList();
  }

  function openCustomSourceForm(source) {
    var editing = !!source;
    var testedUrl = "";
    var testedLabelUrl = "";
    openForm(editing ? t("settings.map.custom.title_edit") : t("settings.map.custom.title_add"), [
      {
        key: "name",
        label: t("settings.map.custom.name"),
        value: editing ? source.name : "",
        placeholder: t("settings.map.custom.name.placeholder"),
        maxLength: 10
      },
      {
        key: "urlTemplate",
        label: t("settings.map.custom.url"),
        value: editing ? source.urlTemplate : "",
        placeholder: t("settings.map.custom.url.placeholder")
      },
      {
        key: "labelUrlTemplate",
        label: t("settings.map.custom.label_url"),
        value: editing ? (source.labelUrlTemplate || "") : "",
        placeholder: t("settings.map.custom.label_url.placeholder")
      },
      {
        key: "datum",
        label: t("settings.map.custom.datum"),
        type: "select",
        value: editing && (source.datum === "gcj02" || source.datum === "bd09")
          ? source.datum : "wgs84",
        options: [
          { value: "wgs84", label: t("settings.map.custom.datum.wgs84") },
          { value: "gcj02", label: t("settings.map.custom.datum.gcj02") },
          { value: "bd09", label: t("settings.map.custom.datum.bd09") }
        ],
        hint: t("settings.map.custom.datum.hint")
      }
    ], function (values) {
      var payload = {
        customAction: "save",
        source: {
          id: editing ? source.id : null,
          name: String(values.name || "").trim(),
          urlTemplate: String(values.urlTemplate || "").trim(),
          labelUrlTemplate: String(values.labelUrlTemplate || "").trim(),
          datum: values.datum || "wgs84"
        }
      };
      if (testedUrl && testedUrl === payload.source.urlTemplate &&
          testedLabelUrl === payload.source.labelUrlTemplate) {
        payload.validatedUrl = testedUrl;
        payload.validatedLabelUrl = testedLabelUrl;
      }
      return RC.bridge.call("map.settings.set", payload).then(function (res) {
        mapSettings = res;
        toast(t("settings.map.custom.saved"));
        renderMap();
        renderMapSettings();
      });
    }, {
      extraButtons: [
        {
          label: t("settings.map.test"),
          onClick: function (values) {
            var url = String(values.urlTemplate || "").trim();
            var labelUrl = String(values.labelUrlTemplate || "").trim();
            var payload = { provider: "custom", urlTemplate: url, labelUrlTemplate: labelUrl };
            if (editing && source.id) payload.customId = source.id;
            return RC.bridge.call("map.provider.test", payload).then(function (res) {
              if (res && res.ok) {
                testedUrl = url;
                testedLabelUrl = labelUrl;
                toast(t("settings.map.test.ok", { ms: res.latencyMs }));
                return RC.bridge.call("map.settings.get").then(function (next) {
                  mapSettings = next;
                  renderMap();
                  renderMapSettings();
                });
              }
              toast(t("settings.map.test.failed", { reason: (res && res.error) || "unknown" }));
            });
          }
        },
        editing ? {
          label: t("settings.map.custom.delete"),
          className: "desk-danger",
          onClick: function () {
            closeForm();
            openConfirm(t("settings.map.custom.delete_title"), t("settings.map.custom.delete_message"), function () {
              return RC.bridge.call("map.settings.set", {
                customAction: "delete", providerId: source.id
              }).then(function (res) {
                mapSettings = res;
                if (desktopOfflineProvider === source.id) desktopOfflineProvider = null;
                renderMap();
                renderMapSettings();
                toast(t("settings.map.custom.deleted"));
              });
            });
          }
        } : null
      ].filter(Boolean)
    });
  }

  function renderMapSettings() {
    clear(el.settingsSubBody);

    // 底图与 Key
    var providerGroup = buildSettingsGroup(t("desktop.settings.group.map"), [
      [t("desktop.settings.mapSource"), t("desktop.settings.mapSourcePhone")],
      [t("desktop.settings.mapProvider"), desktopProviderLabel(desktopResolveMapMode())]
    ]);

    el.settingsSubBody.appendChild(providerGroup);

    if (mapSettings) {
      // 天地图：关闭时收起，不显示 Key 与离线开关（与手机端一致）
      var tianditu = mapSettings.providers.tianditu;
      var expanded = !!tianditu.enabled || tiandituExpandedLocal;
      var tdtGroup = buildSettingsGroup(t("settings.map.group.tianditu"), []);
      tdtGroup.appendChild(buildSwitchRow(t("desktop.settings.mapTianditu"), !!tianditu.enabled, function (next, report) {
        if (next && !tianditu.hasKey) {
          tiandituExpandedLocal = true;
          renderMapSettings();
          toast(t("settings.map.key.required"));
          report(true);
          return;
        }
        if (!next) tiandituExpandedLocal = false;
        RC.bridge.call("map.settings.set", { provider: "tianditu", enabled: next })
          .then(function (res) {
            mapSettings = res;
            renderMap();
            renderMapSettings();
            report(true);
          })
          .catch(function (err) { report(false, writeError(err)); });
      }));

      if (expanded) {
        var keyInput = document.createElement("input");
        keyInput.type = "password";
        keyInput.placeholder = tianditu.hasKey ? t("desktop.settings.mapKeySet") : "";
        tdtGroup.appendChild(buildEditRow(t("desktop.settings.mapKey"), keyInput, function (control, report) {
          var value = control.value.trim();
          if (!value) {
            report(false, t("desktop.settings.mapKeyRequired"));
            return;
          }
          RC.bridge.call("map.settings.set", { key: value })
            .then(function (res) {
              mapSettings = res;
              control.value = "";
              renderMapSettings();
              report(true);
            })
            .catch(function (err) { report(false, writeError(err)); });
        }));

        // 审图号属于天地图底图，只在天地图展开时显示
        var approvalRow = node("div", "desk-setting-row");
        approvalRow.appendChild(node("span", "desk-setting-label", t("settings.map.approval")));
        var approvalText = approval && approval.approvalNumber
          ? approval.approvalNumber + (approval.approvalDescription ? " - " + approval.approvalDescription : "")
          : t("settings.map.approval.unavailable");
        approvalRow.appendChild(node("span", "desk-setting-value map-approval-value", approvalText));
        var refreshBtn = node("button", "desk-msg-action", t("settings.map.approval.refresh"));
        refreshBtn.type = "button";
        refreshBtn.addEventListener("click", function () {
          RC.bridge.call("map.approval.get", { refresh: true }).then(function (res) {
            approval = res;
            renderMapSettings();
            toast(res && res.approvalNumber
              ? t("settings.map.approval.updated", { code: res.approvalNumber })
              : t("settings.map.approval.unavailable"));
          }).catch(function (err) { toast(formErrorText(err)); });
        });
        var approvalField = node("div", "desk-field");
        approvalField.appendChild(refreshBtn);
        approvalRow.appendChild(approvalField);
        tdtGroup.appendChild(approvalRow);

        var offlineUsable = !!tianditu.enabled && !!tianditu.hasKey;
        tdtGroup.appendChild(buildSwitchRow(t("settings.map.offline.enable"),
          !!tianditu.offlineEnabled, function (next, report) {
            RC.bridge.call("map.settings.set", { offlineEnabled: next })
              .then(function (res) {
                mapSettings = res;
                renderMapSettings();
                report(true);
              })
              .catch(function (err) { report(false, writeError(err)); });
          }, {
            disabled: !offlineUsable,
            disabledHint: t("settings.map.offline.enable.need_tianditu"),
            hint: t("settings.map.offline.enable.hint")
          }));
        if (tianditu.offlineEnabled) {
          var tdtOfflineRow = node("button", "desk-setting-row desk-nav-row");
          tdtOfflineRow.type = "button";
          tdtOfflineRow.appendChild(node("span", "desk-setting-label",
            t("settings.map.offline.manage_named", { name: t("settings.map.group.tianditu") })));
          tdtOfflineRow.appendChild(node("span", "desk-row-arrow", "›"));
          tdtOfflineRow.addEventListener("click", function () {
            openOfflineSettings("tianditu");
          });
          tdtGroup.appendChild(tdtOfflineRow);
        }
      }
      el.settingsSubBody.appendChild(tdtGroup);

      // 自定义图源：分组标题（名称 + 自定义地图 + 启用开关）、启用后展开管理行
      desktopCustomSources().forEach(function (source) {
        var customGroup = node("div", "desk-settings-group");
        var titleBar = node("div", "desk-settings-title desk-map-group-head");

        var titleBtn = node("button", "desk-map-group-title");
        titleBtn.type = "button";
        titleBtn.appendChild(node("span", "desk-map-group-name", source.name));
        titleBtn.appendChild(node("span", "desk-map-group-badge", t("settings.map.custom.badge")));
        titleBtn.appendChild(node("span", "desk-row-arrow", "›"));
        titleBtn.addEventListener("click", function () {
          openCustomSourceForm(source);
        });
        titleBar.appendChild(titleBtn);
        customGroup.appendChild(titleBar);

        // 启用开关单独成行，对齐其它带开关的设置分组
        customGroup.appendChild(buildSwitchRow(t("settings.map.custom.enable"), !!source.enabled, function (next, report) {
          RC.bridge.call("map.settings.set", {
            customAction: "setEnabled", providerId: source.id, enabled: next
          }).then(function (res) {
            mapSettings = res;
            renderMap();
            renderMapSettings();
            report(true);
          }).catch(function (err) { report(false, writeError(err)); });
        }, {
          disabled: !source.validatedAt && !source.enabled,
          disabledHint: t("settings.map.custom.need_test")
        }));

        if (source.enabled) {
          customGroup.appendChild(buildSwitchRow(t("settings.map.offline.enable"), !!source.offlineEnabled, function (next, report) {
            RC.bridge.call("map.settings.set", {
              customAction: "setOfflineEnabled", providerId: source.id, offlineEnabled: next
            }).then(function (res) {
              mapSettings = res;
              renderMap();
              renderMapSettings();
              report(true);
            }).catch(function (err) { report(false, writeError(err)); });
          }, {
            hint: t("settings.map.offline.enable.hint")
          }));
          if (source.offlineEnabled) {
            var manageRow = node("button", "desk-setting-row desk-nav-row");
            manageRow.type = "button";
            manageRow.appendChild(node("span", "desk-setting-label",
              t("settings.map.offline.manage_named", { name: source.name })));
            manageRow.appendChild(node("span", "desk-row-arrow", "›"));
            manageRow.addEventListener("click", function () {
              openOfflineSettings(source.id);
            });
            customGroup.appendChild(manageRow);
          }
        }
        var datumKey = "settings.map.custom.datum." +
          (source.datum === "gcj02" || source.datum === "bd09" ? source.datum : "wgs84");
        var host = "—";
        try { host = new URL(String(source.urlTemplate || "")).host || "—"; } catch (e) { /* 非法 URL 兜底 */ }
        var metaText = "";
        if (source.labelUrlTemplate) {
          var labelHost = "—";
          try { labelHost = new URL(String(source.labelUrlTemplate)).host || "—"; } catch (e) { /* 非法 URL 兜底 */ }
          metaText = t("settings.map.custom.source_meta_label", {
            host: host, labelHost: labelHost, datum: t(datumKey)
          });
        } else {
          metaText = t("settings.map.custom.source_meta", { host: host, datum: t(datumKey) });
        }
        customGroup.appendChild(node("div", "desk-setting-note", metaText + " · " +
          t("settings.map.custom.note")));
        el.settingsSubBody.appendChild(customGroup);
      });

      // 新增自定义图源：二级弹窗输入，不在菜单内堆表单（对齐移动端）
      var addCustomGroup = buildSettingsGroup(t("settings.map.custom.add"), []);
      var addCustomRow = node("button", "desk-setting-row desk-nav-row");
      addCustomRow.type = "button";
      addCustomRow.appendChild(node("span", "desk-setting-label", t("settings.map.custom.add")));
      addCustomRow.appendChild(node("span", "desk-row-arrow", "›"));
      addCustomRow.addEventListener("click", function () {
        openCustomSourceForm(null);
      });
      addCustomGroup.appendChild(addCustomRow);
      el.settingsSubBody.appendChild(addCustomGroup);
    }

  }

  var OFFLINE_NATION_BBOX = { west: 73.5, south: 18.2, east: 135.1, north: 53.6 };

  function offlineNationLayersKey(provider, layers) {
    return provider + "|" + layers.join(",");
  }

  function loadOfflineNationEstimate(provider, layers) {
    var key = offlineNationLayersKey(provider, layers);
    if ((offlineNationEstimate && offlineNationEstimate.key === key) ||
        offlineNationEstimatePending === key) return;
    offlineNationEstimatePending = key;
    RC.bridge.call("map.cache.estimate", {
      provider: provider, bbox: OFFLINE_NATION_BBOX,
      minZoom: 3, maxZoom: 7, layers: layers
    }).then(function (res) {
      if (offlineNationEstimatePending !== key) return;
      offlineNationEstimatePending = "";
      offlineNationEstimate = Object.assign({ key: key }, res || {});
      if (settingsPath === "map-offline" && desktopOfflineProvider === provider) {
        renderMapOfflineSettings();
      }
    }).catch(function () {
      if (offlineNationEstimatePending === key) offlineNationEstimatePending = "";
    });
  }

  function isOfflineNationRegion(region) {
    return !!region && (region.name === t("settings.map.offline.nationwide") ||
      (region.minZoom === 3 && region.maxZoom === 7));
  }

  function pickOfflineNationRegion(regions) {
    return regions.slice().sort(function (a, b) {
      var aActive = a.status === "running" || a.status === "queued";
      var bActive = b.status === "running" || b.status === "queued";
      if (aActive !== bActive) return aActive ? -1 : 1;
      if ((b.done || 0) !== (a.done || 0)) return (b.done || 0) - (a.done || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    })[0] || null;
  }

  function offlineRegionStatusText(status) {
    var map = {
      running: "map.offline.status.running",
      paused: "map.offline.status.paused",
      queued: "map.offline.status.queued",
      completed: "map.offline.status.completed",
      cancelled: "map.offline.status.cancelled",
      failed: "map.offline.status.failed",
      paused_quota: "map.offline.paused_quota",
      paused_space: "map.offline.paused_space"
    };
    return t(map[status] || "map.offline.status.running");
  }

  function buildOfflineRegionActions(region, provider) {
    var fieldBox = node("div", "desk-field");
    if (region.status === "running" || region.status === "queued") {
      var pause = node("button", "desk-msg-action", t("desktop.settings.mapPause"));
      pause.type = "button";
      pause.addEventListener("click", function () {
        RC.bridge.call("map.cache.cancel", { regionId: region.id }).then(function () {
          return refreshOfflinePageData(provider);
        }).catch(function (err) { toast(formErrorText(err)); });
      });
      fieldBox.appendChild(pause);
    } else if (["paused", "paused_quota", "paused_space", "cancelled", "failed"].indexOf(region.status) >= 0) {
      var resume = node("button", "desk-msg-action", t("desktop.settings.mapResume"));
      resume.type = "button";
      resume.addEventListener("click", function () {
        RC.bridge.call("map.cache.resume", { regionId: region.id }).then(function () {
          return refreshOfflinePageData(provider);
        }).catch(function (err) { toast(formErrorText(err)); });
      });
      fieldBox.appendChild(resume);
    }
    var del = node("button", "desk-msg-action", t("desktop.message.delete"));
    del.type = "button";
    del.addEventListener("click", function () {
      RC.bridge.call("map.cache.delete", { regionId: region.id }).then(function () {
        return refreshOfflinePageData(provider);
      }).catch(function (err) { toast(formErrorText(err)); });
    });
    fieldBox.appendChild(del);
    return fieldBox;
  }

  function buildOfflineNationRow(provider, region, layers) {
    var row = node("div", "desk-setting-row");
    var labelWrap = node("div", "desk-setting-label-wrap");
    labelWrap.appendChild(node("span", "desk-setting-label", t("settings.map.offline.nationwide")));
    var desc = (region ? offlineRegionStatusText(region.status) + " · " : "") +
      t("settings.map.offline.nationwide.hint");
    labelWrap.appendChild(node("div", "desk-setting-desc", desc));
    row.appendChild(labelWrap);
    if (region) {
      var pct = region.tiles ? Math.round(((region.done || 0) / region.tiles) * 100) : 0;
      row.appendChild(node("span", "desk-setting-value",
        t("desktop.settings.mapRegionState", { pct: pct, mb: (region.bytes / (1024 * 1024)).toFixed(1) })));
      row.appendChild(buildOfflineRegionActions(region, provider));
      return row;
    }
    var key = offlineNationLayersKey(provider, layers);
    var estimate = offlineNationEstimate && offlineNationEstimate.key === key ? offlineNationEstimate : null;
    row.appendChild(node("span", "desk-setting-value", estimate
      ? t("map.offline.tiles", { count: estimate.tiles }) + " · " + formatBytes(estimate.bytes)
      : "z3–z7"));
    var fieldBox = node("div", "desk-field");
    var download = node("button", "desk-msg-action", t("settings.map.offline.download"));
    download.type = "button";
    download.addEventListener("click", function () {
      download.disabled = true;
      RC.bridge.call("map.cache.download", {
        provider: provider,
        regionName: t("settings.map.offline.nationwide"),
        bbox: OFFLINE_NATION_BBOX,
        minZoom: 3,
        maxZoom: 7,
        layers: layers
      }).then(function () {
        toast(t("desktop.settings.mapQueued"));
        return refreshOfflinePageData(provider);
      }).catch(function (err) {
        download.disabled = false;
        toast(formErrorText(err));
      });
    });
    fieldBox.appendChild(download);
    row.appendChild(fieldBox);
    return row;
  }

  function offlineProviderTitle(provider) {
    if (provider === "tianditu") return t("settings.map.offline.manage");
    var source = desktopCustomSource(provider);
    return t("settings.map.offline.manage_named", { name: source ? source.name : provider });
  }

  function offlineProviderValid(provider) {
    if (!provider || !mapSettings) return false;
    if (provider === "tianditu") {
      return !!(mapSettings.providers.tianditu.enabled && mapSettings.providers.tianditu.offlineEnabled);
    }
    var source = desktopCustomSource(provider);
    return !!(source && source.enabled && source.offlineEnabled);
  }

  function openOfflineSettings(provider) {
    if (!offlineProviderValid(provider)) return;
    desktopOfflineProvider = provider;
    offlinePageData = null;
    offlineEstimateInfo = null;
    offlineNationEstimate = null;
    offlineNationEstimatePending = "";
    offlineIncludeLabels = true;
    mapSel = { province: "", city: "", district: "", min: 12, max: 14 };
    regionLevels = { province: [], city: [], district: [] };
    openSettings("map-offline");
    refreshOfflinePageData(provider);
  }

  function refreshOfflinePageData(provider) {
    return RC.bridge.call("map.cache.list", { provider: provider }).then(function (res) {
      if (settingsPath !== "map-offline" || desktopOfflineProvider !== provider) return;
      var firstLoad = !offlinePageData;
      offlinePageData = res || {};
      offlineRegions = (res && res.regions) || [];
      mapQuota = (res && res.quota) || mapQuota;
      if (firstLoad && !regionLevels.province.length) {
        return loadRegionLevel("province", "").then(function () {
          if (settingsPath === "map-offline" && desktopOfflineProvider === provider) renderMapOfflineSettings();
        });
      }
      renderMapOfflineSettings();
    }).catch(function (err) {
      if (settingsPath === "map-offline") {
        clear(el.settingsSubBody);
        el.settingsSubBody.appendChild(node("div", "desk-empty", formErrorText(err)));
      }
    });
  }

  function renderMapOfflineSettings() {
    var provider = desktopOfflineProvider;
    if (!provider) return;
    if (offlinePageData && !offlineProviderValid(provider)) {
      desktopOfflineProvider = null;
      openSettings("map");
      return;
    }
    el.pageTitle.textContent = offlineProviderTitle(provider);
    el.pageMeta.textContent = "";
    clear(el.settingsSubBody);
    if (!offlinePageData) {
      el.settingsSubBody.appendChild(node("div", "desk-empty", "…"));
      return;
    }

    var data = offlinePageData;
    var offlineCustomSource = provider === "tianditu" ? null : desktopCustomSource(provider);
    var hasCustomLabelLayer = !!(offlineCustomSource && offlineCustomSource.labelUrlTemplate);
    var supportsLayerToggle = provider === "tianditu" || hasCustomLabelLayer;
    var offlineLayers;
    if (provider === "tianditu") {
      offlineLayers = offlineIncludeLabels ? ["vec", "cva"] : ["vec"];
    } else {
      offlineLayers = (hasCustomLabelLayer && offlineIncludeLabels) ? ["tile", "label"] : ["tile"];
    }
    loadOfflineNationEstimate(provider, offlineLayers);
    var summary = buildSettingsGroup(t("settings.map.offline.title"), [
      [t("settings.map.offline.used"), formatBytes(data.totalBytes || 0)],
      [t("settings.map.offline.free"), formatBytes(data.freeBytes || 0)],
      [t("settings.map.offline.capacity"), formatBytes(data.capacityBytes || 0)]
    ]);
    el.settingsSubBody.appendChild(summary);

    if (supportsLayerToggle) {
      var layerGroup = buildSettingsGroup(t("map.offline.layers"), []);
      var layerRow = node("div", "desk-setting-row");
      layerRow.appendChild(node("span", "desk-setting-label", t("map.offline.layers")));
      var layerField = node("div", "desk-field");
      [
        { value: true, key: "settings.map.offline.layers.all" },
        { value: false, key: "settings.map.offline.layers.vec" }
      ].forEach(function (item) {
        var layerBtn = node("button", "desk-chip desk-offline-quota-chip", t(item.key));
        layerBtn.type = "button";
        layerBtn.setAttribute("aria-pressed", String(offlineIncludeLabels === item.value));
        layerBtn.addEventListener("click", function () {
          offlineIncludeLabels = item.value;
          offlineEstimateInfo = null;
          renderMapOfflineSettings();
        });
        layerField.appendChild(layerBtn);
      });
      layerRow.appendChild(layerField);
      layerGroup.appendChild(layerRow);
      el.settingsSubBody.appendChild(layerGroup);
    }

    // 每日额度：仅天地图需要；自定义图源离线下载不计额度
    if (provider === "tianditu") {
      var quota = mapQuota || data.quota || { dailyBudget: data.dailyBudget || 5000 };
      var quotaGroup = buildSettingsGroup(t("settings.map.offline.quota"), []);
      var quotaRow = node("div", "desk-setting-row");
      quotaRow.appendChild(node("span", "desk-setting-label", t("desktop.settings.mapQuota")));
      var quotaField = node("div", "desk-field");
      [5000, 10000, 3000000].forEach(function (value) {
        var btn = node("button", "desk-chip desk-offline-quota-chip",
          value === 3000000 ? t("settings.map.offline.budget.enterprise") : value.toLocaleString("en-US"));
        btn.type = "button";
        btn.setAttribute("aria-pressed", String((quota.dailyBudget || 0) === value));
        btn.addEventListener("click", function () {
          RC.bridge.call("map.cache.setQuota", { dailyBudget: value }).then(function () {
            mapQuota = Object.assign({}, mapQuota || {}, { dailyBudget: value });
            return refreshOfflinePageData(provider);
          }).catch(function (err) { toast(formErrorText(err)); });
        });
        quotaField.appendChild(btn);
      });
      quotaRow.appendChild(quotaField);
      quotaGroup.appendChild(quotaRow);
      el.settingsSubBody.appendChild(quotaGroup);
    }

    // 新增离线区域
    var addGroup = buildSettingsGroup(t("desktop.settings.mapAdd"), []);
    addGroup.appendChild(buildRegionSelectRow(t("desktop.settings.mapProvince"), "province", ""));
    addGroup.appendChild(buildRegionSelectRow(t("desktop.settings.mapCity"), "city", mapSel.province));
    addGroup.appendChild(buildRegionSelectRow(t("desktop.settings.mapDistrict"), "district", mapSel.city));

    var zoomMin = document.createElement("input");
    zoomMin.type = "number";
    zoomMin.min = "10";
    zoomMin.max = "16";
    zoomMin.value = String(mapSel.min);
    addGroup.appendChild(buildEditRow(t("desktop.settings.mapMinZoom"), zoomMin, function (control, report) {
      mapSel.min = Math.max(10, Math.min(16, parseInt(control.value, 10) || 12));
      control.value = String(mapSel.min);
      offlineEstimateInfo = null;
      report(true);
    }));

    var zoomMax = document.createElement("input");
    zoomMax.type = "number";
    zoomMax.min = "10";
    zoomMax.max = "16";
    zoomMax.value = String(mapSel.max);
    addGroup.appendChild(buildEditRow(t("desktop.settings.mapMaxZoom"), zoomMax, function (control, report) {
      mapSel.max = Math.max(10, Math.min(16, parseInt(control.value, 10) || 14));
      control.value = String(mapSel.max);
      offlineEstimateInfo = null;
      report(true);
    }));

    var actions = node("div", "desk-toolbar");
    var estimateBtn = node("button", "", t("desktop.settings.mapEstimate"));
    estimateBtn.type = "button";
    estimateBtn.addEventListener("click", function () {
      var code = mapSel.district || mapSel.city || mapSel.province;
      if (!code) {
        toast(t("desktop.settings.mapPickRegion"));
        return;
      }
      RC.bridge.call("map.cache.estimate", {
        provider: provider, regionCode: code, layers: offlineLayers,
        minZoom: mapSel.min, maxZoom: mapSel.max
      }).then(function (info) {
        offlineEstimateInfo = info;
        renderMapOfflineSettings();
        toast(t(provider === "tianditu"
          ? "desktop.settings.mapEstimateResult"
          : "desktop.settings.mapEstimateResultNoQuota", {
          tiles: info.tiles, mb: (info.bytes / (1024 * 1024)).toFixed(1), days: info.days
        }));
      }).catch(function (err) { toast(formErrorText(err)); });
    });
    actions.appendChild(estimateBtn);

    var downloadBtn = node("button", "", t("desktop.settings.mapDownload"));
    downloadBtn.type = "button";
    downloadBtn.addEventListener("click", function () {
      var code = mapSel.district || mapSel.city || mapSel.province;
      if (!code) {
        toast(t("desktop.settings.mapPickRegion"));
        return;
      }
      RC.bridge.call("map.cache.download", {
        provider: provider, regionCode: code, layers: offlineLayers,
        minZoom: mapSel.min, maxZoom: mapSel.max
      }).then(function () {
        toast(t("desktop.settings.mapQueued"));
        return refreshOfflinePageData(provider);
      }).catch(function (err) { toast(formErrorText(err)); });
    });
    actions.appendChild(downloadBtn);
    addGroup.appendChild(actions);

    if (offlineEstimateInfo) {
      addGroup.appendChild(node("div", "desk-setting-row", ""));
      addGroup.lastChild.appendChild(node("span", "desk-setting-label", t(provider === "tianditu"
        ? "desktop.settings.mapEstimateInfo"
        : "desktop.settings.mapEstimateInfoNoQuota", {
        tiles: offlineEstimateInfo.tiles,
        mb: (offlineEstimateInfo.bytes / (1024 * 1024)).toFixed(1),
        reuse: offlineEstimateInfo.reusable,
        days: offlineEstimateInfo.days
      })));
    }
    el.settingsSubBody.appendChild(addGroup);

    // 已下载区域：全国基础层固定第一行；历史多条同范围记录只展示一条
    var listGroup = buildSettingsGroup(t("desktop.settings.mapRegions"), []);
    var providerRegions = offlineRegions.filter(function (region) { return region.provider === provider; });
    var nationRegion = pickOfflineNationRegion(providerRegions.filter(isOfflineNationRegion));
    var otherRegions = providerRegions.filter(function (region) { return !isOfflineNationRegion(region); });
    listGroup.appendChild(buildOfflineNationRow(provider, nationRegion, offlineLayers));
    otherRegions.forEach(function (region) {
      var row = node("div", "desk-setting-row");
      var label = node("span", "desk-setting-label", region.name || region.id);
      row.appendChild(label);
      var pct = region.tiles ? Math.round(((region.done || 0) / region.tiles) * 100) : 0;
      row.appendChild(node("span", "desk-setting-value",
        t("desktop.settings.mapRegionState", { pct: pct, mb: (region.bytes / (1024 * 1024)).toFixed(1) })));
      row.appendChild(buildOfflineRegionActions(region, provider));
      listGroup.appendChild(row);
    });
    if (providerRegions.length) {
      var listBar = node("div", "desk-toolbar");
      var clearAll = node("button", "desk-danger", t("desktop.settings.mapClearAll"));
      clearAll.type = "button";
      clearAll.addEventListener("click", function () {
        openConfirm(t("desktop.settings.mapClearAll"), t("desktop.settings.mapClearConfirm"), function () {
          return RC.bridge.call("map.cache.clear", { provider: provider }).then(function () {
            return refreshOfflinePageData(provider);
          }).then(function () {
            toast(t("desktop.settings.mapCleared"));
          });
        });
      });
      listBar.appendChild(clearAll);
      listGroup.appendChild(listBar);
    }
    el.settingsSubBody.appendChild(listGroup);
  }

  function buildRegionSelectRow(label, level, parentCode) {
    var select = document.createElement("select");
    select.appendChild(new Option(t("desktop.settings.mapAny"), ""));
    regionLevels[level].forEach(function (item) {
      var option = new Option(item.name, item.code);
      if (mapSel[level] === item.code) option.selected = true;
      select.appendChild(option);
    });

    var row = node("div", "desk-setting-row");
    row.appendChild(node("span", "desk-setting-label", label));
    var field = node("div", "desk-field");
    field.appendChild(select);
    row.appendChild(field);

    select.addEventListener("change", function () {
      mapSel[level] = select.value;
      offlineEstimateInfo = null;
      if (level === "province") {
        mapSel.city = "";
        mapSel.district = "";
        regionLevels.city = [];
        regionLevels.district = [];
        loadRegionLevel("city", select.value).then(renderMapOfflineSettings);
        return;
      }
      if (level === "city") {
        mapSel.district = "";
        regionLevels.district = [];
        loadRegionLevel("district", select.value).then(renderMapOfflineSettings);
        return;
      }
      renderMapOfflineSettings();
    });
    return row;
  }

  function loadRegionLevel(level, parentCode) {
    if (parentCode == null) {
      regionLevels[level] = [];
      return Promise.resolve();
    }
    var parentName = "";
    if (parentCode) {
      [regionLevels.province, regionLevels.city, regionLevels.district].forEach(function (list) {
        (list || []).forEach(function (item) {
          if (item.code === parentCode) parentName = item.name;
        });
      });
    }
    return RC.bridge.call("map.cache.regions", {
      provider: desktopOfflineProvider || "tianditu",
      parentCode: parentCode,
      parentName: parentName
    })
      .then(function (res) {
        regionLevels[level] = res.items || [];
      }).catch(function () {
        regionLevels[level] = [];
      });
  }

  function renderPermissions() {
    clear(el.settingsSubBody);
    if (!permissions.length) {
      el.settingsSubBody.appendChild(node("div", "desk-empty", t("desktop.settings.permissions.unknown")));
      return;
    }
    var group = buildSettingsGroup(t("desktop.settings.group.permissions"), []);
    permissions.forEach(function (item) {
      var row = node("div", "desk-setting-row");
      row.appendChild(node("span", "desk-setting-label", t("permission." + item.id)));
      var value = node("span", "desk-setting-value");
      var tag = node("span", "desk-tag", item.status === "granted"
        ? t("desktop.settings.permissions.granted")
        : item.status === "unavailable"
          ? t("desktop.settings.permissions.unavailable")
          : t("desktop.settings.permissions.denied"));
      tag.dataset.tone = item.status === "granted" ? "ok" : item.status === "unavailable" ? "" : "live";
      value.appendChild(tag);
      row.appendChild(value);
      group.appendChild(row);
    });
    el.settingsSubBody.appendChild(group);

    var hint = node("div", "desk-setting-hint");
    hint.textContent = t("desktop.settings.permissions.hint");
    el.settingsSubBody.appendChild(hint);
  }

  function renderLegal() {
    clear(el.settingsSubBody);
    var rows = [
      [t("desktop.settings.legalVersion"), legalState ? legalState.version : "—"],
      [t("desktop.settings.legalStatus"), legalState && legalState.accepted
        ? t("desktop.settings.accepted") : t("desktop.settings.notAccepted")]
    ];
    if (legalState && legalState.acceptedAt) {
      rows.push([t("desktop.settings.legalAcceptedAt"), formatTime(legalState.acceptedAt)]);
    }
    el.settingsSubBody.appendChild(buildSettingsGroup(t("desktop.settings.legal"), rows));

    var actions = node("div", "desk-toolbar");
    var view = node("button", "", t("desktop.settings.legalView"));
    view.type = "button";
    actions.appendChild(view);

    if (legalState && legalState.accepted) {
      var withdraw = node("button", "desk-danger", t("desktop.settings.legalWithdraw"));
      withdraw.type = "button";
      withdraw.addEventListener("click", function () {
        openConfirm(t("desktop.settings.legalWithdraw"), t("desktop.settings.legalWithdrawConfirm"), function () {
          return RC.bridge.call("legal.withdraw").then(function () {
            toast(t("desktop.settings.legalWithdrawn"));
            loadSettings();
          });
        });
      });
      actions.appendChild(withdraw);
    } else {
      var accept = node("button", "", t("desktop.settings.demoAccept"));
      accept.type = "button";
      accept.addEventListener("click", function () {
        RC.bridge.call("legal.getState").then(function (state) {
          return RC.bridge.call("legal.accept", { version: state.version });
        }).then(function () {
          loadSettings();
        }).catch(function () {});
      });
      actions.appendChild(accept);
    }
    el.settingsSubBody.appendChild(actions);

    var doc = node("div", "desk-legal-doc");
    doc.hidden = true;
    for (var i = 1; i <= 12; i++) {
      var titleKey = "legal.section." + i + ".title";
      var bodyKey = "legal.section." + i + ".body";
      var title = t(titleKey);
      if (title === titleKey) break;
      doc.appendChild(node("h4", "", title));
      doc.appendChild(node("p", "", t(bodyKey)));
    }
    view.addEventListener("click", function () {
      doc.hidden = !doc.hidden;
      view.textContent = doc.hidden ? t("desktop.settings.legalView") : t("desktop.settings.legalHide");
    });
    el.settingsSubBody.appendChild(doc);
  }

  function renderQr() {
    clear(el.settingsSubBody);
    var row = node("div", "desk-setting-row");
    row.appendChild(node("span", "desk-setting-label", t("desktop.settings.qrText")));
    var field = node("div", "desk-field");
    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = t("desktop.settings.qrPlaceholder");
    input.maxLength = 120;
    field.appendChild(input);
    var generate = node("button", "desk-msg-action", t("desktop.settings.qrGenerate"));
    generate.type = "button";
    field.appendChild(generate);
    row.appendChild(field);
    el.settingsSubBody.appendChild(row);

    var canvasHost = node("div", "desk-qr-host");
    el.settingsSubBody.appendChild(canvasHost);

    generate.addEventListener("click", function () {
      var text = input.value.trim();
      if (!text) {
        toast(t("desktop.settings.qrEmpty"));
        return;
      }
      if (typeof global.qrcode !== "function") {
        toast(t("desktop.settings.qrUnsupported"));
        return;
      }
      clear(canvasHost);
      var qr = global.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      var count = qr.getModuleCount();
      var cell = 4;
      var margin = 4;
      var size = (count + margin * 2) * cell;
      var canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = "#000";
      for (var r = 0; r < count; r++) {
        for (var c = 0; c < count; c++) {
          if (qr.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
        }
      }
      canvasHost.appendChild(canvas);
    });
  }

  function renderPasscode() {
    clear(el.settingsSubBody);

    var info = buildSettingsGroup(t("desktop.settings.passcode"), [
      [t("desktop.settings.license"),
        config.licenseDeclaredAt ? t("desktop.settings.accepted") : t("desktop.settings.notAccepted")]
    ]);
    el.settingsSubBody.appendChild(info);

    var form = node("div", "desk-setting-row");
    form.appendChild(node("span", "desk-setting-label", t("desktop.settings.passcodeCallsign")));
    var field = node("div", "desk-field");
    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = "BI1STF";
    input.maxLength = 6;
    field.appendChild(input);
    var compute = node("button", "desk-msg-action", t("desktop.settings.passcodeCompute"));
    compute.type = "button";
    field.appendChild(compute);
    form.appendChild(field);
    var hint = node("div", "desk-setting-hint");
    hint.hidden = true;
    form.appendChild(hint);
    el.settingsSubBody.appendChild(form);

    compute.addEventListener("click", function () {
      var callsign = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!callsign) {
        hint.textContent = t("desktop.settings.passcodeRequired");
        hint.hidden = false;
        return;
      }
      RC.bridge.call("aprs.passcode.compute", { callsign: callsign }).then(function (res) {
        hint.hidden = true;
        toast(t("desktop.settings.passcodeResult", { callsign: callsign, code: res.passcode }));
      }).catch(function (err) {
        hint.hidden = false;
        if (err && err.code === "LICENSE_REQUIRED") {
          hint.textContent = t("desktop.settings.licenseRequired");
          var declare = node("button", "desk-msg-action", t("desktop.settings.declareLicense"));
          declare.type = "button";
          declare.addEventListener("click", function () {
            RC.bridge.call("aprs.license.declare", { accepted: true }).then(function () {
              return RC.bridge.call("config.get");
            }).then(function (cfg) {
              config = cfg;
              renderPasscode();
              toast(t("desktop.settings.accepted"));
            }).catch(function (e2) { toast(formErrorText(e2)); });
          });
          hint.appendChild(declare);
          return;
        }
        hint.textContent = formErrorText(err);
      });
    });
  }

  function renderVersion() {
    clear(el.settingsSubBody);
    el.settingsSubBody.appendChild(buildSettingsGroup(t("desktop.settings.version"), [
      [t("desktop.settings.appVersion"), appVersion ? appVersion.appVersion : "—"],
      [t("desktop.settings.appBuild"), appVersion ? String(appVersion.build) : "—"],
      [t("desktop.settings.bridgeVersion"), appVersion ? appVersion.bridgeVersion : "—"]
    ]));
  }

  function renderDesktopInfo() {
    clear(el.settingsSubBody);
    el.settingsSubBody.appendChild(buildSettingsGroup(t("desktop.settings.group.desktop"), [
      [t("desktop.settings.desktopHint"), t("desktop.settings.desktopOnPhone")]
    ]));
  }

  function buildSettingsGroup(title, rows) {
    var group = node("div", "desk-settings-group");
    group.appendChild(node("div", "desk-settings-title", title));
    rows.forEach(function (pair) {
      var row = node("div", "desk-setting-row");
      row.appendChild(node("span", "desk-setting-label", pair[0]));
      row.appendChild(node("span", "desk-setting-value", pair[1]));
      group.appendChild(row);
    });
    return group;
  }

  function buildSwitchRow(label, checked, onChange, opts) {
    var options = opts || {};
    var row = node("div", "desk-setting-row" + (options.className ? " " + options.className : ""));
    if (options.hint) {
      var labelWrap = node("div", "desk-setting-label-wrap");
      labelWrap.appendChild(node("span", "desk-setting-label", label));
      labelWrap.appendChild(node("span", "desk-setting-desc", options.hint));
      row.appendChild(labelWrap);
    } else {
      row.appendChild(node("span", "desk-setting-label", label));
    }
    var btn = node("button", "desk-switch");
    btn.type = "button";
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-checked", String(!!checked));
    btn.setAttribute("aria-label", label);
    if (options.disabled) {
      btn.setAttribute("aria-disabled", "true");
      btn.style.opacity = "0.45";
    }

    var hint = node("div", "desk-setting-hint");
    hint.hidden = true;

    btn.addEventListener("click", function () {
      if (options.disabled) {
        if (options.disabledHint) toast(options.disabledHint);
        return;
      }
      var next = btn.getAttribute("aria-checked") !== "true";
      btn.setAttribute("aria-checked", String(next));
      hint.hidden = true;
      onChange(next, function (ok, message) {
        if (ok) return;
        btn.setAttribute("aria-checked", String(!next));
        hint.textContent = message || "";
        hint.hidden = false;
      });
    });

    row.appendChild(btn);
    row.appendChild(hint);
    return row;
  }

  // ---------------- 渲染：快捷短语 ----------------

  function renderPhrases() {
    clear(el.phrasePop);
    var groups = {};
    phrases.forEach(function (phrase) {
      (groups[phrase.group] = groups[phrase.group] || []).push(phrase);
    });
    Object.keys(groups).forEach(function (group) {
      el.phrasePop.appendChild(node("div", "desk-phrase-group", t("desktop.phrases.group." + group)));
      groups[group].forEach(function (phrase) {
        var item = node("button", "desk-phrase-item", phrase.text);
        item.type = "button";
        item.addEventListener("click", function () {
          el.composerInput.value = phrase.text;
          el.phrasePop.hidden = true;
          el.phraseToggle.setAttribute("aria-expanded", "false");
          el.composerInput.focus();
        });
        el.phrasePop.appendChild(item);
      });
    });
    var manage = node("button", "desk-phrase-item desk-phrase-manage", t("desktop.phrases.manage"));
    manage.type = "button";
    manage.addEventListener("click", function () {
      el.phrasePop.hidden = true;
      el.phraseToggle.setAttribute("aria-expanded", "false");
      openPhrases();
    });
    el.phrasePop.appendChild(manage);
  }

  function toast(message) {
    var existing = el.app.querySelector(".desk-toast");
    if (existing) existing.remove();
    var tip = node("div", "desk-toast", message);
    el.app.appendChild(tip);
    setTimeout(function () { tip.remove(); }, 2200);
  }

  // ---------------- 表单弹层 ----------------

  function openForm(title, fields, onSubmit, options) {
    options = options || {};
    el.formTitle.textContent = title;
    var submit = el.formCard.querySelector('button[type="submit"]');
    if (submit) submit.textContent = options.submitLabel || t("desktop.form.save");
    clear(el.formFields);
    el.formError.textContent = "";
    var actions = el.formCard.querySelector(".desk-modal-actions");
    Array.prototype.forEach.call(actions.querySelectorAll(".desk-form-extra"), function (btn) {
      btn.remove();
    });
    (options.extraButtons || []).forEach(function (spec) {
      var extra = document.createElement("button");
      extra.type = "button";
      extra.className = "desk-form-extra" + (spec.className ? " " + spec.className : "");
      extra.textContent = spec.label;
      extra.addEventListener("click", function () {
        el.formError.textContent = "";
        var result = spec.onClick(collectForm());
        if (result && result.catch) {
          result.catch(function (err) { el.formError.textContent = formErrorText(err); });
        }
      });
      actions.insertBefore(extra, el.formCancel);
    });
    fields.forEach(function (field) {
      var wrap = node("label", "desk-form-field");
      wrap.appendChild(node("span", "", field.label));
      if (field.type === "checkbox") {
        var checkLabel = document.createElement("label");
        checkLabel.className = "desk-form-check";
        var box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !!field.value;
        box.dataset.key = field.key;
        checkLabel.appendChild(box);
        checkLabel.appendChild(node("span", "", field.label));
        wrap.appendChild(checkLabel);
        el.formFields.appendChild(wrap);
        return;
      }
      if (field.type === "select") {
        var select = document.createElement("select");
        select.dataset.key = field.key;
        (field.options || []).forEach(function (option) {
          var item = document.createElement("option");
          item.value = option.value;
          item.textContent = option.label;
          if (option.value === field.value) item.selected = true;
          select.appendChild(item);
        });
        wrap.appendChild(select);
        if (field.hint) wrap.appendChild(node("span", "desk-form-hint", field.hint));
        el.formFields.appendChild(wrap);
        return;
      }
      var input = document.createElement("input");
      input.type = field.numeric ? "number" : "text";
      input.value = field.value == null ? "" : field.value;
      if (field.placeholder) input.placeholder = field.placeholder;
      if (field.maxLength) input.maxLength = field.maxLength;
      if (field.readOnly) input.readOnly = true;
      if (field.min != null) input.min = String(field.min);
      if (field.max != null) input.max = String(field.max);
      if (field.step != null) input.step = String(field.step);
      input.dataset.key = field.key;
      wrap.appendChild(input);
      if (field.hint) wrap.appendChild(node("span", "desk-form-hint", field.hint));
      el.formFields.appendChild(wrap);
    });
    formSubmit = onSubmit;
    el.formModal.hidden = false;
    var first = el.formFields.querySelector("input");
    if (first) first.focus();
  }

  function closeForm() {
    el.formModal.hidden = true;
    if (el.regexHelpModal) el.regexHelpModal.hidden = true;
    formSubmit = null;
    clear(el.formFields);
    Array.prototype.forEach.call(el.formCard.querySelectorAll(".desk-form-extra"), function (btn) {
      btn.remove();
    });
  }

  /** 中继转发限制：与移动端对齐，统一入口编辑转发频率与过滤正则 */
  function openDigiLimitsForm(draft) {
    var initial = draft || {};
    var maxPerMinute = parseInt(initial.maxPerMinute, 10);
    if (!(maxPerMinute >= 1 && maxPerMinute <= 120)) maxPerMinute = 30;
    var regex = typeof initial.regex === "string" ? initial.regex : "";
    openForm(t("settings.digipeater.limits.title"), [
      {
        key: "maxPerMinute",
        label: t("settings.digipeater.max_per_minute"),
        numeric: true,
        min: 1,
        max: 120,
        step: 1,
        value: String(maxPerMinute),
        hint: t("settings.digipeater.max_per_minute.hint")
      },
      {
        key: "regex",
        label: t("settings.digipeater.filter_regex"),
        type: "text",
        value: regex,
        maxLength: 128,
        placeholder: t("settings.digipeater.filter_regex.unset"),
        hint: t("settings.digipeater.filter_regex.hint")
      }
    ], function (values) {
      var rate = parseInt(values.maxPerMinute, 10);
      if (!(rate >= 1 && rate <= 120)) {
        return Promise.reject({ message: t("settings.digipeater.max_per_minute.invalid") });
      }
      var nextRegex = String(values.regex || "");
      if (nextRegex.length > 128) {
        return Promise.reject({ message: t("settings.digipeater.filter_regex.too_long") });
      }
      if (nextRegex) {
        try { new RegExp(nextRegex); }
        catch (e) {
          return Promise.reject({ message: t("settings.digipeater.filter_regex.invalid") });
        }
      }
      return RC.bridge.call("config.set", {
        values: { digipeaterMaxPerMinute: rate, digipeaterFilterRegex: nextRegex }
      }).then(function () {
        config.digipeaterMaxPerMinute = rate;
        config.digipeaterFilterRegex = nextRegex;
        toast(t("desktop.settings.saved"));
        renderStationSettings();
      });
    });
    var help = node("button", "desk-form-link", t("settings.digipeater.filter_regex.help_link"));
    help.type = "button";
    help.addEventListener("click", function () {
      openRegexHelp();
    });
    el.formFields.appendChild(help);
  }

  /** 常用正则示例弹层：可复制或填入当前过滤正则输入框 */
  function openRegexHelp() {
    if (!el.regexHelpModal || !el.regexHelpList) return;
    clear(el.regexHelpList);
    [
      { key: "ex1", pattern: "^BI1STF" },
      { key: "ex2", pattern: ">APRS[,:]" },
      { key: "ex3", pattern: ":[!/=@]" },
      { key: "ex4", pattern: "::" },
      { key: "ex5", pattern: ",WIDE2-1[,:]" },
      { key: "ex6", pattern: "WX|[Bb]eacon" }
    ].forEach(function (item) {
      var row = node("div", "desk-regex-item");
      row.appendChild(node("div", "desk-regex-title",
        t("settings.digipeater.regex_help." + item.key + ".title")));
      row.appendChild(node("div", "desk-regex-desc",
        t("settings.digipeater.regex_help." + item.key + ".desc")));
      var line = node("div", "desk-regex-line");
      line.appendChild(node("code", "desk-regex-code", item.pattern));
      var copyBtn = node("button", "desk-msg-action", t("settings.digipeater.regex_help.copy"));
      copyBtn.type = "button";
      copyBtn.addEventListener("click", function () {
        copyText(item.pattern);
        toast(t("settings.digipeater.regex_help.copied"));
      });
      var useBtn = node("button", "desk-msg-action", t("settings.digipeater.regex_help.use"));
      useBtn.type = "button";
      useBtn.addEventListener("click", function () {
        var input = el.formFields.querySelector('input[data-key="regex"]');
        if (input) input.value = item.pattern;
        el.regexHelpModal.hidden = true;
      });
      line.appendChild(copyBtn);
      line.appendChild(useBtn);
      row.appendChild(line);
      el.regexHelpList.appendChild(row);
    });
    var aiPrompt = t("settings.digipeater.regex_help.ai.prompt");
    var aiRow = node("div", "desk-regex-item");
    aiRow.appendChild(node("div", "desk-regex-title", t("settings.digipeater.regex_help.ai.title")));
    aiRow.appendChild(node("div", "desk-regex-desc", t("settings.digipeater.regex_help.ai.desc")));
    var aiLine = node("div", "desk-regex-line");
    aiLine.appendChild(node("code", "desk-regex-code desk-regex-prompt", aiPrompt));
    var aiCopy = node("button", "desk-msg-action", t("settings.digipeater.regex_help.ai.copy"));
    aiCopy.type = "button";
    aiCopy.addEventListener("click", function () {
      copyText(aiPrompt);
      toast(t("settings.digipeater.regex_help.ai.copied"));
    });
    aiLine.appendChild(aiCopy);
    aiRow.appendChild(aiLine);
    el.regexHelpList.appendChild(aiRow);
    el.regexHelpModal.hidden = false;
  }



  function openConfirm(title, message, onOk, confirmLabel) {
    openForm(title, [], function () {
      return Promise.resolve(onOk());
    });
    var submit = el.formCard.querySelector('button[type="submit"]');
    if (submit && confirmLabel) submit.textContent = confirmLabel;
    el.formFields.appendChild(node("p", "desk-form-note", message));
  }

  function collectForm() {
    var values = {};
    Array.prototype.forEach.call(el.formFields.querySelectorAll("input, select"), function (input) {
      values[input.dataset.key] = input.type === "checkbox" ? input.checked : input.value;
    });
    return values;
  }

  // ---------------- 手机端预览 ----------------

  function renderPhone() {
    var connected = state === "connected";
    el.phonePreview.hidden = phoneMode === "off";

    el.phoneBannerText.textContent = connected
      ? t("desktop.banner.connected")
      : t("desktop.banner.disconnected");
    el.phoneBannerAction.textContent = connected
      ? t("desktop.banner.disconnect") + " · " + t("desktop.banner.blank")
      : "";

    el.phoneToast.hidden = true;
    if (phoneMode === "busyDesktop") {
      el.phoneToast.hidden = false;
      el.phoneToast.textContent = t("desktop.busy.fromDesktop");
    } else if (phoneMode === "busyPhone") {
      el.phoneToast.hidden = false;
      el.phoneToast.textContent = t("desktop.busy.fromPhone");
    }

    el.phoneLock.hidden = phoneMode !== "lock";
    el.lockConnection.textContent = connected
      ? t("desktop.lock.connected")
      : t("desktop.lock.disconnected");
    el.lockConnection.dataset.tone = connected ? "ok" : "off";
    if (el.lockRadio) {
      el.lockRadio.textContent = t("desktop.lock.connected");
      el.lockRadio.dataset.tone = "ok";
    }
  }

  function tickClock() {
    tickLockClock();
    var now = new Date();
    var text = pad(now.getHours()) + ":" + pad(now.getMinutes());
    el.phoneClock.textContent = text;
    el.lockTime.textContent = text;
  }

  // ---------------- 交互 ----------------

  function updateBrandCall() {
    var hasCallsign = !!(config && config.myCallsign && config.myCallsign !== "N0CALL");
    el.brandCall.textContent = hasCallsign
      ? config.myCallsign + (config.ssid ? "-" + config.ssid : "")
      : "—";
  }

  function bindNav() {
    VIEWS.forEach(function (item) {
      var btn = node("button", "desk-nav-item");
      btn.type = "button";
      btn.dataset.view = item.id;
      var navIcon = node("span", "desk-nav-icon");
      navIcon.innerHTML = NAV_ICON_SVGS[item.id] || "";
      btn.appendChild(navIcon);
      btn.appendChild(node("span", "", t("desktop.nav." + item.id)));
      btn.title = t("desktop.nav." + item.id);
      btn.addEventListener("click", function () {
        if (item.id === "chat") {
          chatTarget = "ALL";
          chatBase = "";
          chatDevices = [];
          chatContact = null;
          if (RC.session && RC.session.reset) RC.session.reset();
        }
        setView(item.id);
      });
      el.navList.appendChild(btn);
    });
    updateBrandCall();
  }

  function setNavCollapsed(collapsed) {
    el.app.dataset.nav = collapsed ? "collapsed" : "expanded";
    el.navToggle.textContent = collapsed ? "»" : "«";
    el.navToggle.setAttribute("aria-expanded", String(!collapsed));
    el.navToggle.setAttribute("aria-label", t(collapsed ? "desktop.nav.expand" : "desktop.nav.collapse"));
  }

  function bindUnlock() {
    var startX = null;
    el.lockUnlock.addEventListener("pointerdown", function (event) {
      startX = event.clientX;
      el.lockUnlock.setPointerCapture(event.pointerId);
    });
    el.lockUnlock.addEventListener("pointermove", function (event) {
      if (startX === null) return;
      var delta = event.clientX - startX;
      el.lockUnlock.style.transform = "translateX(" + Math.max(0, Math.min(delta, 160)) + "px)";
    });
    el.lockUnlock.addEventListener("pointerup", function (event) {
      var delta = startX === null ? 0 : event.clientX - startX;
      startX = null;
      el.lockUnlock.style.transform = "";
      if (delta > 60) {
        phoneMode = "banner";
        renderPhone();
        renderSegs();
      }
    });
  }

  function bindPhrases() {
    el.phraseToggle.addEventListener("click", function () {
      var open = el.phrasePop.hidden;
      el.phrasePop.hidden = !open;
      el.phraseToggle.setAttribute("aria-expanded", String(open));
      if (open) renderPhrases();
    });
    document.addEventListener("click", function (event) {
      if (el.phrasePop.hidden) return;
      if (el.phrasePop.contains(event.target) || el.phraseToggle.contains(event.target)) return;
      el.phrasePop.hidden = true;
      el.phraseToggle.setAttribute("aria-expanded", "false");
    });
  }

  function utf8Bytes(text) {
    return new TextEncoder().encode(text).length;
  }

  function updateFragmentHint() {
    var text = el.composerInput.value.trim();
    var bytes = utf8Bytes(text);
    if (bytes > 67) {
      el.fragHint.hidden = false;
      el.fragHint.textContent = t("desktop.chat.fragments", { n: Math.ceil(bytes / 67), used: bytes });
    } else {
      el.fragHint.hidden = true;
    }
  }

  function bindComposer() {
    el.composerInput.addEventListener("input", updateFragmentHint);
    el.composer.addEventListener("submit", function (event) {
      event.preventDefault();
      var text = el.composerInput.value.trim();
      if (!text || state !== "connected" || busy || remoteBusy) return;
      gatewaySendAllowed().then(function (allowed) {
        if (!allowed) return;
        setBusy("desktop");
        RC.bridge.call("chat.sendText", { text: text, addressee: chatTarget || "ALL" }, { timeoutMs: 15000 })
          .then(function (result) {
            var count = result && result.messages ? result.messages.length : 1;
            el.composerInput.value = "";
            updateFragmentHint();
            loadChat();
            if (count > 1) toast(t("desktop.chat.fragmented", { n: count }));
          })
          .catch(function () {})
          .then(function () {
            setBusy(null);
          });
      });
    });
  }

  function pairErrorText(err) {
    var code = err && err.code;
    if (code === "EXPIRED_CODE") return t("desktop.pair.error.expired");
    if (code === "VOIDED_CODE") return t("desktop.pair.error.voided");
    if (code === "BUSY") return t("desktop.pair.error.busy");
    if (code === "LOGIN_LOCKED") return t("desktop.lock.error.locked");
    if (code === "INVALID_CODE") return t("desktop.pair.error.invalid");
    return (err && err.message) || t("desktop.pair.error.invalid");
  }

  function authErrorTextFromErr(err) {
    var code = err && err.code;
    if (code === "LOGIN_LOCKED") return t("desktop.lock.error.locked");
    if (code === "INVALID_PASSWORD") {
      var left = err && typeof err.remainingAttempts === "number"
        ? err.remainingAttempts
        : (authStatus && authStatus.remainingAttempts);
      return left != null && left > 0
        ? t("desktop.lock.error.remaining", { n: left })
        : t("desktop.lock.error.invalid");
    }
    if (code === "DEVICE_REVOKED" || code === "NO_DEVICE_KEY") return t("desktop.auth.revoked");
    if (code === "DEVICE_UNSUPPORTED") return t("desktop.auth.unsupported");
    if (code === "PASSWORD_NOT_CONFIGURED") return t("desktop.lock.error.noPassword");
    if (code === "BIOMETRIC_FAILED" || code === "NotAllowedError") return t("desktop.lock.biometricFailed");
    if (code === "DEVICE_CONFLICT") return t("desktop.auth.reauth");
    return pairErrorText(err);
  }

  function stopAuthPoll() {
    if (authPollTimer) {
      clearInterval(authPollTimer);
      authPollTimer = null;
    }
  }

  function startAuthPoll() {
    if (authPollTimer) return;
    authPollTimer = setInterval(function () {
      if (state !== "unpaired" || !authStatus || !authStatus.loginLocked) {
        stopAuthPoll();
        return;
      }
      refreshAuthState();
    }, 3000);
  }

  function refreshAuthState() {
    return RC.bridge.lockStatus().then(function (status) {
      authStatus = status || authStatus;
      if (authStatus && authStatus.loginLocked && state === "unpaired") startAuthPoll();
      else stopAuthPoll();
      renderAuth();
      return authStatus;
    }).catch(function () { return authStatus; });
  }

  function refreshAuthInfo() {
    if (!RC.bridge.deviceCredentialInfo) return Promise.resolve(null);
    return RC.bridge.deviceCredentialInfo().then(function (info) {
      authDeviceInfo = info || {};
      if (info && info.deviceName && el.authComputerName && !authNameTouched && !el.authComputerName.value) {
        el.authComputerName.value = info.deviceName;
      }
      if (info && info.supported === false && !authErrorText) {
        authErrorText = t("desktop.auth.unsupported");
      }
      renderAuth();
      return authDeviceInfo;
    }).catch(function () { return authDeviceInfo; });
  }

  function refreshAuthPasskeySupport() {
    if (!RC.bridge.isBiometricSupported) return;
    RC.bridge.isBiometricSupported().then(function (supported) {
      authPasskeySupported = !!supported;
      renderAuth();
    }).catch(function () {});
  }

  var AUTH_METHOD_LABELS = {
    password: "desktop.auth.tab.password",
    passkey: "desktop.auth.tab.passkey",
    pairing: "desktop.auth.tab.pairing"
  };
  var AUTH_METHOD_HINTS = {
    password: "desktop.auth.hint.password",
    passkey: "desktop.auth.hint.passkey",
    pairing: "desktop.auth.hint.pairing"
  };

  function availableAuthMethods() {
    var methods = [];
    if (authStatus && authStatus.passwordConfigured) methods.push("password");
    if (authPasskeySupported && authStatus && authStatus.biometricRegistered) methods.push("passkey");
    methods.push("pairing");
    return methods;
  }

  function renderAuth() {
    if (!el.pairView) return;
    var locked = !!(authStatus && authStatus.loginLocked);
    var methods = availableAuthMethods();
    if (!authMethodTouched) {
      authMethod = methods.indexOf("password") >= 0 ? "password"
        : methods.indexOf("passkey") >= 0 ? "passkey" : "pairing";
    } else if (methods.indexOf(authMethod) < 0) {
      authMethod = methods[0];
    }
    if (el.authComputerName && !el.authComputerName.value) {
      el.authComputerName.value = (authDeviceInfo && authDeviceInfo.deviceName) || RC.bridge.deviceDefaultName();
    }
    if (el.authMethods) {
      clear(el.authMethods);
      if (methods.length <= 1) {
        el.authMethods.hidden = true;
      } else {
        el.authMethods.hidden = false;
        methods.forEach(function (method) {
          var btn = node("button", "desk-auth-method" + (method === authMethod ? " is-active" : ""),
            t(AUTH_METHOD_LABELS[method]));
          btn.type = "button";
          btn.dataset.authMethod = method;
          btn.setAttribute("aria-pressed", String(method === authMethod));
          el.authMethods.appendChild(btn);
        });
      }
    }
    if (el.authMethodHint) {
      el.authMethodHint.textContent = t(AUTH_METHOD_HINTS[authMethod] || "desktop.auth.desc");
    }
    var isPassword = authMethod === "password";
    var isPasskey = authMethod === "passkey";
    var isPairing = authMethod === "pairing";
    if (el.authPasswordField) el.authPasswordField.hidden = !isPassword;
    if (el.authPasswordSubmit) {
      el.authPasswordSubmit.hidden = !isPassword;
      el.authPasswordSubmit.disabled = authBusy || locked;
    }
    if (el.authPassword) el.authPassword.disabled = authBusy || locked;
    if (el.authPasskey) {
      el.authPasskey.hidden = !isPasskey;
      el.authPasskey.disabled = authBusy || locked;
      el.authPasskey.textContent = authBusy && isPasskey && authErrorText === t("desktop.auth.passkeyWait")
        ? t("desktop.auth.passkeyWait")
        : t("desktop.auth.passkey");
    }
    if (el.authPairField) el.authPairField.hidden = !isPairing;
    if (el.pairInput) el.pairInput.disabled = authBusy || locked || !isPairing;
    if (el.authPairSubmit) {
      el.authPairSubmit.hidden = !isPairing;
      el.authPairSubmit.disabled = authBusy || locked;
    }
    if (el.authComputerName) el.authComputerName.disabled = authBusy || locked;
    if (el.authDesc) {
      var descKey = (authDeviceInfo && authDeviceInfo.persistent === false)
        ? "desktop.auth.storageUnavailable"
        : "desktop.auth.desc";
      el.authDesc.textContent = t(descKey);
    }
    if (el.pairError) {
      if (locked && !authErrorText) el.pairError.textContent = t("desktop.lock.error.locked");
      else el.pairError.textContent = authErrorText || "";
    }
  }

  function validateComputerName() {
    var raw = el.authComputerName ? el.authComputerName.value : "";
    var name = String(raw || "").trim();
    var length = Array.from ? Array.from(name).length : name.length;
    if (!name || length > 32 || /[\u0000-\u001f\u007f]/.test(name)) {
      authErrorText = t("desktop.auth.computerNameInvalid");
      renderAuth();
      return null;
    }
    return name;
  }

  function finishAuthSuccess(result) {
    authBusy = false;
    authErrorText = "";
    setDeviceKicked(false);
    if (el.pairInput) el.pairInput.value = "";
    if (el.authPassword) el.authPassword.value = "";
    if (state === "unpaired") setState("connecting");
    if (result && result.locked) showLock();
    renderAuth();
  }

  function failAuth(err) {
    authBusy = false;
    authErrorText = authErrorTextFromErr(err);
    if (err && err.code === "LOGIN_LOCKED") refreshAuthState();
    renderAuth();
  }

  function runPasswordAuth() {
    if (authBusy || (authStatus && authStatus.loginLocked)) return;
    var name = validateComputerName();
    if (!name) return;
    var password = el.authPassword ? el.authPassword.value : "";
    if (!password) {
      authErrorText = t("desktop.lock.error.invalid");
      renderAuth();
      return;
    }
    authBusy = true;
    authErrorText = "";
    renderAuth();
    RC.bridge.deviceRegister({ method: "password", password: password }, name)
      .then(finishAuthSuccess)
      .catch(failAuth);
  }

  function runPasskeyAuth() {
    if (authBusy || (authStatus && authStatus.loginLocked)) return;
    var name = validateComputerName();
    if (!name) return;
    authBusy = true;
    authErrorText = t("desktop.auth.passkeyWait");
    renderAuth();
    RC.bridge.devicePasskeyAuthorization().then(function (auth) {
      return RC.bridge.deviceRegister(auth, name);
    }).then(finishAuthSuccess).catch(failAuth);
  }

  function runPairingAuth() {
    if (authBusy || (authStatus && authStatus.loginLocked)) return;
    var name = validateComputerName();
    if (!name) return;
    var code = el.pairInput ? el.pairInput.value.replace(/\D/g, "") : "";
    if (code.length !== 6) {
      authErrorText = t("desktop.pair.error.invalid");
      renderAuth();
      return;
    }
    authBusy = true;
    authErrorText = "";
    renderAuth();
    RC.bridge.deviceRegister({ method: "pairing", code: code }, name)
      .then(finishAuthSuccess)
      .catch(failAuth);
  }

  function tryDeviceAutoLogin() {
    if (RC.bridge.hasToken() || deviceAutoLoginAttempted) return Promise.resolve(false);
    if (isDeviceKicked()) {
      authErrorText = t("desktop.auth.replaced");
      renderAuth();
      return Promise.resolve(false);
    }
    deviceAutoLoginAttempted = true;
    return refreshAuthInfo().then(function (info) {
      if (!info || !info.exists) return false;
      setState("connecting");
      return RC.bridge.deviceLogin().then(function () { return true; }).catch(function (err) {
        authErrorText = authErrorTextFromErr(err);
        setState("unpaired");
        refreshAuthState();
        return false;
      });
    });
  }

  function handleUnpaired(changedDetail) {
    if (changedDetail && changedDetail.code === "KICKED") {
      setDeviceKicked(true);
      hideLock();
      authErrorText = t("desktop.auth.replaced");
      setState("unpaired");
      refreshAuthInfo();
      refreshAuthState();
      return;
    }
    if (changedDetail && changedDetail.code === "DEVICE_REVOKED") {
      hideLock();
      authErrorText = t("desktop.auth.revoked");
      setState("unpaired");
      refreshAuthInfo();
      refreshAuthState();
      return;
    }
    refreshAuthInfo().then(function (info) {
      if (info && info.exists && !(changedDetail && changedDetail.code === "DEVICE_REVOKED")) {
        authErrorText = "";
        setState("connecting");
        return RC.bridge.deviceLogin().then(function () { return true; }).catch(function (err) {
          hideLock();
          authErrorText = authErrorTextFromErr(err);
          setState("unpaired");
          refreshAuthState();
          return false;
        });
      }
      hideLock();
      setState("unpaired");
      refreshAuthState();
      return false;
    });
  }

  function maybeRegisterDeviceFromToken() {
    if (deviceMigrationAttempted) return;
    deviceMigrationAttempted = true;
    refreshAuthInfo().then(function (info) {
      if (info && info.exists) return null;
      if (!RC.bridge.hasToken()) return null;
      return RC.bridge.deviceRegister({ method: "token" }, (info && info.deviceName) || RC.bridge.deviceDefaultName())
        .then(function () {
          authDeviceInfo = Object.assign({}, info || {}, { exists: true });
          renderAuth();
        }).catch(function () {});
    });
  }

  function bindPairing() {
    el.pairForm.addEventListener("submit", function (event) {
      event.preventDefault();
      runPairingAuth();
    });
    if (el.authMethods) {
      el.authMethods.addEventListener("click", function (event) {
        var target = event.target;
        var btn = target && target.closest ? target.closest("[data-auth-method]") : null;
        if (!btn) return;
        authMethod = btn.dataset.authMethod;
        authMethodTouched = true;
        authErrorText = "";
        renderAuth();
      });
    }
    if (el.authPasswordSubmit) el.authPasswordSubmit.addEventListener("click", runPasswordAuth);
    if (el.authPasskey) el.authPasskey.addEventListener("click", runPasskeyAuth);
    if (el.authComputerName) {
      el.authComputerName.addEventListener("input", function () {
        authNameTouched = true;
        if (authErrorText) { authErrorText = ""; renderAuth(); }
      });
    }
    if (el.authPassword) {
      el.authPassword.addEventListener("input", function () {
        if (authErrorText) { authErrorText = ""; renderAuth(); }
      });
      el.authPassword.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); runPasswordAuth(); }
      });
    }
    if (el.pairInput) {
      el.pairInput.addEventListener("input", function () {
        if (authErrorText) { authErrorText = ""; renderAuth(); }
      });
    }
  }

  function bindForm() {
    el.formCancel.addEventListener("click", closeForm);
    el.formModal.addEventListener("click", function (event) {
      if (event.target === el.formModal) closeForm();
    });
    if (el.regexHelpClose) {
      el.regexHelpClose.addEventListener("click", function () {
        el.regexHelpModal.hidden = true;
      });
    }
    if (el.regexHelpTry) {
      el.regexHelpTry.addEventListener("click", function () {
        el.regexHelpModal.hidden = true;
        closeForm();
        openSettings("signals");
      });
    }
    if (el.regexHelpModal) {
      el.regexHelpModal.addEventListener("click", function (event) {
        if (event.target === el.regexHelpModal) el.regexHelpModal.hidden = true;
      });
    }
    el.formCard.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!formSubmit) return;
      el.formError.textContent = "";
      formSubmit(collectForm()).then(function () {
        closeForm();
      }).catch(function (err) {
        el.formError.textContent = formErrorText(err);
      });
    });
  }

  function formErrorText(err) {
    if (!err) return t("desktop.form.failed");
    if (err.code === "EULA_REQUIRED") return t("desktop.settings.writeBlocked");
    return err.message || err.code || t("desktop.form.failed");
  }

  function bindRawModal() {
    el.rawClose.addEventListener("click", function () {
      el.rawModal.hidden = true;
    });
    el.rawCopy.addEventListener("click", function () {
      copyText(el.rawBody.textContent || "");
    });
    el.rawModal.addEventListener("click", function (event) {
      if (event.target === el.rawModal) el.rawModal.hidden = true;
    });
  }

  function bindLevelMeter() {
    RC.bridge.on("voice.onLevel", function (payload) {
      if (!payload) return;
      var pct = Math.round((payload.level || 0) * 100);
      if (calibHintEl) {
        calibHintEl.textContent = t("desktop.device.calibratingLevel", { n: pct });
        calibHintEl.hidden = false;
      }
      if (selftestOpen) {
        el.selftestLevel.style.width = pct + "%";
        el.selftestLevelText.textContent = pct + "%";
      }
    });
  }

  function openSelftest() {
    selftestOpen = true;
    el.selftestBody.textContent = "";
    el.selftestModal.hidden = false;
  }

  function closeSelftest() {
    selftestOpen = false;
    el.selftestModal.hidden = true;
  }

  function selftestLine(text) {
    el.selftestBody.textContent = text;
  }

  function bindSymbolPicker() {
    el.symbolClose.addEventListener("click", function () {
      el.symbolModal.hidden = true;
    });
    el.symbolModal.addEventListener("click", function (event) {
      if (event.target === el.symbolModal) el.symbolModal.hidden = true;
    });
    el.symTabPrimary.addEventListener("click", function () {
      renderSymbolGrid("/");
    });
    el.symTabAlternate.addEventListener("click", function () {
      renderSymbolGrid("\\");
    });
  }

  function bindSelftest() {
    el.selftestClose.addEventListener("click", closeSelftest);
    el.selftestModal.addEventListener("click", function (event) {
      if (event.target === el.selftestModal) closeSelftest();
    });
    el.selftestTone.addEventListener("click", function () {
      RC.bridge.call("device.testTone").then(function (result) {
        selftestLine(t("desktop.device.detectResult", { name: result.routedName || result.routedUid }));
      }).catch(function (err) { selftestLine(actionError(err)); });
    });
    el.selftestDetect.addEventListener("click", function () {
      RC.bridge.call("device.testTone").then(function (result) {
        selftestLine(t("desktop.device.detectResult", { name: result.routedName || result.routedUid }));
      }).catch(function (err) { selftestLine(actionError(err)); });
    });
    el.selftestRun.addEventListener("click", function () {
      RC.bridge.call("device.selfTest").then(function (result) {
        var checks = result.checks || [];
        selftestLine(checks.map(function (item) {
          return (item.ok ? "✓ " : "✗ ") + t("desktop.device.check." + item.id);
        }).join("\n"));
      }).catch(function (err) { selftestLine(actionError(err)); });
    });
  }

  function bindTrackEvents() {
    RC.bridge.on("satellite.onTrack", function (payload) {
      if (!payload || payload.noradId !== trackedNorad || !trackData) return;
      trackData.azimuth = payload.azimuth;
      trackData.elevation = payload.elevation;
      trackData.rangeKm = payload.rangeKm;
      trackData.dopplerHz = payload.dopplerHz;
      trackData.los = payload.los;
      if (view === "satellite") renderSatellites();
    });
  }

  function bindOfflineProgress() {
    RC.bridge.on("map.cache.onProgress", function (payload) {
      if (!payload || !payload.regionId) return;
      var found = offlineRegions.filter(function (item) { return item.id === payload.regionId; })[0];
      if (found) {
        found.done = payload.done;
        found.status = payload.status;
        if (payload.bytes) found.bytes = payload.bytes;
      }
      if (settingsPath === "map-offline") {
        refreshOfflinePageData(desktopOfflineProvider);
      }
    });
  }

  function bindHeader() {
    el.pageBack.addEventListener("click", function () {
      if (view === "cw" || view === "phrases") setView("chat");
      else if (settingsPath === "map-offline") openSettings("map");
      else closeSettings();
    });
    el.cwEntry.addEventListener("click", openCw);
    el.cardEntry.addEventListener("click", sendCardFlow);
    el.imageEntry.addEventListener("click", pickImageForSend);
  }

  // ---------------- 发送名片 / 图片 ----------------

  function cardOptions() {
    var options = [{
      value: "self",
      label: t("desktop.chat.cardSelf") + " · " + (config && config.myCallsign ? config.myCallsign : "—")
    }];
    contacts.forEach(function (contact) {
      options.push({
        value: contact.callsign,
        label: (contact.nickname ? contact.nickname + "（" + contact.callsign + "）" : contact.callsign)
      });
    });
    return options;
  }

  function sendCardFlow() {
    if (state !== "connected" || remoteBusy) return;
    gatewaySendAllowed().then(function (allowed) {
      if (!allowed) return;
      openCardForm();
    });
  }

  function openCardForm() {
    openForm(t("desktop.chat.sendCard"), [
      { key: "addressee", label: t("desktop.chat.addressee"), value: chatTarget || "ALL", maxLength: 9 },
      { key: "card", label: t("desktop.chat.cardPick"), type: "select", value: "self", options: cardOptions() }
    ], function (values) {
      var payload = {
        kind: values.card === "self" ? "self" : "contact",
        addressee: (values.addressee || "ALL").trim().toUpperCase() || "ALL"
      };
      if (payload.kind === "contact") payload.callsign = values.card;
      return RC.bridge.call("chat.sendCard", payload).then(function () {
        loadChat();
        toast(t("desktop.contacts.shared"));
      });
    });
  }

  function pickImageForSend() {
    if (state !== "connected" || remoteBusy) return;
    if (!audioLinkAvailable()) {
      toast(t("sstv.link_required"));
      return;
    }
    var input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        stageAndPreviewImage(String(reader.result));
      };
      reader.readAsDataURL(file);
    });
    input.click();
  }

  function stageAndPreviewImage(dataUrl) {
    if (!audioLinkAvailable()) {
      toast(t("sstv.link_required"));
      return;
    }
    if (!RC.mockNative || typeof RC.mockNative.stageImage !== "function") {
      toast(t("desktop.chat.imageUnsupported"));
      return;
    }
    var token;
    try {
      token = RC.mockNative.stageImage({ dataUrl: dataUrl });
    } catch (err) {
      toast(formErrorText(err));
      return;
    }
    RC.bridge.call("sstv.modes").then(function (res) {
      var modes = (res.modes || []).map(function (mode) {
        return {
          value: mode.id,
          label: mode.name + " · " + Math.round(mode.durationMs / 1000) + "s"
        };
      });
      openForm(t("desktop.chat.sendImage"), [
        { key: "addressee", label: t("desktop.chat.addressee"), value: chatTarget || "ALL", maxLength: 9 },
        { key: "mode", label: t("desktop.chat.imageMode"), type: "select", value: modes.length ? modes[0].value : "robot36", options: modes }
      ], function (values) {
        if (!audioLinkAvailable()) {
          return Promise.reject({ message: t("sstv.link_required") });
        }
        return RC.bridge.call("sstv.preview", { token: token.token, mode: values.mode, overlay: true })
          .then(function (preview) {
            return RC.bridge.call("chat.sendImage", {
              token: token.token,
              mode: values.mode,
              addressee: (values.addressee || "ALL").trim().toUpperCase() || "ALL"
            }).then(function (result) {
              if (result && result.status === "channelBusy") {
                toast(t("desktop.chat.channelBusy"));
                return;
              }
              loadImages();
              loadChat();
              toast(t("desktop.chat.imageQueued", {
                seconds: Math.round((preview.durationMs || 0) / 1000)
              }));
            });
          });
      });
    }).catch(function (err) { toast(formErrorText(err)); });
  }

  // ---------------- 锁屏与登录验证 ----------------

  function isMacPlatform() {
    var nav = global.navigator || {};
    return /Macintosh|Mac OS X/.test(String(nav.userAgent || "")) ||
      /Mac/.test(String(nav.platform || ""));
  }

  function setLockText() {
    if (el.lockBtn) {
      el.lockBtn.setAttribute("aria-label", t("desktop.lock.button"));
      el.lockBtn.title = t("desktop.lock.button");
    }
    renderLock();
  }

  function prepareLockedView() {
    if (el.formModal && !el.formModal.hidden) closeForm();
    if (el.regexHelpModal) el.regexHelpModal.hidden = true;
    ["symbolModal", "selftestModal", "rawModal"].forEach(function (key) {
      if (el[key]) el[key].hidden = true;
    });
    if (el.phrasePop) el.phrasePop.hidden = true;
    Array.prototype.forEach.call(document.querySelectorAll(".desk-context-menu"), function (menu) {
      menu.remove();
    });
    Array.prototype.forEach.call(el.app.children, function (child) {
      if (child === el.lockScreen) return;
      child.setAttribute("inert", "");
      child.setAttribute("aria-hidden", "true");
    });
  }

  function releaseLockedView() {
    if (!el.app) return;
    Array.prototype.forEach.call(el.app.children, function (child) {
      if (child === el.lockScreen) return;
      child.removeAttribute("inert");
      child.removeAttribute("aria-hidden");
    });
  }

  function stopLockPoll() {
    if (lockPollTimer) {
      clearInterval(lockPollTimer);
      lockPollTimer = null;
    }
  }

  function startLockPoll() {
    if (lockPollTimer) return;
    lockPollTimer = setInterval(function () {
      if (!lockVisible) return stopLockPoll();
      RC.bridge.lockStatus().then(function (status) {
        if (!lockVisible) return;
        lockBiometricRegistered = !!status.biometricRegistered;
        renderLock();
      }).catch(function () {});
    }, 3000);
  }

  function showLock() {
    if (!el.lockScreen) return;
    if (lockVisible) {
      el.lockScreen.hidden = false;
      renderLock();
      startLockPoll();
      return;
    }
    lockVisible = true;
    lockBusy = false;
    el.app.dataset.locked = "true";
    prepareLockedView();
    el.lockScreen.hidden = false;
    if (state !== "locked") setState("locked");
    lockEnrollOffered = false;
    renderLock();
    startLockPoll();
    if (!RC.bridge.lockInfo().loginLocked && el.lockPassword) {
      setTimeout(function () { if (lockVisible) el.lockPassword.focus(); }, 0);
    }
  }

  function hideLock() {
    if (!el.lockScreen) return;
    lockVisible = false;
    lockBusy = false;
    stopLockPoll();
    delete el.app.dataset.locked;
    el.lockScreen.hidden = true;
    releaseLockedView();
    el.lockPassword.value = "";
    el.lockError.textContent = "";
    if (el.lockBiometric) el.lockBiometric.hidden = true;
  }

  function renderLock() {
    if (!el.lockScreen || el.lockScreen.hidden) return;
    var info = RC.bridge.lockInfo();
    var loginLocked = !!info.loginLocked;
    if (!loginLocked && el.lockError && el.lockError.textContent === t("desktop.lock.error.locked")) {
      el.lockError.textContent = "";
    }
    var supported = lockBiometricSupported;
    var registered = lockBiometricRegistered || !!info.biometricRegistered;
    if (el.lockDesc) el.lockDesc.textContent = t("desktop.lock.desc");
    if (loginLocked && el.lockError && !el.lockError.textContent) {
      el.lockError.textContent = t("desktop.lock.error.locked");
    }
    if (el.lockWaitHint) el.lockWaitHint.hidden = !loginLocked;
    if (el.lockPasswordField) el.lockPasswordField.hidden = false;
    el.lockPassword.disabled = loginLocked || lockBusy;
    el.lockSubmit.disabled = loginLocked || lockBusy;
    el.lockSubmit.textContent = lockBusy ? t("desktop.lock.unlocking") : t("desktop.lock.submit");
    if (el.lockBiometric) {
      var showBio = supported && registered && !loginLocked;
      el.lockBiometric.hidden = !showBio;
      el.lockBiometric.disabled = lockBusy;
      el.lockBiometric.textContent = t(isMacPlatform() ? "desktop.lock.biometricMac" : "desktop.lock.biometric");
    }
  }

  function refreshLockInfo() {
    return RC.bridge.lockStatus().then(function (status) {
      lockBiometricRegistered = !!status.biometricRegistered;
      if (lockVisible) {
        if (!status.loginLocked && el.lockError.textContent === t("desktop.lock.error.locked")) {
          el.lockError.textContent = "";
        }
        renderLock();
      }
      return status;
    }).catch(function () { return RC.bridge.lockInfo(); });
  }

  function requestLock() {
    if (lockVisible) return;
    if (state !== "connected") return;
    RC.bridge.lockStatus().then(function (info) {
      if (!info.passwordConfigured) {
        toast(t("desktop.lock.error.noPassword"));
        return null;
      }
      return RC.bridge.lockDesktop().then(function () {
        // Bridge 会推送 locked 状态并触发 showLock
        if (!lockVisible) showLock();
      });
    }).catch(function (err) {
      if (err && err.code === "PASSWORD_NOT_CONFIGURED") {
        toast(t("desktop.lock.error.noPassword"));
      } else {
        toast((err && err.message) || t("desktop.form.failed"));
      }
    });
  }

  function unlockErrorMessage(err) {
    var code = err && err.code;
    if (code === "LOGIN_LOCKED") return t("desktop.lock.error.locked");
    if (code === "BIOMETRIC_FAILED") return t("desktop.lock.biometricFailed");
    if (code === "TOKEN_INVALID" || code === "TOKEN_EXPIRED") return t("desktop.pair.error.invalid");
    if (code === "DISCONNECTED") return t("desktop.status.disconnected");
    if (code === "PASSWORD_NOT_CONFIGURED") return t("desktop.lock.error.noPassword");
    if (code === "INVALID_PASSWORD") {
      var left = err && typeof err.remainingAttempts === "number" ? err.remainingAttempts : null;
      if (left == null) left = RC.bridge.lockInfo().remainingAttempts;
      return left > 0 ? t("desktop.lock.error.remaining", { n: left }) : t("desktop.lock.error.invalid");
    }
    return (err && err.message) || t("desktop.lock.error.invalid");
  }

  function submitUnlock(event) {
    if (event) event.preventDefault();
    if (lockBusy || RC.bridge.lockInfo().loginLocked) return;
    var password = el.lockPassword.value;
    if (!password) {
      el.lockError.textContent = t("desktop.lock.error.invalid");
      el.lockPassword.focus();
      return;
    }
    lockBusy = true;
    el.lockError.textContent = "";
    renderLock();
    RC.bridge.unlockDesktop(password).then(function () {
      // 验证通过后由 Bridge 重建 WebSocket，连接成功事件再关闭锁屏层
      el.lockPassword.value = "";
    }).catch(function (err) {
      lockBusy = false;
      el.lockPassword.value = "";
      el.lockError.textContent = unlockErrorMessage(err);
      if (err && err.code === "LOGIN_LOCKED") {
        RC.bridge.lockStatus().then(renderLock).catch(function () {});
      } else if (err && err.code === "INVALID_PASSWORD") {
        RC.bridge.lockStatus().then(function () {
          var info = RC.bridge.lockInfo();
          if (!info.loginLocked) {
            el.lockError.textContent = t("desktop.lock.error.remaining", { n: info.remainingAttempts });
          } else {
            el.lockError.textContent = t("desktop.lock.error.locked");
          }
        }).catch(function () {});
      }
      renderLock();
      if (el.lockPassword) el.lockPassword.focus();
    });
  }

  function runBiometricUnlock() {
    if (lockBusy || RC.bridge.lockInfo().loginLocked) return;
    lockBusy = true;
    el.lockError.textContent = t("desktop.lock.biometricWait");
    renderLock();
    RC.bridge.biometricUnlock().then(function () {
      el.lockPassword.value = "";
    }).catch(function (err) {
      lockBusy = false;
      if (err && (err.code === "NotAllowedError" || err.name === "NotAllowedError")) {
        el.lockError.textContent = "";
      } else {
        el.lockError.textContent = unlockErrorMessage(err);
      }
      if (err && err.code === "LOGIN_LOCKED") {
        RC.bridge.lockStatus().then(renderLock).catch(function () {});
      }
      renderLock();
    });
  }

  function offerBiometricEnroll() {
    if (lockEnrollOffered || !isMacPlatform() || !RC.bridge.isBiometricSupported) return;
    lockEnrollOffered = true;
    RC.bridge.isBiometricSupported().then(function (supported) {
      lockBiometricSupported = !!supported;
      if (!supported) return null;
      return RC.bridge.lockStatus().then(function (status) {
        lockBiometricRegistered = !!status.biometricRegistered;
        if (status.biometricRegistered || !status.passwordConfigured) return null;
        openConfirm(
          t("desktop.lock.biometricEnrollTitle"),
          t("desktop.lock.biometricEnrollDesc"),
          function () {
            return RC.bridge.biometricRegister().then(function () {
              lockBiometricRegistered = true;
              toast(t("desktop.lock.biometricEnabled"));
            });
          },
          t("desktop.lock.biometricEnrollOk")
        );
        return null;
      });
    }).catch(function () {});
  }

  function bindLock() {
    if (!el.lockScreen) return;
    el.lockBtn.addEventListener("click", requestLock);
    el.lockForm.addEventListener("submit", submitUnlock);
    el.lockBiometric.addEventListener("click", runBiometricUnlock);
    document.addEventListener("keydown", function (event) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (String(event.key || "").toLowerCase() !== "l") return;
      event.preventDefault();
      if (!lockVisible) requestLock();
    }, true);
    RC.bridge.isBiometricSupported().then(function (supported) {
      lockBiometricSupported = !!supported;
      if (lockVisible) renderLock();
    }).catch(function () {});
  }

  function tickLockClock() {
    var now = new Date();
    var text =
      now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) +
      " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
    if (el.lockClock) el.lockClock.textContent = text;
    if (el.pairClock) el.pairClock.textContent = text;
  }

  // ---------------- 启动 ----------------

  function boot() {
    el = {
      app: $("deskApp"),
      demo: $("deskDemo"),
      stateSeg: $("stateSeg"),
      phoneSeg: $("phoneSeg"),
      langSeg: $("langSeg"),
      navList: $("navList"),
      navToggle: $("navToggle"),
      modeToggle: $("modeToggle"),
      skinToggle: $("skinToggle"),
      brandCall: $("brandCall"),
      linkDot: $("linkDot"),
      linkText: $("linkText"),
      radioDot: $("radioDot"),
      radioText: $("radioText"),
      mapCanvas: $("mapCanvas"),
      mapCount: $("mapCount"),
      mapZoomChip: $("mapZoomChip"),
      tileStats: $("tileStats"),
      tileLayer: $("tileLayer"),
      dotLayer: $("dotLayer"),
      trackLayer: $("trackLayer"),
      gridLayer: $("gridLayer"),
      mapClearTrack: $("mapClearTrack"),
      mapProviderChips: $("mapProviderChips"),
      mapOnlineControl: $("mapOnlineControl"),
      mapOnlineToggle: $("mapOnlineToggle"),
      mapOnlineToggleText: $("mapOnlineToggleText"),
      mapOnlinePanel: $("mapOnlinePanel"),
      mapLayerControl: $("mapLayerControl"),
      mapLayerToggle: $("mapLayerToggle"),
      mapLayerToggleText: $("mapLayerToggleText"),
      mapLayerPanel: $("mapLayerPanel"),
      mapAttribution: $("mapAttribution"),
      mapRecenter: $("mapRecenter"),
      mapScale: $("mapScale"),
      mapScaleText: $("mapScaleText"),
      mapScaleLine: $("mapScaleLine"),
      zoomIn: $("zoomIn"),
      zoomOut: $("zoomOut"),
      pageTitle: $("pageTitle"),
      pageMeta: $("pageMeta"),
      pageBack: $("pageBack"),
      cwEntry: $("cwEntry"),
      cardEntry: $("cardEntry"),
      imageEntry: $("imageEntry"),
      satelliteRefreshEntry: $("satelliteRefreshEntry"),
      satelliteDetail: $("satelliteDetail"),
      views: document.querySelectorAll(".desk-view"),
      msgList: $("msgList"),
      busyHint: $("busyHint"),
      chatTargetBar: $("chatTargetBar"),
      chatTargetText: $("chatTargetText"),
      chatTargetPick: $("chatTargetPick"),
      chatTargetBack: $("chatTargetBack"),
      contactList: $("contactList"),
      contactDetail: $("contactDetail"),
      phrasePop: $("phrasePop"),
      phraseToggle: $("phraseToggle"),
      stationList: $("stationList"),
      cwList: $("cwList"),
      phraseTools: $("phraseTools"),
      phraseList: $("phraseList"),
      fragHint: $("fragHint"),
      satelliteTools: $("satelliteTools"),
      satelliteList: $("satelliteList"),
      settingsList: $("settingsList"),
      settingsSubBody: $("settingsSubBody"),
      composer: $("composer"),
      composerInput: $("composerInput"),
      sendBtn: $("sendBtn"),
      disconnectBar: $("disconnectBar"),
      reconnectBtn: $("reconnectBtn"),
      pairView: $("pairView"),
      pairForm: $("pairForm"),
      pairInput: $("pairInput"),
      pairError: $("pairError"),
      pairClock: $("pairClock"),
      authComputerName: $("authComputerName"),
      authMethods: $("authMethods"),
      authMethodHint: $("authMethodHint"),
      authPasswordField: $("authPasswordField"),
      authPassword: $("authPassword"),
      authPasswordSubmit: $("authPasswordSubmit"),
      authPasskey: $("authPasskey"),
      authPairField: $("authPairField"),
      authPairSubmit: $("authPairSubmit"),
      authDesc: $("authDesc"),
      lockBtn: $("lockBtn"),
      lockScreen: $("lockScreen"),
      lockForm: $("lockForm"),
      lockClock: $("lockClock"),
      lockDesc: $("lockDesc"),
      lockPasswordField: $("lockPasswordField"),
      lockPassword: $("lockPassword"),
      lockError: $("lockError"),
      lockSubmit: $("lockSubmit"),
      lockBiometric: $("lockBiometric"),
      lockWaitHint: $("lockWaitHint"),
      phonePreview: $("phonePreview"),
      phoneBannerText: $("phoneBannerText"),
      phoneBannerAction: $("phoneBannerAction"),
      phoneToast: $("phoneToast"),
      phoneLock: $("phoneLock"),
      phoneClock: $("phoneClock"),
      lockTime: $("lockTime"),
      lockBattery: $("lockBattery"),
      lockRadio: $("lockRadio"),
      lockConnection: $("lockConnection"),
      lockUnlock: $("lockUnlock"),
      selftestModal: $("selftestModal"),
      selftestBody: $("selftestBody"),
      selftestTone: $("selftestTone"),
      selftestDetect: $("selftestDetect"),
      selftestRun: $("selftestRun"),
      selftestClose: $("selftestClose"),
      selftestLevel: $("selftestLevel"),
      selftestLevelText: $("selftestLevelText"),
      symbolModal: $("symbolModal"),
      symbolGrid: $("symbolGrid"),
      symTabPrimary: $("symTabPrimary"),
      symTabAlternate: $("symTabAlternate"),
      symbolClose: $("symbolClose"),
      rawModal: $("rawModal"),
      rawTitle: $("rawTitle"),
      rawBody: $("rawBody"),
      rawCopy: $("rawCopy"),
      rawClose: $("rawClose"),
      formModal: $("formModal"),
      formCard: $("formCard"),
      formTitle: $("formTitle"),
      formFields: $("formFields"),
      formError: $("formError"),
      formCancel: $("formCancel"),
      regexHelpModal: $("regexHelpModal"),
      regexHelpList: $("regexHelpList"),
      regexHelpClose: $("regexHelpClose"),
      regexHelpTry: $("regexHelpTry"),
      contactTools: $("contactTools")
    };

    el.gridLines = document.createElement("div");
    el.gridLines.className = "desk-grid-lines";
    el.mapCanvas.insertBefore(el.gridLines, el.gridLayer);

    $("phoneClose").addEventListener("click", function () {
      phoneMode = "off";
      renderPhone();
      renderSegs();
    });

    el.navToggle.addEventListener("click", function () {
      setNavCollapsed(el.app.dataset.nav !== "collapsed");
    });

    el.modeToggle.addEventListener("click", function () {
      setMode(mode === "dark" ? "light" : "dark");
    });

    el.skinToggle.addEventListener("click", function () {
      setSkin(skin === "instrument" ? "paper" : "instrument");
    });

    el.reconnectBtn.addEventListener("click", function () {
      setState("connecting");
      setTimeout(function () { setState("connected"); }, 600);
    });

    if (el.chatTargetBack) el.chatTargetBack.addEventListener("click", exitPrivateChat);
    if (el.chatTargetPick) el.chatTargetPick.addEventListener("click", pickChatTarget);
    if (el.satelliteRefreshEntry) {
      el.satelliteRefreshEntry.addEventListener("click", refreshSatellites);
    }
    bindOfflineProgress();
    bindTrackEvents();
    bindLevelMeter();
    bindSelftest();
    bindSymbolPicker();
    bindNav();
    bindHeader();
    bindRawModal();
    bindForm();
    bindPhrases();
    bindMap();
    if (global.RC && global.RC.aprsSymbols && global.RC.aprsSymbols.onReady) {
      global.RC.aprsSymbols.onReady(function () {
        if (state === "connected") renderMap();
      });
    }
    bindComposer();
    bindPairing();
    bindUnlock();
    bindLock();
    RC.bridge.onConnectionChange(function (status, detail) {
      if (status === "locked") {
        showLock();
      } else if (status === "connected") {
        if (lockVisible) hideLock();
        setState("connected");
        maybeRegisterDeviceFromToken();
      } else if (status === "unpaired") {
        handleUnpaired(detail);
      } else if (status === "disconnected") {
        if (!lockVisible) setState(RC.bridge.hasToken() ? "disconnected" : "unpaired");
      } else if (status === "rejected") {
        if (detail && (detail.code === "LOCKED" || detail.code === "LOGIN_LOCKED")) {
          showLock();
          return;
        }
        if (state !== "connected") setState("disconnected");
        toast(pairErrorText(detail));
      }
    });
    renderSegs();
    RC.i18n.applyStatic();
    setNavCollapsed(false);
    setSkin(skin);
    setMode(mode);
    setLockText();
    tickLockClock();
    setView("chat");
    loadDevices();

    el.composerInput.placeholder = t("desktop.chat.placeholder");

    RC.i18n.onChange(function () {
      el.composerInput.placeholder = t("desktop.chat.placeholder");
      el.navList.innerHTML = "";
      bindNav();
      setNavCollapsed(el.app.dataset.nav === "collapsed");
      setSkin(skin);
      setMode(mode);
      renderSegs();
      renderMessages();
      renderStations();
      renderContacts();
      renderSatellites();
      renderPhrases();
      renderCw();
      renderSettingsRoot();
      if (settingsPath !== "root") renderSettingsSub(settingsPath);
      renderRadioStatus();
      el.linkText.textContent = linkStatusText(state);
      renderPhone();
      setLockText();
      renderMapProviderChips(desktopResolveMapMode());
      updateDesktopAttribution(desktopResolveMapMode());
      updateTileStats();
      updateMapCount();
      updateMapRecenter();
      updateScaleBar();
      renderMapOnlineControl();
      renderMapLayerControl();
      setView(view);
    });

    // 演示台调试入口：文件选择器无法被自动化，暴露暂存流程便于验证后续链路
    RC.desktopDebug = { stageAndPreviewImage: stageAndPreviewImage };

    tickClock();
    setInterval(tickClock, 20000);
    RC.bridge.on("config.onChanged", function (payload) {
      var hasMode = payload && typeof payload.aprsLinkMode === "string";
      var linkChanged = hasMode && (!config || config.aprsLinkMode !== payload.aprsLinkMode);
      if (hasMode && config) {
        config.aprsLinkMode = payload.aprsLinkMode;
        syncLinkModeAttr();
        syncImageEntry();
        if (view === "cw") {
          if (audioLinkAvailable()) renderCw();
          else setView("chat");
        }
      }
      if (payload && typeof payload.signalRawAlways === "boolean") {
        if (config) config.signalRawAlways = payload.signalRawAlways;
        if (signalAlwaysRaw !== payload.signalRawAlways) {
          signalAlwaysRaw = payload.signalRawAlways;
          if (settingsPath === "signals" && signalView) signalView.syncRawAll();
        }
      }
      if (payload && payload.origin === "desktop" && settingsPath === "signals" && signalView) {
        return;
      }
      if (settingsPath === "device" || linkChanged) loadDevices();
      loadSettings();
    });
    RC.bridge.on("device.onRouteChanged", function (payload) {
      if (payload) route = Object.assign({}, route || {}, payload);
      renderRadioStatus();
      RC.bridge.call("config.get").then(function (cfg) {
        if (!cfg) return;
        config = cfg;
        updateBrandCall();
        syncImageEntry();
        renderRadioStatus();
        if (view === "cw") renderCw();
      }).catch(function () {});
    });
    RC.bridge.on("kiss.onStatus", function (payload) {
      if (!payload) return;
      kiss = kiss || { status: {} };
      kiss.status = Object.assign({}, kiss.status || {}, payload);
      renderRadioStatus();
    });
    RC.bridge.on("quansheng.onStatus", function (payload) {
      if (!payload) return;
      quansheng = quansheng || { status: {} };
      quansheng.status = Object.assign({}, quansheng.status || {}, payload);
      renderRadioStatus();
    });
    RC.bridge.on("chat.onMessage", function (payload) {
      var message = payload && payload.message;
      loadChat();
      if (message && message.messageType === "image") loadImages();
      // 收到入站消息时提示用户：当前不在会话页或不在对应会话也要可见（对齐移动端跨页提示）
      if (message && message.direction === "rx" && !(view === "chat" && inCurrentChat(message))) {
        toast(t("web.msg.received"));
      }
    });
    RC.bridge.on("chat.onStatus", function (payload) {
      if (payload && payload.busy === undefined) loadChat();
    });
    RC.bridge.on("chat.onReaction", function () { loadChat(); });
    RC.bridge.on("contact.onChanged", function () { loadContacts(); });
    RC.bridge.on("station.onChanged", function () { loadStations(); });
    RC.bridge.on("aprs.status", function (payload) {
      if (!payload) return;
      aprsSettings = Object.assign({}, aprsSettings || {}, payload);
      renderStations();
      renderMap();
      renderMapOnlineControl();
    });
    RC.bridge.on("location.onUpdate", function (payload) { applyDesktopLocation(payload); });
    RC.bridge.on("map.onSettingsChanged", function () { loadSettings(); });
    RC.bridge.on("permissions.onChanged", function () { loadSettings(); });
    RC.bridge.on("signal.onRecord", function (payload) {
      var record = payload && payload.record;
      if (!record || !signalsLoaded) return;
      var existing = -1;
      for (var i = 0; i < signals.length; i += 1) {
        if (signals[i].id === record.id) { existing = i; break; }
      }
      if (existing >= 0) {
        signals[existing] = record;
        if (settingsPath === "signals" && signalView) signalView.updateRecord(record);
        return;
      }
      signals.unshift(record);
      if (signals.length > 1000) signals.length = 1000;
      if (settingsPath === "signals" && signalView) {
        if (signalMatches(record)) signalView.prepend(record);
        signalView.updateCount();
      }
    });
    RC.bridge.on("cw.onMessage", function () { loadCw(); });
    RC.bridge.on("chat.onStatus", function (payload) {
      if (!payload || payload.busy === undefined) return;
      phoneMessageBusy = payload.busy === "phone";
      syncRemoteBusy();
    });
    RC.bridge.on("voice.onState", function (payload) {
      if (!payload) return;
      var next = payload.state;
      phoneLinkBusy = next === "preparing" || next === "tx" || next === "draining";
      syncRemoteBusy();
    });
    setState(RC.bridge.hasToken() ? "connecting" : "unpaired");
    refreshAuthInfo();
    refreshAuthPasskeySupport();
    refreshAuthState();
    refreshLockInfo();
    RC.bridge.init().then(function () {
      if (RC.bridge.hasToken() && state === "connecting" && !lockVisible) {
        setState("connected");
        maybeRegisterDeviceFromToken();
      }
    }).catch(function () {});
    if (!RC.bridge.hasToken()) tryDeviceAutoLogin();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
