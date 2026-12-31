/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * app.js —— 演示台装配
 *
 * 职责：启动 Bridge 握手 → 初始化骨架 → 装配左侧演示面板（平台/主题/语言切换、
 *       页面清单、Bridge 调用日志、原生事件模拟）。
 * ============================================================ */

(function (global) {
  var RC = global.RC;

  function byId(id) {
    return document.getElementById(id);
  }

  function span(text, cls) {
    var node = document.createElement("span");
    node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }

  // ---------------------- 平台 / 主题 ----------------------

  function setPlatform(id) {
    RC.shell.setPlatform(id);
    byId("deviceFrame").setAttribute("data-platform", id);
    var seg = byId("platformSeg");
    Array.prototype.forEach.call(seg.children, function (btn) {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-value") === id));
    });
  }

  /** 通用分段按钮组：options=[{id,label}] */
  function buildSeg(host, options, activeId, onPick) {
    host.innerHTML = "";
    options.forEach(function (option) {
      var button = document.createElement("button");
      button.textContent = option.label;
      button.setAttribute("data-value", option.id);
      button.setAttribute("aria-pressed", String(option.id === activeId));
      button.addEventListener("click", function () {
        Array.prototype.forEach.call(host.children, function (child) {
          child.setAttribute("aria-pressed", String(child === button));
        });
        onPick(option.id);
      });
      host.appendChild(button);
    });
  }

  // ---------------------- 页面清单 ----------------------

  function tagClass(page) {
    if (page.kind === "sheet") return "sheet";
    if (page.badge === "native") return "native";
    if (page.badge === "phase2") return "phase2";
    return "web";
  }

  function tagText(page) {
    return RC.i18n.t(
      page.kind === "sheet" ? "web.legend.sheet"
        : page.badge === "native" ? "web.legend.native"
        : page.badge === "phase2" ? "web.legend.phase2"
        : "web.legend.web"
    );
  }

  function buildPageList() {
    var host = byId("pageList");
    host.innerHTML = "";
    RC.shell.pageList().forEach(function (page) {
      var button = document.createElement("button");
      button.className = "demo-page";
      button.setAttribute("data-page", page.id);
      var tag = document.createElement("span");
      tag.className = "demo-tag " + tagClass(page);
      tag.textContent = tagText(page);
      var title = document.createElement("span");
      // Tab 首页统一用 Tab 名，避免把随状态变化的标题（如会话页呼号）固化在列表里
      title.textContent = page.tab
        ? RC.i18n.t("tab." + page.tab)
        : typeof page.title === "function" ? page.title() : RC.i18n.t(page.title);
      var id = document.createElement("span");
      id.className = "demo-page-id";
      id.textContent = page.id;
      button.appendChild(tag);
      button.appendChild(title);
      button.appendChild(id);
      button.addEventListener("click", function () {
        if (page.kind === "sheet") RC.shell.openSheet(page.id, {});
        else RC.shell.navigate(page.id);
      });
      host.appendChild(button);
    });
  }

  function highlightPage(pageId) {
    Array.prototype.forEach.call(byId("pageList").children, function (button) {
      button.classList.toggle("is-active", button.getAttribute("data-page") === pageId);
    });
  }

  // ---------------------- 演示动作 ----------------------

  function buildActions() {
    var host = byId("actionBar");
    host.innerHTML = "";
    [
      {
        key: "web.action.toast",
        run: function () { RC.shell.toast(RC.i18n.t("web.toast.demo")); }
      },
      {
        key: "web.action.alert",
        run: function () {
          RC.shell.alert({
            title: RC.i18n.t("web.alert.demo.title"),
            message: RC.i18n.t("web.alert.demo.msg"),
            confirmText: RC.i18n.t("phrases.save")
          });
        }
      },
      {
        key: "web.action.receive",
        run: function () {
          RC.mockNative.push("chat.onMessage", { message: RC.mockNative.simulateInboundMessage() });
        }
      },
      {
        key: "web.action.signal",
        run: function () { RC.mockNative.simulateSignal(); }
      },
      {
        key: "web.action.receive_direct",
        run: function () {
          RC.mockNative.push("chat.onMessage", { message: RC.mockNative.simulateDirectMessage() });
        }
      },
      {
        key: "web.action.disconnect",
        run: function () {
          RC.mockNative.push("device.onRouteChanged", RC.mockNative.simulateDisconnect());
        }
      },
      {
        key: "web.action.foreground",
        run: function () { RC.shell.onForeground(); }
      },
      {
        key: "legal.demo.reset",
        run: function () {
          RC.mockNative.resetEula();
          RC.legal.getState().then(function () {
            RC.legal.showGate();
            RC.shell.toast(RC.i18n.t("legal.demo.reset.done"));
          }).catch(function () {});
        }
      },
      {
        key: "legal.demo.bump",
        run: function () {
          RC.mockNative.bumpEulaVersion();
          RC.legal.getState().then(function () {
            RC.legal.showGate();
            RC.shell.toast(RC.i18n.t("legal.demo.bump.done"));
          }).catch(function () {});
        }
      }
    ].forEach(function (item) {
      var button = document.createElement("button");
      button.className = "demo-btn";
      button.textContent = RC.i18n.t(item.key);
      button.addEventListener("click", item.run);
      host.appendChild(button);
    });

    // 重连按钮：断开后再恢复（演示 device.onRouteChanged 双向推送）
    var reconnect = document.createElement("button");
    reconnect.className = "demo-btn";
    reconnect.textContent = "Reconnect";
    reconnect.addEventListener("click", function () {
      RC.mockNative.push("device.onRouteChanged", RC.mockNative.simulateReconnect());
    });
    host.appendChild(reconnect);
  }

  // ---------------------- Bridge 日志 ----------------------

  function appendLog(entry) {
    var host = byId("demoLog");
    var empty = host.querySelector(".demo-log-empty");
    if (empty) empty.remove();

    var stamp = new Date(entry.at);
    var time =
      String(stamp.getHours()).padStart(2, "0") + ":" +
      String(stamp.getMinutes()).padStart(2, "0") + ":" +
      String(stamp.getSeconds()).padStart(2, "0");

    var cls = entry.direction === "event" ? "evt"
      : entry.status === "ok" ? "ok"
      : entry.status === "timeout" || entry.status.indexOf("rejected") === 0 ||
        entry.status.indexOf("error") === 0 ? "err" : "";

    var row = document.createElement("div");
    row.className = "demo-log-row";
    row.appendChild(span(time));
    var tag = document.createElement("b");
    tag.textContent = entry.direction;
    tag.className = cls;
    row.appendChild(tag);
    row.appendChild(span(entry.text + (cls ? " · " + entry.status : "")));
    host.appendChild(row);
    host.scrollTop = host.scrollHeight;
    while (host.children.length > 150) host.removeChild(host.firstChild);
  }

  // ---------------------- 启动 ----------------------

  /** 数字/网络链路（KISS USB/蓝牙 TNC、泉盛 BLE、APRS 网关）不经手机麦克风守听 */
  function isDigitalLinkMode(mode) {
    return mode === "kiss" || mode === "quanshengBle" || mode === "gateway";
  }

  /** 应用原生状态：连接 / 守听 / 链路 / 呼号 / 频率（决定顶栏文案与状态灯） */
  function applyStatus(cfg) {
    var connected = typeof cfg.connected === "boolean"
      ? cfg.connected
      : cfg.connectionMode !== "off";
    var listening = typeof cfg.listening === "boolean" ? cfg.listening : connected;
    var linkMode = cfg.aprsLinkMode || "audio";
    var digital = isDigitalLinkMode(linkMode);
    var station = RC.shell.station();
    var keepLink = digital && station.linkMode === linkMode;
    RC.shell.updateStation({
      callsign: cfg.myCallsign + "-" + cfg.ssid,
      connected: connected,
      listening: listening,
      linkMode: linkMode,
      linkState: digital ? (keepLink ? station.linkState : "disconnected") : null,
      led: digital ? (keepLink ? station.led : "off") : (listening ? "idle" : "off")
    });
  }

  /** 只在当前链路模式匹配时更新，避免旧模式的延迟事件覆盖顶栏 */
  function applyLinkState(mode, state) {
    if (!isDigitalLinkMode(mode) || RC.shell.station().linkMode !== mode) return;
    var next = state || "disconnected";
    var patch = { linkState: next };
    var led = RC.shell.station().led;
    if (led === "idle" || led === "off") {
      patch.led = next === "connected" ? "idle" : "off";
    }
    RC.shell.updateStation(patch);
  }

  /** 数字链路连接状态：与设备页 KISS / 泉盛状态行同源，用于顶栏「已连接 / 未连接」 */
  function refreshLinkState(cfg) {
    var mode = cfg.aprsLinkMode || "audio";
    var method = mode === "kiss" ? "kiss.settings.get"
      : mode === "quanshengBle" ? "quansheng.settings.get"
      : mode === "gateway" ? "aprs.settings.get"
      : "";
    if (!method || !RC.bridge.supports(method)) return Promise.resolve();
    return RC.bridge.call(method).then(function (res) {
      var state = mode === "gateway"
        ? (res && res.status)
        : (res && res.status ? res.status.state : "disconnected");
      applyLinkState(mode, state || "disconnected");
    }).catch(function () {});
  }

  /** 向 mock 原生重新拉取状态（启动、路由变化、回到前台共用） */
  function refreshStatus() {
    return RC.bridge.call("config.get").then(function (cfg) {
      applyStatus(cfg);
      return refreshLinkState(cfg);
    }).catch(function () {});
  }

  /** 覆盖协议门禁：演示台可通过 ?eula=0 首帧直接展示协议页 */
  function eulaFromUrl() {
    var match = /(?:^|[?&])eula=(0|1)/.exec(location.search);
    return match ? match[1] === "1" : null;
  }

  /** 点击输入框外区域时收起键盘（双端 WebView 都不会自动处理） */
  function bindKeyboardDismiss() {
    var press = null;
    document.addEventListener("pointerdown", function (event) {
      var active = document.activeElement;
      if (!active) return;
      if (active.tagName !== "INPUT" && active.tagName !== "TEXTAREA") return;
      if (event.target === active || active.contains(event.target)) return;
      press = { x: event.clientX, y: event.clientY, target: active };
    }, true);
    document.addEventListener("pointerup", function (event) {
      if (!press) return;
      var moved = Math.abs(event.clientX - press.x) > 8 ||
        Math.abs(event.clientY - press.y) > 8;
      var target = press.target;
      press = null;
      if (!moved && target === document.activeElement) target.blur();
    }, true);
    document.addEventListener("pointercancel", function () { press = null; }, true);
  }

  function boot() {
    var appRoot = byId("rcApp");
    RC.shell.init(appRoot);
    RC.legal.install(appRoot);
    bindKeyboardDismiss();
    setPlatform("ios");
    RC.bridge.onLog(appendLog);
    RC.shell.refreshStatus = refreshStatus;

    // 未同意时首帧直接显示门禁，避免主界面闪现
    var eulaHint = eulaFromUrl();
    if (eulaHint === false) RC.legal.showGate();

    // 原生推送设备断开 → 弹窗提示（对应 iOS DeviceView 的断连 Alert）
    RC.bridge.on("device.onRouteChanged", function (payload) {
      var connected = !payload || payload.connected !== false;
      if (!connected) {
        RC.shell.alert({
          title: RC.i18n.t("device.disconnected.title"),
          message: RC.i18n.t("device.disconnected.message"),
          confirmText: RC.i18n.t("device.disconnected.ok")
        });
      }
      refreshStatus();
    });

    // 数字链路状态变化：顶栏直接显示链路连接状态（USB / 蓝牙 TNC、泉盛 BLE）
    RC.bridge.on("kiss.onStatus", function (payload) {
      applyLinkState("kiss", payload && payload.state);
    });
    RC.bridge.on("quansheng.onStatus", function (payload) {
      applyLinkState("quanshengBle", payload && payload.state);
    });
    RC.bridge.on("aprs.status", function (payload) {
      if (RC.shell.station().linkMode !== "gateway") return;
      applyLinkState("gateway", payload && payload.status);
    });

    // CW 未读：全局监听，刷新入口与底部「会话」Tab 角标
    RC.bridge.on("cw.onUnread", function (payload) {
      var count = payload && typeof payload.count === "number" ? payload.count : 0;
      RC.unread.setCw(count);
      RC.shell.updateNav();
    });

    // 普通消息：未读与提示必须脱离会话页生命周期，停留地图/通讯录等页面也能及时更新
    RC.bridge.on("chat.onMessage", function (payload) {
      var message = payload && payload.message;
      if (!message || message.direction !== "rx") return;
      RC.unread.onIncoming(message);
      RC.shell.toast(RC.i18n.t("web.msg.received"));
      RC.shell.updateStation({ led: "rx" });
      setTimeout(function () { RC.shell.updateStation({ led: "idle" }); }, 1500);
    });
    RC.bridge.call("cw.unread").then(function (res) {
      if (res && typeof res.count === "number") RC.unread.setCw(res.count);
    }).catch(function () {});

    // 回到前台：按规格重新向原生拉取状态
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) return;
      RC.shell.onForeground();
      refreshStatus();
    });

    RC.shell.onChange(function (state) {
      highlightPage(state.pageId);
    });

    RC.bridge.init().then(function () {
      // 立即拉取原生持久化的会话已读时间，避免首屏按空记录误报未读
      RC.unread.init();
      return RC.bridge.call("i18n.getLanguage").catch(function () { return null; });
    }).then(function (lang) {
      if (lang && lang.language) RC.i18n.setLanguage(lang.language, { notifyBridge: false });
      RC.i18n.applyStatic();

      // 协议状态是最终依据；读取失败时用 URL 参数兜底（无参数视为已同意）
      return RC.legal.getState().catch(function () {
        return { accepted: eulaHint !== false };
      });
    }).then(function (legalState) {
      if (legalState && legalState.accepted) {
        RC.legal.hideGate();
        RC.bridge.call("cw.unread").then(function (res) {
          if (res && typeof res.count === "number") RC.unread.setCw(res.count);
        }).catch(function () {});
        RC.shell.navigateHome("chat");
      } else {
        RC.legal.showGate();
      }
      refreshStatus();

      buildSeg(byId("platformSeg"), [
        { id: "ios", label: "iOS" },
        { id: "android", label: "Android" }
      ], "ios", function (id) { setPlatform(id); });

      buildSeg(byId("themeSeg"), [
        { id: "light", label: RC.i18n.t("web.light") },
        { id: "dark", label: RC.i18n.t("web.dark") }
      ], RC.shell.getTheme(), function (id) { RC.shell.setTheme(id); });

      buildSeg(byId("langSeg"), RC.i18n.languages.map(function (item) {
        return { id: item.id, label: item.label };
      }), RC.i18n.getLanguage(), function (id) {
        RC.i18n.setLanguage(id);
        buildActions();
        buildPageList();
      });

      buildPageList();
      buildActions();
      highlightPage("chat");
    }).catch(function (err) {
      appendLog({ direction: "system", text: "启动失败：" + (err.message || err.code), status: "error", at: Date.now() });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
