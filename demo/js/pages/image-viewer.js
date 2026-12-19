/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/image-viewer.js —— SSTV 大图查看
 *
 * 保存到相册通过系统分享面板完成，不新增相册写入权限。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  RC.shell.register({
    id: "image-viewer",
    icon: "image",
    title: "sstv.image.view",

    mount: function (ctx) {
      var params = ctx.params || {};
      var mediaUrl = params.mediaUrl;
      var source = params.source === "history" ? "history" : "message";
      var id = params.imageId || params.id;
      // 删除的是图片资源：绑定消息保留并显示「图片已删除」占位
      var imageAssetId = params.imageAssetId || (source === "history" ? id : "");
      var wrap = U.el("div", { class: "image-viewer" });

      if (!mediaUrl) {
        wrap.innerHTML = '<div class="rc-empty"><div class="rc-empty-icon">' +
          U.icon("image", 30) + '</div><div class="rc-empty-title">' +
          U.esc(RC.i18n.t("sstv.image.unavailable")) + "</div></div>";
        return { el: wrap };
      }

      var stage = U.el("div", { class: "image-viewer-stage" });
      stage.innerHTML = '<img src="' + U.esc(mediaUrl) + '" alt="">';
      var meta = U.el("div", { class: "image-viewer-meta" });
      if (params.mode) {
        var key = "sstv.mode." + params.mode;
        var label = RC.i18n.t(key);
        meta.textContent = label === key ? params.mode : label;
      }

      var actions = U.el("div", { class: "image-viewer-actions" });
      function action(icon, labelKey, danger, onClick) {
        var button = U.el("button", {
          class: "rc-btn" + (danger ? " is-danger" : ""),
          html: U.icon(icon, 17) + "<span>" + U.esc(RC.i18n.t(labelKey)) + "</span>"
        });
        button.addEventListener("click", onClick);
        return button;
      }

      var share = action("share", "sstv.image.save", false, function () {
        share.setAttribute("disabled", "disabled");
        ctx.bridge.call("ui.shareFile", {
          filename: "sstv.jpg",
          mimeType: "image/jpeg",
          mediaUrl: mediaUrl
        }).then(function () {
          share.removeAttribute("disabled");
        }).catch(function (err) {
          share.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      });
      var del = action("trash", "sstv.image.delete", true, function () {
        ctx.confirm({
          title: RC.i18n.t("sstv.image.delete"),
          message: RC.i18n.t("sstv.image.delete_confirm"),
          confirmText: RC.i18n.t("sstv.image.delete"),
          cancelText: RC.i18n.t("sstv.preview.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          var call = imageAssetId
            ? ctx.bridge.call("sstv.history.delete", { id: imageAssetId })
            : ctx.bridge.call("chat.delete", { id: id });
          return call.then(function () {
            ctx.toast(RC.i18n.t("web.toast.deleted"));
            ctx.back();
            if (source === "history") RC.shell.refresh();
          });
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      });
      U.append(actions, [share, del]);
      U.append(wrap, [stage, meta, actions]);

      return { el: wrap };
    }
  });
})(window);
