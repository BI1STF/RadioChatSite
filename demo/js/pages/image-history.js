/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/image-history.js —— SSTV 图片历史
 *
 * 全部收发图片（含无会话归属的第三方 SSTV）按时间倒序分页展示；
 * 顶部可设置接收模式兜底（自动 / 四种手动模式）。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;
  var PAGE_SIZE = 20;

  var RECEIVE_MODES = [
    { id: "auto", key: "sstv.mode.auto" },
    { id: "robot36", key: "sstv.mode.robot36" },
    { id: "martinM1", key: "sstv.mode.martinM1" },
    { id: "scottieS1", key: "sstv.mode.scottieS1" },
    { id: "pd120", key: "sstv.mode.pd120" }
  ];

  function modeLabel(mode) {
    if (!mode) return RC.i18n.t("sstv.mode.auto");
    var key = "sstv.mode." + mode;
    var text = RC.i18n.t(key);
    return text === key ? mode : text;
  }

  RC.shell.register({
    id: "image-history",
    icon: "image",
    title: "sstv.history.title",

    mount: function (ctx) {
      var items = [];
      var total = 0;
      var receiveMode = "auto";
      var loading = false;
      var alive = true;
      var wrap = U.el("div", { class: "rc-scrollpad image-history" });

      var settings = U.el("section", { class: "rc-section" });
      settings.innerHTML =
        '<div class="rc-section-title">' + U.esc(RC.i18n.t("sstv.history.receive_mode")) + "</div>";
      var modeSeg = U.el("div", { class: "rc-segmented image-receive-mode" });
      settings.appendChild(modeSeg);
      var modeHint = U.el("div", { class: "image-hint" });
      modeHint.textContent = RC.i18n.t("sstv.history.receive_mode_hint");
      settings.appendChild(modeHint);
      wrap.appendChild(settings);

      var list = U.el("div", { class: "image-history-list" });
      wrap.appendChild(list);

      function renderReceiveMode() {
        modeSeg.innerHTML = "";
        RECEIVE_MODES.forEach(function (item) {
          var button = U.el("button", {
            "aria-pressed": String(receiveMode === item.id),
            text: RC.i18n.t(item.key)
          });
          button.addEventListener("click", function () {
            if (receiveMode === item.id) return;
            receiveMode = item.id;
            renderReceiveMode();
            ctx.bridge.call("sstv.settings.set", { receiveMode: receiveMode })
              .then(function (res) {
                if (res && res.receiveMode) receiveMode = res.receiveMode;
                renderReceiveMode();
                ctx.toast(RC.i18n.t("sstv.history.receive_mode_saved"));
              })
              .catch(function (err) { ctx.toast(err.message || err.code); });
          });
          modeSeg.appendChild(button);
        });
      }

      function renderItem(item) {
        var row = U.el("button", { class: "image-history-row" });
        var thumb = item.deleted || !item.mediaUrl
          ? '<span class="image-history-thumb is-missing">' + U.icon("image", 22) + "</span>"
          : '<span class="image-history-thumb"><img src="' + U.esc(item.mediaUrl) + '" alt=""></span>';
        row.innerHTML = thumb +
          '<span class="image-history-main">' +
            '<b>' + U.esc(modeLabel(item.mode)) +
            (item.complete === false
              ? ' <em class="image-badge-incomplete">' +
                U.esc(RC.i18n.t("sstv.image.incomplete")) + "</em>"
              : "") + "</b>" +
            "<span>" + U.esc(item.direction === "tx"
              ? RC.i18n.t("sstv.history.tx")
              : (item.callsign || RC.i18n.t("sstv.history.unknown"))) + "</span>" +
          "</span>" +
          '<span class="image-history-side">' +
            '<span>' + U.esc(U.fmtTime(item.timestamp)) + "</span>" +
            (item.deleted ? '<em>' + U.esc(RC.i18n.t("sstv.image.deleted")) + "</em>" : "") +
          "</span>";
        row.addEventListener("click", function () {
          if (item.deleted || !item.mediaUrl) {
            ctx.toast(RC.i18n.t("sstv.image.deleted"));
            return;
          }
          ctx.navigate("image-viewer", {
            source: "history",
            imageId: item.id,
            mediaUrl: item.mediaUrl,
            mode: item.mode
          });
        });
        U.longPress(row, function (event) {
          ctx.openMenu([{
            icon: "trash",
            text: RC.i18n.t("sstv.image.delete"),
            danger: true,
            onClick: function () { deleteItem(item); }
          }], { x: event.clientX, y: event.clientY });
        });
        return row;
      }

      function deleteItem(item) {
        ctx.confirm({
          title: RC.i18n.t("sstv.image.delete"),
          message: RC.i18n.t("sstv.image.delete_confirm"),
          confirmText: RC.i18n.t("sstv.image.delete"),
          cancelText: RC.i18n.t("sstv.preview.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return ctx.bridge.call("sstv.history.delete", { id: item.id }).then(function () {
            items = items.filter(function (entry) { return entry.id !== item.id; });
            total = Math.max(0, total - 1);
            render();
            ctx.toast(RC.i18n.t("web.toast.deleted"));
          });
        }).catch(function (err) { ctx.toast(err.message || err.code); });
      }

      function render() {
        list.innerHTML = "";
        if (!items.length) {
          list.appendChild(U.el("div", {
            class: "rc-empty",
            html: '<div class="rc-empty-icon">' + U.icon("image", 30) + "</div>" +
              '<div class="rc-empty-title">' + U.esc(RC.i18n.t("sstv.history.empty")) + "</div>"
          }));
          return;
        }
        items.forEach(function (item) { list.appendChild(renderItem(item)); });
        if (items.length < total) {
          var more = U.el("button", {
            class: "rc-btn rc-btn-block image-history-more",
            text: RC.i18n.t("sstv.history.load_more")
          });
          more.addEventListener("click", function () { load(true); });
          list.appendChild(more);
        }
      }

      function load(append) {
        if (loading) return;
        loading = true;
        var offset = append ? items.length : 0;
        ctx.bridge.call("sstv.history.list", { limit: PAGE_SIZE, offset: offset })
          .then(function (res) {
            if (!alive) return;
            var batch = (res && res.items) || [];
            total = res && typeof res.total === "number" ? res.total : batch.length;
            items = append ? items.concat(batch) : batch;
            render();
          })
          .catch(function (err) {
            if (alive) ctx.toast(err.message || err.code);
          })
          .then(function () {
            loading = false;
          });
      }

      ctx.bridge.call("sstv.settings.get").then(function (res) {
        if (!alive) return;
        receiveMode = (res && res.receiveMode) || "auto";
        renderReceiveMode();
      }).catch(function () {
        renderReceiveMode();
      });

      render();
      load(false);

      return {
        el: wrap,
        onResume: function () { load(false); },
        onLeave: function () { alive = false; }
      };
    }
  });
})(window);
