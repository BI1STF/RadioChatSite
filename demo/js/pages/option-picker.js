/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/option-picker.js —— 通用单选底部选择器
 *
 * 所有下拉选择统一使用应用内 Sheet，不使用系统原生 select 弹层，
 * 保证 iOS / Android 与浅色 / 深色下样式一致。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  RC.shell.register({
    id: "option-picker",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(params.title || "", function () {
        ctx.closeOverlay();
      }));

      var card = U.el("div", { class: "rc-card" });
      card.style.marginTop = "12px";
      (params.options || []).forEach(function (option) {
        var active = String(option.value) === String(params.value);
        var row = U.el("button", {
          class: "rc-row rc-picker-row" + (active ? " is-selected" : ""),
          type: "button",
          "aria-pressed": String(active)
        });
        row.innerHTML =
          '<div class="rc-row-grow"><div class="rc-row-label"><span>' +
          U.esc(option.label) + "</span></div>" +
          (option.meta
            ? '<div class="rc-row-sub">' + U.esc(option.meta) + "</div>"
            : "") +
          "</div>" +
          '<span class="rc-row-check">' +
          (active ? U.icon("check", 18) : "") + "</span>";
        row.addEventListener("click", function () {
          ctx.closeOverlay();
          if (params.onPick) params.onPick(option.value);
        });
        card.appendChild(row);
      });
      wrap.appendChild(card);
      return { el: wrap };
    }
  });
})(window);
