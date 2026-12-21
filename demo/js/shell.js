/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * shell.js —— 页面完整骨架抽象 + 路由 + 通用组件
 *
 * 抽象目标：让每个功能页面只声明「我是谁、我归哪个 Tab、我的内容是什么」，
 * 其余外壳（状态栏 / 导航栏 / Tab 栏 / 浮层 / Toast）全部由骨架统一渲染。
 *
 * 页面描述对象（register 入参）：
 *   id          页面标识，必须唯一，且是原生侧唯一可路由的标识
 *   tab         归属 Tab（chat/map/satellite/device/settings），空表示子页
 *   title       标题（i18n key）
 *   subtitle    副标题（字符串或函数，返回已翻译文本）
 *   host        'web' 表示由 Web 渲染；'native' 表示仅演示、实际由原生承载
 *   kind        'page' 普通页面 | 'sheet' 半屏浮层
 *   badge       'native' | 'phase2' | null，用于页面顶部的边界标签
 *   actions()   返回导航栏右侧按钮 [{icon, title, onClick(ctx)}]
 *   mount(ctx)  返回 { el, onEvent?, onResume?, onLeave? }
 *
 * ctx 提供给页面的能力：
 *   t / esc / icon / bridge / navigate / back / openSheet / closeOverlay
 *   toast / alert / confirm / openMenu / updateStation
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  // ===============================================================
  // 图标（内联 SVG，避免任何网络资源，满足离线要求）
  // ===============================================================

  var PATHS = {
    back: '<path d="M15 5 8 12l7 7"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    pencil: '<path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4z"/>',
    paperplane: '<path d="M21 3 3 10.5l6.5 2.5L12 20l9-17z"/>',
    send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    keyboard:
      '<rect x="2" y="7" width="20" height="11" rx="2.5"/><path d="M6 11h.01M10 11h.01M14 11h.01M18 11h.01M7 15h10"/>',
    location:
      '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    locationFill:
      '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Zm0-8.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    check: '<path d="M5 12.5 10 17l9-10"/>',
    smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.6 14.4a4.6 4.6 0 0 0 6.8 0"/><path d="M9.4 9.6h.01M14.6 9.6h.01"/>',
    alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v5M12 16h.01"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4.5h-4.5"/>',
    trash: '<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/>',
    copy:
      '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M6 15H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1"/>',
    antenna:
      '<path d="M12 21 6 5M12 21l6-16M8.4 13h7.2M7.2 9h9.6"/><circle cx="12" cy="3.6" r="1.6"/>',
    chat: '<path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L4 21l1.4-4.3A8.5 8.5 0 1 1 21 12z"/>',
    cw: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="7.5" cy="9.5" r="1.1" fill="currentColor" stroke="none"/><path d="M10.5 9.5h3M15 9.5h2"/><circle cx="7.5" cy="14.5" r="1.1" fill="currentColor" stroke="none"/><path d="M10.5 14.5h2M14 14.5h3"/>',
    map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>',
    key: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H21M17.5 12v3M20 12v2.5"/>',
    satellite:
      '<path d="M4 15a9 9 0 0 0 5 5M4 10a14 14 0 0 0 10 10"/><circle cx="16.5" cy="7.5" r="4"/><path d="M13.5 10.5 9 15"/>',
    plug: '<path d="M9 2v6M15 2v6M6 8h12v2.5a6 6 0 0 1-12 0zM12 16.5V22"/>',
    gear:
      '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.6v2.2M12 18.2v2.2M4.9 7.9l1.9 1.1M17.2 15l1.9 1.1M4.9 16.1l1.9-1.1M17.2 9l1.9-1.1"/>',
    shield: '<path d="M12 3l7 3v6c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z"/><path d="M9 12.5l2 2 4-4.5"/>',
    fork: '<path d="M8 3v6a4 4 0 0 0 8 0V3M12 13v8M9 21h6"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 10v3.5l2.5 1.5M9.5 2.5h5"/>',
    person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    scan: '<path d="M4 9V6a2 2 0 0 1 2-2h3M20 9V6a2 2 0 0 0-2-2h-3M4 15v3a2 2 0 0 0 2 2h3M20 15v3a2 2 0 0 1-2 2h-3"/><path d="M8 12h8"/>',
    doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    layers:
      '<path d="M12 3.5 20 8l-8 4.5L4 8z"/><path d="M4 12.5 12 17l8-4.5M4 16.5 12 21l8-4.5"/>',
    code: '<path d="M9 7 4 12l5 5M15 7l5 5-5 5"/>',
    play: '<path d="M8.5 5 19 12 8.5 19z"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    moon: '<path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5 8.5 8.5 0 1 0 20.5 14.6z"/>',
    waveform: '<path d="M4 12h2M8 7v10M12 4v16M16 8v8M20 11v2"/>',
    lyrics:
      '<path d="M4 4.5h16A1.5 1.5 0 0 1 21.5 6v10A1.5 1.5 0 0 1 20 17.5h-6.2L9 21v-3.5H4A1.5 1.5 0 0 1 2.5 16V6A1.5 1.5 0 0 1 4 4.5z"/>' +
      '<path d="M8.6 11.2c0-1.2.8-2 2-2M8.6 11.2h1.6v1.6H8.6zM14 11.2c0-1.2.8-2 2-2M14 11.2h1.6v1.6H14z"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/>'
  };

  function icon(name, size) {
    var path = PATHS[name] || PATHS.info;
    var s = size || 20;
    return (
      '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s +
      '" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>"
    );
  }

  // ===============================================================
  // 工具函数
  // ===============================================================

  function esc(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /** 由 HTML 字符串创建元素 */
  function html(markup) {
    var wrap = document.createElement("div");
    wrap.innerHTML = markup.trim();
    return wrap.firstElementChild;
  }

  /** 简洁 DOM 构建：el('div', {class:'a'}, [child, '文本']) */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k.indexOf("on") === 0) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      });
    }
    append(node, children);
    return node;
  }

  function append(node, children) {
    if (children == null) return node;
    (Array.isArray(children) ? children : [children]).forEach(function (c) {
      if (c == null || c === false) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function padClock(value) {
    return (value < 10 ? "0" : "") + value;
  }

  function sameLocalDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
  }

  /** 非当日时间带日期前缀：当年 MM-DD，跨年 YYYY-MM-DD */
  function datePrefixFor(date, now) {
    var monthDay = padClock(date.getMonth() + 1) + "-" + padClock(date.getDate());
    return date.getFullYear() === now.getFullYear()
      ? monthDay
      : date.getFullYear() + "-" + monthDay;
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    return (
      String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0")
    );
  }

  function fmtTimeWithDate(iso, withSeconds) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var time = padClock(d.getHours()) + ":" + padClock(d.getMinutes()) +
      (withSeconds ? ":" + padClock(d.getSeconds()) : "");
    var now = new Date();
    return sameLocalDay(d, now) ? time : datePrefixFor(d, now) + " " + time;
  }

  function fmtDateTime(iso) {
    return fmtTimeWithDate(iso, true);
  }

  function fmtRelative(iso) {
    var diff = Math.max(0, Date.now() - new Date(iso).getTime());
    var mins = Math.floor(diff / 60000);
    if (mins < 1) return RC.i18n.t("web.rel.just");
    if (mins < 60) return RC.i18n.t("web.rel.min", { n: mins });
    var hours = Math.floor(mins / 60);
    if (hours < 24) return RC.i18n.t("web.rel.hour", { n: hours });
    return RC.i18n.t("web.rel.day", { n: Math.floor(hours / 24) });
  }

  function fmtDuration(seconds) {
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60);
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  /** 容量格式化：B / KB / MB / GB 自适应（不用 Intl，避免 WebView 差异） */
  /** 只允许 http/https 链接；用于扫码结果页的「打开链接」判断 */
  function isHttpUrl(text) {
    var value = String(text == null ? "" : text).trim();
    if (!value || value.length > 2048) return false;
    try {
      var url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch (e) {
      return false;
    }
  }

  function fmtBytes(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n <= 0) return "0 B";
    if (n < 1024) return Math.round(n) + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
    return (n / 1073741824).toFixed(2) + " GB";
  }

  /** 长按绑定（触摸 / 鼠标 / 右键通用）：480ms 触发，滑动超过 8px 视为取消 */
  function longPress(node, handler) {
    var timer = null;
    var start = null;
    function cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    }
    node.addEventListener("pointerdown", function (e) {
      start = { x: e.clientX, y: e.clientY, event: e };
      cancel();
      timer = setTimeout(function () {
        timer = null;
        if (start) handler(start.event);
      }, 480);
    });
    node.addEventListener("pointermove", function (e) {
      if (!start) return;
      if (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8) {
        start = null;
        cancel();
      }
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (t) {
      node.addEventListener(t, function () {
        start = null;
        cancel();
      });
    });
    node.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      start = null;
      cancel();
      handler(e);
    });
    return cancel;
  }

  /** Sheet 统一头部（标题 + 关闭按钮），避免各 Sheet 重复实现 */
  function sheetHead(title, onClose) {
    var node = el("div", { class: "rc-sheet-head" });
    node.innerHTML =
      '<div class="rc-sheet-title"></div><button class="rc-iconbtn">' + icon("x", 18) + "</button>";
    node.querySelector(".rc-sheet-title").textContent = title;
    node.querySelector("button").addEventListener("click", onClose);
    return node;
  }

  // ===============================================================
  // 骨架主体
  // ===============================================================

  var TAB_ORDER = ["chat", "contacts", "map", "satellite", "settings"];
  var pages = {};
  var tabHome = {};
  var order = [];
  var stack = [];
  /** 与 stack 一一对应的页面参数：返回时按帧恢复，避免把当前页参数带给上一页 */
  var stackParams = [];
  var current = null; // { page, instance }
  var sheetCtx = null;
  var root = null;
  var dom = {};
  var overlayStack = [];
  /** 当前上下文菜单（单例）：menu 节点 + 关闭函数 */
  var activeMenu = null;
  var listeners = [];
  var platform = "ios";
  var theme = "light";
  /** 原生底部导航承载 Tab（URL 参数 nativeTabbar=1）：Web 不渲染自身 Tab 栏 */
  var nativeTabbar = /(?:^|[?&])nativeTabbar=1/.test(location.search);
  /** 原生真实状态栏可见（URL 参数 nativeStatusbar=1）：Web 不渲染模拟状态栏 */
  var nativeStatusbar = /(?:^|[?&])nativeStatusbar=1/.test(location.search);

  /** 全局站点状态（对应原生层唯一数据源，Web 仅镜像显示；未取到配置前保持中性占位） */
  var station = {
    callsign: "—",
    connected: false,
    /** 麦克风能否正常收音：决定顶栏显示「守听中」还是「未守听」 */
    listening: false,
    /** APRS 射频链路：audio（音频线）或 kiss / quanshengBle（USB / 蓝牙 TNC） */
    linkMode: "audio",
    /** 数字链路的连接状态：connected / connecting / disconnected / error */
    linkState: "disconnected",
    led: "idle" // idle | tx | rx | off
  };

  /** 数字/网络链路（KISS USB/蓝牙 TNC、泉盛 BLE、APRS 网关）不经手机麦克风守听，顶栏改显示链路连接状态 */
  function isDigitalLinkMode() {
    return station.linkMode === "kiss" || station.linkMode === "quanshengBle" ||
      station.linkMode === "gateway";
  }

  /** 当前是否为 APRS 网关仅网络方式（不连接射频设备） */
  function isGatewayMode() {
    return station.linkMode === "gateway";
  }

  /** APRS 网关是否允许发送：总开关开启且在线发送开关开启 */
  function gatewaySendAllowed() {
    if (!isGatewayMode()) return Promise.resolve(true);
    if (!RC.bridge || !RC.bridge.supports("aprs.settings.get")) return Promise.resolve(false);
    return RC.bridge.call("aprs.settings.get").then(function (res) {
      return !!(res && res.enabled && res.sendPositionOnline !== false);
    }).catch(function () { return false; });
  }

  /** 顶栏状态文案：音频模式看麦克风守听，数字链路看链路连接状态 */
  function navStatusLabel() {
    if (isDigitalLinkMode()) {
      return RC.i18n.t("settings.link.status." +
        (station.linkState || "disconnected"));
    }
    return RC.i18n.t(station.listening ? "chat.connected" : "chat.disconnected");
  }

  // ---------------------- 初始化与骨架渲染 ----------------------

  function init(appRoot) {
    root = appRoot;
    root.classList.add("rc-app");
    root.setAttribute("data-link-mode", station.linkMode || "audio");
    root.setAttribute("data-platform", platform);
    // 原生 chrome（Tab 栏 / 状态栏由原生承载）：Web 只负责内容区与安全区留白
    if (nativeTabbar || nativeStatusbar) root.setAttribute("data-native-chrome", "1");
    root.innerHTML =
      (nativeStatusbar
        ? ""
        : '<div class="rc-statusbar" id="rcStatus">' +
          '<span class="rc-status-left" id="rcClock">9:41</span>' +
          '<span class="rc-status-right" id="rcStatusRight"></span>' +
          "</div>") +
      '<div class="rc-navbar" id="rcNavbar">' +
        '<div class="rc-desktop-banner" id="rcDesktopBanner" style="display:none">' +
          '<button class="rc-desktop-banner-main" id="rcDesktopBannerMain" type="button">' +
            '<span class="rc-desktop-banner-dot"></span>' +
            '<span class="rc-desktop-banner-text" id="rcDesktopBannerText"></span>' +
            '<span class="rc-desktop-banner-chevron" id="rcDesktopBannerChevron">▸</span>' +
          "</button>" +
          '<div class="rc-desktop-banner-actions" id="rcDesktopBannerActions" style="display:none">' +
            '<button class="rc-desktop-banner-action" id="rcDesktopDisconnect" type="button"></button>' +
            '<button class="rc-desktop-banner-action" id="rcDesktopBlankBtn" type="button"></button>' +
          "</div>" +
        "</div>" +
        '<canvas class="rc-nav-wave" id="rcNavWave" aria-hidden="true"></canvas>' +
        '<div class="rc-nav-content" id="rcNavContent"></div>' +
      "</div>" +
      '<div class="rc-content" id="rcContent"></div>' +
      (nativeTabbar ? "" : '<div class="rc-tabbar" id="rcTabbar"></div>') +
      '<div class="rc-overlay" id="rcOverlay"></div>' +
      '<div class="rc-toasthost" id="rcToasts"></div>' +
      '<div class="desktop-blank-overlay" id="rcBlankOverlay" style="display:none">' +
        '<div class="desktop-blank-inner" id="rcBlankInner">' +
          '<div class="desktop-blank-time" id="rcBlankTime"></div>' +
          '<div class="desktop-blank-meta" id="rcBlankMeta"></div>' +
          '<div class="desktop-blank-unlock" id="rcBlankUnlock">' +
            '<div class="desktop-blank-unlock-fill" id="rcBlankUnlockFill"></div>' +
            '<span class="desktop-blank-unlock-text" id="rcBlankUnlockText"></span>' +
            '<div class="desktop-blank-unlock-thumb" id="rcBlankUnlockThumb">' + icon("chevron", 22) + "</div>" +
          "</div>" +
        "</div>" +
      "</div>";

    dom.status = root.querySelector("#rcStatus");
    dom.clock = root.querySelector("#rcClock");
    dom.statusRight = root.querySelector("#rcStatusRight");
    dom.navbar = root.querySelector("#rcNavbar");
    dom.navContent = root.querySelector("#rcNavContent");
    dom.navWave = root.querySelector("#rcNavWave");
    dom.content = root.querySelector("#rcContent");
    dom.tabbar = root.querySelector("#rcTabbar");
    dom.overlay = root.querySelector("#rcOverlay");
    dom.toasts = root.querySelector("#rcToasts");
    dom.desktopBanner = root.querySelector("#rcDesktopBanner");
    dom.desktopBannerMain = root.querySelector("#rcDesktopBannerMain");
    dom.desktopBannerText = root.querySelector("#rcDesktopBannerText");
    dom.desktopBannerChevron = root.querySelector("#rcDesktopBannerChevron");
    dom.desktopBannerActions = root.querySelector("#rcDesktopBannerActions");
    dom.desktopDisconnect = root.querySelector("#rcDesktopDisconnect");
    dom.desktopBlankBtn = root.querySelector("#rcDesktopBlankBtn");
    dom.blankOverlay = root.querySelector("#rcBlankOverlay");
    dom.blankInner = root.querySelector("#rcBlankInner");
    dom.blankTime = root.querySelector("#rcBlankTime");
    dom.blankMeta = root.querySelector("#rcBlankMeta");
    dom.blankUnlock = root.querySelector("#rcBlankUnlock");
    dom.blankUnlockFill = root.querySelector("#rcBlankUnlockFill");
    dom.blankUnlockText = root.querySelector("#rcBlankUnlockText");
    dom.blankUnlockThumb = root.querySelector("#rcBlankUnlockThumb");

    // 会话页顶栏频谱：原生推送 voice.onLevel，骨架只负责显示
    if (RC.navWave && dom.navWave) {
      RC.navWave.mount(dom.navWave);
      RC.bridge.on("voice.onLevel", function (payload) {
        if (payload && typeof payload.level === "number") {
          RC.navWave.setLevel(payload.level);
        }
      });
    }

    renderStatusBadges();
    tickClock();
    setInterval(tickClock, 20000);
    bindDesktopBanner();
    bindBlankSlider();
    if (RC.bridge) {
      RC.bridge.on("desktop.onStatus", function (payload) {
        if (!payload) return;
        desktopState = Object.assign({}, desktopState || {}, payload);
        applyDesktopState();
      });
      if (typeof RC.bridge.ready === "function") {
        RC.bridge.ready().then(function () {
          // 页面重载后同步一次原生 chrome 状态，避免残留隐藏态
          setBlankNativeMode(false);
          return loadDesktopState();
        }).catch(function () {});
      }
    }
    RC.i18n.onChange(function () {
      renderStatusBadges();
      renderDesktopBanner();
      renderBlankLock();
      refresh();
    });    RC.bridge.on("config.onChanged", function (payload) {
      // 链路方式等全局状态变化先同步顶栏与会话能力，再刷新当前设置页
      if (typeof api.refreshStatus === "function") api.refreshStatus();
      // 桌面端修改配置后，手机端当前设置类页面立即重拉，避免两端显示不一致
      if (!payload || payload.origin !== "desktop" || !current) return;
      var pageID = current.page.id || "";
      if (pageID.indexOf("settings") === 0 || pageID === "device" ||
          pageID === "contacts" || pageID === "map" || pageID === "satellite") {
        refresh();
      }
    });

  }

  function tickClock() {
    if (!dom.clock) return;
    var d = new Date();
    dom.clock.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function renderStatusBadges() {
    if (!dom.statusRight) return;
    dom.statusRight.innerHTML =
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">' +
        '<rect x="3" y="15" width="3" height="6" rx="1"/><rect x="8" y="11" width="3" height="10" rx="1"/>' +
        '<rect x="13" y="7" width="3" height="14" rx="1"/><rect x="18" y="3" width="3" height="18" rx="1"/></svg>' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" ' +
        'stroke-linecap="round" aria-hidden="true"><path d="M2.5 9.5a15 15 0 0 1 19 0"/>' +
        '<path d="M6 13a10 10 0 0 1 12 0"/><path d="M9.5 16.5a5 5 0 0 1 5 0"/></svg>' +
      '<svg viewBox="0 0 26 24" width="24" height="15" fill="none" stroke="currentColor" stroke-width="1.4" ' +
        'aria-hidden="true"><rect x="1" y="6.5" width="20" height="11" rx="3"/>' +
        '<rect x="2.6" y="8.2" width="15" height="7.6" rx="1.8" fill="currentColor" stroke="none"/>' +
        '<path d="M23 10.5v3"/></svg>';
  }

  // ---------------------- 桌面端连接提示 / 熄屏遮挡（全局） ----------------------

  var DESKTOP_AUTO_BLANK_KEY = "rc.desktop.autoBlankDone";
  var desktopState = null;
  var desktopExpanded = false;
  var desktopAutoLockDone = false;
  var blankClockTimer = null;
  var blankShiftTimer = null;
  var wakeLock = null;
  var batteryLevel = null;
  var batteryCharging = false;
  var batteryBound = false;
  var batteryTimer = null;
  var blankDragging = false;
  var blankDragStartX = 0;
  var blankDragOffset = 0;

  function desktopConnected() {
    return !!(desktopState && desktopState.enabled && desktopState.connected);
  }

  function isDesktopAutoLockDone() {
    if (desktopAutoLockDone) return true;
    try {
      return global.sessionStorage && global.sessionStorage.getItem(DESKTOP_AUTO_BLANK_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function setDesktopAutoLockDone(done) {
    desktopAutoLockDone = !!done;
    try {
      if (!global.sessionStorage) return;
      if (done) global.sessionStorage.setItem(DESKTOP_AUTO_BLANK_KEY, "1");
      else global.sessionStorage.removeItem(DESKTOP_AUTO_BLANK_KEY);
    } catch (e) { /* 隐私模式或存储不可用时仅保留内存态 */ }
  }

  /** 应用桌面端状态：仅桌面端首次连接时自动熄屏一次；解锁后保持当前页面用于双端操作 */
  function applyDesktopState() {
    // 仅在桌面界面关闭时重置自动熄屏标记；已连接期间的刷新/重连不得再次锁屏
    if (desktopState && desktopState.enabled === false) setDesktopAutoLockDone(false);
    var connected = desktopConnected();
    var shouldAutoLock = connected && !isDesktopAutoLockDone();
    renderDesktopBanner();
    renderBlankLock();
    // 桌面端断开或关闭页面不解除熄屏遮挡：仅由手机端滑动解锁
    if (shouldAutoLock) {
      setDesktopAutoLockDone(true);
      desktopExpanded = false;
      renderDesktopBanner();
      showBlankLock();
    }
  }

  function renderDesktopBanner() {
    if (!dom.desktopBanner) return;
    var show = desktopConnected();
    dom.desktopBanner.style.display = show ? "" : "none";
    if (!show) {
      desktopExpanded = false;
      dom.desktopBannerActions.style.display = "none";
      return;
    }
    var address = desktopState.address || "";
    dom.desktopBannerText.textContent = RC.i18n.t("desktop.banner.connected") +
      (address ? " · " + address : "");
    dom.desktopBannerChevron.textContent = desktopExpanded ? "▾" : "▸";
    dom.desktopBannerActions.style.display = desktopExpanded ? "" : "none";
    dom.desktopDisconnect.textContent = RC.i18n.t("desktop.banner.disconnect");
    dom.desktopBlankBtn.textContent = RC.i18n.t("desktop.banner.blank");
  }

  function bindDesktopBanner() {
    dom.desktopBannerMain.addEventListener("click", function () {
      if (!desktopConnected()) return;
      desktopExpanded = !desktopExpanded;
      renderDesktopBanner();
    });
    dom.desktopDisconnect.addEventListener("click", function (event) {
      event.stopPropagation();
      api.confirm({
        title: RC.i18n.t("desktop.banner.disconnect"),
        message: RC.i18n.t("desktop.banner.confirm"),
        confirmText: RC.i18n.t("desktop.banner.disconnect"),
        cancelText: RC.i18n.t("phrases.cancel"),
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        RC.bridge.call("desktop.disconnect").then(function (res) {
          desktopState = res || desktopState;
          applyDesktopState();
        }).catch(function (err) { api.toast((err && (err.message || err.code)) || ""); });
      });
    });
    dom.desktopBlankBtn.addEventListener("click", function (event) {
      event.stopPropagation();
      desktopExpanded = false;
      renderDesktopBanner();
      showBlankLock();
    });
  }

  function lockClockText() {
    var now = new Date();
    return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  }

  /** 电台链路状态：与顶栏同源，附带颜色档位（ok/warn/error/off） */
  function radioLinkStatus() {
    if (isDigitalLinkMode()) {
      var state = station.linkState || "disconnected";
      return {
        text: RC.i18n.t("settings.link.status." + state),
        tone: state === "connected" ? "ok"
          : state === "connecting" || state === "scanning" || state === "identifying" ? "warn"
            : state === "error" ? "error" : "off"
      };
    }
    return {
      text: RC.i18n.t(station.listening ? "chat.connected" : "chat.disconnected"),
      tone: station.listening ? "ok" : "off"
    };
  }

  function batteryDisplayText() {
    var percent = batteryLevel == null || !isFinite(batteryLevel)
      ? "--"
      : Math.round(batteryLevel * 100) + "%";
    return batteryCharging ? percent + " · " + RC.i18n.t("desktop.lock.charging") : percent;
  }

  function applyBattery(payload) {
    batteryCharging = !!(payload && payload.charging);
    batteryLevel = payload && typeof payload.level === "number" && payload.level >= 0
      ? Math.max(0, Math.min(1, payload.level))
      : null;
    renderBlankLock();
  }

  /** 原生电量优先（WKWebView 无 navigator.getBattery），浏览器环境回退标准接口 */
  function refreshBlankBattery() {
    if (RC.bridge && typeof RC.bridge.supports === "function" &&
        RC.bridge.supports("device.battery")) {
      return RC.bridge.call("device.battery").then(applyBattery).catch(function () {});
    }
    if (navigator.getBattery && !batteryBound) {
      batteryBound = true;
      return navigator.getBattery().then(function (battery) {
        applyBattery({ level: battery.level, charging: battery.charging });
        battery.addEventListener("levelchange", function () {
          applyBattery({ level: battery.level, charging: battery.charging });
        });
        battery.addEventListener("chargingchange", function () {
          applyBattery({ level: battery.level, charging: battery.charging });
        });
        return null;
      }).catch(function () {});
    }
    return Promise.resolve();
  }

  function renderBlankLock() {
    if (!dom.blankOverlay || dom.blankOverlay.style.display === "none") return;
    dom.blankTime.textContent = lockClockText();
    var radio = radioLinkStatus();
    var pcOk = desktopConnected();
    var batteryTone = batteryCharging ? "ok" : batteryLevel == null ? "off" : batteryLevel <= 0.2 ? "warn" : "ok";
    dom.blankMeta.innerHTML =
      "<span>" + esc(RC.i18n.t("desktop.lock.battery")) + " <b data-tone=\"" + batteryTone +
        "\">" + esc(batteryDisplayText()) + "</b></span>" +
      "<span><i class=\"desktop-blank-dot\" data-tone=\"" + radio.tone + "\"></i>" +
        esc(RC.i18n.t("desktop.lock.radio")) + " <b data-tone=\"" + radio.tone + "\">" +
        esc(radio.text) + "</b></span>" +
      "<span><i class=\"desktop-blank-dot\" data-tone=\"" + (pcOk ? "ok" : "off") + "\"></i>" +
        esc(RC.i18n.t("desktop.lock.pc")) + " <b data-tone=\"" + (pcOk ? "ok" : "off") + "\">" +
        esc(RC.i18n.t(pcOk ? "desktop.lock.connected" : "desktop.lock.disconnected")) +
        "</b></span>";
    dom.blankUnlockText.textContent = RC.i18n.t("desktop.lock.unlock");
  }

  function shiftBlankContent() {
    if (dom.blankOverlay.style.display === "none") return;
    var dx = Math.round((Math.random() * 20) - 10);
    var dy = Math.round((Math.random() * 12) - 6);
    dom.blankInner.style.transform = "translate(" + dx + "px," + dy + "px)";
  }

  function setBlankNativeMode(enabled) {
    if (!RC.bridge || typeof RC.bridge.call !== "function") return;
    RC.bridge.call("ui.setBlankScreen", { enabled: !!enabled }).catch(function () {});
  }

  function blankSliderMax() {
    if (!dom.blankUnlock) return 0;
    var thumbWidth = dom.blankUnlockThumb.offsetWidth || 56;
    return Math.max(0, dom.blankUnlock.clientWidth - thumbWidth - 10);
  }

  function updateBlankSlider(offset) {
    var max = blankSliderMax();
    offset = Math.max(0, Math.min(offset, max));
    blankDragOffset = offset;
    var ratio = max > 0 ? offset / max : 0;
    var thumbWidth = dom.blankUnlockThumb.offsetWidth || 56;
    dom.blankUnlockThumb.style.transform = "translateX(" + offset + "px)";
    // 底色包裹整个滑动按钮，并在滑到最右时铺满整条滑轨
    dom.blankUnlockFill.style.width = (thumbWidth + 10 + offset) + "px";
    dom.blankUnlockText.style.opacity = String(Math.max(0, 1 - ratio * 0.9));
    dom.blankUnlock.classList.toggle("is-dragging", blankDragging);
  }

  function resetBlankSlider() {
    if (!dom.blankUnlock) return;
    blankDragging = false;
    blankDragOffset = 0;
    dom.blankUnlock.classList.remove("is-dragging");
    dom.blankUnlockThumb.style.transform = "translateX(0px)";
    dom.blankUnlockFill.style.width = "0px";
    dom.blankUnlockText.style.opacity = "";
  }

  function bindBlankSlider() {
    dom.blankUnlock.addEventListener("pointerdown", function (event) {
      if (dom.blankOverlay.style.display === "none") return;
      blankDragging = true;
      blankDragStartX = event.clientX;
      try { dom.blankUnlock.setPointerCapture(event.pointerId); } catch (e) {}
      updateBlankSlider(0);
      event.preventDefault();
    });
    dom.blankUnlock.addEventListener("pointermove", function (event) {
      if (!blankDragging) return;
      updateBlankSlider(event.clientX - blankDragStartX);
    });
    function finish(event) {
      if (!blankDragging) return;
      if (event && typeof event.clientX === "number") {
        updateBlankSlider(event.clientX - blankDragStartX);
      }
      blankDragging = false;
      if (event && event.pointerId != null) {
        try { dom.blankUnlock.releasePointerCapture(event.pointerId); } catch (e) {}
      }
      var max = blankSliderMax();
      if (max > 0 && blankDragOffset >= max * 0.72) {
        updateBlankSlider(max);
        setTimeout(hideBlankLock, 180);
      } else {
        dom.blankUnlock.classList.remove("is-dragging");
        updateBlankSlider(0);
      }
    }
    dom.blankUnlock.addEventListener("pointerup", finish);
    dom.blankUnlock.addEventListener("pointercancel", function () {
      if (!blankDragging) return;
      blankDragging = false;
      dom.blankUnlock.classList.remove("is-dragging");
      updateBlankSlider(0);
    });
  }

  function showBlankLock() {
    if (dom.blankOverlay.style.display !== "none") return;
    dom.blankOverlay.style.display = "";
    dom.blankInner.style.transform = "";
    resetBlankSlider();
    renderBlankLock();
    if (blankClockTimer) clearInterval(blankClockTimer);
    if (blankShiftTimer) clearInterval(blankShiftTimer);
    if (batteryTimer) clearInterval(batteryTimer);
    blankClockTimer = setInterval(renderBlankLock, 1000);
    blankShiftTimer = setInterval(shiftBlankContent, 60000);
    batteryTimer = setInterval(refreshBlankBattery, 30000);
    refreshBlankBattery();
    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request("screen").then(function (sentinel) {
        wakeLock = sentinel;
      }).catch(function () {});
    }
    setBlankNativeMode(true);
  }

  function hideBlankLock() {
    dom.blankOverlay.style.display = "none";
    dom.blankInner.style.transform = "";
    resetBlankSlider();
    if (blankClockTimer) { clearInterval(blankClockTimer); blankClockTimer = null; }
    if (blankShiftTimer) { clearInterval(blankShiftTimer); blankShiftTimer = null; }
    if (batteryTimer) { clearInterval(batteryTimer); batteryTimer = null; }
    if (wakeLock) {
      try { wakeLock.release(); } catch (e) {}
      wakeLock = null;
    }
    setBlankNativeMode(false);
  }

  function loadDesktopState() {
    if (!RC.bridge || typeof RC.bridge.supports !== "function" ||
        !RC.bridge.supports("desktop.status.get")) {
      return Promise.resolve();
    }
    return RC.bridge.call("desktop.status.get").then(function (res) {
      desktopState = res || null;
      applyDesktopState();
      return res;
    }).catch(function () {});
  }

  /** 导航栏渲染（骨架统一负责） */
  function renderNav() {
    if (!current) return;
    var page = current.page;
    var parts = [];

    if (stack.length > 1 || page.showBack) {
      parts.push(
        '<button class="rc-nav-back" id="rcBack">' + icon("back", 17) +
          '<span>' + esc(RC.i18n.t("web.back")) + "</span></button>"
      );
    }

    // 全局链路状态：所有页面左上角一致展示（不再由页面单独声明 led）
    parts.push(
      '<span class="rc-nav-led" id="rcLed"><i class="rc-dot" data-state="' + station.led +
        '"></i><span>' + esc(navStatusLabel()) +
        "</span></span>"
    );

    var title = typeof page.title === "function" ? page.title() : RC.i18n.t(page.title);
    var sub = typeof page.subtitle === "function"
      ? page.subtitle()
      : page.subtitle
        ? RC.i18n.t(page.subtitle)
        : "";
    parts.push(
      '<div class="rc-nav-titlebox"><div class="rc-nav-title">' + esc(title) + "</div>" +
        (sub ? '<div class="rc-nav-sub">' + esc(sub) + "</div>" : "") +
      "</div>"
    );

    var actions = page.actions ? page.actions(ctxApi()) || [] : [];
    parts.push(
      '<div class="rc-nav-actions">' +
        actions
          .map(function (a, i) {
            return (
              '<button class="rc-iconbtn' + (a.active ? " is-active" : "") +
              '" data-action="' + i + '" title="' +
              esc(a.title || "") + '"' +
              (typeof a.active === "boolean"
                ? ' aria-pressed="' + String(a.active) + '"'
                : "") + '>' + icon(a.icon || "info") +
              (a.badge ? '<i class="rc-action-badge">' + esc(a.badge) + "</i>" : "") +
              "</button>"
            );
          })
          .join("") +
      "</div>"
    );

    var badge = page.badge
      ? '<div class="rc-nav-led"><span class="rc-badge rc-badge-' + page.badge + '">' +
        esc(RC.i18n.t("web.legend." + page.badge)) + "</span></div>"
      : "";

    dom.navContent.innerHTML = parts.join("") + badge;
    // 顶栏声音频谱只属于音频线链路；KISS / 泉盛蓝牙 / APRS 网关没有音频回路
    if (RC.navWave) {
      RC.navWave.setActive(page.id === "chat" && (station.linkMode || "audio") === "audio");
    }

    var backBtn = dom.navbar.querySelector("#rcBack");
    if (backBtn) backBtn.addEventListener("click", function () { api.back(); });

    // 状态灯可点击：会话页用于麦克风引导，其余页面进入设备设置
    var ledBtn = dom.navbar.querySelector("#rcLed");
    if (ledBtn) {
      ledBtn.addEventListener("click", function () {
        if (page.onLedClick) {
          page.onLedClick(ctxApi());
          return;
        }
        api.navigate("device");
      });
    }

    actions.forEach(function (a, i) {
      var btn = dom.navbar.querySelector('[data-action="' + i + '"]');
      if (btn) {
        btn.addEventListener("click", function () {
          a.onClick(ctxApi());
        });
      }
    });
  }

  /** Tab 栏渲染（骨架统一负责；原生承载导航时不渲染） */
  function renderTabbar() {
    if (!dom.tabbar) return;
    var activeTab = current && current.page.tab;
    var tabs = TAB_ORDER.map(function (tabId) {
      var home = tabHome[tabId];
      var page = home && pages[home];
      if (!page) return "";
      var isActive = activeTab === tabId;
      return (
        '<button class="rc-tab' + (isActive ? " is-active" : "") + '" data-tab="' + tabId + '">' +
          icon(page.icon || "info", 22) +
          "<span>" + esc(RC.i18n.t("tab." + tabId)) + "</span>" +
          (page.dot ? '<i class="rc-tab-dot"></i>' : "") +
        "</button>"
      );
    }).join("");
    dom.tabbar.innerHTML = tabs;
    Array.prototype.forEach.call(dom.tabbar.querySelectorAll(".rc-tab"), function (btn) {
      btn.addEventListener("click", function () {
        // Tab 切换是「根跳转」：清空页面栈，避免返回键回溯到其它 Tab
        api.navigateHome(tabHome[btn.getAttribute("data-tab")]);
      });
    });
  }

  // ---------------------- 页面挂载 ----------------------

  /** 统一清理页面/浮层注册的原生事件与定时器 */
  function runCleanups(cleanups) {
    (cleanups || []).forEach(function (fn) {
      try { fn(); } catch (ignored) { /* 单个清理失败不阻断其余清理 */ }
    });
  }

  function mountPage(id, params) {
    api.closeMenu();
    var page = pages[id];
    if (!page) {
      // 规格：跳转未声明页面必须拒绝并记录错误日志
      RC.bridge.call("log.write", { level: "error", message: "未声明的页面标识: " + id }).catch(function () {});
      return false;
    }
    if (current && current.instance && current.instance.onLeave) current.instance.onLeave();
    if (current) runCleanups(current.cleanups);

    var cleanups = [];
    var ctx = ctxApi(cleanups);
    ctx.params = params || {};
    ctx.sheet = false;
    var instance = page.mount(ctx) || {};

    dom.content.innerHTML = "";
    dom.content.className =
      "rc-content" +
      (page.flush ? " rc-content-flush" : "") +
      (page.fixed ? " rc-content-fixed" : "");
    if (instance.el) dom.content.appendChild(instance.el);

    current = { page: page, instance: instance, params: params || {}, cleanups: cleanups };
    renderNav();
    renderTabbar();
    dom.content.scrollTop = 0;
    notify();
    return true;
  }

  /** 重新挂载当前页面：语言切换 / 回到前台 / 原生状态变更后统一入口 */
  function refresh() {
    if (!current) return;
    var id = current.page.id;
    var instance = current.instance;
    if (instance && instance.onResume && !current.page.remountOnRefresh) {
      instance.onResume();
      renderNav();
      return;
    }
    var params = current.params || {};
    mountPage(id, params);
  }

  function notify() {
    var state = {
      pageId: current ? current.page.id : null,
      stack: stack.slice(),
      sheet: sheetCtx ? sheetCtx.page.id : null,
      platform: platform,
      theme: theme
    };
    listeners.forEach(function (fn) {
      fn(state);
    });
  }

  // ---------------------- 路由 ----------------------

  /** `location.getLast` 的公共查询参数：Android 由原生按配置开关决定是否查询 */
  function locationLookupParams() {
    var platform = RC.bridge && RC.bridge.platform ? RC.bridge.platform() : "web";
    return platform === "android" ? { publicLookup: true } : {};
  }

  var api = {
    init: init,
    updateNav: renderNav,
    icon: icon,
    esc: esc,
    html: html,
    el: el,
    append: append,
    fmtTime: fmtTime,
    fmtTimeWithDate: fmtTimeWithDate,
    fmtDateTime: fmtDateTime,
    fmtRelative: fmtRelative,
    fmtDuration: fmtDuration,
    longPress: longPress,
    sheetHead: sheetHead,
    locationLookupParams: locationLookupParams,

    register: function (page) {
      if (!pages[page.id]) order.push(page.id);
      pages[page.id] = page;
      if (page.tab && !tabHome[page.tab]) tabHome[page.tab] = page.id;
      return page;
    },

    pageList: function () {
      return order.map(function (id) {
        return pages[id];
      });
    },

    currentPageId: function () {
      return current ? current.page.id : null;
    },

    /** 原生底部导航是否承载 Tab（Android WebView 以 ?nativeTabbar=1 打开） */
    usesNativeTabbar: function () {
      return nativeTabbar;
    },

    /** 页面归属的主 Tab 标识；子页 / Sheet 返回 null */
    tabOf: function (pageId) {
      var page = pages[pageId];
      return (page && page.tab) || null;
    },

    /** 是否存在需要优先消费返回键的浮层（协议弹窗 / Sheet / 菜单 / Alert） */
    hasOverlay: function () {
      return (RC.legal && RC.legal.isModalOpen && RC.legal.isModalOpen()) ||
        overlayStack.length > 0 || !!sheetCtx;
    },

    /** 真实跳转：入栈并渲染（sheet 页面自动走浮层） */
    navigate: function (id, params) {
      var page = pages[id];
      if (page && page.kind === "sheet") return api.openSheet(id, params);
      if (!page) {
        RC.bridge.call("log.write", { level: "error", message: "未声明的页面标识: " + id }).catch(function () {});
        return false;
      }
      stack.push(id);
      stackParams.push(params || {});
      mountPage(id, params);
      return true;
    },

    /**
     * 以 [rootId] 为栈底压入 [pageId]：返回时回到 rootId（而不是调用方页面）。
     * 用于「从通讯录点联系人进入私聊，返回落回 ALL 会话」。
     */
    navigateWithin: function (rootId, pageId, params) {
      if (!pages[rootId] || !pages[pageId]) return false;
      api.closeOverlay(true);
      var rootParams = stackParams.length && stack[stack.length - 1] === rootId
        ? stackParams[stackParams.length - 1]
        : {};
      stack = [rootId];
      stackParams = [rootParams];
      stack.push(pageId);
      stackParams.push(params || {});
      mountPage(pageId, params);
      return true;
    },

    /** 以 Tab 为单位的根跳转（清空栈；Tab 由原生承载时先关闭 Web 浮层，避免切 Tab 后浮层残留） */
    navigateHome: function (id, params) {
      api.closeOverlay(true);
      stack = [id];
      stackParams = [params || {}];
      mountPage(id, params);
    },

    back: function () {
      // 协议弹窗优先消费返回：门禁吞掉，查看弹窗先关闭
      if (RC.legal && RC.legal.handleBack && RC.legal.handleBack()) return;
      // Sheet 单独存放在 sheetCtx 里，也必须优先于页面栈消费返回
      if (overlayStack.length || sheetCtx) {
        api.closeOverlay();
        return;
      }
      if (stack.length <= 1) return;
      stack.pop();
      stackParams.pop();
      var top = stack[stack.length - 1];
      mountPage(top, stackParams[stackParams.length - 1]);
    },

    /** Sheet 浮层：骨架负责背板 + 容器，页面只提供内容 */
    openSheet: function (id, params) {
      var page = pages[id];
      if (!page) return false;
      api.closeOverlay(true);
      var backdrop = el("div", { class: "rc-backdrop" });
      var sheet = el("div", { class: "rc-sheet" });
      sheet.innerHTML =
        '<div class="rc-sheet-grabber"></div><div class="rc-sheet-body" id="rcSheetBody"></div>';
      dom.overlay.appendChild(backdrop);
      dom.overlay.appendChild(sheet);

      var cleanups = [];
      var ctx = ctxApi(cleanups);
      ctx.params = params || {};
      ctx.sheet = true;
      var instance = page.mount(ctx) || {};
      if (instance.el) sheet.querySelector("#rcSheetBody").appendChild(instance.el);

      sheetCtx = { page: page, instance: instance, nodes: [backdrop, sheet], cleanups: cleanups };
      var __open = function () {
        backdrop.classList.add("is-open");
        sheet.classList.add("is-open");
      };
      // 老 WebView（如 OS105 / Android 7.1）上 rAF 可能不触发，浮层会停在 opacity:0 而看不见；
      // 这里的 setTimeout 兜底保证 50ms 内一定可见（open 幂等，动画仍由 rAF 驱动）。
      requestAnimationFrame(__open);
      setTimeout(__open, 50);
      backdrop.addEventListener("click", function () {
        api.closeOverlay();
      });
      notify();
      return true;
    },

    closeOverlay: function (immediate) {
      api.closeMenu();
      while (overlayStack.length) {
        var node = overlayStack.pop();
        if (node.parentNode) node.parentNode.removeChild(node);
      }
      if (!sheetCtx) return;
      var ctx = sheetCtx;
      sheetCtx = null;
      if (ctx.instance && ctx.instance.onLeave) ctx.instance.onLeave();
      runCleanups(ctx.cleanups);
      var nodes = ctx.nodes;
      if (immediate) {
        nodes.forEach(function (n) {
          if (n.parentNode) n.parentNode.removeChild(n);
        });
      } else {
        nodes[0].classList.remove("is-open");
        nodes[1].classList.remove("is-open");
        setTimeout(function () {
          nodes.forEach(function (n) {
            if (n.parentNode) n.parentNode.removeChild(n);
          });
        }, 220);
      }
      notify();
    },

    refresh: refresh,
    loadDesktopState: loadDesktopState,

    /** 回到前台：按规格必须重新向原生拉取状态，而不是复用缓存 */
    onForeground: function () {
      loadDesktopState();
      refresh();
      panelNotifyRefresh();
    },

    // ---------------------- 反馈组件 ----------------------

    toast: function (message) {
      var node = el("div", { class: "rc-toast", text: message });
      dom.toasts.appendChild(node);
      setTimeout(function () {
        node.style.opacity = "0";
        setTimeout(function () {
          if (node.parentNode) node.parentNode.removeChild(node);
        }, 220);
      }, 1800);
    },

    alert: function (opts) {
      api.closeMenu();
      var actions = opts.actions || [{ text: opts.confirmText || "OK", primary: true }];
      var backdrop = el("div", { class: "rc-backdrop" });
      var card = el("div", { class: "rc-alert" });
      card.innerHTML =
        '<div class="rc-alert-title">' + esc(opts.title || "") + "</div>" +
        '<div class="rc-alert-msg">' + esc(opts.message || "") + "</div>" +
        '<div class="rc-alert-actions"></div>';
      var actionBar = card.querySelector(".rc-alert-actions");
      actions.forEach(function (a) {
        var btn = el("button", {
          class: "rc-btn" + (a.primary ? " rc-btn-primary" : "") + (a.danger ? " rc-btn-danger" : ""),
          text: a.text
        });
        btn.addEventListener("click", function () {
          close();
          if (a.onClick) a.onClick();
        });
        actionBar.appendChild(btn);
      });
      dom.overlay.appendChild(backdrop);
      dom.overlay.appendChild(card);
      overlayStack.push(backdrop, card);
      var __open = function () {
        backdrop.classList.add("is-open");
        card.classList.add("is-open");
      };
      // 老 WebView（如 OS105 / Android 7.1）上 rAF 可能不触发，浮层会停在 opacity:0 而看不见；
      // 这里的 setTimeout 兜底保证 50ms 内一定可见（open 幂等，动画仍由 rAF 驱动）。
      requestAnimationFrame(__open);
      setTimeout(__open, 50);
      function close() {
        overlayStack = overlayStack.filter(function (n) {
          return n !== backdrop && n !== card;
        });
        backdrop.classList.remove("is-open");
        card.classList.remove("is-open");
        setTimeout(function () {
          if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
          if (card.parentNode) card.parentNode.removeChild(card);
        }, 220);
      }
    },

    /** 二次确认（返回 Promise<boolean>），对应原生 Alert 的确认语义 */
    confirm: function (opts) {
      return new Promise(function (resolve) {
        api.alert({
          title: opts.title,
          message: opts.message,
          actions: [
            { text: opts.cancelText || RC.i18n.t("phrases.cancel"), onClick: function () { resolve(false); } },
            {
              text: opts.confirmText || "OK",
              primary: !opts.danger,
              danger: !!opts.danger,
              onClick: function () { resolve(true); }
            }
          ]
        });
      });
    },

    /** 长按 / 右键上下文菜单：同一时刻只保留一个，重复长按会替换旧菜单 */
    openMenu: function (items, point) {
      api.closeMenu(true); // 替换旧菜单时立即移除，避免同时存在两个菜单

      var menu = el("div", { class: "rc-menu" });
      items.forEach(function (item) {
        var btn = el("button", { class: item.danger ? "is-danger" : "" });
        btn.innerHTML = icon(item.icon || "info", 16) + "<span>" + esc(item.text) + "</span>";
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          closeMenu();
          if (item.onClick) item.onClick();
        });
        menu.appendChild(btn);
      });
      dom.overlay.appendChild(menu);
      overlayStack.push(menu);

      var rect = dom.overlay.getBoundingClientRect();
      var x = Math.min(Math.max(8, point.x - rect.left - 10), rect.width - 168);
      var y = Math.min(Math.max(8, point.y - rect.top - 10), rect.height - items.length * 46 - 12);
      menu.style.left = x + "px";
      menu.style.top = y + "px";
      requestAnimationFrame(function () {
        menu.classList.add("is-open");
      });

      // 关闭菜单：只有「菜单外的新一次按下」才关闭。
      // 用 pointerdown 而不是 click，避免手指松开时产生的 click 把刚弹出的菜单立刻关掉
      // （Android WebView 长按后松手会补发 click，表现为菜单闪一下就消失）。
      function onOutside(event) {
        if (menu.contains(event.target)) return;
        closeMenu();
      }
      function closeMenu(immediate) {
        document.removeEventListener("pointerdown", onOutside, true);
        overlayStack = overlayStack.filter(function (n) { return n !== menu; });
        if (activeMenu && activeMenu.menu === menu) activeMenu = null;
        menu.classList.remove("is-open");
        if (immediate) {
          if (menu.parentNode) menu.parentNode.removeChild(menu);
          return;
        }
        setTimeout(function () {
          if (menu.parentNode) menu.parentNode.removeChild(menu);
        }, 160);
      }
      document.addEventListener("pointerdown", onOutside, true);
      activeMenu = { menu: menu, close: closeMenu };
    },

    /** 主动关闭当前上下文菜单（切换页面 / 打开浮层前调用）；immediate=true 时不做退场动画 */
    closeMenu: function (immediate) {
      if (activeMenu) activeMenu.close(immediate);
    },

    // ---------------------- 平台 / 主题 / 状态 ----------------------

    setPlatform: function (next) {
      platform = next;
      root.setAttribute("data-platform", next);
      notify();
    },

    getPlatform: function () {
      return platform;
    },

    setTheme: function (next) {
      theme = next;
      document.documentElement.setAttribute("data-theme", next);
      notify();
    },

    getTheme: function () {
      return theme;
    },

    station: function () {
      return station;
    },

    /** 更新镜像的原生状态（连接状态灯 / 守听状态 / 链路状态 / 呼号） */
    updateStation: function (patch) {
      Object.keys(patch).forEach(function (k) {
        station[k] = patch[k];
      });
      // 音频模式未守听时没有常亮绿灯：把 idle 归一到 off；数字链路仍按链路状态显示
      if (station.led === "idle" && !isDigitalLinkMode() && !station.listening) {
        station.led = "off";
      }
      if (station.led === "idle" && isDigitalLinkMode() && station.linkState !== "connected") {
        station.led = "off";
      }
      if (root) root.setAttribute("data-link-mode", station.linkMode || "audio");
      renderNav();
      renderBlankLock();
    },

    /** 当前是否为数字/网络链路模式（KISS USB/蓝牙 TNC、泉盛 BLE、APRS 网关），供页面区分顶栏含义 */
    isLinkMode: function () {
      return isDigitalLinkMode();
    },

    /** 当前是否为 APRS 网关仅网络方式 */
    isGatewayMode: function () {
      return isGatewayMode();
    },

    /** 发送前检查 APRS 网关是否允许发送；不允许时提示需要设置网关 */
    ensureGatewaySend: function (ctx) {
      return gatewaySendAllowed().then(function (ok) {
        if (!ok) {
          var message = RC.i18n.t("gateway.need_setup");
          if (ctx && typeof ctx.toast === "function") ctx.toast(message);
          else api.toast(message);
        }
        return ok;
      });
    },

    onChange: function (fn) {
      listeners.push(fn);
    },

    // 供页面拿到与 mount 时一致的 ctx（用于异步回调里再次使用）
    ctx: function () {
      return ctxApi();
    }
  };

  function panelNotifyRefresh() {
    if (RC.demo && RC.demo.onForeground) RC.demo.onForeground();
  }

  /** 传给页面的上下文对象 */
  function ctxApi(cleanups) {
    return {
      t: RC.i18n.t,
      esc: esc,
      icon: icon,
      el: el,
      html: html,
      fmtTime: fmtTime,
      fmtDateTime: fmtDateTime,
      fmtRelative: fmtRelative,
      fmtDuration: fmtDuration,
      fmtBytes: fmtBytes,
      longPress: longPress,
      sheetHead: sheetHead,
      bridge: RC.bridge,
      params: {},
      sheet: false,
      navigate: function (id, params) { return api.navigate(id, params); },
      navigateWithin: function (rootId, pageId, params) { return api.navigateWithin(rootId, pageId, params); },
      navigateHome: function (id, params) { return api.navigateHome(id, params); },
      back: function () { return api.back(); },
      openSheet: function (id, params) { return api.openSheet(id, params); },
      closeOverlay: function () { return api.closeOverlay(); },
      refresh: function () { return api.refresh(); },
      toast: function (m) { return api.toast(m); },
      alert: function (o) { return api.alert(o); },
      confirm: function (o) { return api.confirm(o); },
      openMenu: function (items, point) { return api.openMenu(items, point); },
      updateStation: function (patch) { return api.updateStation(patch); },
      station: function () { return api.station(); },
      /** 页面/浮层订阅原生事件；离开时由骨架统一退订 */
      onNative: function (event, handler) {
        var off = RC.bridge.on(event, handler);
        if (cleanups) cleanups.push(off);
        return off;
      },
      /** 注册通用清理函数（定时器、observer 等），离开时由骨架统一执行 */
      onCleanup: function (fn) {
        if (cleanups && typeof fn === "function") cleanups.push(fn);
      }
    };
  }

  RC.shell = api;
  RC.util = {
    esc: esc,
    html: html,
    el: el,
    append: append,
    icon: icon,
    fmtTime: fmtTime,
    fmtTimeWithDate: fmtTimeWithDate,
    fmtDateTime: fmtDateTime,
    fmtRelative: fmtRelative,
    fmtDuration: fmtDuration,
    fmtBytes: fmtBytes,
    isHttpUrl: isHttpUrl,
    longPress: longPress,
    sheetHead: sheetHead
  };
})(window);
