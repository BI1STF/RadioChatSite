/* ============================================================
 * RadioChat · 桌面端远程界面（演示页）
 * desktop.js —— 页面骨架、数据加载与连接状态机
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
  /**
   * 消息记录筛选标签匹配表：新增标签时只需在这里追加一项，
   * 标签列表与倒排索引都会自动覆盖。
   */
  var SIGNAL_TAG_MATCHERS = {
    tx: function (record) { return (record.source || "rf") === "tx"; },
    rx: function (record) {
      var source = record.source || "rf";
      return source === "rf" || source === "aprsIs" || source === "relay";
    },
    rf: function (record) {
      var source = record.source || "rf";
      return source === "tx" || source === "rf" || source === "relay";
    },
    aprsIs: function (record) { return (record.source || "rf") === "aprsIs"; },
    text: function (record) { return record.kind === "text"; },
    position: function (record) { return record.kind === "position"; },
    status: function (record) { return record.kind === "status"; },
    relay: function (record) { return record.source === "relay" || record.relayed === true; },
    micE: function (record) {
      return !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
    },
    other: function (record) {
      return ["text", "position", "status"].indexOf(record.kind) < 0;
    }
  };
  var SIGNAL_FILTER_TAGS = Object.keys(SIGNAL_TAG_MATCHERS);
  var signalFilterIndex = { byTag: {}, haystacks: {} };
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
  var mapCenter = null;
  var onlinePanelOpen = false;
  var layerPanelOpen = false;
  var mapLabelsVisible = false;
  var ONLINE_RANGES = [1, 3, 5, 12, 24];
  var desktopMapMode = null;
  var tileProvider = "";
  var desktopOfflineProvider = null;
  var offlinePageData = null;
  var offlineNationEstimate = null;
  var offlineNationEstimatePending = "";
  var tileNodes = {};
  var tileStats = { hits: 0, misses: 0, active: false, epoch: 0 };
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
    if (!el.stateSeg) return;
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

  function persistPref(key, value) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, value);
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function readPref(key) {
    try {
      return global.localStorage ? global.localStorage.getItem(key) : null;
    } catch (e) { return null; }
  }

  function setSkin(next) {
    skin = next;
    persistPref("rc.desktop.skin", next);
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
    persistPref("rc.desktop.mode", next);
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
    if (global.__SP_STANDALONE || global.__SP_STANDALONE_ACTIVE) renderRadioStatus();

    applyEnabled();
    if (next === "connected") {
      // 重连后丢弃本地瓦片节点，全部改由手机缓存重新提供
      tileNodes = {};
      tileStats = { hits: 0, misses: 0, active: false, epoch: 0 };
      hideTileStats();
      el.tileLayer.innerHTML = "";
      loadAll();
    }
    renderRadioStatus();
    renderPhone();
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
    setProgrammerMode(false);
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
      RC.bridge.call("i18n.getLanguage").then(function (res) {
        if (res && res.language && res.language !== RC.i18n.getLanguage()) {
          RC.i18n.setLanguage(res.language, { notifyBridge: false });
        }
      }).catch(function () {});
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

  /** 音频专属入口（CW / 发送图片）仅在实际音频链路连接后展示，默认隐藏 */
  function audioLinkAvailable() {
    if (state !== "connected" || currentLinkMode() !== "audio") return false;
    if (route && typeof route.connected === "boolean") return route.connected;
    return !!(config && config.connected === true);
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
    if (global.__SP_STANDALONE || global.__SP_STANDALONE_ACTIVE) {
      var usbConnected = !!(programmerState.device && programmerState.device.session && programmerState.device.session.open && programmerState.probe);
      el.linkDot.dataset.tone = usbConnected ? "ok" : "off";
      el.linkText.textContent = usbConnected
        ? ((RC.i18n && RC.i18n.getLanguage() === "en" ? "Connected · " : "已连接 · ") + (programmerState.probe.firmwareVersion || programmerState.probe.firmwareBrand || "USB"))
        : (RC.i18n && RC.i18n.getLanguage() === "en" ? "Not connected" : "未连接手台");
      el.radioDot.dataset.tone = el.linkDot.dataset.tone;
      el.radioText.textContent = el.linkText.textContent;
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
        rebuildSignalFilterIndex();
        if (settingsPath !== "signals") return;
        if (signalView) signalView.repaintPreservingScroll();
        else renderSignals();
      });
    }
    return RC.bridge.call("signal.list", { limit: 5000 }).then(function (result) {
      signals = result.items || [];
      signalsLoaded = true;
      rebuildSignalFilterIndex();
      if (settingsPath === "signals") {
        if (signalView) signalView.schedulePaint();
        else renderSignals();
      }
    }).catch(function (err) {
      signalsLoaded = true;
      rebuildSignalFilterIndex();
      if (settingsPath === "signals") {
        if (signalView) signalView.schedulePaint();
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
      if (view === "cw") {
        if (audioLinkAvailable()) renderCw();
        else setView("chat");
      }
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
      if (view === "cw") {
        if (audioLinkAvailable()) renderCw();
        else setView("chat");
      }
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
    // 瓦片全部经手机端提供：命中手机缓存直接返回，未命中由手机取回并写缓存
    var url = global.location.origin + "/tiles/" + z + "/" + x + "/" + y;
    if (provider && provider.indexOf("custom:") === 0) {
      url = global.location.origin + "/tiles/" + encodeURIComponent(provider) +
        "/" + layer + "/" + z + "/" + x + "/" + y;
    }
    function hideUnloaded() {
      img.style.display = "none";
      img.removeAttribute("src");
      img.dataset.loaded = "";
    }
    var statsEpoch = tileStats.epoch;
    function attempt(index) {
      fetch(url, { cache: "no-store" }).then(function (res) {
        if (!res.ok) throw new Error("tile " + res.status);
        var cacheState = res.headers.get("X-RC-Tile-Cache");
        if (tileStats.active && statsEpoch === tileStats.epoch) {
          if (cacheState === "hit") tileStats.hits += 1;
          else tileStats.misses += 1;
        }
        updateTileStats();
        return res.blob();
      }).then(function (blob) {
        var objectUrl = URL.createObjectURL(blob);
        img.onload = function () {
          URL.revokeObjectURL(objectUrl);
          img.dataset.loaded = "1";
          if (img.dataset.visible === "1") img.style.display = "";
          updateTileStats();
        };
        img.onerror = function () {
          URL.revokeObjectURL(objectUrl);
          hideUnloaded();
        };
        img.src = objectUrl;
      }).catch(function () {
        if (index < 2) {
          // 手机端审图号/Key 快照可能尚未就绪，稍后重试两次
          setTimeout(function () { attempt(index + 1); }, 600);
          return;
        }
        // 加载失败时绝不保留无图 img 盒模型，避免 Safari 等浏览器把破图边框渲染成“假网格”
        hideUnloaded();
        if (tileStats.active && statsEpoch === tileStats.epoch) tileStats.misses += 1;
        updateTileStats();
      });
    }
    attempt(0);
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
    }
    el.tileStats.hidden = false;
    el.tileStats.textContent = t("desktop.map.tiles", { hit: tileStats.hits, fresh: tileStats.misses });
    scheduleTileStatsHide();
  }

  function updateTileStats() {
    if (!el.tileStats || !tileStats.active) return;
    el.tileStats.textContent = t("desktop.map.tiles", { hit: tileStats.hits, fresh: tileStats.misses });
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
      var num = approval && approval.approvalNumber ? " · " + t("map.approval", { code: approval.approvalNumber }) : "";
      el.mapAttribution.textContent = "地图数据 © 天地图" + num;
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

  /** 在线台站是否展示：网关与在线接收同时开启；关闭时筛选按钮仍可用于本地电台时间筛选 */
  function onlineReceptionOn() {
    return aprsSettings
      ? (!!aprsSettings.enabled && aprsSettings.receiveOnline !== false)
      : true;
  }

  function currentOnlineRange() {
    var hours = aprsSettings ? parseInt(aprsSettings.onlineRangeHours, 10) : 3;
    return hours === 0 || ONLINE_RANGES.indexOf(hours) >= 0 ? hours : 3;
  }

  function currentLocalRange() {
    var hours = aprsSettings ? parseInt(aprsSettings.localRangeHours, 10) : 0;
    return hours === 0 || ONLINE_RANGES.indexOf(hours) >= 0 ? hours : 0;
  }

  function onlineRangeLabel(hours) {
    return hours ? t("map.online.range.h" + hours) : t("map.online.local");
  }

  function localRangeLabel(hours) {
    return hours ? t("map.online.range.h" + hours) : t("map.filter.all");
  }

  /** 当前地图应展示的台站：在线/本地分别按各自接收时间档过滤 */
  function visibleMapStations() {
    var list = stations || [];
    var onlineRange = currentOnlineRange();
    var localRange = currentLocalRange();
    var onlineCutoff = Date.now() - onlineRange * 3600 * 1000;
    var localCutoff = Date.now() - localRange * 3600 * 1000;
    return list.filter(function (station) {
      var heard = station.lastHeard ? Date.parse(station.lastHeard) : NaN;
      if (station.source === "aprsIs") {
        if (!onlineReceptionOn() || !onlineRange) return false;
        return isFinite(heard) && heard >= onlineCutoff;
      }
      if (!localRange) return true;
      return isFinite(heard) && heard >= localCutoff;
    });
  }

  function renderMapOnlineControl() {
    if (!el.mapOnlineControl) return;
    // 按钮始终显示；在线接收开启时分别筛选在线/本地，关闭时仅筛选本地
    el.mapOnlineControl.hidden = false;
    if (!el.mapOnlineToggle || !el.mapOnlineToggleText || !el.mapOnlinePanel) return;
    var hours = currentOnlineRange();
    var localHours = currentLocalRange();
    var onlineOn = onlineReceptionOn();
    var summary = (onlineOn ? onlineRangeLabel(hours) + " / " : "") + localRangeLabel(localHours);
    el.mapOnlineToggle.classList.toggle("is-active",
      (onlineOn && hours > 0) || localHours > 0);
    el.mapOnlineToggle.setAttribute("aria-expanded", String(onlinePanelOpen));
    el.mapOnlineToggle.title = t("map.filter.title");
    el.mapOnlineToggle.setAttribute("aria-label", t("map.filter.title") + " · " + summary);
    el.mapOnlineToggleText.textContent = t("map.filter.title") + " · " + summary;
    el.mapOnlinePanel.hidden = !onlinePanelOpen;
    if (!onlinePanelOpen) return;
    clear(el.mapOnlinePanel);
    el.mapOnlinePanel.appendChild(node("div", "desk-map-online-panel-title", t("map.filter.title")));
    var columns = node("div", "desk-map-online-columns");
    function appendGroup(title, ranges, selected, labelOf, attrName, onPick) {
      var group = node("div", "desk-map-online-group");
      group.appendChild(node("div", "desk-map-online-section-title", title));
      ranges.forEach(function (range) {
        var option = node("button", "desk-map-online-option" +
          (range === selected ? " is-active" : ""), labelOf(range));
        option.type = "button";
        option.setAttribute("role", "radio");
        option.setAttribute("aria-checked", String(range === selected));
        option.setAttribute(attrName, String(range));
        option.addEventListener("click", function (event) {
          event.stopPropagation();
          onPick(range);
        });
        group.appendChild(option);
      });
      columns.appendChild(group);
    }
    if (onlineOn) {
      appendGroup(t("map.filter.online"), [0].concat(ONLINE_RANGES), hours,
        onlineRangeLabel, "data-online-range", setOnlineRange);
    }
    appendGroup(t("map.filter.local"), [0].concat(ONLINE_RANGES), localHours,
      localRangeLabel, "data-local-range", setLocalRange);
    el.mapOnlinePanel.appendChild(columns);
    if (onlineOn) {
      el.mapOnlinePanel.appendChild(node("div", "desk-map-online-panel-hint",
        (aprsSettings && aprsSettings.status === "connected")
          ? t("map.online.hint")
          : t("map.online.offline")));
    }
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
        renderStations();
        renderMap();
        renderMapOnlineControl();
      })
      .catch(function (err) {
        toast((err && (err.message || err.code)) || t("desktop.form.failed"));
      });
  }

  function setLocalRange(hours) {
    if (hours !== 0 && ONLINE_RANGES.indexOf(hours) < 0) return;
    RC.bridge.call("aprs.settings.set", { localRangeHours: hours })
      .then(function (res) {
        aprsSettings = res || Object.assign({}, aprsSettings || {}, { localRangeHours: hours });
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

    var about = node("div", "desk-settings-group");
    about.appendChild(node("div", "desk-settings-title", t("desktop.settings.section.about")));
    var versionRow = navRow("version", t("desktop.settings.version"),
      appVersion ? appVersion.appVersion : "—");
    bindVersionTap(versionRow);
    about.appendChild(versionRow);
    about.appendChild(navRow("legal", t("desktop.settings.legal"),
      legalState && legalState.accepted ? t("desktop.settings.accepted") : t("desktop.settings.notAccepted")));
    about.appendChild(navRow("storage", t("desktop.settings.group.storage"),
      storage ? formatBytes(storage.totalBytes) : "—"));
    el.settingsList.appendChild(about);

    // 与手机端一致：实验功能分组放在「关于」之后
    if (config.experimentalEnabled) {
      var lab = node("div", "desk-settings-group desk-settings-experimental");
      lab.appendChild(node("div", "desk-settings-title", t("desktop.settings.section.experimental")));
      lab.appendChild(navRow("qr", t("desktop.settings.qr"), ""));
      lab.appendChild(navRow("passcode", t("desktop.settings.passcode"), ""));
      lab.appendChild(navRow("programmer", t("desktop.settings.programmer"), ""));
      el.settingsList.appendChild(lab);
    }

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
    setProgrammerMode(path === "programmer");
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
      programmer: "desktop.settings.programmer",
      beacon: "desktop.settings.smartBeacon",
      "map-offline": "settings.map.offline.manage"
    };
    el.pageTitle.textContent = path === "map-offline"
      ? offlineProviderTitle(desktopOfflineProvider)
      : t(titles[path] || "desktop.nav.settings");
    el.pageMeta.textContent = "";
    renderSettingsSub(path);
    if (path === "programmer") renderProgrammerPanel();
    if (path === "signals") loadSignals();
  }

  function closeSettings() {
    settingsPath = "root";
    setProgrammerMode(false);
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
    if (path === "programmer") { programmerState._loaded = false; return renderProgrammer(); }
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
    var deviceDbRow = node("button", "desk-setting-row desk-nav-row desk-device-db-row");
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

    // 位置与网络：通过网络发送信标（只控制信标；iGate「在线发送」是总开关）
    var networkGroup = buildSettingsGroup(t("settings.section.position_network"), []);
    var beaconOnline = config.sendBeaconOnline !== false;
    var masterOnline = aprsSettings
      ? aprsSettings.sendPositionOnline !== false
      : config.sendPositionOnline !== false;
    networkGroup.appendChild(buildSwitchRow(t("desktop.settings.aprsSendPosition"),
      beaconOnline, function (next, report) {
        writeConfig({ sendBeaconOnline: next }, function (ok, message) {
          if (ok) {
            config.sendBeaconOnline = next;
            renderBeacon();
            report(true);
          } else {
            report(false, message);
          }
        });
      }, {
        hint: t(beaconOnline
          ? (masterOnline
            ? "settings.aprsIs.send_position.hint_on"
            : "settings.aprsIs.send_position.hint_master_off")
          : "settings.aprsIs.send_position.hint_off")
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
    var ambiguity = parseInt(config.beaconAmbiguity, 10);
    if (!(ambiguity >= 0 && ambiguity <= 8)) ambiguity = 0;
    var ambiguityRow = node("button", "desk-setting-row desk-nav-row");
    ambiguityRow.type = "button";
    ambiguityRow.appendChild(node("span", "desk-setting-label", t("settings.beacon.ambiguity")));
    ambiguityRow.appendChild(node("span", "desk-setting-value",
      t("settings.beacon.ambiguity.option." + ambiguity)));
    ambiguityRow.appendChild(node("span", "desk-row-arrow", "›"));
    ambiguityRow.addEventListener("click", function () { openBeaconAmbiguityForm(); });
    beaconGroup.appendChild(ambiguityRow);
    beaconGroup.appendChild(node("div", "desk-setting-note", t("settings.beacon.ambiguity.footer")));
    beaconGroup.appendChild(node("div", "desk-setting-note", t("settings.beacon.footer")));
    el.settingsSubBody.appendChild(beaconGroup);
  }

  /** 位置掩蔽：弹窗选择 APRS 位置模糊等级 0~4 */
  function openBeaconAmbiguityForm() {
    var current = parseInt(config.beaconAmbiguity, 10);
    if (!(current >= 0 && current <= 8)) current = 0;
    var options = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(function (level) {
      return {
        value: String(level),
        label: t("settings.beacon.ambiguity.option." + level) + " · " +
          t("settings.beacon.ambiguity.meta." + level)
      };
    });
    openForm(t("settings.beacon.ambiguity"), [{
      key: "ambiguity",
      label: t("settings.beacon.ambiguity"),
      type: "select",
      value: String(current),
      options: options,
      hint: t("settings.beacon.ambiguity.footer")
    }], function (values) {
      var next = parseInt(values.ambiguity, 10);
      if (!(next >= 0 && next <= 8)) next = 0;
      return RC.bridge.call("config.set", { values: { beaconAmbiguity: next } })
        .then(function () {
          config.beaconAmbiguity = next;
          renderBeacon();
          toast(t("desktop.settings.saved"));
        });
    });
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

      if (kiss.config.kissTransport === "usb") {
        var kissAutoBaud = kiss.config.kissBaudAuto === true;
        kissGroup.appendChild(buildSwitchRow(t("desktop.device.kissAutoBaud"), kissAutoBaud,
          function (next, report) {
            RC.bridge.call("kiss.settings.set", { kissBaudAuto: next })
              .then(function () { loadDevices(); report(true); toast(t("desktop.settings.saved")); })
              .catch(function (err) { report(false, formErrorText(err)); });
          }));
        if (!kissAutoBaud) {
          var currentBaud = parseInt(kiss.config.kissBaudRate, 10) || 115200;
          var baudRates = [9600, 19200, 38400, 57600, 115200, 230400];
          if (baudRates.indexOf(currentBaud) < 0) baudRates.push(currentBaud);
          baudRates.sort(function (a, b) { return a - b; });
          var kissBaud = baudRates.map(function (rate) {
            return { value: String(rate), label: rate + " bps" };
          });
          kissBaud.push({ value: "custom", label: t("settings.link.baud.custom") });
          var kissBaudRow = buildSelectRow(t("desktop.device.kissBaud"), kissBaud,
            String(currentBaud), function (value) {
              if (value === "custom") {
                openKissCustomBaudForm();
                return;
              }
              RC.bridge.call("kiss.settings.set", { kissBaudRate: parseInt(value, 10) })
                .then(function () { loadDevices(); toast(t("desktop.settings.saved")); })
                .catch(function (err) { toast(formErrorText(err)); });
            });
          kissBaudRow.classList.add("desk-subconfig");
          kissGroup.appendChild(kissBaudRow);
        }
        var kissTestRow = navRowBy(kissAutoBaud ? "" : "desk-subconfig",
          t("desktop.device.kissBaudTest"), "");
        kissTestRow.addEventListener("click", openKissBaudTest);
        kissGroup.appendChild(kissTestRow);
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
      var kissDetailParts = [];
      if (kissState === "connected") {
        if (kiss.config.kissTransport === "usb" && kiss.config.kissBaudAuto === true) {
          if (kissStatus.autoBaudLocked && kissStatus.activeBaudRate) {
            kissDetailParts.push(t("settings.link.baud.detected", { rate: kissStatus.activeBaudRate }));
          } else {
            kissDetailParts.push(t("settings.link.baud.detecting"));
          }
        }
        if (kissStatus.framesTx || kissStatus.framesRx) {
          kissDetailParts.push("TX " + (kissStatus.framesTx || 0) + " / RX " + (kissStatus.framesRx || 0));
        }
      } else if (kissStatus.lastError) {
        kissDetailParts.push(kissStatus.lastError);
      }
      var kissDetail = kissDetailParts.length ? " · " + kissDetailParts.join(" · ") : "";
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

  function signalKeywordHaystack(record) {
    var isMicE = !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
    var deviceName = !isMicE && record.to && RC.aprsDevices
      ? RC.aprsDevices.deviceLabel(record.to) : "";
    return [
      record.from, record.to, deviceName, record.path, signalDisplaySummary(record), record.raw,
      signalKindLabel(record.kind), signalSourceLabel(record.source)
    ].join("\n").toLowerCase();
  }

  function resetSignalFilterIndex() {
    signalFilterIndex = { byTag: {}, haystacks: {} };
    SIGNAL_FILTER_TAGS.forEach(function (tag) {
      signalFilterIndex.byTag[tag] = new Set();
    });
  }

  /** 单条记录增量入索引；标签新增时由 SIGNAL_TAG_MATCHERS 自动覆盖 */
  function indexSignalRecord(record) {
    if (!record || !record.id) return;
    SIGNAL_FILTER_TAGS.forEach(function (tag) {
      var matcher = SIGNAL_TAG_MATCHERS[tag];
      var set = signalFilterIndex.byTag[tag];
      if (matcher && matcher(record)) set.add(record.id);
      else set.delete(record.id);
    });
    signalFilterIndex.haystacks[record.id] = signalKeywordHaystack(record);
  }

  function rebuildSignalFilterIndex() {
    resetSignalFilterIndex();
    signals.forEach(indexSignalRecord);
  }

  resetSignalFilterIndex();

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

  function signalMatchesKeyword(record) {
    if (!signalQuery) return true;
    if (signalRegexMode) {
      try {
        return new RegExp(signalQuery).test(String(record.raw || ""));
      } catch (e) {
        return false;
      }
    }
    var haystack = signalFilterIndex.haystacks[record.id] || signalKeywordHaystack(record);
    return haystack.indexOf(signalQuery.toLowerCase()) >= 0;
  }

  /** 多标签约束之间为「且」：选中必须命中，排除必须不命中 */
  function signalMatches(record) {
    var tagsOk = SIGNAL_FILTER_TAGS.every(function (tag) {
      var state = signalTagStates[tag];
      if (!state) return true;
      var matcher = SIGNAL_TAG_MATCHERS[tag];
      var hit = matcher ? matcher(record) : false;
      return state === "selected" ? hit : !hit;
    });
    return tagsOk && signalMatchesKeyword(record);
  }

  /** 先按标签倒排索引收窄候选，再做关键字匹配 */
  function signalCandidateRecords() {
    var selected = [];
    var excluded = [];
    SIGNAL_FILTER_TAGS.forEach(function (tag) {
      if (signalTagStates[tag] === "selected") selected.push(tag);
      else if (signalTagStates[tag] === "excluded") excluded.push(tag);
    });
    if (!selected.length && !excluded.length) return signals;
    var base = null;
    selected.forEach(function (tag) {
      var set = signalFilterIndex.byTag[tag];
      if (set && (!base || set.size < base.size)) base = set;
    });
    return signals.filter(function (record) {
      if (base && !base.has(record.id)) return false;
      for (var i = 0; i < selected.length; i += 1) {
        var selectedSet = signalFilterIndex.byTag[selected[i]];
        if (selectedSet && !selectedSet.has(record.id)) return false;
      }
      for (var j = 0; j < excluded.length; j += 1) {
        var excludedSet = signalFilterIndex.byTag[excluded[j]];
        if (excludedSet && excludedSet.has(record.id)) return false;
      }
      return true;
    });
  }

  function signalVisibleRecords() {
    return signalCandidateRecords().filter(signalMatchesKeyword);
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
          rebuildSignalFilterIndex();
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

    var loading = node("div", "desk-signal-loading", t("signalLog.loading"));
    loading.style.display = "none";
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
      schedulePaint();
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

    var paintToken = 0;

    /** 先让筛选标签状态样式绘制一帧，再原位刷新列表；不隐藏列表以免页面跳动 */
    function schedulePaint() {
      var token = ++paintToken;
      var run = function () {
        if (token !== paintToken) return;
        paintList();
      };
      if (window.requestAnimationFrame) {
        window.requestAnimationFrame(function () { setTimeout(run, 0); });
      } else {
        setTimeout(run, 0);
      }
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
        shown: signalVisibleRecords().length,
        total: signals.length
      });
    }

    function paintList() {
      var visible = signalVisibleRecords();
      visibleCache = visible;
      renderedCount = 0;
      itemsById = {};
      loading.style.display = "none";
      list.style.display = "";
      clear(list);
      appendNextPage();
      empty.textContent = signalRegexInvalid
        ? t("signalLog.search.regex.invalid")
        : t(signals.length ? "signalLog.empty.filtered" : "signalLog.empty");
      empty.hidden = visible.length > 0;
      updateCount();
    }

    var filterButtons = {};

    /** 原地同步标签三态，只改样式与 ARIA，不重建按钮以免页面抖动 */
    function syncFilterButton(tag) {
      var button = filterButtons[tag];
      if (!button) return;
      var state = signalTagStates[tag] || "none";
      var label = signalFilterAriaLabel(tag);
      button.className = "desk-signal-filter" + (state === "excluded" ? " is-excluded" : "");
      button.setAttribute("data-state", state);
      button.setAttribute("aria-pressed", String(state === "selected"));
      button.setAttribute("aria-label", label);
      button.title = label;
    }

    function renderFilters() {
      if (Object.keys(filterButtons).length) {
        SIGNAL_FILTER_TAGS.forEach(syncFilterButton);
        return;
      }
      clear(filterChips);
      SIGNAL_FILTER_TAGS.forEach(function (tag) {
        var button = node("button", "desk-signal-filter", t("signalLog.filter." + tag));
        button.type = "button";
        button.addEventListener("click", function () {
          toggleSignalTag(tag);
          syncFilterButton(tag);
          schedulePaint();
        });
        filterChips.appendChild(button);
        filterButtons[tag] = button;
        syncFilterButton(tag);
      });
    }

    signalView = {
      paintList: paintList,
      schedulePaint: schedulePaint,
      updateCount: updateCount,
      syncRawAll: syncAllRaw,
      prepend: function (record) {
        loading.style.display = "none";
        list.style.display = "";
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
    el.settingsSubBody.appendChild(loading);
    el.settingsSubBody.appendChild(list);
    el.settingsSubBody.appendChild(listMore);
    el.settingsSubBody.appendChild(empty);
    renderFilters();
    schedulePaint();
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

  // ---------------- 对讲机写频（PC 工作台，Web Serial 直连） ----------------
  var programmerState = {
    profiles: [],
    selectedProfile: null,
    selectedLoadingId: "",
    onlyUsedChannels: false,
    editMode: false,
    maxCount: 20,
    selectedProfileId: "",
    importText: "",
    parsed: null,
    importName: "",
    probe: null,
    device: null,
    probing: false,
    probeError: "",
    heartbeatOk: true,
    heartbeatReason: "",
    heartbeatText: "",
    heartbeatTimer: null,
    backupDone: false,
    backup: null,
    backupAt: 0,
    bufferImage: null,
    readMeta: null,
    readProgress: 0,
    readInProgress: false,
    busy: "",
    writing: false,
    writeStatus: "",
    qrTimer: null,
    qrFrames: null,
    qrIndex: 0,
    qrHost: null,
    upgradeModalOpen: false,
    upgradePromptShown: false
  };


  function isNonLocalHttpPage() {
    if (global.location.protocol !== "http:") return false;
    var host = String(global.location.hostname || "");
    return !(host === "localhost" || host === "127.0.0.1" || host === "[::1]");
  }

  function programmerHTTPSUrl() {
    var host = global.location.hostname || "";
    if (host.indexOf(":") >= 0) host = "[" + host + "]";
    var httpPort = Number(global.location.port) || 80;
    var httpsPort = Math.max(1024, httpPort - 1);
    return "https://" + host + ":" + httpsPort;
  }

  function currentBridgeToken() {
    try {
      if (global.RC && RC.bridge && typeof RC.bridge.currentToken === "function") return RC.bridge.currentToken();
    } catch (e) { /* 忽略 */ }
    try { return global.localStorage ? (localStorage.getItem("rc.desktop.token") || "") : ""; } catch (e2) { return ""; }
  }

  /** 弹出非安全上下文不能写频的原因与「高级 → 允许/继续前往」操作指引，倒计时后跳转 HTTPS 并继续写频 */
  function openProgrammerUpgradePrompt(autoSeconds) {
    if (!isNonLocalHttpPage() || programmerState.upgradeModalOpen) return;
    var countdownSeconds = autoSeconds == null ? 12 : autoSeconds;
    programmerState.upgradeModalOpen = true;
    openForm(t("programmer.serialUpgradeTitle"), [], function () {
      closeForm();
      return Promise.resolve(false);
    });
    var card = el.formCard;
    var actions = card.querySelector(".desk-modal-actions");
    // 隐藏默认提交按钮，换成自定义按钮组
    var defaultSubmit = card.querySelector('button[type="submit"]');
    if (defaultSubmit) defaultSubmit.hidden = true;
    el.formCancel.textContent = t("programmer.serialUpgradeStay");
    clear(el.formFields);

    var box = node("div", "desk-programmer-upgrade");
    box.setAttribute("data-prog-upgrade-modal", "1");
    box.appendChild(node("p", "desk-form-note desk-programmer-upgrade-reason", t("programmer.serialUpgradeReason")));
    var steps = node("div", "desk-programmer-upgrade-steps");
    [1, 2, 3].forEach(function (n) {
      steps.appendChild(node("div", "desk-programmer-upgrade-step", t("programmer.serialUpgradeStep" + n)));
    });
    box.appendChild(steps);
    var targetUrl = programmerHTTPSUrl() + "/desktop/index.html?programmer=1";
    var targetLine = node("div", "desk-programmer-upgrade-target", targetUrl);
    box.appendChild(targetLine);
    var countdownNote = node("div", "desk-programmer-upgrade-countdown", t("programmer.serialUpgradeCountdown", { n: countdownSeconds }));
    box.appendChild(countdownNote);
    el.formFields.appendChild(box);

    var jumpBtn = node("button", "desk-form-submit desk-form-extra", t("programmer.serialUpgradeGo"));
    jumpBtn.type = "button";
    jumpBtn.setAttribute("data-prog-upgrade-go", "1");
    actions.insertBefore(jumpBtn, el.formCancel);

    var jumped = false;
    function navigateToHTTPS() {
      if (jumped) return;
      jumped = true;
      if (timer) clearInterval(timer);
      programmerState.upgradeModalOpen = false;
      closeForm();
      var token = currentBridgeToken();
      var url = targetUrl;
      if (token) url += "#token=" + encodeURIComponent(token);
      global.location.href = url;
    }

    jumpBtn.addEventListener("click", function () { navigateToHTTPS(); });
    countdownNote.addEventListener("click", function () {});
    var timer = setInterval(function () {
      if (programmerState.upgradeModalOpen === false) { clearInterval(timer); return; }
      if (el.formModal.hidden) { clearInterval(timer); return; }
      countdownSeconds -= 1;
      if (countdownSeconds <= 0) {
        clearInterval(timer);
        navigateToHTTPS();
      } else {
        countdownNote.textContent = t("programmer.serialUpgradeCountdown", { n: countdownSeconds });
      }
    }, 1000);
  }

  function stopProgrammerHeartbeat() {
    if (programmerState.heartbeatTimer) {
      clearInterval(programmerState.heartbeatTimer);
      programmerState.heartbeatTimer = null;
    }
  }

  function updateProgrammerHeartbeatNote(state) {
    if (!el.settingsSubBody) return;
    var dot = el.settingsSubBody.querySelector("[data-prog-heartbeat-dot]");
    if (dot) {
      var connected = !!programmerState.heartbeatOk && !!programmerState.probe;
      dot.dataset.tone = connected ? "ok" : "off";
      dot.title = connected ? t("programmer.connectedIndicator") : t("programmer.disconnectedIndicator");
    }
  }

  function markProgrammerHeartbeat(ok, reason) {
    programmerState.heartbeatOk = !!ok;
    programmerState.heartbeatReason = ok ? "" : (reason || "");
    programmerState.heartbeatText = ok ? t("programmer.heartbeatOk") : (reason || t("programmer.heartbeatMismatch"));
    updateProgrammerHeartbeatNote(programmerState.heartbeatText);
  }

  function startProgrammerHeartbeat() {
    // 不再周期性向手台发送 0x0514 写频握手：萝卜等固件每次收到 0x0514 会强制关闭背光并保持串口写频模式
    // 连接状态由串口 reader 关闭/写频失败自然更新；用户点「读取」「写入」时会真实握手校验
    stopProgrammerHeartbeat();
    programmerState.heartbeatTimer = null;
  }

  function releaseProgrammerDevice(dev) {
    if (!dev || !dev.session) return Promise.resolve();
    var session = dev.session;
    var port = dev.port || session.port;
    return RC.programmerDevice.closeSession(session).then(function () {
      if (!port || typeof port.close !== "function") return null;
      try { return Promise.resolve(port.close()).catch(function () {}); } catch (e) { return null; }
    }).then(function () {
      if (port && typeof port.forget === "function") {
        try { return Promise.resolve(port.forget()).catch(function () {}); } catch (e2) { /* 忽略 */ }
      }
      return null;
    });
  }

  function disconnectProgrammer(silent) {
    stopProgrammerHeartbeat();
    var dev = programmerState.device;
    programmerState.device = null;
    programmerState.probe = null;
    programmerState.heartbeatOk = true;
    programmerState.heartbeatReason = "";
    programmerState.backupDone = false;
    programmerState.backup = null;
    programmerState.backupAt = 0;
    programmerState.bufferImage = null;
    programmerState.readMeta = null;
    programmerState.readInProgress = false;
    programmerState.readProgress = 0;
    programmerState.writing = false;
    programmerState.busy = "";
    programmerState.writeStatus = "";
    programmerState.probeError = "";
    var closePromise = releaseProgrammerDevice(dev);
    if (!silent && settingsPath === "programmer") renderProgrammer();
    return closePromise;
  }

  function serialPortLabel(port) {
    var info = port && typeof port.getInfo === "function" ? port.getInfo() : {};
    var vid = info && info.usbVendorId;
    var pid = info && info.usbProductId;
    if (vid != null && pid != null) {
      return "USB " + vid.toString(16).padStart(4, "0").toUpperCase() + ":" +
        pid.toString(16).padStart(4, "0").toUpperCase();
    }
    return t("programmer.serialLabel");
  }

  function probeProgrammer(shouldOpen) {
    var D = RC.programmerDevice;
    if (!D) { toast(formErrorText({ code: "NATIVE_ERROR", message: "programmer device missing" })); return; }
    if (!RC.bridge.localSerialSupport || !RC.bridge.localSerialSupport()) {
      if (isNonLocalHttpPage()) { openProgrammerUpgradePrompt(0); return; }
      toast(t("programmer.unsupportedBrowser"));
      return;
    }
    if (programmerState.probing) return;
    programmerState.probing = true;
    programmerState.probeError = "";
    programmerState.busy = "";
    programmerState.writing = false;
    programmerState.readInProgress = false;
    programmerState.heartbeatOk = true;
    stopProgrammerHeartbeat();
    var previousDevice = programmerState.device;
    programmerState.device = null;
    if (settingsPath === "programmer") renderProgrammer();
    (function run() {
      if (!shouldOpen && previousDevice && previousDevice.session && previousDevice.session.open) {
        programmerState.device = previousDevice;
        startProgrammerHeartbeat();
        return Promise.resolve();
      }
      if (!global.navigator.serial || typeof global.navigator.serial.requestPort !== "function") {
        return Promise.reject({ code: "UNSUPPORTED", message: t("programmer.unsupportedBrowser") });
      }
      return releaseProgrammerDevice(previousDevice).then(function () {
        return global.navigator.serial.requestPort();
      }).then(function (port) {
        return port.open({ baudRate: 38400, dataBits: 8, stopBits: 1, parity: "none" }).then(function () {
          var session = D.createSession(port, {
            label: serialPortLabel(port),
            vendorId: port.getInfo ? port.getInfo().usbVendorId || 0 : 0,
            productId: port.getInfo ? port.getInfo().usbProductId || 0 : 0,
            transport: "serial"
          });
          programmerState.device = { session: session, port: port, probedAt: Date.now() };
          if (typeof port.addEventListener === "function") {
            port.addEventListener("disconnect", function () {
              if (programmerState.device && programmerState.device.port === port) {
                markProgrammerHeartbeat(false, t("programmer.heartbeat.disconnected"));
                if (settingsPath === "programmer") renderProgrammer();
              }
            });
          }
        });
      });
    })().then(function () {
      var dev = programmerState.device;
      if (!dev) throw { code: "NO_RESPONSE", message: t("programmer.probeFailed", { reason: "no port" }) };
      return D.probeSession(dev.session, "serial");
    }).then(function (descriptor) {
      programmerState.probe = D.cloneDescriptor(descriptor);
      programmerState.device.probedAt = Date.now();
      programmerState.device.descriptor = programmerState.probe;
      programmerState.probing = false;
      programmerState.busy = "";
      programmerState.writing = false;
      programmerState.readInProgress = false;
      programmerState.backupDone = false;
      programmerState.backup = null;
      programmerState.writeStatus = "";
      markProgrammerHeartbeat(true);
      startProgrammerHeartbeat();
      toast(t("programmer.probeDone"));
      if (settingsPath === "programmer") renderProgrammer();
    }).catch(function (e) {
      programmerState.probing = false;
      if (e && e.code === "NO_RESPONSE") {
        programmerState.probeError = e.message;
      } else if (e && e.name === "NotFoundError") {
        programmerState.probeError = "";
      } else if (e && e.code && e.message) {
        programmerState.probeError = e.message;
      } else if (e && e.message) {
        programmerState.probeError = e.message;
      }
      var badDev = programmerState.device;
      programmerState.device = null;
      programmerState.probe = null;
      releaseProgrammerDevice(badDev).then(function () {
        if (settingsPath === "programmer") renderProgrammer();
      });
      if (settingsPath === "programmer") renderProgrammer();
    });
  }

  function programmerLayoutOf(descriptor) {
    var core = RC.programmerCore;
    return core.lookupLayout(descriptor.layoutId) || core.LAYOUTS["uvk5-stock"];
  }

  function backupProgrammer() {
    var D = RC.programmerDevice;
    var dev = programmerState.device;
    if (!D || !dev || !programmerState.probe) { toast(t("programmer.connectDeviceFirst")); return; }
    if (programmerState.writing || programmerState.readInProgress || programmerState.backupInProgress || programmerState.busy) return;
    var layout = programmerLayoutOf(programmerState.probe);
    programmerState.busy = "backup";
    programmerState.backupInProgress = true;
    programmerState.backupProgress = 0;
    programmerState.backupError = "";
    updateProgrammerProgressUI();
    updateProgrammerActionState();
    renderProgrammer();
    D.heartbeat(dev.session).then(function () {
      return D.readLayout(dev.session, layout, function (done, total) {
        programmerState.backupProgress = total ? (done / total) : 0;
        updateProgrammerProgressUI();
      });
    }).then(function (image) {
      programmerState.backup = image;
      programmerState.backupDone = true;
      programmerState.backupAt = Date.now();
      toast(t("programmer.backupDoneExportTip"));
    }).catch(function (e) {
      var msg = (e && e.message) || t("programmer.probeFailed", { reason: "backup" });
      programmerState.backupError = msg;
      toast(t("programmer.backupFailedToast", { reason: msg }));
      if (e && e.code === "MISMATCH") markProgrammerHeartbeat(false, t("programmer.heartbeat.mismatch"));
      if (e && e.code === "DISCONNECTED") markProgrammerHeartbeat(false, t("programmer.heartbeat.disconnected"));
    }).then(function () {
      programmerState.busy = "";
      programmerState.backupInProgress = false;
      if (settingsPath === "programmer") renderProgrammer();
      updateProgrammerProgressUI();
      updateProgrammerActionState();
    });
  }

  function profileDefaultName(base) {
    var core = RC.programmerCore;
    var stem = core ? core.trimName(base) : "";
    if (!stem) stem = t("programmer.title");
    stem = stem.slice(0, 40);
    var name = stem;
    var n = 2;
    var exists = function (value) {
      return programmerState.profiles.some(function (item) { return item.name === value; });
    };
    while (exists(name)) {
      var suffix = " " + n;
      name = stem.slice(0, 40 - suffix.length) + suffix;
      n += 1;
    }
    return name;
  }

  /** 从电台读取频道到右侧频道表格（仅内存展示，不自动落盘，支持“保存为”新建或覆盖） */
  function readProgrammerChannels() {
    var D = RC.programmerDevice;
    var dev = programmerState.device;
    if (!D || !dev || !programmerState.probe || programmerState.readInProgress || programmerState.writing) return;
    var layout = programmerLayoutOf(programmerState.probe);
    programmerState.readInProgress = true;
    programmerState.readProgress = 0;
    programmerState.editMode = false;
    programmerState.busy = "read";
    updateProgrammerActionState();
    renderProgrammerPanel();
    D.heartbeat(dev.session).then(function () {
      return D.readLayout(dev.session, layout, function (done, total) {
        programmerState.readProgress = total ? done / total : 0;
        updateProgrammerProgressUI();
      });
    }).then(function (image) {
      var channels = D.parseChannelImage(layout, image).map(function (ch) {
        if (!ch.name) ch.name = "CH" + String(ch.slot).padStart(3, "0");
        return ch;
      });
      var deviceName = programmerState.probe.firmwareVersion || programmerState.probe.modelFamily || t("programmer.title");
      programmerState.bufferImage = image;
      programmerState.backup = image;
      programmerState.backupDone = true;
      programmerState.backupAt = Date.now();
      programmerState.readMeta = {
        suggestedName: profileDefaultName(t("programmer.readProfileName", { device: deviceName })),
        firmwareBrand: programmerState.probe.firmwareBrand || "",
        firmwareVersion: programmerState.probe.firmwareVersion || "",
        channels: channels
      };
      programmerState.selectedProfileId = "";
      programmerState.selectedProfile = null;
      programmerState.writeStatus = t("programmer.readDone", { n: channels.length });
      toast(t("programmer.readDone", { n: channels.length }));
    }).catch(function (e) {
      programmerState.writeStatus = (e && e.message) || t("programmer.probeFailed", { reason: "read" });
      toast(programmerState.writeStatus);
      if (e && e.code === "MISMATCH") markProgrammerHeartbeat(false, t("programmer.heartbeat.mismatch"));
      if (e && e.code === "DISCONNECTED") markProgrammerHeartbeat(false, t("programmer.heartbeat.disconnected"));
    }).then(function () {
      programmerState.readInProgress = false;
      programmerState.busy = "";
      renderProgrammer();
      renderProgrammerPanel();
    });
  }

  function currentChannelSourceChannels() {
    if (programmerState.readMeta && programmerState.readMeta.channels && !programmerState.selectedProfileId) {
      return programmerState.readMeta.channels;
    }
    var profile = programmerState.selectedProfile;
    if (!profile) return null;
    return RC.programmerCore.parseCsv(profile.csv || "", "common").channels || [];
  }

  /** 保存为（新建或覆盖已有配置） */
  function saveReadChannelsAs(mode, selectedId, newName) {
    var core = RC.programmerCore;
    var channels = currentChannelSourceChannels();
    if (!channels || !core) return Promise.reject({ message: t("programmer.readToSaveFirst") });
    var csv = core.serializeCsv(channels);
    var source = {
      modelFamily: "common",
      firmwareBrand: "",
      firmwareVersion: "",
      layoutId: "common",
      capacityBytes: 0
    };
    if (mode === "overwrite") {
      if (!selectedId) return Promise.reject({ message: t("programmer.chooseProfileHint") });
      var target = programmerState.profiles.find(function (p) { return p.id === selectedId; });
      if (!target) return Promise.reject({ message: t("programmer.chooseProfileHint") });
      return RC.bridge.call("programmer.profiles.save", {
        id: target.id, name: target.name, source: source, csv: csv
      }).then(function (res) {
        programmerState.readMeta = null;
        programmerState.bufferImage = null;
        toast(t("programmer.saved"));
        return loadProgrammerProfiles().then(function () {
          if (res && res.profile && res.profile.id) selectProgrammerProfile(res.profile.id);
        });
      });
    }
    var name = core.trimName(newName);
    if (!name) return Promise.reject({ message: t("programmer.reason.empty") });
    if (programmerState.profiles.length >= programmerState.maxCount) return Promise.reject({ message: t("programmer.limitReached") });
    return RC.bridge.call("programmer.profiles.save", { name: name, source: source, csv: csv }).then(function (res) {
      programmerState.readMeta = null;
      programmerState.bufferImage = null;
      toast(t("programmer.saved"));
      return loadProgrammerProfiles().then(function () {
        if (res && res.profile && res.profile.id) selectProgrammerProfile(res.profile.id);
      });
    });
  }

  function openSaveAsDialog() {
    var core = RC.programmerCore;
    var channels = currentChannelSourceChannels();
    if (!channels) return;
    var suggested = (programmerState.readMeta && programmerState.readMeta.suggestedName) ||
      (programmerState.selectedProfile && programmerState.selectedProfile.name) ||
      profileDefaultName(t("programmer.title"));
    var fields = [
      { key: "mode", label: t("programmer.saveAsMode"), type: "select", value: "new",
        options: [
          { value: "new", label: t("programmer.saveAsNew") },
          { value: "overwrite", label: t("programmer.saveAsOverwrite") }
        ] },
      { key: "name", label: t("programmer.newName"), value: suggested, maxLength: 40 },
      { key: "targetId", label: t("programmer.saveAsTargetProfile"), type: "select", value: programmerState.profiles[0] ? programmerState.profiles[0].id : "",
        options: programmerState.profiles.map(function (p) { return { value: p.id, label: p.name }; }) }
    ];
    openForm(t("programmer.saveAsTitle"), fields, function (values) {
      return saveReadChannelsAs(values.mode, values.targetId, values.name);
    });
    var formFields = el.formFields;
    var nameWrap = formFields.querySelector('[data-key="name"]');
    var targetWrap = formFields.querySelector('[data-key="targetId"]');
    if (nameWrap && nameWrap.parentElement) nameWrap = nameWrap.parentElement;
    if (targetWrap && targetWrap.parentElement) targetWrap = targetWrap.parentElement;
    function refreshModeFields() {
      var modeSelect = formFields.querySelector('[data-key="mode"]');
      var isOverwrite = modeSelect && modeSelect.value === "overwrite";
      if (nameWrap) nameWrap.style.display = isOverwrite ? "none" : "";
      if (targetWrap) targetWrap.style.display = isOverwrite ? "" : "none";
      var submitBtn = el.formCard.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.textContent = isOverwrite ? t("programmer.saveAsOverwrite") : t("programmer.saveAsNew");
    }
    var modeSelect = formFields.querySelector('[data-key="mode"]');
    if (modeSelect) modeSelect.addEventListener("change", refreshModeFields);
    if (programmerState.profiles.length === 0 && modeSelect) {
      modeSelect.querySelector('option[value="overwrite"]').disabled = true;
    }
    refreshModeFields();
  }

  function updateProgrammerActionState() {
    var d = programmerState.probe;
    if (!el.settingsSubBody) return;
    var hb = el.settingsSubBody.querySelector("[data-prog-action-backup]");
    var rb = el.settingsSubBody.querySelector("[data-prog-action-read]");
    var wb = el.settingsSubBody.querySelector("[data-prog-action-write]");
    var wbb = el.settingsSubBody.querySelector("[data-prog-action-write-backup]");
    var connected = !!(programmerState.device && programmerState.device.session && programmerState.device.session.open && d && programmerState.heartbeatOk);
    var busy = !!programmerState.writing || programmerState.readInProgress || !!programmerState.busy;
    if (hb) hb.disabled = !connected || busy;
    if (rb) rb.disabled = !connected || busy;
    if (wb) wb.disabled = !connected || !(d && d.writable) || busy;
    if (wbb) wbb.disabled = !connected || !(d && d.writable) || busy;
  }

  function updateProgrammerProgressUI() {
    var host = el.settingsSubBody;
    if (!host) return;
    var wrap = host.querySelector("[data-prog-progress]");
    if (!wrap) return;
    var isBackup = !!programmerState.backupInProgress;
    var raw = isBackup ? (programmerState.backupProgress || 0) : (programmerState.readProgress || 0);
    var pct = Math.max(0, Math.min(100, Math.round(raw * 100)));
    var fill = wrap.querySelector(".desk-prog-progress-bar");
    var label = wrap.querySelector("[data-prog-progress-text]");
    if (fill) fill.style.width = pct + "%";
    if (label) label.textContent = isBackup ? t("programmer.backingUpProgress", { pct: pct }) : t("programmer.readProgress", { pct: pct });
    wrap.hidden = !(programmerState.readInProgress || isBackup);
  }

  function setWriteModalProgress(percent, stageText) {
    var modal = el.formCard;
    if (!modal || !modal.hasAttribute("data-prog-write-modal")) return;
    var fill = modal.querySelector(".desk-prog-progress-bar");
    var label = modal.querySelector("[data-prog-write-stage]");
    var pctLabel = modal.querySelector("[data-prog-write-pct]");
    var value = Math.max(0, Math.min(100, Math.round(percent)));
    if (fill) fill.style.width = value + "%";
    if (label) label.textContent = stageText;
    if (pctLabel) pctLabel.textContent = value + "%";
  }

  function appendWriteModalLog(text) {
    if (!el.formCard || !el.formCard.hasAttribute("data-prog-write-modal")) return;
    var log = el.formFields.querySelector("[data-prog-write-log]");
    if (!log) return;
    log.appendChild(node("div", "desk-prog-write-log-line", text));
    log.scrollTop = log.scrollHeight;
  }

  /** 统一配置写频弹窗底部唯一的操作按钮栏，不再出现两个取消按钮 */
  function setWriteModalActions(buttons) {
    var actions = el.formCard.querySelector(".desk-modal-actions");
    if (!actions) return;
    Array.prototype.forEach.call(actions.querySelectorAll(".desk-form-extra"), function (btn) { btn.remove(); });
    el.formCancel.hidden = false;
    el.formCancel.textContent = t("programmer.cancel");
    el.formCancel.disabled = false;
    var order = [];
    buttons.forEach(function (spec) {
      if (spec.isCancel) { order.push(el.formCancel); return; }
      var btn = node("button", "desk-form-extra" + (spec.primary ? " desk-form-submit" : ""), spec.label);
      btn.type = "button";
      btn.disabled = !!spec.disabled;
      btn.addEventListener("click", function () { spec.onClick && spec.onClick(btn); });
      order.push(btn);
    });
    order.forEach(function (btn) { actions.appendChild(btn); });
  }

  function openWriteProgressModal(options) {
    options = options || {};
    openForm(t("programmer.writeConfirmTitle"), [], function () {
      return Promise.resolve(false);
    });
    el.formCard.setAttribute("data-prog-write-modal", "1");
    var submitBtn = el.formCard.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.hidden = true;
    el.formCancel.textContent = t("programmer.cancel");
    el.formCancel.disabled = false;
    programmerState.writeModalCancel = function () {
      if (programmerState.writing) return;
      programmerState.busy = "";
      if (options.onCancel) options.onCancel();
      updateProgrammerActionState();
      closeForm();
      if (settingsPath === "programmer") renderProgrammer();
    };
    clear(el.formFields);

    var wrap = node("div", "desk-prog-write-box");
    wrap.appendChild(node("div", "desk-programmer-tip", t("programmer.writeModalTarget", { device: options.device || "—" })));
    var stageLabel = node("div", "desk-prog-write-stage", options.stageText || t("programmer.writeStagePlan"));
    stageLabel.setAttribute("data-prog-write-stage", "1");
    wrap.appendChild(stageLabel);

    var row = node("div", "desk-prog-write-bar-row");
    var track = node("div", "desk-prog-progress-track");
    var fill = node("div", "desk-prog-progress-bar");
    fill.style.width = "0%";
    track.appendChild(fill);
    row.appendChild(track);
    var pctLabel = node("span", "desk-prog-write-pct", "0%");
    pctLabel.setAttribute("data-prog-write-pct", "1");
    row.appendChild(pctLabel);
    wrap.appendChild(row);

    var log = node("div", "desk-prog-write-log");
    log.setAttribute("data-prog-write-log", "1");
    wrap.appendChild(log);
    wrap.appendChild(node("div", "desk-setting-note", t("programmer.writeModalRebootHint")));
    el.formFields.appendChild(wrap);

    setWriteModalActions([{ label: t("programmer.cancel"), isCancel: true }]);
  }

  function downloadBackupBinary(image) {
    if (!image) return;
    var D = RC.programmerDevice;
    var layout = programmerLayoutOf(programmerState.probe || { layoutId: "uvk1-f4hwn-v5" });
    var safeEnd = layout.recordFormat === "f4hwn" ? 0xB000 : (layout.protocol === "k10" ? image.length : Math.min(image.length, 0x1E00));
    var payload = image.slice(0, safeEnd);
    var fileBytes = D.packBackupImage ? D.packBackupImage(layout, payload) : payload;
    var ext = D.packBackupImage ? ".rcbak" : ".bin";
    var blob = new Blob([fileBytes], { type: "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    var d = new Date();
    function p(n) { return String(n).padStart(2, "0"); }
    var probe = programmerState.probe || {};
    var safe = function (str) { return String(str || "").trim().replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_|_$/g, ""); };
    var modelName = safe(layout.modelLabel || probe.modelFamily || "radio");
    var brandName = safe(probe.firmwareBrand || layout.firmwareBrand || "unknown");
    var verName = safe(probe.firmwareVersion || probe.rawVersion || "unknown").replace(/_/g, "");
    a.download = modelName + "-" + brandName + "-" + verName + "-" +
      d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + ext;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportCurrentBackup() {
    if (!programmerState.backup) { toast(t("programmer.backupHint")); return; }
    downloadBackupBinary(programmerState.backup);
    toast(t("programmer.backupSaveHint"));
  }

  function restoreErrorText(res) {
    var reason = res && res.reason || "layout_mismatch";
    if (reason === "raw_size_mismatch") {
      return t("programmer.restoreErr.reason.raw_size_mismatch", { expected: (res.expectedSizes || []).join(" / ") });
    }
    var key = "programmer.restoreErr.reason." + reason;
    var text = t(key);
    return text === key ? t("programmer.restoreErr.reason.layout_mismatch") : text;
  }

  function openRestoreBackupPicker() {
    var D = RC.programmerDevice;
    var dev = programmerState.device;
    if (!D || !dev || !programmerState.probe) { toast(t("programmer.connectDeviceFirst")); return; }
    if (programmerState.writing || programmerState.readInProgress || programmerState.busy) return;
    var layout = programmerLayoutOf(programmerState.probe);
    var desc = programmerState.probe;
    var session = dev.session;

    var picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".rcbak,.bin,application/octet-stream";
    picker.addEventListener("change", function () {
      var file = picker.files && picker.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var raw = new Uint8Array(reader.result || new ArrayBuffer(0));
        var res = D.inspectBackupFile(raw, layout, desc);
        if (!res.ok) {
          openWriteProgressModal({
            device: desc.firmwareVersion || "—",
            stageText: t("programmer.writeStageFailed", { reason: restoreErrorText(res) })
          });
          setWriteModalProgress(100, restoreErrorText(res));
          appendWriteModalLog(t("programmer.restoreCurrentRadioIs", { device: desc.firmwareVersion || "—", layout: layout.id }));
          setWriteModalActions([{ label: t("programmer.writeDoneClose"), primary: true, onClick: function () { closeForm(); } }]);
          el.formCancel.hidden = true;
          return;
        }
        // 校验通过，展示预览确认弹窗，由用户显式点击「开始恢复」
        openWriteProgressModal({
          device: desc.firmwareVersion || "—",
          stageText: t("programmer.restoreChooseHint")
        });
        var box = el.formFields.querySelector(".desk-prog-write-box");
        if (box) {
          var noteNode = box.querySelector(".desk-setting-note");
          if (noteNode) noteNode.remove();
          box.insertBefore(node("div", "desk-setting-note", t("programmer.restoreCurrentRadioIs", { device: desc.firmwareVersion || "—", layout: layout.id })), box.children[1] || null);
          box.appendChild(node("div", "desk-setting-note",
            t("programmer.restoreMetaLine", {
              format: res.meta.format === "rcbak" ? ".rcbak" : ".bin",
              kb: Math.max(1, Math.round(res.bytes.length / 1024)),
              layout: res.meta.layoutId || layout.id,
              brand: res.meta.firmwareBrand || desc.firmwareBrand || "—"
            }) + " · " + file.name));
          if (res.preview && res.preview.length) {
            box.appendChild(node("div", "desk-prog-write-stage", t("programmer.restorePreviewTitle")));
            res.preview.forEach(function (line) { appendWriteModalLog(line); });
          }
        }
        setWriteModalProgress(0, t("programmer.restoreChooseHint"));
        setWriteModalActions([
          { label: t("programmer.cancel"), isCancel: true },
          {
            label: t("programmer.restoreStartBtn"),
            primary: true,
            onClick: function () { runRestoreFromImage(res.bytes, layout, desc, session); }
          }
        ]);
      };
      reader.readAsArrayBuffer(file);
    });
    picker.click();
  }

  function runRestoreFromImage(image, layout, desc, session) {
    var D = RC.programmerDevice;
    if (!programmerState.heartbeatOk || !programmerState.probe || !programmerState.probe.writable) {
      toast(t("programmer.writeReadonly"));
      return;
    }
    if (programmerState.writing) return;
    programmerState.busy = "restore";
    programmerState.writing = true;
    updateProgrammerActionState();
    openWriteProgressModal({
      device: desc.firmwareVersion || "—",
      stageText: t("programmer.restoreBackingUpCurrent"),
      onCancel: function () { programmerState.busy = ""; programmerState.writing = false; closeForm(); }
    });
    setWriteModalActions([]);
    el.formCancel.hidden = true;

    var restoreL = RC.programmerLayouts;
    // 1. 先把手台当前镜像备份好，作为兜底回滚镜像
    D.heartbeat(session).then(function () {
      return D.readLayout(session, layout);
    }).then(function (preImage) {
      programmerState.preRestoreBackup = preImage;
      // 2. 按与当前手台实际内容对比的差异生成最小写入集，避免无意义整片重写
      var chunks = [];
      for (var cOff = 0; cOff < image.length; cOff += 64) {
        var cAddr = layout.backupStart + cOff;
        var cLen = Math.min(64, image.length - cOff);
        if (cAddr % 8 !== 0) continue;
        var cBytes = image.slice(cOff, cOff + cLen);
        var protectedRange = restoreL.isProtected(layout, cAddr, cLen) || L_isProtectedAddr(layout, cAddr, cLen);
        if (protectedRange) continue;
        var same = true;
        for (var j = 0; j < cLen; j++) {
          if (preImage[cAddr + j] !== cBytes[j]) { same = false; break; }
        }
        if (!same) chunks.push({ address: cAddr, bytes: cBytes, before: [] });
      }
      if (!chunks.length) {
        programmerState.busy = "";
        programmerState.writing = false;
        setWriteModalProgress(100, t("programmer.diffNone"));
        setWriteModalActions([{ label: t("programmer.writeDoneClose"), primary: true, onClick: function () { closeForm(); renderProgrammer(); } }]);
        return Promise.resolve();
      }
      setWriteModalProgress(3, t("programmer.writeStageWriting"));
      appendWriteModalLog(t("programmer.writeConfirmReady", { n: chunks.length }));
      return D.executeWrite(session, layout, chunks, {
        isAborted: function () { return !programmerState.heartbeatOk; },
        onHeartbeat: function (st) { if (st === "ok") markProgrammerHeartbeat(true); },
        onProgress: function (done, total, chunk) {
          var pct = 3 + (total ? (done / total) * 85 : 0);
          setWriteModalProgress(pct, t("programmer.writeProgress", { done: done, total: total }));
          if (chunk) {
            appendWriteModalLog(t("programmer.writeChunkItem", { idx: done, addr: chunk.address.toString(16).toUpperCase(), len: chunk.bytes.length }));
          }
        }
      }).then(function () {
        setWriteModalProgress(92, t("programmer.restoreWriteDoneRebooting"));
        return D.rebootSession(session);
      }).then(function () {
        setWriteModalProgress(96, t("programmer.writeStageVerifying"));
        return new Promise(function (resolve) { setTimeout(resolve, 2200); }).then(function () {
          return D.heartbeat(session).catch(function () {
            return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return D.heartbeat(session); });
          });
        });
      }).then(function () {
        return D.readLayout(session, layout).then(function (fresh) {
          programmerState.backup = fresh;
          programmerState.backupDone = true;
          programmerState.busy = "";
          programmerState.writing = false;
          programmerState.heartbeatOk = true;
          stopProgrammerHeartbeat();
          if (programmerState.device) releaseProgrammerDevice(programmerState.device).then(function () {});
          programmerState.device = null;
          programmerState.probe = null;
          updateProgrammerActionState();
          // 比对非保护区是否一致
          var mismatches = 0;
          for (var k = 0; k < image.length; k++) {
            if (L_isProtectedAddr(layout, k, 1)) continue;
            if (fresh[k] !== image[k]) mismatches += 1;
          }
          var ok = mismatches === 0;
          setWriteModalProgress(100, (ok ? t("programmer.restoreDoneVerified") : t("programmer.restoreDoneNoVerify")) + " · " + t("programmer.autoDisconnectedAfterWrite"));
          toast(ok ? t("programmer.restoreDone") : t("programmer.restoreDoneNoVerify"));
          setWriteModalActions([{ label: t("programmer.writeDoneClose"), primary: true, onClick: function () { closeForm(); renderProgrammer(); } }]);
          if (settingsPath === "programmer") renderProgrammer();
        });
      });
    }).catch(function (e) {
      programmerState.writing = false;
      programmerState.busy = "";
      updateProgrammerActionState();
      var msg = (e && e.message) || "—";
      setWriteModalProgress(100, t("programmer.writeStageFailed", { reason: msg }));
      appendWriteModalLog(msg);
      toast(msg);
      setWriteModalActions([{ label: t("programmer.writeDoneClose"), primary: true, onClick: function () { closeForm(); renderProgrammer(); } }]);
      if (settingsPath === "programmer") renderProgrammer();
    });
  }

  function L_isProtectedAddr(layout, addr, len) {
    var list = (layout && layout.calibration) || [];
    for (var i = 0; i < list.length; i++) {
      if (addr < list[i].end && addr + len > list[i].start) return true;
    }
    return false;
  }

  function boxOrNull() {
    return el.formFields ? el.formFields.querySelector(".desk-prog-write-box") : null;
  }

  function renderOverflowWarning(container, capacity, layout) {
    if (!container || !capacity || !capacity.truncated) return;
    var maxS = capacity.maxChannels;
    var slotsNums = capacity.overflow.map(function (o) { return o.slot; }).filter(Boolean);
    var maxSlot = slotsNums.length ? Math.max.apply(null, slotsNums) : maxS;
    var box = node("div", "desk-prog-truncate-warning");
    box.setAttribute("data-prog-truncate-warning", "1");
    box.appendChild(node("div", "desk-prog-truncate-title", "⚠ " + t("programmer.truncateWarningTitle")));
    box.appendChild(node("div", "desk-prog-truncate-body",
      t("programmer.truncateWarningBody", { count: capacity.overflowCount, maxPlus1: maxS + 1, maxSlot: maxSlot, max: maxS })));
    var sample = capacity.overflow.slice(0, 8).map(function (o) { return "#" + o.slot + " " + o.name; }).join("、");
    var more = capacity.overflow.length > 8 ? (" … +" + (capacity.overflow.length - 8)) : "";
    box.appendChild(node("div", "desk-prog-truncate-list",
      t("programmer.truncateSkippedItems", { list: sample, more: more })));
    container.appendChild(box);
  }

  function writeProgrammer(withBackup) {
    withBackup = withBackup !== false;
    var D = RC.programmerDevice;
    var core = RC.programmerCore;
    var dev = programmerState.device;
    var descriptor = programmerState.probe;
    if (!D || !dev || !descriptor) { toast(t("programmer.connectDeviceFirst")); return; }
    if (programmerState.writing || programmerState.readInProgress || programmerState.busy) return;
    if (!programmerState.heartbeatOk) { toast(programmerState.heartbeatReason || t("programmer.heartbeatMismatch")); return; }
    if (!descriptor.writable) { toast(t("programmer.writeReadonly")); return; }
    var srcChannels = currentChannelSourceChannels();
    if (!srcChannels) { toast(t("programmer.chooseProfileHint")); return; }
    var layout = programmerLayoutOf(descriptor);
    var cancelled = false;
    var devRef = dev;

    openWriteProgressModal({
      device: descriptor.firmwareVersion || descriptor.rawVersion || "—",
      stageText: withBackup ? t("programmer.writeStageBackup") : t("programmer.writeStageReadingDiff"),
      onCancel: function () { cancelled = true; }
    });

    programmerState.busy = "write-prepare";
    programmerState.writeStatus = "";
    updateProgrammerActionState();
    if (settingsPath === "programmer") renderProgrammer();

    appendWriteModalLog(t("programmer.writeModalTarget", { device: descriptor.firmwareVersion || descriptor.rawVersion || "—" }));
    D.heartbeat(dev.session).then(function () {
      if (cancelled) return Promise.reject({ code: "CANCELLED", message: "cancelled" });
      var readingLabel = withBackup ? t("programmer.writeStageBackup") : t("programmer.writeStageReadingDiff");
      setWriteModalProgress(3, readingLabel);
      return D.readLayout(dev.session, layout, function (done, total) {
        var pct = total ? (done / total) * 20 : 0;
        setWriteModalProgress(pct, readingLabel);
      });
    }).then(function (image) {
      if (!image || cancelled) return Promise.reject({ code: "CANCELLED", message: "cancelled" });
      if (withBackup) {
        programmerState.backup = image;
        programmerState.backupDone = true;
        programmerState.backupAt = Date.now();
        appendWriteModalLog(t("programmer.backupReady", { kb: Math.max(1, Math.round(image.length / 1024)) }));
      } else {
        appendWriteModalLog(t("programmer.writeStagePlan"));
      }
      setWriteModalProgress(22, t("programmer.writeStagePlan"));

      var rawChannels = srcChannels || [];
      var capacity = D.analyzeChannelCapacity ? D.analyzeChannelCapacity(rawChannels, layout) : { truncated: false, overflowCount: 0, overflow: [], maxChannels: layout.maxChannels || 200 };
      var channels = core.slotsForLayout(rawChannels, "common");
      var inRangeChannels = channels.filter(function (c) { return c.slot >= 1 && c.slot <= (layout.maxChannels || 200); });
      var checked = core.validateChannelsForLayout(inRangeChannels, layout);
      if (!checked.ok) {
        var first = checked.errors[0];
        var reason = first && first.fields && first.fields.length ? programmerErrorText(first.fields) : t("programmer.reason.invalid");
        return Promise.reject({ code: "INVALID_PARAM", message: "#" + (first ? first.slot : "?") + " " + reason });
      }
      var plan = D.buildWritePlan(layout, image, channels);
      if (plan.conflict) return Promise.reject({ code: "INVALID_PARAM", message: t("programmer.channelCountMismatch", { device: layout.id, layout: "band" }) });
      var ops = D.filterProtected(layout, plan.operations);
      if (!ops.length) {
        if (capacity.truncated) {
          programmerState.busy = "";
          renderOverflowWarning(boxOrNull(), capacity, layout);
          var noDiffMsg = t("programmer.truncateNoInRangeDiff", { max: capacity.maxChannels, count: capacity.overflowCount });
          setWriteModalProgress(100, noDiffMsg);
          appendWriteModalLog(noDiffMsg);
          setWriteModalActions([{ label: t("programmer.writeDoneClose"), primary: true, onClick: function () { closeForm(); renderProgrammer(); } }]);
          el.formCancel.hidden = true;
          return Promise.resolve();
        }
        programmerState.busy = "";
        closeForm();
        toast(t("programmer.diffNone"));
        renderProgrammer();
        return Promise.resolve();
      }
      var blocks = D.mergeOperations(layout, ops, plan.expected);
      var chunks = D.chunkBlocks(layout, blocks, layout.protocol === "k10" ? 128 : 64);

      var confirmLabel = withBackup ? t("programmer.writeConfirmReady", { n: chunks.length }) : t("programmer.writeConfirmNoBackupReady", { n: chunks.length });
      setWriteModalProgress(25, confirmLabel);
      appendWriteModalLog(confirmLabel);
      var warnText = withBackup ? t("programmer.writeOverwriteWarning") : t("programmer.writeOverwriteNoBackupWarning");
      var warnBox = node("div", "desk-prog-write-warning", warnText);
      warnBox.setAttribute("data-prog-overwrite-warning", "1");
      var boxEl = el.formFields.querySelector(".desk-prog-write-box");
      if (boxEl) boxEl.appendChild(warnBox);
      if (capacity.truncated) {
        appendWriteModalLog("⚠ " + t("programmer.truncateWarningTitle"));
        renderOverflowWarning(boxEl, capacity, layout);
        var primaryStart = el.formCard.querySelector(".desk-modal-actions .desk-form-submit");
        if (primaryStart) primaryStart.textContent = t("programmer.truncateContinueBtn");
      }
      chunks.slice(0, 30).forEach(function (c, i) {
        appendWriteModalLog(t("programmer.writeChunkPending", { idx: i + 1, addr: c.address.toString(16).toUpperCase(), len: c.bytes.length }));
      });
      if (chunks.length > 30) appendWriteModalLog("… +" + (chunks.length - 30));

      setWriteModalActions((withBackup ? [
        {
          label: t("programmer.exportBackup"),
          onClick: function () { exportCurrentBackup(); }
        }
      ] : []).concat([
        {
          label: t("programmer.cancel"),
          isCancel: true
        },
        {
          label: t("programmer.writeStart"),
          primary: true,
          onClick: function () {
            if (cancelled || programmerState.writing) return;
            programmerState.writing = true;
            programmerState.busy = "";
            updateProgrammerActionState();
            el.formCancel.disabled = true;
            setWriteModalActions([{ label: t("programmer.writeStart"), primary: true, disabled: true, onClick: function () {} }]);

            D.executeWrite(dev.session, layout, chunks, {
              isAborted: function () { return cancelled || !programmerState.heartbeatOk; },
              onHeartbeat: function (state) { if (state === "ok") markProgrammerHeartbeat(true); },
              onProgress: function (done, total, chunk) {
                var pct = 25 + (total ? (done / total) * 65 : 0);
                setWriteModalProgress(pct, t("programmer.writeProgress", { done: done, total: total }));
                if (chunk) {
                  appendWriteModalLog(t("programmer.writeChunkItem", {
                    idx: done,
                    addr: chunk.address.toString(16).toUpperCase(),
                    len: chunk.bytes.length
                  }));
                }
              }
            }).then(function () {
              // 关键步骤：发送重启指令让手台重新加载 Flash 频道数据
              setWriteModalProgress(93, t("programmer.writeStageRebooting"));
              appendWriteModalLog(t("programmer.writeStageRebooting"));
              return D.rebootSession(dev.session);
            }).then(function () {
              // 手台重启约 2~4 秒：先短暂等待后探测重握手，复核刚写入的频道是否已生效
              setWriteModalProgress(96, t("programmer.writeStageVerifying"));
              return new Promise(function (resolve) { setTimeout(resolve, 2200); }).then(function checkHello() {
                return D.heartbeat(dev.session).catch(function () {
                  return new Promise(function (r) { setTimeout(r, 1200); }).then(function () {
                    return D.heartbeat(dev.session);
                  });
                });
              });
            }).then(function () {
              return D.readLayout(dev.session, layout).then(function (fresh) {
                programmerState.backup = fresh;
                programmerState.backupDone = true;
                return { verified: true };
              }).catch(function () { return { verified: false }; });
            }).then(function (res) {
              programmerState.writing = false;
              programmerState.heartbeatOk = true;
              // 写入+重启完成即关闭串口连接，释放手台退出写频模式并恢复正常背光（与 K5Web 写完断开一致）
              stopProgrammerHeartbeat();
              if (programmerState.device && programmerState.device.session) {
                releaseProgrammerDevice(programmerState.device).then(function () {});
              }
              programmerState.device = null;
              programmerState.probe = null;
              updateProgrammerActionState();
              setWriteModalProgress(100, res.verified
                ? t("programmer.writeStageDoneVerified", { n: chunks.length }) + " · " + t("programmer.autoDisconnectedAfterWrite")
                : t("programmer.writeStageDoneRebooted", { n: chunks.length }) + " · " + t("programmer.autoDisconnectedAfterWrite"));
              toast(t("programmer.writeDone"));
              setWriteModalActions((withBackup ? [
                {
                  label: t("programmer.exportBackup"),
                  onClick: function () { exportCurrentBackup(); }
                }
              ] : []).concat([
                {
                  label: t("programmer.writeDoneClose"),
                  primary: true,
                  onClick: function () {
                    closeForm();
                    if (settingsPath === "programmer") renderProgrammer();
                  }
                }
              ]));
              el.formCancel.hidden = true;
              if (settingsPath === "programmer") renderProgrammer();
            }).catch(function (e) {
              programmerState.writing = false;
              programmerState.busy = "";
              updateProgrammerActionState();
              var reason = (e && e.message) || "—";
              setWriteModalProgress(100, t("programmer.writeStageFailed", { reason: reason }));
              appendWriteModalLog(reason);
              toast(reason);
              setWriteModalActions([
                { label: t("programmer.exportBackup"), onClick: function () { exportCurrentBackup(); } },
                { label: t("programmer.writeDoneClose"), primary: true, onClick: function () { closeForm(); renderProgrammer(); } }
              ]);
              el.formCancel.hidden = true;
              if (settingsPath === "programmer") renderProgrammer();
            });
          }
        }
      ]));
    }).catch(function (e) {
      programmerState.busy = "";
      updateProgrammerActionState();
      if (e && e.code === "DISCONNECTED") {
        markProgrammerHeartbeat(false, t("programmer.heartbeat.disconnected"));
      }
      closeForm();
      if (e && e.code !== "CANCELLED" && e && e.message) toast(e.message);
      if (settingsPath === "programmer") renderProgrammer();
    });
  }

  function setProgrammerMode(active) {
    if (!active) programmerState.editMode = false;
    if (el.app) el.app.dataset.programmer = active ? "true" : "false";
    if (el.programmerPanel) el.programmerPanel.hidden = !active;
    if (active) renderProgrammerPanel();
  }

  /** 若当前处于编辑模式，弹确认框提示未保存修改将丢弃；确认后先退出编辑再执行动作，防止重绘卡死 */
  function guardProgrammerEditMode(actionFn) {
    if (!programmerState.editMode) { actionFn(); return; }
    openConfirm(t("programmer.editDiscardTitle"), t("programmer.editDiscardMessage"), function () {
      programmerState.editMode = false;
      actionFn();
      return Promise.resolve(true);
    });
  }

  function selectProgrammerProfile(id) {
    programmerState.readMeta = null;
    if ((id || "") !== programmerState.selectedProfileId) programmerState.editMode = false;
    programmerState.selectedProfileId = id || "";
    programmerState.selectedLoadingId = id || "";
    programmerState.selectedProfile = null;
    renderProgrammer();
    if (!id) return;
    RC.bridge.call("programmer.profiles.get", { id: id }).then(function (res) {
      if (programmerState.selectedProfileId !== id) return;
      programmerState.selectedLoadingId = "";
      programmerState.selectedProfile = res && res.profile ? res.profile : null;
      renderProgrammer();
    }).catch(function (err) {
      if (programmerState.selectedProfileId !== id) return;
      programmerState.selectedLoadingId = "";
      toast(formErrorText(err));
      renderProgrammer();
    });
  }

  function programmerFieldLabel(field) {
    var map = {
      channel: "programmer.slotLabel",
      name: "programmer.channelName",
      rx_freq_mhz: "programmer.rxFreq",
      tx_freq_mhz: "programmer.txFreq",
      ctcss_tx: "programmer.ctcssTx",
      ctcss_rx: "programmer.ctcssRx",
      dcs_tx: "programmer.dcsTx",
      dcs_rx: "programmer.dcsRx",
      power: "programmer.power",
      bandwidth: "programmer.bandwidth",
      modulation: "programmer.modulation",
      scan: "programmer.scan",
      notes: "programmer.notes",
      channel: "programmer.slotLabel"
    };
    return map[field] ? t(map[field]) : (field || "");
  }

  function programmerErrorText(errors) {
    return (errors || []).map(function (item) {
      var reason = t("programmer.reason." + (item.reason || "invalid"), { max: item.max || 0 });
      var label = programmerFieldLabel(item.field);
      return label ? label + "：" + reason : reason;
    }).join("；");
  }

  function programmerJoinMeta(parts) {
    return parts.filter(function (part) { return !!part; }).join(" · ");
  }

  function updateProfileListMeta(profileId, profile, channelCount) {
    if (!el.settingsSubBody) return;
    var meta = el.settingsSubBody.querySelector('[data-profile-meta="' + profileId + '"]');
    if (!meta || !RC.programmerCore) return;
    meta.textContent = programmerJoinMeta([
      RC.programmerCore.profileSourceSummary(profile.source),
      t("programmer.channels", { n: channelCount })
    ]);
  }

  function readProgrammerEditRow(row) {
    function val(field) {
      var control = row.querySelector('[data-field="' + field + '"]');
      if (!control) return "";
      if (control.type === "checkbox") return control.checked;
      return String(control.value || "").trim();
    }
    return {
      slot: Number(row.getAttribute("data-slot")) || 0,
      name: val("name"),
      rx: val("rx"),
      tx: val("tx"),
      ctcssTx: val("ctcssTx"),
      ctcssRx: val("ctcssRx"),
      dcsTx: val("dcsTx"),
      dcsRx: val("dcsRx"),
      power: val("power"),
      bandwidth: val("bandwidth"),
      modulation: val("modulation"),
      scan: val("scan") === true,
      notes: val("notes")
    };
  }

  function isEmptyProgrammerEditRow(raw) {
    return !raw.name && !raw.rx && !raw.tx &&
      !raw.ctcssTx && !raw.ctcssRx && !raw.dcsTx && !raw.dcsRx && !raw.notes &&
      raw.power === "high" && raw.bandwidth === "wide" && raw.modulation === "FM";
  }

  function appendProgrammerToneDatalist(host, id, values) {
    var list = document.createElement("datalist");
    list.id = id;
    values.forEach(function (value) {
      if (!value) return;
      var option = document.createElement("option");
      option.value = value;
      list.appendChild(option);
    });
    host.appendChild(list);
  }

  function buildProgrammerEditRow(core, ch, slotNo, tbody) {
    var tr = document.createElement("tr");
    tr.className = "desk-prog-row-edit" + (ch.empty ? " is-empty" : "");
    tr.setAttribute("data-slot", String(slotNo));
    var numTd = document.createElement("td");
    numTd.className = "desk-prog-num";
    numTd.textContent = "#" + slotNo;
    tr.appendChild(numTd);

    function addInput(field, value, cls, opts) {
      opts = opts || {};
      var td = document.createElement("td");
      if (cls) td.className = cls;
      var input = document.createElement("input");
      input.type = "text";
      input.className = "desk-prog-inline-input";
      input.setAttribute("data-field", field);
      input.value = value == null ? "" : String(value);
      if (opts.maxLength) input.maxLength = opts.maxLength;
      if (opts.placeholder) input.placeholder = opts.placeholder;
      if (opts.list) input.setAttribute("list", opts.list);
      if (opts.inputMode) input.inputMode = opts.inputMode;
      td.appendChild(input);
      tr.appendChild(td);
    }

    function addSelect(field, value, options) {
      var td = document.createElement("td");
      var select = document.createElement("select");
      select.className = "desk-prog-inline-input";
      select.setAttribute("data-field", field);
      options.forEach(function (item) {
        var opt = document.createElement("option");
        opt.value = item.value;
        opt.textContent = item.label;
        if (String(item.value) === String(value == null ? "" : value)) opt.selected = true;
        select.appendChild(opt);
      });
      td.appendChild(select);
      tr.appendChild(td);
    }

    addInput("name", ch.name, "desk-prog-name", {
      maxLength: 16,
      placeholder: ch.empty ? t("programmer.emptyChannel") : t("programmer.channelName")
    });
    addInput("rx", ch.rx, "desk-prog-freq", { placeholder: "145.000", inputMode: "decimal" });
    addInput("tx", ch.tx, "desk-prog-freq", { placeholder: "145.000", inputMode: "decimal" });
    addInput("ctcssTx", ch.ctcssTx, "desk-prog-mono", { list: "deskProgCtcssList" });
    addInput("ctcssRx", ch.ctcssRx, "desk-prog-mono", { list: "deskProgCtcssList" });
    addInput("dcsTx", ch.dcsTx, "desk-prog-mono", { list: "deskProgDcsList" });
    addInput("dcsRx", ch.dcsRx, "desk-prog-mono", { list: "deskProgDcsList" });
    addSelect("power", ch.power || "high", core.POWERS.map(function (v) {
      return { value: v, label: t("programmer.power." + v) };
    }));
    addSelect("bandwidth", ch.bandwidth || "wide", core.BANDWIDTHS.map(function (v) {
      return { value: v, label: t("programmer.bandwidth." + v) };
    }));
    addSelect("modulation", ch.modulation || "FM", core.MODULATIONS.map(function (v) {
      return { value: v, label: v };
    }));

    var scanTd = document.createElement("td");
    scanTd.className = "desk-prog-scan-cell";
    var scanBox = document.createElement("input");
    scanBox.type = "checkbox";
    scanBox.setAttribute("data-field", "scan");
    scanBox.checked = ch.scan !== false;
    scanTd.appendChild(scanBox);
    tr.appendChild(scanTd);

    addInput("notes", ch.notes, "desk-prog-notes", { maxLength: 60, placeholder: t("programmer.notes") });
    tbody.appendChild(tr);
  }

  function programmerErrorControlFields(errorField) {
    var map = {
      name: ["name"],
      rx_freq_mhz: ["rx"],
      tx_freq_mhz: ["tx"],
      ctcss_tx: ["ctcssTx"],
      ctcss_rx: ["ctcssRx"],
      dcs_tx: ["dcsTx"],
      dcs_rx: ["dcsRx"],
      power: ["power"],
      bandwidth: ["bandwidth"],
      modulation: ["modulation"],
      notes: ["notes"]
    };
    return map[errorField] || [];
  }

  function clearProgrammerRowInvalid(row) {
    if (!row) return;
    Array.prototype.forEach.call(row.querySelectorAll(".is-invalid"), function (control) {
      control.classList.remove("is-invalid");
      control.removeAttribute("title");
    });
  }

  function markProgrammerRowInvalid(row, errors) {
    (errors || []).forEach(function (item) {
      programmerErrorControlFields(item.field).forEach(function (field) {
        var control = row.querySelector('[data-field="' + field + '"]');
        if (!control) return;
        control.classList.add("is-invalid");
        control.title = programmerErrorText([item]);
      });
    });
  }

  /** 编辑模式下对当前输入控件即时校验并标记，不打断其他行编辑 */
  function handleProgrammerEditInput(event) {
    var target = event && event.target;
    if (!target || !target.getAttribute || !target.closest) return;
    var row = target.closest("tr.desk-prog-row-edit");
    if (!row) return;
    var field = target.getAttribute("data-field");
    if (!field) return;
    var core = RC.programmerCore;
    var profile = programmerState.selectedProfile;
    if (!core || !profile) return;
    var layout = core.profileLayout();
    var raw = readProgrammerEditRow(row);
    var candidate = Object.assign({}, raw, { tx: raw.tx || raw.rx });
    var checked = core.validateChannel(candidate, layout);
    var fieldErrors = (checked.errors || []).filter(function (item) {
      return programmerErrorControlFields(item.field).indexOf(field) >= 0;
    });
    var hasValue = target.type === "checkbox" || !!String(target.value || "").trim();
    if (hasValue && fieldErrors.length) {
      target.classList.add("is-invalid");
      target.title = programmerErrorText(fieldErrors);
    } else {
      target.classList.remove("is-invalid");
      target.removeAttribute("title");
    }
    row.classList.remove("has-error");
    var host = el.programmerPanelBody;
    var bar = host && host.querySelector("[data-prog-edit-errors]");
    if (bar) {
      bar.hidden = true;
      bar.textContent = "";
    }
  }

  function focusProgrammerEditRow(slotNo) {
    var host = el.programmerPanelBody;
    if (!host) return;
    var row = host.querySelector('tr.desk-prog-row-edit[data-slot="' + slotNo + '"]');
    if (!row) return;
    if (row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
    var input = row.querySelector('[data-field="name"]');
    if (input) {
      input.focus();
      if (input.select) input.select();
    }
  }

  function commitProgrammerEditMode(profile) {
    var core = RC.programmerCore;
    var host = el.programmerPanelBody;
    if (!core || !host) return;
    var layout = core.profileLayout();
    var errorBox = host.querySelector("[data-prog-edit-errors]");
    if (errorBox) {
      errorBox.hidden = true;
      errorBox.textContent = "";
    }
    var rows = host.querySelectorAll("tr.desk-prog-row-edit[data-slot]");
    var renderedSlotMap = {};
    var errors = [];
    var saved = [];
    Array.prototype.forEach.call(rows, function (row) {
      row.classList.remove("has-error");
      clearProgrammerRowInvalid(row);
      var raw = readProgrammerEditRow(row);
      if (isEmptyProgrammerEditRow(raw)) return;
      var candidate = Object.assign({}, raw, { tx: raw.tx || raw.rx });
      var checked = core.validateChannel(candidate, layout);
      if (!checked.ok) {
        row.classList.add("has-error");
        markProgrammerRowInvalid(row, checked.errors);
        errors.push({ slot: raw.slot, errors: checked.errors });
        return;
      }
      saved.push(Object.assign({}, checked.channel, { slot: raw.slot, empty: false }));
      renderedSlotMap[Number(raw.slot)] = true;
    });
    // 合并未出现在本次编辑窗口中的原有非空频道（避免窗口化渲染导致未显示槽位数据丢失）
    try {
      var origParsed = core.parseCsv(profile.csv || "", "common");
      (origParsed.channels || []).forEach(function (oc) {
        if (!oc || oc.empty || !oc.rx) return;
        var os = Number(oc.slot) || 0;
        if (os >= 1 && !renderedSlotMap[os]) {
          saved.push(Object.assign({}, oc, { slot: os, empty: false }));
        }
      });
      saved.sort(function (a, b) { return a.slot - b.slot; });
    } catch (eMerge) {}
    if (errors.length) {
      if (errorBox) {
        var lines = errors.slice(0, 3).map(function (item) {
          return "#" + item.slot + " " + programmerErrorText(item.errors);
        });
        var suffix = errors.length > 3 ? " · " + t("programmer.moreErrors", { n: errors.length - 3 }) : "";
        errorBox.textContent = t("programmer.editErrors", { n: errors.length }) + "：" + lines.join("；") + suffix;
        errorBox.hidden = false;
      }
      var firstRow = host.querySelector("tr.has-error");
      if (firstRow && firstRow.scrollIntoView) firstRow.scrollIntoView({ block: "center" });
      return;
    }
    var csv = core.serializeCsv(saved);
    var toggleBtn = host.querySelector("[data-prog-edit-toggle]");
    if (toggleBtn) toggleBtn.disabled = true;
    RC.bridge.call("programmer.profiles.save", {
      id: profile.id,
      name: profile.name,
      source: profile.source,
      csv: csv
    }).then(function (res) {
      var updated = res && res.profile
        ? res.profile
        : Object.assign({}, profile, { csv: csv, updatedAt: Date.now() });
      var used = saved.length;
      programmerState.selectedProfile = updated;
      programmerState.profiles = programmerState.profiles.map(function (item) {
        if (item.id !== profile.id) return item;
        return Object.assign({}, item, {
          updatedAt: updated.updatedAt || item.updatedAt,
          csvBytes: core.utf8Length(csv),
          channelCount: used
        });
      });
      programmerState.editMode = false;
      toast(t("programmer.channelSaved"));
      updateProfileListMeta(profile.id, updated, used);
      renderProgrammerPanel();
    }).catch(function (err) {
      if (toggleBtn) toggleBtn.disabled = false;
      if (errorBox) {
        errorBox.textContent = formErrorText(err);
        errorBox.hidden = false;
      }
    });
  }

  function renderReadBufferPanel() {
    var core = RC.programmerCore;
    var host = el.programmerPanelBody;
    if (!core || !host || !programmerState.readMeta) return;
    clear(host);
    var channels = core.slotsForLayout(programmerState.readMeta.channels || [], "common");
    var used = core.usedChannelCount(channels);
    var layout = core.profileLayout();
    el.programmerPanelTitle.textContent = t("programmer.readBufferTitle");
    el.programmerPanelMeta.textContent = t("programmer.channelCountUsed", { used: used, total: layout.maxChannels });

    var tools = node("div", "desk-programmer-tools");
    var saveAsBtn = node("button", "desk-msg-action is-primary", t("programmer.saveAs"));
    saveAsBtn.type = "button";
    saveAsBtn.setAttribute("data-prog-save-as", "1");
    saveAsBtn.addEventListener("click", openSaveAsDialog);
    tools.appendChild(saveAsBtn);
    tools.appendChild(node("span", "desk-programmer-tip", t("programmer.readBufferHint")));
    host.appendChild(tools);

    var table = document.createElement("table");
    table.className = "desk-prog-table";
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    [
      "#", t("programmer.channelName"), t("programmer.rxFreq"), t("programmer.txFreq"),
      t("programmer.ctcssTx"), t("programmer.ctcssRx"), t("programmer.dcsTx"),
      t("programmer.dcsRx"), t("programmer.power"), t("programmer.bandwidth"),
      t("programmer.modulation"), t("programmer.scan"), t("programmer.notes")
    ].forEach(function (label) {
      var th = document.createElement("th");
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = document.createElement("tbody");
    channels.forEach(function (ch) {
      if (ch.empty) return;
      var tr = document.createElement("tr");
      tr.dataset.slot = String(ch.slot);
      function cell(text, cls) {
        var td = document.createElement("td");
        if (cls) td.className = cls;
        td.textContent = text == null || text === "" ? "—" : String(text);
        tr.appendChild(td);
      }
      cell("#" + ch.slot, "desk-prog-num");
      cell(ch.name || t("programmer.placeholderChannel"), "desk-prog-name");
      cell(ch.rx, "desk-prog-freq");
      cell(ch.tx || ch.rx, "desk-prog-freq");
      cell(ch.ctcssTx, "desk-prog-mono");
      cell(ch.ctcssRx, "desk-prog-mono");
      cell(ch.dcsTx, "desk-prog-mono");
      cell(ch.dcsRx, "desk-prog-mono");
      cell(t("programmer.power." + (ch.power || "high")));
      cell(t("programmer.bandwidth." + (ch.bandwidth || "wide")));
      cell(ch.modulation || "FM");
      cell(ch.scan === false ? t("programmer.scanOff") : t("programmer.scanOn"));
      cell(ch.notes, "desk-prog-notes");
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    host.appendChild(table);
  }

  function buildProgrammerEmptyIllustration(kind, title, subtitle) {
    var wrapEl = document.createElement("div");
    wrapEl.className = "desk-prog-empty-illustration";
    var art = document.createElement("div");
    art.className = "desk-prog-empty-art";
    art.innerHTML = '<svg viewBox="0 0 96 72" width="88" height="66" fill="none">' +
      '<rect x="6" y="10" width="84" height="52" rx="8" fill="var(--desk-card-bg)" stroke="var(--desk-border)" stroke-width="1.6"/>' +
      '<rect x="6" y="10" width="84" height="14" rx="6" fill="var(--rc-surface-2)"/>' +
      '<line x1="22" y1="17" x2="58" y2="17" stroke="var(--rc-text-3)" stroke-width="2" stroke-linecap="round" opacity="0.45"/>' +
      '<line x1="18" y1="36" x2="76" y2="36" stroke="var(--rc-text-3)" stroke-width="2.5" stroke-linecap="round" opacity="0.22"/>' +
      '<line x1="18" y1="46" x2="64" y2="46" stroke="var(--rc-text-3)" stroke-width="2.5" stroke-linecap="round" opacity="0.18"/>' +
      '<line x1="18" y1="56" x2="52" y2="56" stroke="var(--rc-text-3)" stroke-width="2.5" stroke-linecap="round" opacity="0.14"/>' +
      '<circle cx="72" cy="54" r="15" fill="var(--rc-accent-soft)" stroke="var(--rc-accent)" stroke-width="1.5" stroke-opacity="0.5"/>' +
      '<path d="M72 48v12M66 54h12" stroke="var(--rc-accent)" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>' +
      '</svg>';
    var tEl = document.createElement("div"); tEl.className = "desk-prog-empty-art-title"; tEl.textContent = title;
    var sEl = document.createElement("div"); sEl.className = "desk-prog-empty-art-sub"; sEl.textContent = subtitle;
    wrapEl.appendChild(art); wrapEl.appendChild(tEl); wrapEl.appendChild(sEl);
    return wrapEl;
  }

  function renderProgrammerPanel() {
    if (!el.programmerPanel) return;
    var core = RC.programmerCore;
    var host = el.programmerPanelBody;
    if (!core || !host) return;
    var keepTop = host.scrollTop;
    var keepLeft = host.scrollLeft;
    clear(host);
    if (!programmerState.selectedProfileId && programmerState.readMeta) {
      renderReadBufferPanel();
      return;
    }
    var profile = programmerState.selectedProfile;
    var selectedId = programmerState.selectedProfileId;
    if (!selectedId) {
      el.programmerPanelTitle.textContent = t("programmer.channelTable");
      el.programmerPanelMeta.textContent = "";
      var emptyState = buildProgrammerEmptyIllustration("empty-profile", t("programmer.noSelection"), t("programmer.noSelectionHint"));
      host.appendChild(emptyState);
      return;
    }
    if (!profile) {
      el.programmerPanelTitle.textContent = t("programmer.channelTable");
      el.programmerPanelMeta.textContent = "";
      host.appendChild(node("div", "desk-empty", t("desktop.settings.loading")));
      return;
    }
    var layout = core.profileLayout();
    var parsed = core.parseCsv(profile.csv || "", "common");
    var channels = core.slotsForLayout(parsed.channels || [], "common");
    var used = core.usedChannelCount(channels);
    var editMode = !!programmerState.editMode;
    el.programmerPanelTitle.textContent = profile.name || t("programmer.channelTable");
    el.programmerPanelMeta.textContent = programmerJoinMeta([
      core.profileSourceSummary(profile.source),
      t("programmer.channelCountUsed", { used: used, total: layout.maxChannels })
    ]);

    // 工具条：编辑模式/编辑完成、新增频道（进入编辑并定位空槽）、筛选已用
    var panelTools = node("div", "desk-programmer-tools");
    var editToggle = node("button", "desk-msg-action" + (editMode ? " is-primary" : ""),
      editMode ? t("programmer.editDone") : t("programmer.editMode"));
    editToggle.type = "button";
    editToggle.setAttribute("data-prog-edit-toggle", "1");
    editToggle.setAttribute("aria-pressed", String(editMode));
    editToggle.addEventListener("click", function () {
      if (programmerState.editMode) {
        commitProgrammerEditMode(profile);
        return;
      }
      programmerState.editMode = true;
      programmerState.editEmptyBudget = 24;
      programmerState.onlyUsedChannels = false;
      renderProgrammerPanel();
    });

    var freeIndex = channels.findIndex(function (item) { return item.empty; });
    var addBtn = node("button", "desk-msg-action",
      t("programmer.addChannel") + (freeIndex >= 0 ? " · #" + channels[freeIndex].slot : ""));
    addBtn.type = "button";
    addBtn.disabled = freeIndex < 0;
    addBtn.addEventListener("click", function () {
      var idx = channels.findIndex(function (item) { return item.empty; });
      if (idx < 0) {
        toast(t("programmer.channelLimit", { max: layout.maxChannels }));
        return;
      }
      if (!programmerState.editMode) {
        programmerState.editMode = true;
        programmerState.editEmptyBudget = 24;
        programmerState.editFocusSlot = channels[idx].slot;
        renderProgrammerPanel();
        programmerState.editFocusSlot = null;
      }
      focusProgrammerEditRow(channels[idx].slot);
    });

    var onlyUsed = !!programmerState.onlyUsedChannels;
    var toggleBtn = node("button", "desk-msg-action", t(onlyUsed ? "programmer.showAllSlots" : "programmer.showUsedOnly"));
    toggleBtn.type = "button";
    toggleBtn.setAttribute("aria-pressed", String(onlyUsed));
    toggleBtn.disabled = editMode;
    toggleBtn.addEventListener("click", function () {
      if (programmerState.editMode) return;
      programmerState.onlyUsedChannels = !programmerState.onlyUsedChannels;
      renderProgrammerPanel();
    });
    panelTools.appendChild(editToggle);
    if (editMode) {
      var cancelEditBtn = node("button", "desk-msg-action", t("programmer.cancel"));
      cancelEditBtn.type = "button";
      cancelEditBtn.setAttribute("data-prog-edit-cancel", "1");
      cancelEditBtn.addEventListener("click", function () {
        programmerState.editMode = false;
        programmerState.editEmptyBudget = 24;
        programmerState.editFocusSlot = null;
        toast(t("programmer.editCancelled"));
        renderProgrammerPanel();
      });
      panelTools.appendChild(cancelEditBtn);

      var jumpInput = document.createElement("input");
      jumpInput.type = "number";
      jumpInput.min = "1";
      jumpInput.max = String(layout.maxChannels || 1024);
      jumpInput.className = "desk-prog-jump-input";
      jumpInput.placeholder = t("programmer.jumpSlotPlaceholder");
      jumpInput.setAttribute("data-prog-jump-input", "1");
      jumpInput.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          var targetSlot = parseInt(jumpInput.value, 10);
          if (targetSlot >= 1 && targetSlot <= (layout.maxChannels || 1024)) {
            programmerState.editFocusSlot = targetSlot;
            renderProgrammerPanel();
            focusProgrammerEditRow(targetSlot);
            programmerState.editFocusSlot = null;
          }
        }
      });
      panelTools.appendChild(jumpInput);
    }
    panelTools.appendChild(addBtn);
    panelTools.appendChild(toggleBtn);
    panelTools.appendChild(node("span", "desk-programmer-tip",
      editMode ? t("programmer.editModeHint") : t("programmer.readModeHint")));
    host.appendChild(panelTools);

    var errorBar = node("div", "desk-programmer-edit-errors");
    errorBar.setAttribute("data-prog-edit-errors", "1");
    errorBar.hidden = true;
    host.appendChild(errorBar);

    var table = document.createElement("table");
    table.className = "desk-prog-table";
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    [
      "#", t("programmer.channelName"), t("programmer.rxFreq"), t("programmer.txFreq"),
      t("programmer.ctcssTx"), t("programmer.ctcssRx"), t("programmer.dcsTx"),
      t("programmer.dcsRx"), t("programmer.power"), t("programmer.bandwidth"),
      t("programmer.modulation"), t("programmer.scan"), t("programmer.notes")
    ].forEach(function (label) {
      var th = document.createElement("th");
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = document.createElement("tbody");

    if (editMode) {
      appendProgrammerToneDatalist(host, "deskProgCtcssList", core.CTCSS_VALUES);
      appendProgrammerToneDatalist(host, "deskProgDcsList", core.DCS_VALUES);
      // 性能保护：只渲染非空行与少量可编辑空槽窗口（默认 24 个空槽），避免 1024 槽全量生成上万输入框卡死页面
      var emptyBudget = programmerState.editEmptyBudget != null ? programmerState.editEmptyBudget : 24;
      var shown = 0;
      channels.forEach(function (ch) {
        if (!ch.empty) {
          buildProgrammerEditRow(core, ch, ch.slot, tbody);
          shown += 1;
        } else if (programmerState.editFocusSlot === ch.slot) {
          buildProgrammerEditRow(core, ch, ch.slot, tbody);
          shown += 1;
        } else if (emptyBudget > 0) {
          buildProgrammerEditRow(core, ch, ch.slot, tbody);
          emptyBudget -= 1;
          shown += 1;
        }
      });
      tbody.addEventListener("input", handleProgrammerEditInput);
      tbody.addEventListener("change", handleProgrammerEditInput);
    } else {
      var visible = channels.filter(function (ch) { return !onlyUsed || !ch.empty; });
      if (!visible.length) {
        var emptyRow = document.createElement("tr");
        var emptyCell = document.createElement("td");
        emptyCell.colSpan = 13;
        emptyCell.className = "desk-prog-empty";
        emptyCell.textContent = t("programmer.emptyChannels");
        emptyRow.appendChild(emptyCell);
        tbody.appendChild(emptyRow);
      } else {
        visible.forEach(function (ch) {
          var slotNo = ch.slot;
          var tr = document.createElement("tr");
          tr.dataset.slot = String(slotNo);
          if (ch.empty) tr.className = "is-empty";
          function cell(text, cls) {
            var td = document.createElement("td");
            if (cls) td.className = cls;
            td.textContent = ch.empty ? "—" : (text == null || text === "" ? "—" : String(text));
            tr.appendChild(td);
          }
          cell("#" + slotNo, "desk-prog-num");
          if (ch.empty) {
            var nameCell = document.createElement("td");
            nameCell.className = "desk-prog-name desk-prog-empty-name";
            nameCell.textContent = t("programmer.emptyChannel");
            tr.appendChild(nameCell);
          } else {
            cell(ch.name || t("programmer.placeholderChannel"), "desk-prog-name");
          }
          cell(ch.rx, "desk-prog-freq");
          cell(ch.tx || ch.rx, "desk-prog-freq");
          cell(ch.ctcssTx, "desk-prog-mono");
          cell(ch.ctcssRx || ch.ctcssTx, "desk-prog-mono");
          cell(ch.dcsTx, "desk-prog-mono");
          cell(ch.dcsRx || ch.dcsTx, "desk-prog-mono");
          cell(t("programmer.power." + (ch.power || "high")));
          cell(t("programmer.bandwidth." + (ch.bandwidth || "wide")));
          cell(ch.modulation || "FM");
          cell(ch.empty ? "" : (ch.scan === false ? t("programmer.scanOff") : t("programmer.scanOn")));
          cell(ch.notes, "desk-prog-notes");
          tbody.appendChild(tr);
        });
      }
    }
    table.appendChild(tbody);
    host.appendChild(table);
    host.scrollTop = keepTop;
    host.scrollLeft = keepLeft;
  }

  function renderProgrammer() {
    if (global.__SP_STANDALONE || global.__SP_STANDALONE_ACTIVE) renderRadioStatus();
    clear(el.settingsSubBody);
    var core = RC.programmerCore;
    if (!core) {
      el.settingsSubBody.appendChild(node("div", "desk-empty", "programmer-core missing"));
      return;
    }
    var access = RC.bridge.access ? RC.bridge.access() : { deviceLabel: "" };
    var serialOk = !!(RC.bridge.localSerialSupport && RC.bridge.localSerialSupport());
    if (!serialOk && isNonLocalHttpPage() && !programmerState.upgradePromptShown) {
      programmerState.upgradePromptShown = true;
      setTimeout(function () { openProgrammerUpgradePrompt(12); }, 60);
    }

    // 访问端与连接信息（分组卡片，与设置页其他分组一致）
    var accessGroup = buildSettingsGroup(t("programmer.accessTitle"), []);
    var deviceRow = node("div", "desk-setting-row");
    deviceRow.appendChild(node("span", "desk-setting-label", t("programmer.accessDeviceLabel")));
    deviceRow.appendChild(node("span", "desk-setting-value", access.deviceLabel || "—"));
    accessGroup.appendChild(deviceRow);

    var targetRow = node("div", "desk-setting-row");
    var targetLabel = node("div", "desk-setting-label-wrap");
    targetLabel.appendChild(node("span", "desk-setting-label", t("programmer.connectTargetLabel")));
    targetLabel.appendChild(node("span", "desk-setting-desc", t("programmer.connectTargetDesc")));
    targetRow.appendChild(targetLabel);
    targetRow.appendChild(node("span", "desk-setting-value", t("programmer.connectTargetValue")));
    accessGroup.appendChild(targetRow);

    var serialRow = node("div", "desk-setting-row");
    serialRow.appendChild(node("span", "desk-setting-label", t("programmer.serialLabel")));
    serialRow.appendChild(node("span", "desk-setting-value", serialOk ? t("programmer.serialOk") : t("programmer.serialUnavailable")));
    accessGroup.appendChild(serialRow);
    if (!serialOk && isNonLocalHttpPage()) {
      accessGroup.appendChild(node("div", "desk-setting-note", t("programmer.serialUpgradeReason")));
      var upRow = node("div", "desk-setting-row");
      var upBtn = node("button", "desk-form-submit", t("programmer.serialUpgradeGo"));
      upBtn.type = "button";
      upBtn.setAttribute("data-prog-upgrade-banner-btn", "1");
      upBtn.addEventListener("click", function () { openProgrammerUpgradePrompt(0); });
      upRow.appendChild(upBtn);
      accessGroup.appendChild(upRow);
    } else if (!serialOk) {
      accessGroup.appendChild(node("div", "desk-setting-note", t("programmer.unsupportedBrowser")));
    }
    el.settingsSubBody.appendChild(accessGroup);

    // 连接电台区（PC 浏览器 Web Serial 直连写频线）
    var connectGroup = buildSettingsGroup(t("programmer.writeTitle"), []);
    var connectTitle = connectGroup.querySelector(".desk-settings-title");
    if (connectTitle) {
      connectTitle.textContent = "";
      connectTitle.classList.add("desk-prog-list-title");
      connectTitle.appendChild(node("span", "", t("programmer.writeTitle")));
      var dot = node("span", "desk-prog-status-dot");
      dot.dataset.tone = (programmerState.probe && programmerState.heartbeatOk) ? "ok" : "off";
      dot.title = dot.dataset.tone === "ok" ? t("programmer.connectedIndicator") : t("programmer.disconnectedIndicator");
      dot.setAttribute("data-prog-heartbeat-dot", "1");
      connectTitle.appendChild(dot);
    }
    var device = programmerState.device;
    var probeRow = node("div", "desk-setting-row");
    var probeLabel = node("div", "desk-setting-label-wrap");
    probeLabel.appendChild(node("span", "desk-setting-label", t("programmer.connectDeviceBtn")));
    probeLabel.appendChild(node("span", "desk-setting-desc", t("programmer.probeHint") || ""));
    probeRow.appendChild(probeLabel);
    var probeField = node("div", "desk-field");
    if (device && device.session && device.session.open) {
      var disconnectBtn = node("button", "desk-msg-action", t("programmer.writeDisconnect"));
      disconnectBtn.type = "button";
      disconnectBtn.addEventListener("click", function () {
        disconnectProgrammer(false);
      });
      probeField.appendChild(disconnectBtn);
    }
    var probeBtn = node("button", "desk-msg-action", device && device.session && device.session.open ? t("programmer.reconnectDevice") : t("programmer.connectDeviceBtn"));
    probeBtn.type = "button";
    probeBtn.disabled = !serialOk || !!programmerState.probing;
    probeBtn.addEventListener("click", function () { probeProgrammer(true); });
    probeField.appendChild(probeBtn);
    probeRow.appendChild(probeField);
    connectGroup.appendChild(probeRow);
    if (!serialOk) {
      connectGroup.appendChild(node("div", "desk-setting-note", t("programmer.unsupportedBrowser")));
    }
    if (programmerState.probing) {
      connectGroup.appendChild(node("div", "desk-setting-note", t("programmer.probing")));
    }
    if (programmerState.probeError) {
      connectGroup.appendChild(node("div", "desk-setting-note", t("programmer.probeFailed", { reason: programmerState.probeError })));
    }

    if (programmerState.probe) {
      var d = programmerState.probe;
      var layout = core.lookupLayout(d.layoutId);
      var info = [
        [t("programmer.brandLabel"), d.firmwareBrand],
        [t("programmer.deviceLabel"), d.firmwareVersion],
        [t("programmer.modelLabel"), d.modelFamily],
        [t("programmer.writable"), d.writable ? t("programmer.writable") : t("programmer.readonly")]
      ];
      info.forEach(function (pair) {
        var row = node("div", "desk-setting-row");
        row.appendChild(node("span", "desk-setting-label", pair[0]));
        row.appendChild(node("span", "desk-setting-value", pair[1]));
        connectGroup.appendChild(row);
      });
      if (!d.writable && d.readonlyReason) {
        connectGroup.appendChild(node("div", "desk-setting-note", d.readonlyReason));
      }

      // 读取进度条
      var progressWrap = node("div", "desk-prog-progress");
      progressWrap.setAttribute("data-prog-progress", "1");
      progressWrap.hidden = !programmerState.readInProgress;
      var track = node("div", "desk-prog-progress-track");
      var bar = node("div", "desk-prog-progress-bar");
      bar.style.width = Math.round((programmerState.readProgress || 0) * 100) + "%";
      track.appendChild(bar);
      progressWrap.appendChild(track);
      progressWrap.appendChild(node("div", "desk-prog-progress-text", t("programmer.readProgress", { pct: Math.round((programmerState.readProgress || 0) * 100) })));
      var textNode = progressWrap.querySelector(".desk-prog-progress-text");
      if (textNode) textNode.setAttribute("data-prog-progress-text", "1");
      connectGroup.appendChild(progressWrap);

      var writeToolbar = node("div", "desk-toolbar");
      var backupBtn = node("button", "", t("programmer.backup"));
      backupBtn.type = "button";
      backupBtn.setAttribute("data-prog-action-backup", "1");
      backupBtn.disabled = !programmerState.heartbeatOk || programmerState.readInProgress || !!programmerState.writing || !!programmerState.backupInProgress || !!programmerState.busy;
      backupBtn.addEventListener("click", function () { backupProgrammer(); });
      var readBtn = node("button", "", t("programmer.read"));
      readBtn.type = "button";
      readBtn.setAttribute("data-prog-action-read", "1");
      readBtn.disabled = !programmerState.heartbeatOk || programmerState.readInProgress || !!programmerState.writing || !!programmerState.backupInProgress || !!programmerState.busy;
      readBtn.addEventListener("click", function () { readProgrammerChannels(); });
      var writeBtn = node("button", "", t("programmer.writeAction"));
      writeBtn.type = "button";
      writeBtn.setAttribute("data-prog-action-write", "1");
      writeBtn.disabled = !d.writable || !programmerState.heartbeatOk || !!programmerState.writing || programmerState.readInProgress;
      writeBtn.addEventListener("click", function () { writeProgrammer(false); });
      var writeBackupBtn = node("button", "desk-form-submit", t("programmer.writeWithBackup"));
      writeBackupBtn.type = "button";
      writeBackupBtn.setAttribute("data-prog-action-write-backup", "1");
      writeBackupBtn.disabled = writeBtn.disabled || !!programmerState.busy;
      writeBackupBtn.addEventListener("click", function () { writeProgrammer(true); });
      U_append(writeToolbar, [backupBtn, readBtn, writeBtn, writeBackupBtn]);
      connectGroup.appendChild(writeToolbar);
      // 备份说明与导出/恢复入口：让用户清楚备份用途并能把备份文件存到电脑
      var backupNote = node("div", "desk-setting-note", t("programmer.backupHint"));
      connectGroup.appendChild(backupNote);
      var backupTools = node("div", "desk-toolbar");
      var exportBtn = node("button", "", t("programmer.exportBackup"));
      exportBtn.type = "button";
      exportBtn.disabled = !programmerState.backup || !!programmerState.backupInProgress;
      exportBtn.addEventListener("click", exportCurrentBackup);
      var restoreBtn = node("button", "", t("programmer.restoreBackup"));
      restoreBtn.type = "button";
      restoreBtn.disabled = !programmerState.heartbeatOk || !programmerState.probe || !programmerState.probe.writable || programmerState.readInProgress || !!programmerState.writing;
      restoreBtn.addEventListener("click", openRestoreBackupPicker);
      U_append(backupTools, [exportBtn, restoreBtn]);
      connectGroup.appendChild(backupTools);
    }
    el.settingsSubBody.appendChild(connectGroup);

    // 配置文件列表
    var listGroup = buildSettingsGroup(t("programmer.profiles"), []);
    var titleEl = listGroup.querySelector(".desk-settings-title");
    if (titleEl) {
      titleEl.textContent = "";
      titleEl.classList.add("desk-prog-list-title");
      var titleLeft = node("span", "desk-prog-title-label");
      titleLeft.appendChild(node("span", "", t("programmer.profiles")));
      titleLeft.appendChild(node("span", "desk-prog-list-count", " · " + t("programmer.count", {
        count: programmerState.profiles.length, max: programmerState.maxCount
      })));
      titleEl.appendChild(titleLeft);
    }
    var newBtn = node("button", "desk-msg-action desk-prog-title-add", t("programmer.add"));
    newBtn.type = "button";
    newBtn.disabled = programmerState.profiles.length >= programmerState.maxCount;
    var openNewProfileForm = function () {
      openForm(t("programmer.new"), [
        { key: "name", label: t("programmer.newName"), placeholder: t("programmer.newNamePlaceholder"), maxLength: 40, hint: t("programmer.commonHint") }
      ], function (values) {
        var name = core.trimName(values.name);
        if (!name) return Promise.reject({ message: t("programmer.reason.empty") });
        if (programmerState.profiles.length >= programmerState.maxCount) return Promise.reject({ message: t("programmer.limitReached") });
        return RC.bridge.call("programmer.profiles.save", {
          name: name,
          source: { modelFamily: "common", firmwareBrand: "", firmwareVersion: "", layoutId: "common", capacityBytes: 0 },
          csv: core.CSV_HEADER + "\n"
        }).then(function (res) {
          toast(t("programmer.saved"));
          return loadProgrammerProfiles().then(function () {
            if (res && res.profile && res.profile.id) selectProgrammerProfile(res.profile.id);
          });
        });
      });
    };
    newBtn.addEventListener("click", function () {
      var rect = newBtn.getBoundingClientRect();
      var appRect = el.app.getBoundingClientRect();
      openContextMenu([
        { label: t("programmer.new"), onClick: openNewProfileForm },
        { label: t("programmer.importCsv"), onClick: openProgrammerImport }
      ], { x: appRect.left + rect.left, y: appRect.top + rect.bottom + 6 });
    });
    if (titleEl) titleEl.appendChild(newBtn);

    if (!programmerState.profiles.length) {
      var emptyBox = node("div", "desk-prog-empty-note");
      emptyBox.appendChild(node("div", "desk-prog-empty-title", t("programmer.empty")));
      emptyBox.appendChild(node("div", "desk-prog-empty-desc", t("programmer.emptyHint")));
      listGroup.appendChild(emptyBox);
    } else {
      programmerState.profiles.forEach(function (profile) {
        var isSelectedRow = programmerState.selectedProfileId === profile.id;
        var row = node("div", "desk-setting-row desk-programmer-profile" + (isSelectedRow ? " is-selected" : ""));
        row.setAttribute("data-profile-id", profile.id);
        if (isSelectedRow) row.setAttribute("aria-selected", "true");
        var label = node("div", "desk-setting-label-wrap desk-programmer-profile-label");
        label.appendChild(node("span", "desk-setting-label desk-programmer-profile-name", profile.name));
        var pCount = typeof profile.channelCount === "number"
          ? profile.channelCount
          : core.parseCsv(profile.csv || "", "common").channels.length;
        var descEl = node("span", "desk-setting-desc",
          programmerJoinMeta([core.profileSourceSummary(profile.source), t("programmer.channels", { n: pCount })]));
        descEl.setAttribute("data-profile-meta", profile.id);
        label.appendChild(descEl);
        label.addEventListener("click", function () {
          guardProgrammerEditMode(function () { selectProgrammerProfile(profile.id); });
        });
        row.appendChild(label);
        var isSelected = isSelectedRow;
        var sel = node("button", "desk-msg-action" + (isSelected ? " is-selected" : ""),
          isSelected ? "✓ " + t("programmer.selected") : t("programmer.select"));
        sel.type = "button";
        sel.addEventListener("click", function (event) {
          event.stopPropagation();
          guardProgrammerEditMode(function () { selectProgrammerProfile(profile.id); });
        });
        row.appendChild(sel);
        var actions = node("div", "desk-programmer-profile-actions");
        var renameBtn = node("button", "desk-msg-action", t("programmer.rename"));
        renameBtn.type = "button";
        renameBtn.addEventListener("click", function () {
          openForm(t("programmer.rename"), [
            { key: "name", label: t("programmer.newName"), value: profile.name, maxLength: 40 }
          ], function (values) {
            var name = core.trimName(values.name);
            if (!name) return Promise.reject({ message: t("programmer.reason.empty") });
            return RC.bridge.call("programmer.profiles.get", { id: profile.id }).then(function (res) {
              var full = res.profile;
              return RC.bridge.call("programmer.profiles.save", { id: full.id, name: name, source: full.source, csv: full.csv });
            }).then(function () { toast(t("programmer.saved")); return loadProgrammerProfiles(); });
          });
        });
        var duplicateBtn = node("button", "desk-msg-action", t("programmer.duplicate"));
        duplicateBtn.type = "button";
        duplicateBtn.disabled = programmerState.profiles.length >= programmerState.maxCount;
        duplicateBtn.addEventListener("click", function () {
          if (programmerState.profiles.length >= programmerState.maxCount) { toast(t("programmer.limitReached")); return; }
          RC.bridge.call("programmer.profiles.get", { id: profile.id }).then(function (res) {
            var full = res.profile;
            var name = profileDefaultName(core.trimName(full.name) + " " + t("programmer.duplicate"));
            return RC.bridge.call("programmer.profiles.save", { name: name, source: full.source, csv: full.csv });
          }).then(function () { toast(t("programmer.saved")); return loadProgrammerProfiles(); })
            .catch(function (err) { toast(err && err.code === "LIMIT_REACHED" ? t("programmer.limitReached") : formErrorText(err)); });
        });
        var share = node("button", "desk-msg-action", t("programmer.exportCsv"));
        share.type = "button";
        share.addEventListener("click", function () {
          RC.bridge.call("programmer.profiles.get", { id: profile.id }).then(function (res) {
            var full = (res && res.profile) || {};
            var csv = String(full.csv || "");
            // 带 UTF-8 BOM 便于 Excel 直接识别中文
            var payload = "\ufeff" + csv;
            var blob = new Blob([payload], { type: "text/csv;charset=utf-8" });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = (full.name || profile.name || "radiochat-config") + ".csv";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            toast(t("programmer.exportedCsv"));
          }).catch(function (err) {
            toast(formErrorText(err));
          });
        });
        var qr = node("button", "desk-msg-action", "QR");
        qr.type = "button";
        qr.addEventListener("click", function () {
          RC.bridge.call("programmer.profiles.get", { id: profile.id }).then(function (res) {
            if (res && res.profile) showProgrammerQr(res.profile);
          }).catch(function (err) { toast(formErrorText(err)); });
        });
        var del = node("button", "desk-msg-action desk-danger", t("programmer.delete"));
        del.type = "button";
        del.addEventListener("click", function () {
          openConfirm(t("programmer.delete"), t("programmer.deleteConfirm", { name: profile.name }), function () {
            return RC.bridge.call("programmer.profiles.delete", { id: profile.id }).then(function (res) {
              programmerState.profiles = (res && res.profiles) || [];
              if (programmerState.selectedProfileId === profile.id) programmerState.selectedProfileId = "";
              toast(t("programmer.deleted"));
              renderProgrammer();
            });
          });
        });
        U_append(actions, [renameBtn, duplicateBtn, share, qr, del]);
        row.appendChild(actions);
        listGroup.appendChild(row);
      });
    }
    // 编辑模式下点击左侧配置区的任意按钮/菜单前，先经确认退出编辑模式，避免重绘编辑表单卡死
    listGroup.addEventListener("click", function (event) {
      if (!programmerState.editMode) return;
      var btnEl = event.target && event.target.closest && event.target.closest("button");
      if (!btnEl) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      guardProgrammerEditMode(function () {
        btnEl.click();
      });
    }, true);
    el.settingsSubBody.appendChild(listGroup);

    // 刷新 profiles
    if (!programmerState._loaded) loadProgrammerProfiles();
    if (programmerState.profiles.length && !programmerState.selectedProfileId && !programmerState.readMeta) {
      selectProgrammerProfile(programmerState.profiles[0].id);
      return;
    }
    if (programmerState.selectedProfileId && (!programmerState.selectedProfile ||
        programmerState.selectedProfile.id !== programmerState.selectedProfileId)) {
      if (programmerState.selectedLoadingId !== programmerState.selectedProfileId) {
        selectProgrammerProfile(programmerState.selectedProfileId);
        return;
      }
    }
    renderProgrammerPanel();
  }

  function openProgrammerImport() {
    var core = RC.programmerCore;
    if (!core) return;
    if (programmerState.profiles.length >= programmerState.maxCount) {
      toast(t("programmer.limitReached"));
      return;
    }
    openForm(t("programmer.importTitle"), [
      { key: "name", label: t("programmer.newName"), value: programmerState.importName || "", placeholder: t("programmer.newNamePlaceholder"), maxLength: 40 },
      { key: "csv", label: t("programmer.importPaste"), type: "textarea", rows: 8, value: programmerState.importText || "", placeholder: t("programmer.importHint"), hint: t("programmer.importHint") }
    ], function (values) {
      var name = core.trimName(values.name);
      if (!name) return Promise.reject({ message: t("programmer.reason.empty") });
      var csv = String(values.csv || "");
      var parsed = core.parseCsv(csv, "common");
      if (!parsed.headerOk) {
        return Promise.reject({ message: parsed.error === "header"
          ? t("programmer.csvHeader", { cols: (parsed.missing || []).join(", ") })
          : (parsed.error === "tooLarge" ? t("programmer.importFailed", { reason: "1 MB" }) : t("programmer.csvEmpty")) });
      }
      if (!parsed.channels.length) return Promise.reject({ message: t("programmer.csvEmpty") });
      if (parsed.errors.length) {
        var first = parsed.errors[0];
        var detail = first && first.fields && first.fields.length
          ? programmerErrorText(first.fields)
          : t("programmer.importErrors", { n: parsed.errors.length });
        return Promise.reject({ message: first && first.row ? t("programmer.importRowError", { row: first.row, reason: detail }) : detail });
      }
      if (programmerState.profiles.length >= programmerState.maxCount) return Promise.reject({ message: t("programmer.limitReached") });
      return RC.bridge.call("programmer.profiles.save", {
        name: name,
        source: { modelFamily: "common", firmwareBrand: "", firmwareVersion: "", layoutId: "common", capacityBytes: 0 },
        csv: core.serializeCsv(parsed.channels)
      }).then(function () {
        programmerState.importText = "";
        programmerState.importName = "";
        programmerState.parsed = null;
        toast(t("programmer.saved"));
        return loadProgrammerProfiles();
      });
    }, {
      extraButtons: [{
        label: t("programmer.importPick"),
        onClick: function (values) {
          if (RC.bridge.supports && !RC.bridge.supports("programmer.pickCsv")) {
            var picker = document.createElement("input");
            picker.type = "file";
            picker.accept = ".csv,text/csv,text/plain";
            picker.addEventListener("change", function () {
              var file = picker.files && picker.files[0];
              if (!file) return;
              if (file.size > core.MAX_CSV_BYTES) { toast(t("programmer.importFailed", { reason: "1 MB" })); return; }
              var reader = new FileReader();
              reader.onload = function () {
                programmerState.importText = String(reader.result || "");
                if (!values.name) programmerState.importName = String(file.name || "import.csv").replace(/\.csv$/i, "").slice(0, 40);
                openProgrammerImport();
              };
              reader.readAsText(file);
            });
            picker.click();
            return;
          }
          return RC.bridge.call("programmer.pickCsv", {}).then(function (res) {
            if (!res || res.cancelled) return;
            programmerState.importText = res.csv || "";
            if (!values.name) programmerState.importName = String(res.filename || "import.csv").replace(/\.csv$/i, "").slice(0, 40);
            openProgrammerImport();
          });
        }
      }]
    });
  }

  function U_append(parent, children) {
    children.forEach(function (child) { if (child) parent.appendChild(child); });
  }

  function loadProgrammerProfiles() {
    if (!RC.bridge || !RC.bridge.supports("programmer.profiles.list")) return Promise.resolve();
    return RC.bridge.call("programmer.profiles.list").then(function (res) {
      programmerState.profiles = (res && res.profiles) || [];
      programmerState.maxCount = (res && res.maxCount) || 20;
      programmerState._loaded = true;
      if (programmerState.selectedProfileId &&
          !programmerState.profiles.some(function (item) { return item.id === programmerState.selectedProfileId; })) {
        programmerState.selectedProfileId = "";
        programmerState.selectedProfile = null;
      }
      if (settingsPath === "programmer") {
        if (programmerState.editMode && programmerState.selectedProfile) {
          programmerState.profiles.forEach(function (item) { updateProfileListMeta(item.id, item, item.channelCount || 0); });
        } else {
          renderProgrammer();
        }
      }
    }).catch(function () { programmerState._loaded = true; });
  }

  function showProgrammerQr(profile) {
    if (!global.RC || !global.RC.qrEncode) { toast(t("programmer.importFailed", { reason: "qr" })); return; }
    var frames = global.RC.qrEncode.buildFrames(profile.csv || "", 120, "csv");
    if (frames.error) { toast(t("qrgen.tooLong", { n: global.RC.qrEncode.MAX_BYTES })); return; }
    var modal = document.createElement("div");
    modal.className = "desk-modal desk-programmer-qr";
    modal.innerHTML = '<div class="desk-modal-card desk-programmer-qr-card"><div class="desk-modal-title"></div>' +
      '<div class="desk-programmer-qr-host"><canvas width="300" height="300"></canvas></div>' +
      '<div class="desk-setting-note desk-programmer-qr-meta"></div>' +
      '<div class="desk-modal-actions"><button type="button" class="desk-form-extra" data-qr-pause></button>' +
      '<button type="button" class="desk-form-extra desk-form-submit" data-qr-close>' + t("programmer.close") + '</button></div></div>';
    modal.querySelector(".desk-modal-title").textContent = t("programmer.shareQr") + " · " + profile.name;
    var hostCanvas = modal.querySelector(".desk-programmer-qr-host canvas");
    var meta = modal.querySelector(".desk-programmer-qr-meta");
    var closeBtn = modal.querySelector("[data-qr-close]");
    var pauseBtn = modal.querySelector("[data-qr-pause]");

    // 一次性预渲染所有二维码帧，切帧只做同步位图拷贝，避免循环首尾/换帧白闪
    var cached = global.RC.qrEncode.renderCanvases ? global.RC.qrEncode.renderCanvases(frames.frames, 6, 4) : [];
    var sizePx = cached[0] ? cached[0].width : 260;
    hostCanvas.width = sizePx;
    hostCanvas.height = sizePx;

    var index = 0;
    var timer = null;
    var playing = true;
    function drawCurrent() {
      var src = cached[index];
      var ctx = hostCanvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, hostCanvas.width, hostCanvas.height);
      if (src) {
        ctx.drawImage(src, 0, 0);
      }
      meta.textContent = t("qrgen.current", { i: index + 1, n: frames.total }) + (profile.name ? " · " + profile.name : "") + " · " + t("programmer.qrHint");
    }
    function startTimer() {
      if (timer || frames.total <= 1) return;
      timer = setInterval(function () {
        index = (index + 1) % frames.total;
        drawCurrent();
      }, 170);
    }
    drawCurrent();
    startTimer();
    pauseBtn.textContent = t("qrgen.pause");
    pauseBtn.hidden = frames.total <= 1;
    pauseBtn.addEventListener("click", function () {
      playing = !playing;
      if (playing) { startTimer(); pauseBtn.textContent = t("qrgen.pause"); }
      else { clearInterval(timer); timer = null; pauseBtn.textContent = t("qrgen.resume"); }
    });
    function close() {
      if (timer) { clearInterval(timer); timer = null; }
      if (modal.parentNode) modal.parentNode.removeChild(modal);
    }
    closeBtn.addEventListener("click", close);
    modal.addEventListener("click", function (event) { if (event.target === modal) close(); });
    // 挂载到 .desk-app 内以继承桌面主题 CSS 变量（--desk-card-bg / --desk-elev-3 等）
    var mountHost = document.querySelector(".desk-app") || document.body;
    mountHost.appendChild(modal);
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
    if (submit) { submit.hidden = false; submit.textContent = options.submitLabel || t("desktop.form.save"); }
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
      if (field.type === "textarea") {
        var area = document.createElement("textarea");
        area.rows = field.rows || 5;
        area.value = field.value == null ? "" : field.value;
        if (field.placeholder) area.placeholder = field.placeholder;
        if (field.maxLength) area.maxLength = field.maxLength;
        area.dataset.key = field.key;
        wrap.appendChild(area);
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
    el.formCard.style.width = "";
    el.formCard.removeAttribute("data-prog-write-modal");
    el.formCancel.hidden = false;
    el.formCancel.disabled = false;
    programmerState.writeModalCancel = null;
    programmerState.upgradeModalOpen = false;
    el.formModal.hidden = true;
    if (el.regexHelpModal) el.regexHelpModal.hidden = true;
    formSubmit = null;
    clear(el.formFields);
    Array.prototype.forEach.call(el.formCard.querySelectorAll(".desk-form-extra"), function (btn) {
      btn.remove();
    });
  }

  function openKissCustomBaudForm() {
    if (!kiss) return;
    var current = parseInt(kiss.config.kissBaudRate, 10) || 115200;
    loadDevices();
    openForm(t("settings.link.baud.customTitle"), [{
      key: "baudRate",
      label: t("desktop.device.kissBaud"),
      numeric: true,
      min: 1200,
      max: 921600,
      step: 1,
      value: String(current),
      hint: t("settings.link.baud.range")
    }], function (values) {
      var rate = parseInt(values.baudRate, 10);
      if (!(rate >= 1200 && rate <= 921600)) {
        return Promise.reject({ message: t("settings.link.baud.invalid") });
      }
      return RC.bridge.call("kiss.settings.set", { kissBaudRate: rate }).then(function () {
        loadDevices();
        toast(t("desktop.settings.saved"));
      });
    });
  }

  function openKissBaudTest() {
    if (!kiss) return;
    var rates = [38400, 115200, 9600, 19200, 57600, 230400];
    var index = 0;
    var busy = false;
    var sent = false;

    function testRate(rate) {
      busy = true;
      return RC.bridge.call("kiss.testBaud", { baudRate: rate }).then(function () {
        busy = false;
        sent = true;
        paint();
      }).catch(function (err) {
        busy = false;
        throw err;
      });
    }

    function paint() {
      var rate = rates[index];
      var extras = [];
      if (sent) {
        extras.push({
          label: t("settings.link.baudTest.confirm", { rate: rate }),
          onClick: function () {
            if (busy) return Promise.resolve();
            busy = true;
            return RC.bridge.call("kiss.settings.set", {
              kissBaudAuto: false,
              kissBaudRate: rate
            }).then(function () {
              busy = false;
              closeForm();
              loadDevices();
              toast(t("settings.link.baudTest.saved", { rate: rate }));
            }).catch(function (err) {
              busy = false;
              throw err;
            });
          }
        });
        extras.push({
          label: t("settings.link.baudTest.next"),
          onClick: function () {
            if (busy) return Promise.resolve();
            index = (index + 1) % rates.length;
            sent = false;
            return testRate(rates[index]);
          }
        });
      }
      openForm(t("settings.link.baudTest.title"), [{
        key: "baudRate",
        label: t("desktop.device.kissBaud"),
        type: "select",
        value: String(rate),
        options: rates.map(function (value) {
          return { value: String(value), label: value + " bps" };
        }),
        hint: sent
          ? t("settings.link.baudTest.sent", { rate: rate })
          : t("settings.link.baudTest.hint")
      }], function (values) {
        var chosen = parseInt(values.baudRate, 10);
        var chosenIndex = rates.indexOf(chosen);
        if (chosenIndex >= 0) index = chosenIndex;
        sent = false;
        return testRate(rates[index]).then(function () {
          return false;
        });
      }, {
        submitLabel: t("settings.link.baudTest.send"),
        extraButtons: extras
      });
    }

    paint();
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
      { key: "ex2", pattern: ">APRCHT[,:]" },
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
    Array.prototype.forEach.call(el.formFields.querySelectorAll("input, select, textarea"), function (input) {
      values[input.dataset.key] = input.type === "checkbox" ? input.checked : input.value;
    });
    return values;
  }

  // ---------------- 手机端预览 ----------------

  function renderPhone() {
    if (!el.phonePreview) return;
    var connected = state === "connected";
    el.phonePreview.hidden = phoneMode === "off";

    if (!el.phoneBannerText) return;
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
  }

  function tickClock() {
    tickLockClock();
    if (!el.phoneClock) return;
    var now = new Date();
    var text = pad(now.getHours()) + ":" + pad(now.getMinutes());
    el.phoneClock.textContent = text;
    el.lockTime.textContent = text;
  }

  // ---------------- 交互 ----------------

  function updateBrandCall() {
    if (global.__SP_STANDALONE || global.__SP_STANDALONE_ACTIVE) {
      el.brandCall.textContent = "BI1STF";
      return;
    }
    var hasCallsign = !!(config && config.myCallsign && config.myCallsign !== "N0CALL");
    el.brandCall.textContent = hasCallsign
      ? config.myCallsign + (config.ssid ? "-" + config.ssid : "")
      : "—";
  }

  function renderStandaloneNav() {
    if (!el.navList) return;
    el.navList.innerHTML = "";
    var zh = !RC.i18n || RC.i18n.getLanguage() !== "en";

    function makeItem(text, svg, disabled, current, onClick) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "desk-nav-item" + (current ? " is-active" : "");
      b.disabled = !!disabled;
      if (current) b.setAttribute("aria-current", "page");
      var ic = document.createElement("span");
      ic.className = "desk-nav-icon";
      ic.innerHTML = svg || "";
      b.appendChild(ic);
      b.appendChild(document.createElement("span")).textContent = text;
      if (onClick) b.addEventListener("click", onClick);
      return b;
    }
    var iconProgrammer = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="3" width="14" height="18" rx="2"/><line x1="9" y1="7" x2="15" y2="7"/><line x1="9" y1="12" x2="15" y2="12"/></svg>';
    var iconWeb = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';
    var iconInfo = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="7.5" r="0.8" fill="currentColor"/></svg>';

    el.navList.appendChild(makeItem(zh ? "写频工具" : "Programmer", iconProgrammer, true, true, null));
    el.navList.appendChild(makeItem(zh ? "APP官网" : "Official Website", iconWeb, false, false, function () {
      global.open("https://bi1stf.github.io/RadioChatSite/", "_blank", "noopener");
    }));
    el.navList.appendChild(makeItem(zh ? "关于" : "About", iconInfo, false, false, openStandaloneAboutModal));
  }

  function openStandaloneAboutModal() {
    var zh = !RC.i18n || RC.i18n.getLanguage() !== "en";
    var title = zh ? "关于 RadioChat 与写频工具" : "About RadioChat & Programmer";
    openForm(title, [], function () { return Promise.resolve(false); });
    var submitB = el.formCard.querySelector('button[type="submit"]');
    if (submitB) submitB.hidden = true;
    el.formCancel.textContent = zh ? "关闭" : "Close";
    el.formCancel.classList.add("desk-form-submit");
    el.formCard.style.width = "min(680px, 92vw)";
    el.formCard.style.maxHeight = "88vh";
    el.formFields.style.overflowY = "auto";

    clear(el.formFields);
    var intro = document.createElement("div");
    intro.className = "desk-setting-note";
    intro.style.lineHeight = "1.7";
    intro.style.marginBottom = "12px";
    intro.textContent = zh
      ? "RadioChat 是一款面向业余无线电爱好者的跨平台电台通信软件，支持 iOS 与 Android 客户端，提供语音、APRS 位置报告、消息与二维码分享等能力。本页为独立对讲机写频工具，通过电脑 USB 串口直连手台，无需手机即可读写频道、管理本地配置与备份恢复（配置仅保存在当前浏览器本地）。"
      : "RadioChat is a cross-platform amateur radio app for iOS and Android. This standalone programmer connects directly to your radio over USB serial without a phone: read/write channels, edit local profiles, CSV import/export and .rcbak backup/restore (profiles stay in this browser).";
    el.formFields.appendChild(intro);

    var subTitle = document.createElement("div");
    subTitle.className = "desk-modal-title";
    subTitle.style.fontSize = "13px";
    subTitle.style.margin = "6px 0 8px";
    subTitle.textContent = zh ? "支持的机型与固件" : "Supported radios & firmware";
    el.formFields.appendChild(subTitle);

    var groups = [
      {
        model: "UV-K5 / UV-K6",
        items: [
          { fw: zh ? "原厂固件（K5_2.xx / 3.00 等）" : "Stock (K5_2.xx / 3.00)", cap: zh ? "读写（200 槽）" : "R/W (200 ch)" },
          { fw: "LOSEHU 117 / 118+ / LTS（非 K/H 版）", cap: zh ? "读写（200 槽）" : "R/W (200 ch)" },
          { fw: "LOSEHU 117K / 118K / 118H / 120K 等", cap: zh ? "读写（8KB EEPROM）*" : "R/W (8KB)*" }
        ]
      },
      {
        model: "UV-K1 / UV-K5 V3",
        items: [
          { fw: zh ? "原厂固件（7.x / K1_x）" : "Stock (7.x / K1_x)", cap: zh ? "读写（200 槽）" : "R/W (200 ch)" },
          { fw: "F4HWN v6 / v8", cap: zh ? "读写（1024 槽）" : "R/W (1024 ch)" },
          { fw: "LOSEHU 124H / 引导版（L_BLxxx）", cap: zh ? "读写（8KB EEPROM）*" : "R/W (8KB)*" }
        ]
      },
      {
        model: "UV-K10 Pro",
        items: [
          { fw: zh ? "原厂 8.x（8.01.49 / 8.02.16 等）" : "Stock 8.x", cap: zh ? "读写（999 槽）" : "R/W (999 ch)" },
          { fw: "F4HWN v8（K10 Pro）", cap: zh ? "只读 / 备份（999 槽）" : "Read/Backup (999)" }
        ]
      },
      {
        model: zh ? "其它" : "Others",
        items: [
          { fw: "F4HWN v4（UV-K5/K6）", cap: zh ? "只读 / 备份" : "Read / Backup" },
          { fw: zh ? "未识别的固件版本" : "Unrecognized firmware", cap: zh ? "暂不开放写入" : "No write" }
        ]
      }
    ];

    var tableWrap = document.createElement("div");
    tableWrap.style.overflowX = "auto";
    tableWrap.style.border = "1px solid var(--desk-border)";
    tableWrap.style.borderRadius = "8px";
    var table = document.createElement("table");
    table.className = "desk-prog-table";
    table.style.width = "100%";
    table.style.fontSize = "12px";
    table.style.margin = "0";
    var thead = document.createElement("thead");
    thead.innerHTML = "<tr><th style='width:26%;text-align:left'>" + (zh ? "机型" : "Model") + "</th><th style='width:44%;text-align:left'>" + (zh ? "固件 / 版本" : "Firmware") + "</th><th style='width:30%;text-align:left'>" + (zh ? "支持程度" : "Support") + "</th></tr>";
    table.appendChild(thead);
    var tbody = document.createElement("tbody");
    groups.forEach(function (g) {
      g.items.forEach(function (it, idx) {
        var tr = document.createElement("tr");
        var tdM = document.createElement("td"); tdM.style.fontWeight = "600"; tdM.textContent = idx === 0 ? g.model : ""; tdM.style.padding = "6px 8px";
        var tdF = document.createElement("td"); tdF.textContent = it.fw; tdF.style.whiteSpace = "normal"; tdF.style.padding = "6px 8px";
        var tdC = document.createElement("td");
        var isRW = it.cap.indexOf("读写") === 0 || it.cap.indexOf("R/W") === 0;
        tdC.style.color = isRW ? "#16a34a" : "#b45309";
        tdC.style.fontWeight = "600";
        tdC.textContent = it.cap;
        tdC.style.padding = "6px 8px";
        tr.appendChild(tdM); tr.appendChild(tdF); tr.appendChild(tdC);
        tbody.appendChild(tr);
      });
    });
    table.appendChild(tbody);
    tableWrap.appendChild(table);
    el.formFields.appendChild(tableWrap);

    var footNote = document.createElement("div");
    footNote.className = "desk-setting-note";
    footNote.style.marginTop = "8px";
    footNote.style.lineHeight = "1.5";
    footNote.style.fontSize = "11.5px";
    footNote.textContent = zh
      ? "* 扩容版的外部 SPI 大容量扩展区尚未完整适配，普通读写覆盖其内部 8KB 存储；所有写入均带校准区保护、二次确认与超槽截断警告。"
      : "* Expanded external SPI areas are not fully mapped; standard read/write covers internal 8KB storage. All writes include calibration lockout and slot-capacity warnings.";
    el.formFields.appendChild(footNote);
  }

  function bindNav() {
    if (global.__SP_STANDALONE) {
      renderStandaloneNav();
      return;
    }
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
    if (!el.lockUnlock) return;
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

  function bindConnection() {
    RC.bridge.onConnectionChange(function (status, detail) {
      if (status === "connected") {
        var unlockedNow = lockVisible;
        if (unlockedNow) {
          hideLock();
          setState("connected");
        } else if (state !== "connected") {
          setState("connected");
        }
        maybeRegisterDeviceFromToken();
        refreshLockInfo().then(function (statusInfo) {
          if (statusInfo && statusInfo.biometricRegistered) {
            lockBiometricRegistered = true;
          }
          if (!unlockedNow || lockBusy || lockVisible) return null;
          if (statusInfo && statusInfo.biometricRegistered) return null;
          return offerBiometricEnroll();
        });
      } else if (status === "locked") {
        showLock();
      } else if (status === "disconnected") {
        if (lockVisible) {
          lockBusy = false;
          if (!el.lockError.textContent) el.lockError.textContent = t("desktop.status.disconnected");
          renderLock();
          return;
        }
        setState(RC.bridge.hasToken() ? "disconnected" : "unpaired");
      } else if (status === "unpaired") {
        handleUnpaired(detail);
      } else if (status === "rejected") {
        if (detail && (detail.code === "LOCKED" || detail.code === "LOGIN_LOCKED")) {
          showLock();
          return;
        }
        setState("disconnected");
        toast(pairErrorText(detail));
      } else if (status === "connecting" && state === "unpaired") {
        // 保持配对页显示，避免连接中闪到断开态
      }
    });
    RC.bridge.on("i18n.onLanguageChanged", function (payload) {
      if (payload && payload.language && payload.language !== RC.i18n.getLanguage()) {
        RC.i18n.setLanguage(payload.language, { notifyBridge: false });
      }
    });
    // 双端同步：手机端修改配置/消息/联系人/台站/地图权限等后刷新 PC 页面
    RC.bridge.on("config.onChanged", function (payload) {
      var hasMode = payload && typeof payload.aprsLinkMode === "string";
      var linkChanged = hasMode && (!config || config.aprsLinkMode !== payload.aprsLinkMode);
      if (payload && config && typeof payload.connected === "boolean") {
        config.connected = payload.connected;
      }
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
      syncImageEntry();
      // 本端在消息记录页切换「始终展示原文」后同步持久化：只同步状态，避免重建列表
      if (payload && payload.origin === "desktop" && settingsPath === "signals" && signalView) {
        return;
      }
      if (settingsPath === "device" || linkChanged) loadDevices();
      loadSettings();
    });
    RC.bridge.on("device.onRouteChanged", function (payload) {
      if (payload) route = Object.assign({}, route || {}, payload);
      syncImageEntry();
      renderRadioStatus();
      RC.bridge.call("config.get").then(function (cfg) {
        if (!cfg) return;
        config = cfg;
        updateBrandCall();
        syncImageEntry();
        renderRadioStatus();
        if (view === "cw") {
          if (audioLinkAvailable()) renderCw();
          else setView("chat");
        }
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
        indexSignalRecord(record);
        if (settingsPath === "signals" && signalView) signalView.updateRecord(record);
        return;
      }
      signals.unshift(record);
      var trimmed = signals.length > 5000;
      if (trimmed) signals.length = 5000;
      if (trimmed) rebuildSignalFilterIndex();
      else indexSignalRecord(record);
      if (settingsPath === "signals" && signalView) {
        if (signalMatches(record)) signalView.prepend(record);
        signalView.updateCount();
      }
    });
    RC.bridge.on("cw.onMessage", function () { loadCw(); });
    RC.bridge.on("programmer.onProfilesChanged", function (payload) {
      if (!payload) return;
      programmerState.profiles = payload.profiles || programmerState.profiles;
      programmerState.maxCount = payload.maxCount || programmerState.maxCount;
      if (settingsPath === "programmer") renderProgrammer();
    });
    RC.bridge.on("programmer.onSharedCsv", function (payload) {
      if (!payload || !payload.csv) return;
      programmerState.importText = payload.csv;
      programmerState.importName = String(payload.filename || "shared.csv").replace(/\.csv$/i, "").slice(0, 40);
      programmerState._loaded = true;
      toast(t("programmer.externalImport", { name: payload.filename || "shared.csv" }));
      if (settingsPath === "programmer") renderProgrammer();
    });
    RC.bridge.on("background.onChanged", function () { loadSettings(); });
  }

  function bindForm() {
    el.formCancel.addEventListener("click", function () {
      if (programmerState.writeModalCancel) { programmerState.writeModalCancel(); return; }
      closeForm();
    });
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
      formSubmit(collectForm()).then(function (result) {
        if (result === false) return;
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
      return Promise.resolve();
    }
    var match = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ""));
    if (!match) {
      toast(t("desktop.chat.imageUnsupported"));
      return Promise.resolve();
    }
    return RC.bridge.call("media.stageImage", {
      dataBase64: match[2],
      mimeType: match[1]
    }, { timeoutMs: 30000 }).then(function (token) {
      return RC.bridge.call("sstv.modes").then(function (res) {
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
    if (global.addEventListener) {
      global.addEventListener("beforeunload", function () {
        if (programmerState.device && programmerState.device.session) {
          try { RC.programmerDevice.closeSession(programmerState.device.session); } catch (e) { /* 忽略 */ }
        }
      });
    }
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
      mapAttribution: $("mapAttribution"),
      mapOnlineControl: $("mapOnlineControl"),
      mapOnlineToggle: $("mapOnlineToggle"),
      mapOnlineToggleText: $("mapOnlineToggleText"),
      mapOnlinePanel: $("mapOnlinePanel"),
      mapLayerControl: $("mapLayerControl"),
      mapLayerToggle: $("mapLayerToggle"),
      mapLayerToggleText: $("mapLayerToggleText"),
      mapLayerPanel: $("mapLayerPanel"),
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
      programmerPanel: $("programmerPanel"),
      programmerPanelTitle: $("programmerPanelTitle"),
      programmerPanelMeta: $("programmerPanelMeta"),
      programmerPanelBody: $("programmerPanelBody"),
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
      RC.bridge.reconnect();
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
    RC.i18n.applyStatic();
    setNavCollapsed(false);
    setSkin(readPref("rc.desktop.skin") === "paper" ? "paper" : "instrument");
    setMode(readPref("rc.desktop.mode") === "dark" ? "dark" : "light");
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
      if (global.__SP_STANDALONE_ACTIVE) {
        openSettings("programmer");
        if (el.brandCall) el.brandCall.textContent = "BI1STF";
        if (el.pageBack) el.pageBack.hidden = true;
        if (el.navList && el.navList.firstElementChild) el.navList.firstElementChild.setAttribute("aria-current", "page");
      } else {
        setView(view);
      }
    });

    RC.desktopDebug = { stageAndPreviewImage: stageAndPreviewImage };

    tickClock();
    setInterval(tickClock, 20000);
    bindConnection();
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
    // 独立写频模式：共用同一套写频 UI 与样式，配置存储在浏览器本地
    if (global.__SP_STANDALONE) {
      global.__SP_STANDALONE_ACTIVE = true;
      el.app.dataset.spStandalone = "true";
      renderStandaloneNav();
      setState("connected");
      if (el.brandCall) el.brandCall.textContent = "BI1STF";
      loadProgrammerProfiles();
      setView("settings");
      openSettings("programmer");
      if (el.pageBack) el.pageBack.hidden = true;
      var wBtn = el.navList && el.navList.querySelector('[data-sp-menu="work"], button:first-child');
      if (wBtn && el.navList.firstElementChild) {
        el.navList.firstElementChild.setAttribute("aria-current", "page");
        el.navList.firstElementChild.classList.add("is-active");
      }
      if (el.pairView) el.pairView.hidden = true;
      return;
    }
    setState(RC.bridge.hasToken() ? "connecting" : "unpaired");
    refreshAuthInfo();
    refreshAuthPasskeySupport();
    refreshAuthState();
    RC.bridge.init().then(function () {
      try {
        if (/[?&]programmer=1(?:&|$)/.test(global.location.search || "") && RC.bridge.hasToken()) {
          history.replaceState(null, "", location.pathname + location.search.replace(/([?&])programmer=1&?/, "$1").replace(/[?&]$/, ""));
          setView("settings");
          openSettings("programmer");
        }
      } catch (e) { /* 忽略 */ }
      if (RC.bridge.hasToken() && state === "connecting" && !lockVisible) {
        setState("connected");
        maybeRegisterDeviceFromToken();
      }
      refreshLockInfo();
    }).catch(function () {});
    if (!RC.bridge.hasToken()) tryDeviceAutoLogin();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
