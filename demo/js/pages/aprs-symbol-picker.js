/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/aprs-symbol-picker.js —— APRS 图标选择器
 *
 * 图标与 aprs.tv 同源（hessu/aprs-symbols），按主表 / 备用表分组；
 * 选中后写回 symbolTable + symbolCode，不修改其他 APRS 参数。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  RC.shell.register({
    id: "aprs-symbol-picker",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var table = params.table === "\\" ? "\\" : "/";
      var selectedTable = table;
      var selected = params.code || ">";

      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(ctx.t("aprsPicker.title"), function () {
        ctx.closeOverlay();
      }));

      var tabs = U.el("div", { class: "aprs-picker-tabs" });
      var body = U.el("div", { class: "aprs-picker-body" });
      U.append(wrap, [tabs, body]);

      function renderTabs() {
        tabs.innerHTML = "";
        [
          { value: "/", label: ctx.t("aprsPicker.primary") },
          { value: "\\", label: ctx.t("aprsPicker.alternate") }
        ].forEach(function (item) {
          var button = U.el("button", {
            class: "aprs-picker-tab",
            type: "button",
            "aria-pressed": String(table === item.value)
          });
          button.textContent = item.label;
          button.addEventListener("click", function () {
            table = item.value;
            renderTabs();
            renderGrid();
          });
          tabs.appendChild(button);
        });
      }

      function renderGrid() {
        body.innerHTML = "";
        var items = RC.aprsSymbols.list(table);
        if (!items.length) {
          body.appendChild(U.el("div", {
            class: "rc-section-footer",
            text: ctx.t("aprsPicker.empty")
          }));
          return;
        }
        var grid = U.el("div", { class: "aprs-picker-grid" });
        items.forEach(function (item) {
          var active = selectedTable === table && item.code === selected;
          var cell = U.el("button", {
            class: "aprs-symbol-cell" + (active ? " is-active" : ""),
            type: "button",
            "data-code": item.code,
            title: item.name || item.code
          });
          var canvas = U.el("canvas", { class: "aprs-symbol-cell-icon", width: "64", height: "64" });
          var context = canvas.getContext("2d");
          RC.aprsSymbols.draw(context, item.table, item.code, 32, 32, 48, {});
          cell.appendChild(canvas);
          cell.appendChild(U.el("span", {
            class: "aprs-symbol-cell-name",
            text: item.name || item.code
          }));
          cell.addEventListener("click", function () {
            selected = item.code;
            selectedTable = item.table;
            if (params.onPick) params.onPick({ table: item.table, code: item.code });
            ctx.closeOverlay();
          });
          grid.appendChild(cell);
        });
        body.appendChild(grid);
      }

      function paint() {
        renderTabs();
        renderGrid();
      }

      if (RC.aprsSymbols.ready()) {
        paint();
      } else {
        body.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: ctx.t("aprsPicker.loading")
        }));
        RC.aprsSymbols.onReady(function () { paint(); });
      }

      return { el: wrap };
    }
  });
})(window);
