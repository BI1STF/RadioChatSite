/* ============================================================
 * RadioChat · 官网嵌入演示代理（仅 website/demo 副本加载）
 *
 * 作用：
 *   1. 官网以 iframe 嵌入时隐藏演示台外壳，只保留设备/桌面画面；
 *   2. 监听官网 postMessage：同步深浅主题、界面语言，并执行演示动作；
 *   3. 向官网回报 ready / action-done，便于官网编排演示事件循环；
 *   4. 桌面端副本自动完成一次模拟配对，直接呈现已连接界面。
 *
 * 消息协议（都以 rc-site: / rc-demo: 前缀命名，来源不限以便 file:// 打开）：
 *   官网 → 演示页：rc-site:init / rc-site:theme / rc-site:language / rc-site:action
 *   演示页 → 官网：rc-demo:ready / rc-demo:action-done
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  if (!RC) return;

  var params = new URLSearchParams(global.location.search || "");
  var embed = params.get("embed") === "1" || global.parent !== global;
  var isDesktop = !!document.getElementById("deskApp");
  var targetName = isDesktop ? "desktop" : "mobile";
  var pendingTheme = params.get("theme") === "dark" ? "dark"
    : params.get("theme") === "light" ? "light" : "";
  var pendingLang = params.get("lang") || "";
  var booted = false;

  function post(message) {
    if (global.parent === global) return;
    message.namespace = "rc-demo";
    message.target = targetName;
    try {
      global.parent.postMessage(message, "*");
    } catch (err) { /* 父页面已关闭时忽略 */ }
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function waitFor(check, timeoutMs, intervalMs) {
    var deadline = Date.now() + (timeoutMs || 6000);
    var step = intervalMs || 80;
    return new Promise(function (resolve) {
      (function poll() {
        var value;
        try { value = check(); } catch (err) { value = false; }
        if (value) { resolve(value); return; }
        if (Date.now() >= deadline) { resolve(null); return; }
        setTimeout(poll, step);
      })();
    });
  }

  // ---------------------------------------------------------------
  // 嵌入样式：只隐藏演示台控制面板/控制条，不改页面业务结构
  // ---------------------------------------------------------------
  function installEmbedStyle() {
    document.documentElement.classList.add("rc-embed");
    var css = isDesktop
      ? [
          "html.rc-embed, html.rc-embed body.desk-body { background: transparent !important; }",
          "html.rc-embed .desk-demo-bar { display: none !important; }",
          "html.rc-embed .desk-demo { height: 100vh !important; min-height: 0 !important; background: transparent !important; }",
          "html.rc-embed .desk-stage { height: 100vh !important; min-height: 0 !important; padding: 10px !important; overflow: hidden !important; }",
          "html.rc-embed .desk-phone { display: none !important; }"
        ].join("\n")
      : [
          "html.rc-embed, html.rc-embed body { background: transparent !important; overflow: hidden !important; }",
          "html.rc-embed .demo-panel { display: none !important; }",
          "html.rc-embed .demo-root { display: block !important; height: 100vh !important; min-height: 0 !important; }",
          "html.rc-embed .demo-stage { height: 100vh !important; padding: 10px !important; overflow: hidden !important; background: transparent !important; }",
          "html.rc-embed .device-frame { margin: 0 auto; }",
          "html.rc-embed .rc-app, html.rc-embed .desk-app { -webkit-user-select: none; user-select: none; }"
        ].join("\n");
    var style = document.createElement("style");
    style.id = "rc-embed-style";
    style.textContent = css;
    document.head.appendChild(style);
    if (!isDesktop) document.body.classList.add("rc-embed-body");
  }

  // ---------------------------------------------------------------
  // 主题与语言
  // ---------------------------------------------------------------
  function applyTheme(theme) {
    if (theme !== "light" && theme !== "dark") return false;
    pendingTheme = theme;
    if (isDesktop) {
      var demo = document.getElementById("deskDemo");
      if (!demo) return false;
      if (demo.dataset.mode !== theme) {
        var toggle = document.getElementById("modeToggle");
        if (toggle) toggle.click();
      }
      return true;
    }
    if (RC.shell && typeof RC.shell.setTheme === "function") {
      RC.shell.setTheme(theme);
      return true;
    }
    document.documentElement.setAttribute("data-theme", theme);
    return false;
  }

  function applyLanguage(lang) {
    if (!RC.i18n) return false;
    var normalized = lang === "en" ? "en" : "zh-Hans";
    pendingLang = normalized;
    if (RC.i18n.getLanguage() !== normalized) {
      RC.i18n.setLanguage(normalized, { notifyBridge: false });
    }
    // 演示页的原生语言配置也要同步，避免启动握手后又被旧配置改回中文
    if (RC.mockNative && typeof RC.mockNative.setLanguage === "function") {
      RC.mockNative.setLanguage(normalized);
    }
    return true;
  }

  // ---------------------------------------------------------------
  // 当前页面 / 浮动层辅助
  // ---------------------------------------------------------------
  function dismissMobileAlert() {
    var button = document.querySelector(".rc-alert .rc-btn");
    if (button) button.click();
  }

  function desktopSetView(view) {
    var nav = document.querySelector('#navList button[data-view="' + view + '"]');
    if (!nav) return false;
    nav.click();
    return true;
  }

  function desktopSetPhone(mode) {
    var order = ["off", "banner", "lock", "busyDesktop", "busyPhone"];
    var index = order.indexOf(mode);
    if (index < 0) return false;
    var buttons = document.querySelectorAll("#phoneSeg button");
    if (!buttons[index]) return false;
    buttons[index].click();
    return true;
  }

  function desktopCurrentView() {
    var active = document.querySelector('#navList button[aria-current="page"]');
    return active ? active.getAttribute("data-view") : "";
  }

  function dispatchInput(input, text) {
    if (!input) return false;
    // 不调用 focus()：演示页由官网循环驱动，聚焦输入框可能让父页面滚到 iframe 处
    input.value = text;
    try {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } catch (err) {
      var event = document.createEvent("Event");
      event.initEvent("input", true, true);
      input.dispatchEvent(event);
    }
    return true;
  }

  // ---------------------------------------------------------------
  // 移动端动作
  // ---------------------------------------------------------------
  var mobileHandlers = {
    tab: function (payload) {
      var page = payload && payload.page;
      if (!page || !RC.shell) return false;
      RC.shell.navigateHome(page);
      return true;
    },

    inbound: function (payload) {
      if (!RC.shell) return false;
      RC.shell.navigateHome("chat");
      return sleep(220).then(function () {
        if (typeof RC.mockNative.simulateSiteMessage === "function") {
          RC.mockNative.simulateSiteMessage(payload || {});
        } else {
          var message = RC.mockNative.simulateInboundMessage();
          RC.mockNative.push("chat.onMessage", { message: message });
        }
        return true;
      });
    },

    direct: function (payload) {
      if (!RC.shell) return false;
      RC.shell.navigateHome("chat");
      return sleep(220).then(function () {
        if (typeof RC.mockNative.simulateSiteMessage === "function") {
          RC.mockNative.simulateSiteMessage(Object.assign({
            addressee: "ALL",
            callsign: "BI1STF-9"
          }, payload || {}));
        } else {
          var message = RC.mockNative.simulateDirectMessage();
          RC.mockNative.push("chat.onMessage", { message: message });
        }
        return true;
      });
    },

    send: function (payload) {
      if (!RC.shell) return false;
      RC.shell.navigateHome("chat");
      return sleep(260).then(function () {
        var text = (payload && payload.text) || "73 DE BI1STF · RadioChat";
        var input = document.querySelector(".chat-toolbar .rc-input");
        if (!dispatchInput(input, text)) return false;
        var button = document.querySelector(".chat-toolbar .chat-send");
        if (!button) return false;
        if (button.hasAttribute("disabled")) button.removeAttribute("disabled");
        button.click();
        return true;
      });
    },

    location: function (payload) {
      if (!RC.shell) return false;
      RC.shell.navigateHome("map");
      return sleep(420).then(function () {
        var lat = payload && typeof payload.lat === "number" ? payload.lat : 22.5431;
        var lng = payload && typeof payload.lng === "number" ? payload.lng : 114.0579;
        RC.mockNative.push("location.onUpdate", {
          granted: true,
          status: "authorized",
          source: "gps",
          latitude: lat,
          longitude: lng,
          heading: payload && typeof payload.heading === "number" ? payload.heading : 45,
          accuracy: 6,
          callsign: "BI1STF-7",
          smartBeaconing: false
        });
        return true;
      });
    },

    cw: function (payload) {
      if (!RC.shell) return false;
      RC.shell.navigateHome("chat");
      RC.shell.navigate("cw-channel");
      return sleep(340).then(function () {
        RC.mockNative.simulateCwReceive(
          (payload && payload.text) || "CQ CQ DE BI1STF K",
          [4]
        );
        return true;
      });
    },

    disconnect: function () {
      RC.mockNative.push("device.onRouteChanged", RC.mockNative.simulateDisconnect());
      return true;
    },

    reconnect: function () {
      dismissMobileAlert();
      RC.mockNative.push("device.onRouteChanged", RC.mockNative.simulateReconnect());
      return true;
    }
  };

  // ---------------------------------------------------------------
  // 桌面端动作
  // ---------------------------------------------------------------
  var desktopHandlers = {
    view: function (payload) {
      return desktopSetView(payload && payload.view);
    },

    inbound: function (payload) {
      var ensureChat = desktopCurrentView() === "chat"
        ? Promise.resolve(true)
        : sleep(180).then(function () { return desktopSetView("chat"); }).then(function () { return sleep(220); });
      return ensureChat.then(function () {
        if (typeof RC.mockNative.simulateSiteMessage === "function") {
          RC.mockNative.simulateSiteMessage(payload || {});
        } else {
          var message = RC.mockNative.simulateInboundMessage();
          RC.mockNative.push("chat.onMessage", { message: message });
        }
        return true;
      });
    },

    send: function (payload) {
      var ensureChat = desktopCurrentView() === "chat"
        ? Promise.resolve(true)
        : sleep(180).then(function () { return desktopSetView("chat"); }).then(function () { return sleep(220); });
      return ensureChat.then(function () {
        var text = (payload && payload.text) || "73 DE BI1STF · RadioChat";
        var input = document.getElementById("composerInput");
        if (!dispatchInput(input, text)) return false;
        var form = document.getElementById("composer");
        var button = document.getElementById("sendBtn");
        if (button && !button.disabled) button.click();
        else if (form) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        return true;
      });
    },

    location: function (payload) {
      if (desktopCurrentView() !== "map") desktopSetView("map");
      return sleep(380).then(function () {
        RC.mockNative.push("location.onUpdate", {
          granted: true,
          status: "authorized",
          source: "gps",
          latitude: payload && typeof payload.lat === "number" ? payload.lat : 22.5431,
          longitude: payload && typeof payload.lng === "number" ? payload.lng : 114.0579,
          heading: 45,
          accuracy: 6,
          callsign: "BI1STF-7"
        });
        return true;
      });
    },

    phone: function (payload) {
      return desktopSetPhone(payload && payload.mode);
    },

    skin: function (payload) {
      var skin = payload && payload.skin;
      var demo = document.getElementById("deskDemo");
      if (!demo || (skin !== "instrument" && skin !== "paper")) return false;
      if (demo.dataset.skin !== skin) {
        var toggle = document.getElementById("skinToggle");
        if (toggle) toggle.click();
      }
      return true;
    }
  };

  function runAction(name, payload) {
    var handlers = isDesktop ? desktopHandlers : mobileHandlers;
    var handler = handlers[name];
    if (!handler) return Promise.resolve({ ok: false, error: "unknown action" });
    return Promise.resolve()
      .then(function () { return handler(payload || {}); })
      .then(function (result) {
        return result === false ? { ok: false, error: "not ready" } : { ok: true, result: result };
      })
      .catch(function (err) {
        return { ok: false, error: (err && (err.message || err.code)) || String(err) };
      });
  }

  // ---------------------------------------------------------------
  // 移动端嵌入：自动同意演示协议，直接展示主界面
  // （演示副本仅用于官网展示；真机协议门禁由用户本人操作）
  // ---------------------------------------------------------------
  function ensureMobileLegal() {
    if (isDesktop) return Promise.resolve(true);
    function hideAnyGate() {
      if (RC.legal && typeof RC.legal.hideGate === "function") RC.legal.hideGate();
    }
    // 等首帧原生调用（握手 / 协议状态读取）稳定后再同意演示协议，避免并发请求竞争
    return sleep(900).then(function () {
      if (RC.legal && typeof RC.legal.accept === "function") {
        return RC.legal.accept().catch(function () { return null; });
      }
      return RC.bridge.call("legal.getState").then(function (state) {
        if (state && !state.accepted && state.version) {
          return RC.bridge.call("legal.accept", { version: state.version });
        }
        return state;
      });
    }).then(function (state) {
      var accepted = !!(state && state.accepted);
      hideAnyGate();
      if (accepted && RC.shell && typeof RC.shell.navigateHome === "function" &&
          RC.shell.currentPageId && RC.shell.currentPageId() !== "chat") {
        RC.shell.navigateHome("chat");
      }
      // app.js 自身的首帧协议检查可能晚于这里完成，稍后再兜底隐藏一次
      return sleep(500).then(function () {
        hideAnyGate();
        return accepted;
      });
    }).catch(function () { return false; });
  }

  // ---------------------------------------------------------------
  // 桌面端自动配对：让官网里的 PC 演示直接进入已连接状态
  // ---------------------------------------------------------------
  function connectDesktopDemo() {
    if (!isDesktop || !RC.bridge) return Promise.resolve(false);
    var connected = waitFor(function () {
      var app = document.getElementById("deskApp");
      return app && app.dataset.state === "connected";
    }, 400, 80);
    return RC.bridge.call("desktop.access.set", { enabled: true })
      .then(function (snap) {
        if (snap && snap.pairingCode) return snap;
        return RC.bridge.call("desktop.pairing.regenerate");
      })
      .then(function (snap) {
        if (!snap || !snap.pairingCode) throw new Error("no pairing code");
        return RC.bridge.deviceRegister({
          method: "pairing",
          code: snap.pairingCode
        }, "RadioChat Studio").catch(function () {
          // 已存在设备凭证时 login 即可恢复连接
          return RC.bridge.deviceLogin().catch(function () { return null; });
        });
      })
      .catch(function () { return null; })
      .then(function () { return connected; });
  }

  // ---------------------------------------------------------------
  // 启动
  // ---------------------------------------------------------------
  function start() {
    if (booted) return;
    booted = true;
    if (embed) installEmbedStyle();

    var readyPromise = waitFor(function () {
      if (!RC.bridge) return false;
      if (isDesktop) return !!document.getElementById("deskApp");
      return !!(RC.shell && document.querySelector("#rcApp.rc-app"));
    }, 6000, 80);

    readyPromise.then(function () {
      if (pendingTheme) applyTheme(pendingTheme);
      if (pendingLang) applyLanguage(pendingLang);
      // 预取真实卫星星历（CelesTrak TLE，失败时使用内置快照）
      if (RC.satelliteEphemeris && RC.satelliteEphemeris.ensureLoaded) {
        RC.satelliteEphemeris.ensureLoaded([
          "25544", "26931", "59112", "62656", "67683",
          "60237", "27607", "44879", "50466"
        ]).catch(function () {});
      }
      if (isDesktop) {
        return connectDesktopDemo().then(function () {
          return sleep(260);
        });
      }
      return ensureMobileLegal().then(function () {
        return sleep(120);
      });
    }).then(function () {
      return RC.bridge.ready().catch(function () { return null; });
    }).then(function () {
      var app = document.getElementById("deskApp");
      post({
        type: "ready",
        connected: isDesktop ? !!(app && app.dataset.state === "connected") : true
      });
    });
  }

  function onMessage(event) {
    var data = event && event.data;
    if (!data || typeof data !== "object") return;
    if (data.namespace !== "rc-site") return;
    if (data.type === "init") {
      if (data.theme) applyTheme(data.theme);
      if (data.lang) applyLanguage(data.lang);
      var app = document.getElementById("deskApp");
      var readyNow = !isDesktop || !!(app && app.dataset.state === "connected");
      if (readyNow) post({ type: "ready", connected: true });
      return;
    }
    if (data.type === "theme") {
      applyTheme(data.theme);
      return;
    }
    if (data.type === "language") {
      applyLanguage(data.lang);
      return;
    }
    if (data.type === "action") {
      runAction(data.action, data.payload).then(function (result) {
        post({
          type: "action-done",
          id: data.id,
          action: data.action,
          ok: !!result.ok,
          error: result.error || ""
        });
      });
    }
  }

  global.addEventListener("message", onMessage);

  // 桌面端在 DOMContentLoaded 前即可准备；移动端等待骨架挂载后再上报 ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})(window);
