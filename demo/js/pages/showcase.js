/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/showcase.js —— 页面骨架与能力总览
 *
 * 用于演示「页面完整骨架抽象」本身：骨架有哪些层、Bridge 当前下发哪些能力、
 * 已注册页面清单与路由、以及反馈组件的可复用性。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  // 骨架层说明是「演示文案」，随语言切换，避免污染业务 i18n 词表
  var TEXT = {
    "zh-Hans": {
      layers: [
        [".rc-statusbar", "模拟系统状态栏（真实环境由原生绘制）"],
        [".rc-navbar", "导航栏：标题 / 返回 / 右侧操作，骨架统一渲染"],
        [".rc-content", "内容区：页面唯一需要关心的层，支持 flush / fixed 两种模式"],
        [".rc-tabbar", "主 Tab 栏：会话 / 地图 / 卫星 / 设备 / 设置"],
        [".rc-overlay", "浮层宿主：Sheet / Alert / 长按菜单"],
        [".rc-toasthost", "Toast 宿主"]
      ],
      flow: ["页面描述对象", "register(id, tab, title, mount)", "骨架渲染外壳", "页面只填内容", "Bridge 读写原生"],
      offNote: "Web 资源随 App 本地打包，所有图标、地图与文案均为内联资源，运行期零网络请求。"
    },
    en: {
      layers: [
        [".rc-statusbar", "System status bar (drawn natively in production)"],
        [".rc-navbar", "Nav bar: title / back / actions, rendered by the shell"],
        [".rc-content", "Content area: the only layer a page cares about (flush / fixed)"],
        [".rc-tabbar", "Main tabs: Chat / Map / Satellite / Device / Settings"],
        [".rc-overlay", "Overlay host: sheets / alerts / long-press menus"],
        [".rc-toasthost", "Toast host"]
      ],
      flow: ["Page descriptor", "register(id, tab, title, mount)", "Shell renders chrome", "Page fills content", "Bridge talks to native"],
      offNote: "Web assets ship inside the app; icons, map and copy are all inline — zero network requests at runtime."
    }
  };

  function text() {
    return TEXT[RC.i18n.getLanguage()] || TEXT["zh-Hans"];
  }

  function tags() {
    return [
      { cls: "web", key: "web.legend.web" },
      { cls: "native", key: "web.legend.native" },
      { cls: "sheet", key: "web.legend.sheet" },
      { cls: "phase2", key: "web.legend.phase2" }
    ];
  }

  function tagOf(page) {
    if (page.kind === "sheet") return tags()[2];
    if (page.badge === "native") return tags()[1];
    if (page.badge === "phase2") return tags()[3];
    return tags()[0];
  }

  RC.shell.register({
    id: "showcase",
    icon: "code",

    title: "web.overview.title",

    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var copy = text();

      // —— 头图 ——
      var hero = U.el("div", { class: "showcase-hero" });
      hero.innerHTML =
        "<h2>" + U.esc(RC.i18n.t("web.overview.title")) + "</h2>" +
        "<p>" + U.esc(RC.i18n.t("web.overview.sub")) + "</p>";
      wrap.appendChild(hero);

      // —— 骨架分层可视化 ——
      var shellSection = U.el("section", { class: "rc-section" });
      shellSection.innerHTML =
        '<div class="rc-section-title">' + U.esc(RC.i18n.t("web.shell.title")) + "</div>";
      var skeleton = U.el("div", { class: "rc-skeleton" });
      copy.layers.forEach(function (layer) {
        skeleton.innerHTML +=
          '<div class="rc-skeleton-row"><span class="rc-skeleton-name">' + U.esc(layer[0]) + "</span>" +
          '<span class="rc-skeleton-desc">' + U.esc(layer[1]) + "</span></div>";
      });
      shellSection.appendChild(skeleton);
      shellSection.appendChild(U.el("div", {
        class: "showcase-flow",
        style: "margin-top:10px",
        html: copy.flow.map(function (step) {
          return "<em>" + U.esc(step) + "</em>";
        }).join(" → ")
      }));
      wrap.appendChild(shellSection);

      // —— Bridge 契约（实时读取） ——
      var bridgeSection = U.el("section", { class: "rc-section" });
      bridgeSection.innerHTML =
        '<div class="rc-section-title">' + U.esc(RC.i18n.t("web.bridge.title")) + "</div>";
      var bridgeCard = U.el("div", { class: "rc-card" });
      bridgeCard.innerHTML =
        '<div class="rc-row"><div class="rc-row-label">' + U.icon("code", 18) +
        "<span>" + U.esc(RC.i18n.t("web.bridge.version")) + "</span></div>" +
        '<div class="rc-row-grow"></div><div class="rc-row-value">' +
        U.esc(RC.bridge.negotiatedVersion()) + " · " + U.esc(RC.bridge.transportName()) + "</div></div>";
      bridgeSection.appendChild(bridgeCard);

      var capTitle = U.el("div", {
        class: "rc-section-title",
        style: "margin-top:14px",
        text: RC.i18n.t("web.bridge.capabilities") + " · " + RC.bridge.capabilityList().length
      });
      bridgeSection.appendChild(capTitle);
      var capGrid = U.el("div", { class: "rc-cap-grid" });
      capGrid.innerHTML = RC.bridge.capabilityList().map(function (method) {
        return '<div class="rc-cap"><i></i><span>' + U.esc(method) + "</span></div>";
      }).join("");
      bridgeSection.appendChild(capGrid);
      wrap.appendChild(bridgeSection);

      // —— 页面清单与路由 ——
      var pagesSection = U.el("section", { class: "rc-section" });
      pagesSection.innerHTML =
        '<div class="rc-section-title">' + U.esc(RC.i18n.t("web.pages.title")) + "</div>";
      var pageCard = U.el("div", { class: "rc-card" });
      RC.shell.pageList().forEach(function (page) {
        var tag = tagOf(page);
        var title = typeof page.title === "function" ? page.title() : RC.i18n.t(page.title);
        var rowNode = U.el("button", { class: "rc-row" });
        rowNode.innerHTML =
          '<div class="rc-row-label"><span class="demo-tag ' + tag.cls + '" style="font-size:9.5px">' +
          U.esc(RC.i18n.t(tag.key)) + "</span></div>" +
          '<div class="rc-row-grow"><div>' + U.esc(title) + "</div>" +
          '<div class="rc-row-sub">' + U.esc(page.id) + "</div></div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        rowNode.addEventListener("click", function () {
          if (page.kind === "sheet") ctx.openSheet(page.id, {});
          else ctx.navigate(page.id);
        });
        pageCard.appendChild(rowNode);
      });
      pagesSection.appendChild(pageCard);
      wrap.appendChild(pagesSection);

      // —— 反馈组件演示 ——
      var demoSection = U.el("section", { class: "rc-section" });
      demoSection.innerHTML =
        '<div class="rc-section-title">' + U.esc(RC.i18n.t("web.components.title")) + "</div>";
      var demoCard = U.el("div", { class: "rc-card" });
      [
        {
          icon: "info", key: "web.action.toast",
          run: function () { ctx.toast(RC.i18n.t("web.toast.demo")); }
        },
        {
          icon: "alert", key: "web.action.alert",
          run: function () {
            ctx.alert({
              title: RC.i18n.t("web.alert.demo.title"),
              message: RC.i18n.t("web.alert.demo.msg"),
              confirmText: RC.i18n.t("phrases.save")
            });
          }
        },
        {
          icon: "layers", key: "web.action.sheet",
          run: function () { ctx.openSheet("demo-sheet", {}); }
        },
        {
          icon: "plug", key: "web.action.disconnect",
          run: function () {
            var route = RC.mockNative.simulateDisconnect();
            RC.mockNative.push("device.onRouteChanged", route);
          }
        },
        {
          icon: "chat", key: "web.action.receive",
          run: function () {
            var message = RC.mockNative.simulateInboundMessage();
            RC.mockNative.push("chat.onMessage", { message: message });
          }
        },
        {
          icon: "refresh", key: "web.action.foreground",
          run: function () { RC.shell.onForeground(); }
        }
      ].forEach(function (item) {
        var rowNode = U.el("button", { class: "rc-row" });
        rowNode.innerHTML =
          '<div class="rc-row-label">' + U.icon(item.icon, 18) + "<span>" +
          U.esc(RC.i18n.t(item.key)) + "</span></div>" +
          '<div class="rc-row-grow"></div><span class="rc-chevron">' + U.icon("play", 16) + "</span>";
        rowNode.addEventListener("click", item.run);
        demoCard.appendChild(rowNode);
      });
      demoSection.appendChild(demoCard);
      wrap.appendChild(demoSection);

      wrap.appendChild(U.el("div", {
        class: "rc-note",
        html: U.icon("info", 15) + "<span>" + U.esc(copy.offNote) + "</span>"
      }));

      return { el: wrap };
    }
  });

  // 反馈组件演示用的 Sheet
  RC.shell.register({
    id: "demo-sheet",
    kind: "sheet",
    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [ctx.sheetHead(ctx.t("web.sheet.demo.title"), function () { ctx.closeOverlay(); })]);
      var body = U.el("div", { style: "padding-top:12px" });
      body.innerHTML =
        '<div class="rc-note is-info">' + U.icon("layers", 15) +
        "<span>" + U.esc(ctx.t("web.sheet.demo.desc")) + "</span></div>";
      var close = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        style: "margin-top:16px",
        text: ctx.t("web.back")
      });
      close.addEventListener("click", function () { ctx.closeOverlay(); });
      body.appendChild(close);
      U.append(wrap, [body]);
      return { el: wrap };
    }
  });
})(window);
