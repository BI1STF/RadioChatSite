/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/legal.js —— 设置 → 关于 → 用户协议
 *
 * 页面只展示同意状态与操作入口；全文通过「查看协议」弹窗阅读，
 * 不再在设置页内直接铺开。同意/撤回与门禁由 RC.legal 统一处理。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  function statusRow(label, value) {
    var row = U.el("div", { class: "rc-row" });
    row.appendChild(U.el("div", { class: "rc-row-label", text: label }));
    row.appendChild(U.el("div", { class: "rc-row-grow" }));
    row.appendChild(U.el("div", { class: "rc-row-value", text: value }));
    return row;
  }

  function actionButton(label, extraClass, onClick) {
    var button = U.el("button", {
      class: "rc-btn rc-btn-block" + (extraClass ? " " + extraClass : ""),
      text: label
    });
    button.addEventListener("click", onClick);
    return button;
  }

  RC.shell.register({
    id: "legal-agreement",
    icon: "doc",

    title: "legal.title",

    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var statusSection = U.el("section", { class: "rc-section" });
      var actionSection = U.el("section", { class: "rc-section" });
      U.append(wrap, [statusSection, actionSection]);

      function render(state) {
        var accepted = !!(state && state.accepted);

        statusSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("legal.status.title")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        card.appendChild(statusRow(
          RC.i18n.t("legal.status.title"),
          RC.i18n.t(accepted ? "legal.status.accepted" : "legal.status.pending")
        ));
        card.appendChild(statusRow(
          RC.i18n.t("legal.status.version"),
          (state && state.version) || RC.i18n.t("legal.status.none")
        ));
        card.appendChild(statusRow(
          RC.i18n.t("legal.status.acceptedAt"),
          accepted ? RC.legal.formatAcceptedAt(state.acceptedAt) : RC.i18n.t("legal.status.none")
        ));
        statusSection.appendChild(card);

        if (accepted) {
          statusSection.appendChild(U.el("p", {
            class: "rc-section-footer",
            text: RC.i18n.t("legal.withdraw.note")
          }));
        }

        actionSection.innerHTML = "";
        var actions = U.el("div", { class: "rc-card rc-eula-actions" });
        actions.appendChild(actionButton(
          RC.i18n.t("legal.action.view"),
          "",
          function () { RC.legal.openDocument(); }
        ));
        if (accepted) {
          actions.appendChild(actionButton(
            RC.i18n.t("legal.withdraw"),
            "rc-btn-danger",
            function () { RC.legal.withdraw(); }
          ));
        } else {
          actions.appendChild(actionButton(
            RC.i18n.t("legal.gate.accept"),
            "rc-btn-primary",
            function () { RC.legal.accept(); }
          ));
        }
        actionSection.appendChild(actions);
      }

      function load() {
        return RC.legal.getState().then(render).catch(function (err) {
          ctx.toast((err && (err.message || err.code)) || RC.i18n.t("legal.load.failed"));
        });
      }

      load();

      return {
        el: wrap,
        onResume: load
      };
    }
  });
})(window);
