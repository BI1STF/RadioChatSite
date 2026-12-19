/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/audio.js —— 增益校准向导
 *
 * 音频参数已并入「设置 → 设备与音频」；本文件只保留校准 Sheet。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  // ============================================================
  // 增益校准向导 Sheet（3 步 + 完成）
  // ============================================================

  RC.shell.register({
    id: "calibration",
    kind: "sheet",
    mount: function (ctx) {
      var step = 0;
      var total = 4; // 步骤 1/2/3 + 完成
      var txGain = 0.8;
      var rxGain = 0.8;
      var levelTimer = null;

      var wrap = U.el("div", { class: "calib-wrap" });
      wrap.style.cssText = "display:flex;flex-direction:column;min-height:420px";
      U.append(wrap, [ctx.sheetHead(RC.i18n.t("calibration.title"), function () { ctx.closeOverlay(); })]);

      var dots = U.el("div", { class: "calib-steps" });
      var body = U.el("div", { class: "calib-body" });
      var foot = U.el("div", { class: "calib-foot" });
      U.append(wrap, [dots, body, foot]);

      function renderDots() {
        dots.innerHTML = Array.apply(null, { length: total }).map(function (_, i) {
          return '<span class="calib-step' + (i <= step ? " is-done" : "") + '"></span>';
        }).join("");
      }

      function sliderBlock(label, value, onInput) {
        var box = U.el("div", { class: "calib-slider" });
        box.style.width = "100%";
        box.innerHTML =
          '<div class="rc-slider-head"><span>' + U.esc(label) + "</span>" +
          '<span class="rc-slider-val">' + (value * 100).toFixed(0) + "%</span></div>";
        var range = U.el("input", { class: "rc-slider", type: "range", min: 0, max: 1, step: 0.01, value: value });
        range.addEventListener("input", function () {
          box.querySelector(".rc-slider-val").textContent = (parseFloat(range.value) * 100).toFixed(0) + "%";
          onInput(parseFloat(range.value));
        });
        box.appendChild(range);
        return box;
      }

      // 校准音：第 2 步（TX 校准）进入时开始播放，其余步骤与退出时停止
      var toneOn = false;
      function setTone(on) {
        if (on === toneOn) return;
        toneOn = on;
        ctx.bridge.call("device.calibrationTone", { on: on }).catch(function () {
          toneOn = false;
        });
      }

      // 当前系统音量：只展示不代调，提示用户自己用音量键调到 60% 左右
      var volumeTimer = null;
      function stopVolumePoll() {
        if (volumeTimer) clearInterval(volumeTimer);
        volumeTimer = null;
      }

      function startVolumePoll() {
        stopVolumePoll();
        function apply(volume) {
          var value = body.querySelector(".calib-volume b");
          if (!value) return;
          value.textContent = Math.round((volume || 0) * 100) + "%";
          var row = body.querySelector(".calib-volume");
          if (row) {
            row.setAttribute("data-level", volume > 0.75 ? "high" : volume < 0.4 ? "low" : "ok");
          }
        }
        function poll() {
          ctx.bridge.call("device.route.get").then(function (res) {
            apply(res && typeof res.outputVolume === "number" ? res.outputVolume : 0);
          }).catch(function () {});
        }
        poll();
        volumeTimer = setInterval(poll, 600);
      }

      function startLevel() {
        if (levelTimer) return;
        levelTimer = setInterval(function () {
          var bar = body.querySelector(".level-meter i");
          if (!bar) return;
          bar.style.width = (28 + rxGain * 50 + Math.random() * 12).toFixed(0) + "%";
        }, 220);
      }

      function stopLevel() {
        if (levelTimer) clearInterval(levelTimer);
        levelTimer = null;
      }

      function renderBody() {
        if (step === 0) {
          body.innerHTML =
            '<div class="calib-icon">' + U.icon("plug", 34) + "</div>" +
            '<div class="calib-title">' + U.esc(RC.i18n.t("calibration.step1.title")) + "</div>" +
            '<div class="calib-desc">' + U.esc(RC.i18n.t("calibration.step1.desc")) + "</div>";
        } else if (step === 1) {
          body.innerHTML =
            '<div class="calib-icon is-live">' + U.icon("waveform", 34) + "</div>" +
            '<div class="calib-title">' + U.esc(RC.i18n.t("calibration.step2.title")) + "</div>" +
            '<div class="calib-desc">' + U.esc(RC.i18n.t("calibration.step2.desc")) + "</div>" +
            '<div class="calib-hint">' + U.esc(RC.i18n.t("calibration.step2.hint")) + "</div>" +
            '<div class="calib-volume" data-level="ok">' +
            U.esc(RC.i18n.t("calibration.volume")) + " <b>--%</b> · " +
            U.esc(RC.i18n.t("calibration.volume.hint")) + "</div>";
          body.appendChild(sliderBlock(RC.i18n.t("calibration.tx"), txGain, function (v) { txGain = v; }));
        } else if (step === 2) {
          body.innerHTML =
            '<div class="calib-icon is-live">' + U.icon("mic", 34) + "</div>" +
            '<div class="calib-title">' + U.esc(RC.i18n.t("calibration.step3.title")) + "</div>" +
            '<div class="calib-desc">' + U.esc(RC.i18n.t("calibration.step3.desc")) + "</div>" +
            '<div class="level-label">' + U.esc(RC.i18n.t("calibration.step3.level")) + "</div>" +
            '<div class="level-meter"><i style="width:35%"></i></div>' +
            '<div class="calib-hint">' + U.esc(RC.i18n.t("calibration.step3.hint")) + "</div>";
          body.appendChild(sliderBlock(RC.i18n.t("calibration.rx"), rxGain, function (v) {
            rxGain = v;
            var bar = body.querySelector(".level-meter i");
            bar.style.width = (28 + v * 62).toFixed(0) + "%";
            bar.style.background = v > 0.94 ? "var(--rc-red)" : v > 0.72 ? "var(--rc-orange)" : "var(--rc-green)";
          }));
          startLevel();
        } else {
          body.innerHTML =
            '<div class="calib-icon is-live">' + U.icon("check", 34) + "</div>" +
            '<div class="calib-title">' + U.esc(RC.i18n.t("calibration.complete")) + "</div>" +
            '<div class="calib-desc">' + U.esc(RC.i18n.t("calibration.complete.desc")) + "</div>" +
            '<dl class="station-grid"><dt>' + U.esc(RC.i18n.t("calibration.tx")) + "</dt><dd>" +
            (txGain * 100).toFixed(0) + "%</dd><dt>" + U.esc(RC.i18n.t("calibration.rx")) + "</dt><dd>" +
            (rxGain * 100).toFixed(0) + "%</dd></dl>";
        }
        stopLevel();
        stopVolumePoll();
        if (step === 1) startVolumePoll();
        if (step === 2) startLevel();
      }

      function renderFoot() {
        foot.innerHTML = "";
        var prev = U.el("button", {
          class: "rc-btn rc-btn-block",
          text: RC.i18n.t("calibration.prev"),
          disabled: step === 0 ? "disabled" : null
        });
        var nextText = step === total - 1 ? RC.i18n.t("calibration.done")
          : RC.i18n.t("calibration.next");
        var next = U.el("button", { class: "rc-btn rc-btn-primary rc-btn-block", text: nextText });
        var cancel = U.el("button", { class: "rc-btn rc-btn-block", text: RC.i18n.t("calibration.cancel") });
        prev.addEventListener("click", function () {
          if (step === 0) return;
          step -= 1;
          render();
        });
        next.addEventListener("click", function () {
          if (step >= total - 1) {
            setTone(false);
            ctx.bridge.call("config.set", { values: { txGain: txGain, rxGain: rxGain } }).catch(function () {});
            ctx.closeOverlay();
            ctx.toast(RC.i18n.t("calibration.complete.desc"));
            return;
          }
          step += 1;
          render();
        });
        cancel.addEventListener("click", function () {
          setTone(false);
          ctx.closeOverlay();
        });
        U.append(foot, [prev, cancel, next]);
      }

      function render() {
        renderDots();
        renderBody();
        renderFoot();
        setTone(step === 1);
      }

      render();
      return {
        el: wrap,
        onLeave: function () {
          setTone(false);
          stopLevel();
          stopVolumePoll();
        }
      };
    }
  });
})(window);
