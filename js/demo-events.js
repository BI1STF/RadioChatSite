/* ============================================================
 * RadioChat 官网 · 演示事件生成器
 *
 * 职责：
 *   1. 生成移动端 / 桌面端两套演示事件序列，按固定节奏循环发送给
 *      嵌入的演示页副本（iframe postMessage），驱动页面切换、收消息、
 *      发消息、定位、卫星页、界面皮肤等真实交互；
 *   2. 同步演示页的深浅主题与界面语言；
 *   3. 向官网 UI 回报演示状态与事件日志。
 * ============================================================ */

(function (global) {
  var STEP_MS = 3000;
  var BOOT_FALLBACK_MS = 4200;

  var MOBILE_SEQUENCE = [
    { action: "tab", payload: { page: "chat" }, key: "events.mobile.open_chat" },
    {
      action: "inbound",
      payload: { text: "QRZ? 这里是 BI1STF，信号 59，73！", textEn: "QRZ? This is BI1STF, signal 59, 73!", callsign: "BI1STF" },
      key: "events.mobile.inbound"
    },
    { action: "send", payload: { text: "73 DE BI1STF · RadioChat" }, key: "events.mobile.send" },
    { action: "tab", payload: { page: "map" }, key: "events.mobile.map" },
    { action: "location", payload: { lat: 39.9236, lng: 116.5142, heading: 68 }, key: "events.mobile.location" },
    { action: "tab", payload: { page: "satellite" }, key: "events.mobile.satellite" },
    {
      action: "inbound",
      payload: { text: "QSL 73，位置已收到，期待下次通联", textEn: "QSL 73, position received — hope to catch you again", callsign: "BI1STF-9" },
      key: "events.mobile.inbound"
    },
    { action: "tab", payload: { page: "contacts" }, key: "events.mobile.contacts" },
    { action: "tab", payload: { page: "settings" }, key: "events.mobile.settings" },
    { action: "disconnect", payload: {}, key: "events.mobile.disconnect" },
    { action: "reconnect", payload: {}, key: "events.mobile.reconnect" }
  ];

  var DESKTOP_SEQUENCE = [
    { action: "view", payload: { view: "chat" }, key: "events.desktop.open_chat" },
    {
      action: "inbound",
      payload: { text: "桌面端收到：QTH 朝阳大悦城，信号 59", textEn: "Received on desktop: QTH Chaoyang Joy City, signal 59", callsign: "BI1STF" },
      key: "events.desktop.inbound"
    },
    { action: "send", payload: { text: "QSL 73 · BI1STF@outlook.com" }, key: "events.desktop.send" },
    { action: "view", payload: { view: "contacts" }, key: "events.desktop.contacts" },
    { action: "view", payload: { view: "map" }, key: "events.desktop.map" },
    { action: "location", payload: { lat: 39.9248, lng: 116.5136, heading: 120 }, key: "events.desktop.location" },
    { action: "view", payload: { view: "satellite" }, key: "events.desktop.satellite" },
    { action: "skin", payload: { skin: "paper" }, key: "events.desktop.skin_paper" },
    { action: "view", payload: { view: "settings" }, key: "events.desktop.settings" },
    { action: "skin", payload: { skin: "instrument" }, key: "events.desktop.skin_instrument" },
  ];

  var frames = { mobile: null, desktop: null };
  var ready = { mobile: false, desktop: false };
  var themes = { mobile: "dark", desktop: "dark" };
  var language = "zh-Hans";
  var paused = false;
  var started = false;
  var bootTimer = null;
  var loopTimer = null;
  var fallbackTimer = null;
  var indices = { mobile: 0, desktop: 0 };
  var actionCounter = 0;
  var onLog = null;
  var onState = null;

  function post(target, message) {
    var frame = frames[target];
    if (!frame || !frame.contentWindow) return false;
    message.namespace = "rc-site";
    try {
      frame.contentWindow.postMessage(message, "*");
      return true;
    } catch (err) {
      return false;
    }
  }

  function emitState() {
    if (typeof onState !== "function") return;
    onState({
      ready: { mobile: ready.mobile, desktop: ready.desktop },
      allReady: ready.mobile && ready.desktop,
      paused: paused,
      started: started
    });
  }

  function log(entry) {
    if (typeof onLog === "function") onLog(entry);
  }

  function sendInit(target) {
    post(target, {
      type: "init",
      theme: themes[target],
      lang: language
    });
  }

  function markReady(target) {
    if (ready[target]) return;
    ready[target] = true;
    sendInit(target);
    emitState();
    if (ready.mobile && ready.desktop) startLoop();
  }

  function localizedPayload(step) {
    var payload = {};
    var source = (step && step.payload) || {};
    Object.keys(source).forEach(function (key) {
      if (key !== "textEn") payload[key] = source[key];
    });
    if (language === "en" && source.textEn) payload.text = source.textEn;
    return payload;
  }

  function sendAction(target, step) {
    actionCounter += 1;
    var id = "evt-" + actionCounter;
    post(target, {
      type: "action",
      id: id,
      action: step.action,
      payload: localizedPayload(step)
    });
    log({
      source: target,
      key: step.key,
      time: Date.now(),
      id: id
    });
  }

  function tick() {
    if (paused) return;
    if (document.hidden) {
      schedule();
      return;
    }
    var mStep = MOBILE_SEQUENCE[indices.mobile % MOBILE_SEQUENCE.length];
    var dStep = DESKTOP_SEQUENCE[indices.desktop % DESKTOP_SEQUENCE.length];
    indices.mobile = (indices.mobile + 1) % MOBILE_SEQUENCE.length;
    indices.desktop = (indices.desktop + 1) % DESKTOP_SEQUENCE.length;
    if (ready.mobile) sendAction("mobile", mStep);
    if (ready.desktop) sendAction("desktop", dStep);
    schedule();
  }

  function schedule() {
    clearTimeout(loopTimer);
    if (paused || !started) return;
    loopTimer = setTimeout(tick, STEP_MS);
  }

  function startLoop() {
    if (started) return;
    started = true;
    clearTimeout(bootTimer);
    clearTimeout(fallbackTimer);
    log({ source: "system", key: "demo.boot", time: Date.now() });
    emitState();
    // 稍等首帧绘制完成再发第一条事件，避免演示页尚未完成首次渲染
    loopTimer = setTimeout(tick, 900);
  }

  function handleMessage(event) {
    var data = event && event.data;
    if (!data || typeof data !== "object" || data.namespace !== "rc-demo") return;
    var target = data.target === "desktop" ? "desktop" : "mobile";
    if (data.type === "ready") {
      markReady(target);
    } else if (data.type === "action-done" && data.ok === false) {
      log({
        source: "system",
        key: "demo.status.connecting",
        time: Date.now(),
        detail: target + ":" + (data.action || "")
      });
    }
  }

  function init(options) {
    frames.mobile = options.mobileFrame;
    frames.desktop = options.desktopFrame;
    onLog = options.onLog || null;
    onState = options.onState || null;
    themes.mobile = options.theme === "light" ? "light" : "dark";
    themes.desktop = themes.mobile;
    language = options.lang === "en" ? "en" : "zh-Hans";
    global.addEventListener("message", handleMessage);
    // 两个 iframe 的 load 后主动发一次 init，减少等待；已就绪的页面会忽略重复初始化
    Object.keys(frames).forEach(function (target) {
      var frame = frames[target];
      if (!frame) return;
      frame.addEventListener("load", function () {
        setTimeout(function () { sendInit(target); }, 120);
      });
    });
    emitState();
    // 兜底：即使某个演示页没有回报 ready，也在超时后开始事件循环
    fallbackTimer = setTimeout(function () {
      if (!started) {
        ready.mobile = true;
        ready.desktop = true;
        emitState();
        startLoop();
      }
    }, BOOT_FALLBACK_MS);
    // 首轮初始化：iframe 若已加载完成（缓存命中）不会再次触发 load
    setTimeout(function () {
      sendInit("mobile");
      sendInit("desktop");
    }, 300);
  }

  function setThemeFor(target, theme) {
    if (theme !== "light" && theme !== "dark") return;
    if (!themes.hasOwnProperty(target)) return;
    themes[target] = theme;
    post(target, { type: "theme", theme: theme });
  }

  function setTheme(theme) {
    setThemeFor("mobile", theme);
    setThemeFor("desktop", theme);
  }

  function getTheme(target) {
    return themes[target] || "dark";
  }

  function setLanguage(lang) {
    language = lang === "en" ? "en" : "zh-Hans";
    post("mobile", { type: "language", lang: language });
    post("desktop", { type: "language", lang: language });
  }

  function setPaused(next) {
    paused = !!next;
    if (paused) clearTimeout(loopTimer);
    else schedule();
    emitState();
  }

  function togglePause() {
    setPaused(!paused);
    return paused;
  }

  global.RC_DEMO_EVENTS = {
    init: init,
    setTheme: setTheme,
    setThemeFor: setThemeFor,
    getTheme: getTheme,
    setLanguage: setLanguage,
    setPaused: setPaused,
    togglePause: togglePause,
    isPaused: function () { return paused; },
    sequences: { mobile: MOBILE_SEQUENCE, desktop: DESKTOP_SEQUENCE }
  };
})(window);
