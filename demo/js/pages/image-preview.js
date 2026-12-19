/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/image-preview.js —— SSTV 图片预览与发送
 *
 * 预览与发射共用同一处理结果：Web 只改模式/裁剪/叠加参数，
 * 原生 `sstv.preview` 生成最终图片，`chat.sendImage` 直接复用。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  function modeText(mode) {
    var key = "sstv.mode." + mode.id;
    var text = RC.i18n.t(key);
    return text === key ? mode.name || mode.id : text;
  }

  function durationText(ms) {
    return RC.i18n.t("sstv.duration", { seconds: Math.round((ms || 0) / 1000) });
  }

  RC.shell.register({
    id: "image-preview",
    icon: "image",
    title: "sstv.preview.title",

    mount: function (ctx) {
      var params = ctx.params || {};
      var token = params.token;
      var addressee = RC.session.target() || params.callsign || "";
      var modes = [];
      var state = {
        mode: "robot36",
        fit: "fit",
        overlay: true,
        controlMessage: true
      };
      var preview = null;
      var busy = false;
      var alive = true;

      var wrap = U.el("div", { class: "rc-scrollpad image-preview" });
      var stage = U.el("div", { class: "image-preview-stage" });
      var info = U.el("div", { class: "image-preview-info" });
      var form = U.el("div", { class: "image-preview-form" });
      var footer = U.el("div", { class: "image-preview-foot" });
      U.append(wrap, [stage, info, form, footer]);

      if (!token) {
        wrap.innerHTML = '<div class="rc-empty"><div class="rc-empty-icon">' +
          U.icon("alert", 30) + '</div><div class="rc-empty-title">' +
          U.esc(RC.i18n.t("sstv.image.unavailable")) + "</div></div>";
        return { el: wrap };
      }

      function sectionTitle(text) {
        return U.el("div", { class: "rc-section-title", text: text });
      }

      function renderModes() {
        var group = U.el("div", { class: "image-mode-grid" });
        modes.forEach(function (mode) {
          var button = U.el("button", {
            class: "image-mode" + (state.mode === mode.id ? " is-active" : ""),
            "aria-pressed": String(state.mode === mode.id)
          });
          button.innerHTML =
            '<b>' + U.esc(modeText(mode)) + "</b>" +
            '<span>' + mode.width + "×" + mode.height + "</span>" +
            '<em>' + U.esc(durationText(mode.durationMs)) + "</em>";
          button.addEventListener("click", function () {
            if (state.mode === mode.id) return;
            state.mode = mode.id;
            renderModes();
            refreshPreview();
          });
          group.appendChild(button);
        });
        return group;
      }

      function toggleRow(labelKey, checked, onChange) {
        var row = U.el("div", { class: "image-toggle" });
        row.innerHTML = '<span>' + U.esc(RC.i18n.t(labelKey)) + "</span>";
        var on = !!checked;
        var toggle = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": RC.i18n.t(labelKey),
          "aria-checked": String(on)
        });
        toggle.addEventListener("click", function () {
          on = !on;
          toggle.setAttribute("aria-checked", String(on));
          onChange(on);
        });
        row.appendChild(toggle);
        return row;
      }

      function renderForm() {
        form.innerHTML = "";
        form.appendChild(sectionTitle(RC.i18n.t("sstv.preview.mode")));
        form.appendChild(renderModes());

        form.appendChild(sectionTitle(RC.i18n.t("sstv.preview.fit")));
        var fitSeg = U.el("div", { class: "rc-segmented" });
        [["fit", "sstv.fit.fit"], ["fill", "sstv.fit.fill"]].forEach(function (item) {
          var button = U.el("button", {
            "aria-pressed": String(state.fit === item[0]),
            text: RC.i18n.t(item[1])
          });
          button.addEventListener("click", function () {
            if (state.fit === item[0]) return;
            state.fit = item[0];
            Array.prototype.forEach.call(fitSeg.children, function (child) {
              child.setAttribute("aria-pressed", String(child === button));
            });
            refreshPreview();
          });
          fitSeg.appendChild(button);
        });
        form.appendChild(fitSeg);

        form.appendChild(sectionTitle(RC.i18n.t("sstv.preview.options")));
        form.appendChild(toggleRow("sstv.overlay.label", state.overlay, function (checked) {
          state.overlay = checked;
          refreshPreview();
        }));
        form.appendChild(toggleRow("sstv.control.label", state.controlMessage, function (checked) {
          state.controlMessage = checked;
        }));

        var warning = U.el("div", { class: "image-warning" });
        warning.textContent = addressee
          ? RC.i18n.t("sstv.warning.private")
          : RC.i18n.t("sstv.warning.broadcast");
        form.appendChild(warning);

        var channel = U.el("div", { class: "image-hint" });
        channel.textContent = RC.i18n.t("sstv.warning.channel");
        form.appendChild(channel);
      }

      function renderInfo() {
        if (!preview) {
          info.innerHTML = "";
          return;
        }
        var spec = modes.filter(function (mode) { return mode.id === state.mode; })[0];
        var seconds = Math.round((preview.durationMs || (spec && spec.durationMs) || 0) / 1000);
        info.innerHTML =
          '<div class="image-info-line"><span>' + U.esc(RC.i18n.t("sstv.preview.resolution")) +
          "</span><b>" + (preview.width || 0) + "×" + (preview.height || 0) + "</b></div>" +
          '<div class="image-info-line"><span>' + U.esc(RC.i18n.t("sstv.preview.duration")) +
          "</span><b>" + seconds + "s</b></div>" +
          (seconds > 60
            ? '<div class="image-tot">' + U.esc(RC.i18n.t("sstv.warning.tot")) + "</div>"
            : "");
      }

      function refreshPreview() {
        preview = null;
        stage.innerHTML = '<div class="image-loading">' + U.esc(RC.i18n.t("sstv.preview.loading")) + "</div>";
        ctx.bridge.call("sstv.preview", {
          token: token,
          mode: state.mode,
          fit: state.fit,
          overlay: state.overlay
        }).then(function (res) {
          if (!alive) return;
          preview = res;
          stage.innerHTML = '<img src="' + U.esc(res.mediaUrl) + '" alt="">';
          renderInfo();
        }).catch(function (err) {
          if (!alive) return;
          stage.innerHTML = '<div class="rc-empty"><div class="rc-empty-icon">' +
            U.icon("alert", 30) + '</div><div class="rc-empty-title">' +
            U.esc(err.message || err.code) + "</div></div>";
        });
      }

      function renderFooter() {
        footer.innerHTML = "";
        var cancel = U.el("button", {
          class: "rc-btn rc-btn-block",
          text: RC.i18n.t("sstv.preview.cancel")
        });
        cancel.addEventListener("click", function () { ctx.back(); });
        var send = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block",
          text: RC.i18n.t("sstv.preview.send")
        });
        send.addEventListener("click", function () { sendImage(send); });
        U.append(footer, [cancel, send]);
      }

      function sendImage(button, force) {
        if (busy) return;
        if ((RC.shell.station().linkMode || "audio") !== "audio") {
          ctx.toast(RC.i18n.t("sstv.link_required"));
          return;
        }
        busy = true;
        button.setAttribute("disabled", "disabled");
        ctx.bridge.call("chat.sendImage", {
          token: token,
          addressee: addressee,
          mode: state.mode,
          overlay: state.overlay,
          controlMessage: state.controlMessage,
          force: !!force
        }).then(function (res) {
          busy = false;
          button.removeAttribute("disabled");
          if (res && res.status === "channelBusy") {
            ctx.confirm({
              title: RC.i18n.t("sstv.channel.title"),
              message: RC.i18n.t("sstv.channel.message"),
              confirmText: RC.i18n.t("sstv.channel.confirm"),
              cancelText: RC.i18n.t("sstv.preview.cancel")
            }).then(function (ok) {
              if (ok) sendImage(button, true);
            });
            return;
          }
          ctx.toast(RC.i18n.t("sstv.preview.sent"));
          ctx.back();
        }).catch(function (err) {
          busy = false;
          button.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      }

      renderFooter();
      ctx.bridge.call("sstv.modes").then(function (res) {
        if (!alive) return;
        modes = (res && res.modes) || [];
        renderForm();
        refreshPreview();
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
      });

      return {
        el: wrap,
        onLeave: function () { alive = false; }
      };
    }
  });
})(window);
