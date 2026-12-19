/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * legal.js —— 用户协议：状态、阻塞门禁、全文弹窗
 *
 * 对应 openspec 能力 `legal-consent`：
 *   1. 协议版本与同意时间由原生持有，Web 只经 `legal.*` 读取；
 *   2. 未同意时以居中弹窗阻塞，不进入主界面；
 *   3. 设置页通过同一个弹窗只读查看全文；
 *   4. 原生返回 `EULA_REQUIRED` 时，由本模块重新接管门禁。
 *
 * 演示台说明：门禁挂在设备外壳内的 #rcApp 上，左侧调试面板不属于被测应用，
 * 因此仍可操作；真机环境中原生会同步隐藏 Tab 栏。
 * ============================================================ */

(function (global) {
  var RC = global.RC;

  var appRoot = null;
  var gate = null;
  var viewer = null;
  var state = null; // { version, accepted, acceptedAt }
  var exited = false;
  var checked = false;
  var hiddenSiblings = [];
  var gateLastFocus = null;
  var viewerLastFocus = null;

  function t(key, params) {
    return RC.i18n.t(key, params);
  }

  function sectionKeys() {
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  }

  /** 支持 **重点** 标记的安全富文本：只生成 strong 与文本节点，不拼 HTML */
  function appendRichText(node, text) {
    String(text == null ? "" : text).split(/\*\*([^*]+)\*\*/g).forEach(function (part, index) {
      if (!part) return;
      if (index % 2 === 1) node.appendChild(RC.util.el("strong", { text: part }));
      else node.appendChild(document.createTextNode(part));
    });
  }

  function appendBody(parent, text) {
    var body = RC.util.el("p", { class: "rc-eula-section-body" });
    appendRichText(body, text);
    parent.appendChild(body);
  }

  /** 协议全文：标题 + 正文 + 联系方式；门禁与查看弹窗共用 */
  function buildDocument() {
    var frag = document.createDocumentFragment();
    sectionKeys().forEach(function (index) {
      var block = RC.util.el("section", { class: "rc-eula-section" });
      block.appendChild(RC.util.el("h3", {
        class: "rc-eula-section-title",
        text: t("legal.section." + index + ".title")
      }));
      appendBody(block, t("legal.section." + index + ".body"));
      frag.appendChild(block);
    });

    var contact = RC.util.el("section", { class: "rc-eula-section rc-eula-contact" });
    contact.appendChild(RC.util.el("h3", {
      class: "rc-eula-section-title",
      text: t("legal.contact.title")
    }));
    appendBody(contact, t("legal.contact.note"));
    frag.appendChild(contact);
    return frag;
  }

  function metaText() {
    if (!state || !state.version) return "";
    return t("legal.version", { version: state.version }) + " · " +
      t("legal.updated", { date: state.version });
  }

  function makeCard(titleId) {
    var card = RC.util.el("div", { class: "rc-eula-card" });
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", titleId);
    return card;
  }

  // ---------------------------------------------------------------
  // 阻塞门禁
  // ---------------------------------------------------------------

  function renderGate() {
    if (!gate) return;
    var previous = gate.querySelector(".rc-eula-scroll");
    var scrollTop = previous ? previous.scrollTop : 0;
    gate.innerHTML = "";

    var card = makeCard("rcEulaTitle");
    var head = RC.util.el("div", { class: "rc-eula-head" });
    head.appendChild(RC.util.el("div", {
      class: "rc-eula-title",
      id: "rcEulaTitle",
      text: t(exited ? "legal.gate.exited.title" : "legal.gate.title")
    }));
    if (!exited && metaText()) {
      head.appendChild(RC.util.el("div", { class: "rc-eula-meta", text: metaText() }));
    }
    card.appendChild(head);

    if (exited) {
      renderExited(card);
      gate.appendChild(card);
      focusScroll();
      return;
    }

    var scroll = RC.util.el("div", {
      class: "rc-eula-scroll",
      tabindex: "0",
      role: "document",
      "aria-label": t("legal.title")
    });
    scroll.appendChild(RC.util.el("p", {
      class: "rc-eula-desc",
      text: t("legal.gate.description")
    }));
    scroll.appendChild(buildDocument());
    scroll.scrollTop = scrollTop;
    card.appendChild(scroll);

    var foot = RC.util.el("div", { class: "rc-eula-foot" });
    var check = RC.util.el("label", { class: "rc-eula-check" });
    var input = RC.util.el("input", { type: "checkbox" });
    input.checked = checked;
    input.addEventListener("change", function () {
      checked = input.checked;
      acceptButton.disabled = !checked;
    });
    check.appendChild(input);
    check.appendChild(RC.util.el("span", { text: t("legal.gate.agree") }));

    var acceptButton = RC.util.el("button", {
      class: "rc-btn rc-btn-primary rc-btn-block",
      text: t("legal.gate.accept")
    });
    acceptButton.disabled = !checked;
    acceptButton.addEventListener("click", function () {
      if (acceptButton.disabled) return;
      acceptButton.disabled = true;
      accept().catch(function () {
        acceptButton.disabled = !checked;
      });
    });

    var exit = RC.util.el("button", {
      class: "rc-eula-exit",
      text: t("legal.gate.exit")
    });
    exit.addEventListener("click", function () {
      exited = true;
      checked = false;
      renderGate();
    });

    RC.util.append(foot, [check, acceptButton, exit]);
    card.appendChild(foot);
    gate.appendChild(card);
    focusScroll();
  }

  function renderExited(card) {
    var scroll = RC.util.el("div", {
      class: "rc-eula-scroll rc-eula-exited",
      tabindex: "0"
    });
    scroll.appendChild(RC.util.el("p", {
      class: "rc-eula-desc",
      text: t("legal.gate.exited.body")
    }));
    card.appendChild(scroll);

    var foot = RC.util.el("div", { class: "rc-eula-foot" });
    var review = RC.util.el("button", {
      class: "rc-btn rc-btn-primary rc-btn-block",
      text: t("legal.gate.exited.review")
    });
    review.addEventListener("click", function () {
      exited = false;
      renderGate();
    });
    foot.appendChild(review);
    card.appendChild(foot);
  }

  function isEmbeddedDemo() {
    return document.documentElement.classList.contains("rc-embed");
  }

  function focusScroll() {
    // 官网嵌入演示：跳过自动聚焦，避免父页面被滚动到演示 iframe
    if (isEmbeddedDemo()) return;
    var scroll = gate && gate.querySelector(".rc-eula-scroll");
    if (!scroll) return;
    setTimeout(function () { scroll.focus(); }, 0);
  }

  function showGate() {
    if (!appRoot) return;
    if (viewer) closeDocument();
    if (!gate) {
      gate = RC.util.el("div", { class: "rc-eula" });
      gateLastFocus = document.activeElement;
      appRoot.appendChild(gate);
      hideSiblings(gate);
      document.addEventListener("keydown", onGateKeydown, true);
      document.body.classList.add("rc-eula-open");
    }
    exited = false;
    checked = false;
    renderGate();
  }

  function hideGate() {
    if (!gate) return;
    document.removeEventListener("keydown", onGateKeydown, true);
    document.body.classList.remove("rc-eula-open");
    restoreSiblings();
    if (gate.parentNode) gate.parentNode.removeChild(gate);
    gate = null;
    exited = false;
    checked = false;
    if (!isEmbeddedDemo() && gateLastFocus && gateLastFocus.focus) {
      try { gateLastFocus.focus(); } catch (e) { /* 节点可能已被移除 */ }
    }
    gateLastFocus = null;
  }

  // ---------------------------------------------------------------
  // 只读查看弹窗
  // ---------------------------------------------------------------

  function renderViewer() {
    if (!viewer) return;
    var previous = viewer.querySelector(".rc-eula-scroll");
    var scrollTop = previous ? previous.scrollTop : 0;
    viewer.innerHTML = "";

    var card = makeCard("rcEulaViewerTitle");
    var head = RC.util.el("div", { class: "rc-eula-head" });
    head.appendChild(RC.util.el("div", {
      class: "rc-eula-title",
      id: "rcEulaViewerTitle",
      text: t("legal.title")
    }));
    if (metaText()) {
      head.appendChild(RC.util.el("div", { class: "rc-eula-meta", text: metaText() }));
    }
    var closeIcon = RC.util.el("button", {
      class: "rc-eula-close",
      "aria-label": t("legal.action.close")
    });
    closeIcon.innerHTML = RC.util.icon("x", 18);
    closeIcon.addEventListener("click", closeDocument);
    head.appendChild(closeIcon);
    card.appendChild(head);

    var scroll = RC.util.el("div", {
      class: "rc-eula-scroll",
      tabindex: "0",
      role: "document",
      "aria-label": t("legal.title")
    });
    scroll.appendChild(buildDocument());
    scroll.scrollTop = scrollTop;
    card.appendChild(scroll);

    var foot = RC.util.el("div", { class: "rc-eula-foot" });
    var close = RC.util.el("button", {
      class: "rc-btn rc-btn-primary rc-btn-block",
      text: t("legal.action.close")
    });
    close.addEventListener("click", closeDocument);
    foot.appendChild(close);
    card.appendChild(foot);

    viewer.appendChild(card);
    var focusTarget = viewer.querySelector(".rc-eula-scroll");
    if (focusTarget) setTimeout(function () { focusTarget.focus(); }, 0);
  }

  function openDocument() {
    if (!appRoot || gate || viewer) return;
    viewer = RC.util.el("div", { class: "rc-eula rc-eula-viewer" });
    viewerLastFocus = document.activeElement;
    appRoot.appendChild(viewer);
    hideSiblings(viewer);
    document.addEventListener("keydown", onViewerKeydown, true);
    viewer.addEventListener("click", function (event) {
      if (event.target === viewer) closeDocument();
    });
    renderViewer();
  }

  function closeDocument() {
    if (!viewer) return;
    document.removeEventListener("keydown", onViewerKeydown, true);
    restoreSiblings();
    if (viewer.parentNode) viewer.parentNode.removeChild(viewer);
    viewer = null;
    if (viewerLastFocus && viewerLastFocus.focus) {
      try { viewerLastFocus.focus(); } catch (e) { /* 节点可能已被移除 */ }
    }
    viewerLastFocus = null;
  }

  // ---------------------------------------------------------------
  // 焦点与返回键
  // ---------------------------------------------------------------

  function trapTab(event, container) {
    var nodes = container.querySelectorAll('button:not([disabled]), input, [tabindex="0"]');
    if (!nodes.length) return;
    var first = nodes[0];
    var last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onGateKeydown(event) {
    if (!gate) return;
    if (event.key === "Escape") {
      event.preventDefault();
      return;
    }
    if (event.key === "Tab") trapTab(event, gate);
  }

  function onViewerKeydown(event) {
    if (!viewer) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDocument();
      return;
    }
    if (event.key === "Tab") trapTab(event, viewer);
  }

  /** Android 返回键：门禁吞掉；查看弹窗先关闭 */
  function handleBack() {
    if (gate) return true;
    if (viewer) {
      closeDocument();
      return true;
    }
    return false;
  }

  function hideSiblings(keep) {
    hiddenSiblings = [];
    Array.prototype.forEach.call(appRoot.children, function (node) {
      if (node === keep) return;
      hiddenSiblings.push({
        node: node,
        ariaHidden: node.getAttribute("aria-hidden"),
        inert: node.inert
      });
      node.setAttribute("aria-hidden", "true");
      if ("inert" in node) node.inert = true;
    });
  }

  function restoreSiblings() {
    hiddenSiblings.forEach(function (item) {
      if (item.ariaHidden == null) item.node.removeAttribute("aria-hidden");
      else item.node.setAttribute("aria-hidden", item.ariaHidden);
      if ("inert" in item.node) item.node.inert = item.inert;
    });
    hiddenSiblings = [];
  }

  // ---------------------------------------------------------------
  // 状态与操作
  // ---------------------------------------------------------------

  function getState() {
    return RC.bridge.call("legal.getState").then(function (res) {
      state = res || { version: null, accepted: false, acceptedAt: null };
      if (gate) renderGate();
      return state;
    });
  }

  function withState() {
    return state && state.version ? Promise.resolve(state) : getState();
  }

  function accept() {
    return withState().then(function (current) {
      if (current.accepted) {
        hideGate();
        return current;
      }
      return RC.bridge.call("legal.accept", { version: current.version }).then(function (res) {
        state = res;
        RC.bridge.call("log.write", {
          level: "info",
          message: "EULA accepted version=" + state.version
        }).catch(function () {});
        hideGate();
        RC.shell.navigateHome("chat");
        if (RC.shell.refreshStatus) RC.shell.refreshStatus();
        return state;
      });
    }).catch(function (err) {
      if (err && err.code === "EULA_REQUIRED") {
        showGate();
        return null;
      }
      RC.shell.toast((err && (err.message || err.code)) || t("legal.accept.failed"));
      throw err;
    });
  }

  function withdraw() {
    return RC.shell.confirm({
      title: t("legal.withdraw.confirm.title"),
      message: t("legal.withdraw.confirm.message"),
      confirmText: t("legal.withdraw.confirm.ok"),
      cancelText: t("legal.withdraw.confirm.cancel"),
      danger: true
    }).then(function (ok) {
      if (!ok) return false;
      return RC.bridge.call("legal.withdraw").then(function (res) {
        state = res;
        RC.bridge.call("log.write", {
          level: "info",
          message: "EULA withdrawn version=" + state.version
        }).catch(function () {});
        showGate();
        return true;
      }).catch(function (err) {
        RC.shell.toast((err && (err.message || err.code)) || t("legal.withdraw.failed"));
        return false;
      });
    });
  }

  function onNativeRequired() {
    if (state) state.accepted = false;
    showGate();
  }

  function formatAcceptedAt(iso) {
    if (!iso) return t("legal.status.none");
    var date = new Date(iso);
    if (isNaN(date.getTime())) return t("legal.status.none");
    function pad(value) { return String(value).padStart(2, "0"); }
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
      " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  RC.legal = {
    install: function (root) {
      appRoot = root;
      RC.i18n.onChange(function () {
        if (gate) renderGate();
        if (viewer) renderViewer();
      });
    },
    getState: getState,
    state: function () { return state; },
    accept: accept,
    withdraw: withdraw,
    openDocument: openDocument,
    closeDocument: closeDocument,
    showGate: showGate,
    hideGate: hideGate,
    isBlocking: function () { return !!gate; },
    isModalOpen: function () { return !!gate || !!viewer; },
    handleBack: handleBack,
    onNativeRequired: onNativeRequired,
    renderDocument: function (host) {
      host.appendChild(buildDocument());
    },
    formatAcceptedAt: formatAcceptedAt
  };
})(window);
