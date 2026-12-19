/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/qr-generator.js —— 实验功能：生成长文本 RCQR1 闪烁二维码
 *
 * 只用于调试扫码接收；内容不会发送、不会落库。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  function numberInput(value, min, max) {
    return U.el("input", {
      class: "rc-input qrgen-number",
      type: "number",
      min: String(min),
      max: String(max),
      value: String(value)
    });
  }

  function readNumber(input, fallback, min, max) {
    var value = Number(input.value);
    if (!isFinite(value)) return fallback;
    return Math.max(min, Math.min(max, Math.round(value)));
  }

  var GIF_MAX_BYTES = 16 * 1024 * 1024;

  /** 把一帧 RCQR1 文本画到 canvas；返回画布与尺寸。 */
  function drawQrFrame(frame, cellSize, margin) {
    var qr = global.qrcode(0, "M");
    qr.addData(frame);
    qr.make();

    var count = qr.getModuleCount();
    var size = (count + margin * 2) * cellSize;
    var canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    var context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size, size);
    context.fillStyle = "#000";
    for (var row = 0; row < count; row++) {
      for (var column = 0; column < count; column++) {
        if (!qr.isDark(row, column)) continue;
        context.fillRect(
          (column + margin) * cellSize,
          (row + margin) * cellSize,
          cellSize,
          cellSize
        );
      }
    }
    return { canvas: canvas, size: size, context: context };
  }

  function pngBase64(frame) {
    var rendered = drawQrFrame(frame, 8, 4);
    return rendered.canvas.toDataURL("image/png").split(",")[1];
  }

  function bytesToBase64(bytes) {
    var binary = "";
    var chunk = 0x8000;
    for (var index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
    }
    return btoa(binary);
  }

  /** 逐帧编码 GIF，避免一次性占用主线程。 */
  function gifBytes(frames, fps, onProgress, isCancelled) {
    return new Promise(function (resolve, reject) {
      var encoder = global.gifenc && global.gifenc.GIFEncoder;
      if (!encoder) {
        reject({ code: "ENCODER_MISSING" });
        return;
      }

      var gif = global.gifenc.GIFEncoder();
      var palette = [[255, 255, 255], [0, 0, 0]];
      var delay = Math.max(20, Math.round(1000 / Math.max(2, Math.min(10, fps))));
      var index = 0;

      function step() {
        if (isCancelled && isCancelled()) {
          reject({ code: "CANCELLED" });
          return;
        }
        try {
          var rendered = drawQrFrame(frames[index], 5, 4);
          var data = rendered.context.getImageData(0, 0, rendered.size, rendered.size).data;
          var indexed = global.gifenc.applyPalette(data, palette);
          gif.writeFrame(indexed, rendered.size, rendered.size, {
            palette: palette,
            delay: delay,
            repeat: 0
          });
          index += 1;
          if (onProgress) onProgress(index, frames.length);
          if (index < frames.length) {
            setTimeout(step, 0);
            return;
          }
          gif.finish();
          var bytes = gif.bytes();
          if (bytes.length > GIF_MAX_BYTES) {
            reject({ code: "TOO_LARGE" });
            return;
          }
          resolve(bytes);
        } catch (err) {
          reject(err);
        }
      }

      step();
    });
  }

  RC.shell.register({
    id: "qr-generator",
    title: "qrgen.title",

    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var section = U.el("section", { class: "rc-section" });
      var card = U.el("div", { class: "rc-card qrgen-card" });

      var label = U.el("div", { class: "rc-section-sub", text: ctx.t("qrgen.input") });
      var textarea = U.el("textarea", {
        class: "rc-input qrgen-input",
        placeholder: ctx.t("qrgen.placeholder"),
        rows: "8"
      });

      var row = U.el("div", { class: "qrgen-row" });
      var fpsInput = numberInput(6, 2, 10);
      var chunkInput = numberInput(120, 40, 120);
      var fpsField = U.el("label", { class: "qrgen-field" });
      fpsField.appendChild(U.el("span", { text: ctx.t("qrgen.fps") }));
      fpsField.appendChild(fpsInput);
      var chunkField = U.el("label", { class: "qrgen-field" });
      chunkField.appendChild(U.el("span", { text: ctx.t("qrgen.chunk") }));
      chunkField.appendChild(chunkInput);
      U.append(row, [fpsField, chunkField]);

      var status = U.el("div", { class: "qrgen-status" });
      var generate = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        text: ctx.t("qrgen.generate")
      });
      var hint = U.el("div", { class: "rc-section-sub qrgen-hint", text: ctx.t("qrgen.hint") });

      function currentFrames() {
        return RC.qrEncode.buildFrames(textarea.value, readNumber(chunkInput, 120, 40, 120));
      }

      function updateStatus() {
        var text = textarea.value;
        if (!text.trim()) {
          status.textContent = "";
          return;
        }
        var result = currentFrames();
        if (result.error === "tooLong") {
          status.textContent = ctx.t("qrgen.tooLong", { n: RC.qrEncode.MAX_BYTES });
          status.classList.add("is-error");
          return;
        }
        status.classList.remove("is-error");
        status.textContent = ctx.t("qrgen.bytes", { n: result.bytes }) + " · " +
          ctx.t("qrgen.frames", { n: result.total });
      }

      textarea.addEventListener("input", updateStatus);
      chunkInput.addEventListener("change", updateStatus);
      chunkInput.addEventListener("input", updateStatus);

      generate.addEventListener("click", function () {
        if (!textarea.value.trim()) {
          ctx.toast(ctx.t("qrgen.empty"));
          return;
        }
        var result = currentFrames();
        if (result.error === "tooLong") {
          ctx.toast(ctx.t("qrgen.tooLong", { n: RC.qrEncode.MAX_BYTES }));
          return;
        }
        if (result.error) {
          ctx.toast(ctx.t("qrgen.failed"));
          return;
        }
        ctx.openSheet("qr-flash", {
          text: textarea.value,
          fps: readNumber(fpsInput, 6, 2, 10),
          chunk: readNumber(chunkInput, 120, 40, 120)
        });
      });

      U.append(card, [label, textarea, row, status, generate, hint]);
      section.appendChild(card);
      wrap.appendChild(section);
      return { el: wrap };
    }
  });

  RC.shell.register({
    id: "qr-flash",
    kind: "sheet",

    mount: function (ctx) {
      var text = (ctx.params && ctx.params.text) || "";
      var fps = Number(ctx.params && ctx.params.fps) || 6;
      var chunk = Number(ctx.params && ctx.params.chunk) || 120;
      var type = (ctx.params && ctx.params.type) || "text";
      var caption = (ctx.params && ctx.params.caption) || "";
      var result = RC.qrEncode.buildFrames(text, chunk, type);

      var root = U.el("div", { class: "qr-flash" });
      root.appendChild(ctx.sheetHead(
        (ctx.params && ctx.params.title) || ctx.t("qrgen.flash.title"),
        function () { ctx.closeOverlay(); }
      ));

      if (result.error || typeof global.qrcode !== "function") {
        root.appendChild(U.el("div", {
          class: "qr-flash-error",
          text: result.error === "tooLong"
            ? ctx.t("qrgen.tooLong", { n: RC.qrEncode.MAX_BYTES })
            : ctx.t("qrgen.encoderMissing")
        }));
        return { el: root };
      }

      var image = U.el("img", { class: "qr-flash-image", alt: "" });
      var meta = U.el("div", { class: "qr-flash-meta" });
      var pause = U.el("button", { class: "rc-btn", text: ctx.t("qrgen.pause") });
      var close = U.el("button", { class: "rc-btn", text: ctx.t("qrgen.close") });
      var actions = U.el("div", { class: "qr-flash-actions" });
      var share = null;
      // 名片二维码只用于当面扫，不提供图片导出
      if (type === "text" && RC.bridge.supports("ui.shareFile")) {
        share = U.el("button", { class: "rc-btn rc-btn-primary", text: ctx.t("qrgen.share") });
        actions.appendChild(share);
      }
      U.append(actions, [pause, close]);

      var index = 0;
      var timer = null;
      var playing = true;
      var sharing = false;
      var disposed = false;

      function sendShare(filename, mimeType, dataBase64) {
        return RC.bridge.call("ui.shareFile", {
          filename: filename,
          mimeType: mimeType,
          dataBase64: dataBase64
        });
      }

      function shareQr() {
        if (!share || sharing) return;
        sharing = true;
        share.disabled = true;
        share.textContent = ctx.t("qrgen.sharing");

        function done() {
          if (disposed) return;
          sharing = false;
          share.disabled = false;
          share.textContent = ctx.t("qrgen.share");
        }

        function failed(err) {
          if (disposed) return;
          if (err && err.code === "TOO_LARGE") {
            ctx.toast(ctx.t("qrgen.share_too_large"));
          } else if (err && err.code === "ENCODER_MISSING") {
            ctx.toast(ctx.t("qrgen.encoderMissing"));
          } else if (err && err.code !== "CANCELLED") {
            ctx.toast((err && (err.message || err.code)) || ctx.t("qrgen.share_failed"));
          }
        }

        if (result.total === 1) {
          sendShare("radiochat-qr.png", "image/png", pngBase64(result.frames[0]))
            .then(function () {
              if (!disposed) ctx.toast(ctx.t("qrgen.share_opened"));
            })
            .catch(failed)
            .then(done);
          return;
        }

        gifBytes(result.frames, fps, function (doneFrames, total) {
          if (disposed || !share) return;
          share.textContent = ctx.t("qrgen.sharing_progress", { i: doneFrames, n: total });
        }, function () { return disposed; })
          .then(function (bytes) {
            if (disposed) return null;
            return sendShare("radiochat-qr.gif", "image/gif", bytesToBase64(bytes));
          })
          .then(function (resultValue) {
            if (!disposed && resultValue) ctx.toast(ctx.t("qrgen.share_opened"));
          })
          .catch(failed)
          .then(done);
      }

      if (share) share.addEventListener("click", shareQr);

      function render() {
        var qr = global.qrcode(0, "M");
        qr.addData(result.frames[index]);
        qr.make();
        image.src = qr.createDataURL(8, 4);
        meta.textContent = ctx.t("qrgen.current", { i: index + 1, n: result.total });
      }

      function tick() {
        index = (index + 1) % result.total;
        render();
      }

      function start() {
        if (timer || result.total <= 1) return;
        timer = setInterval(tick, 1000 / Math.max(2, Math.min(10, fps)));
      }

      function stop() {
        if (!timer) return;
        clearInterval(timer);
        timer = null;
      }

      pause.addEventListener("click", function () {
        playing = !playing;
        if (playing) {
          start();
          pause.textContent = ctx.t("qrgen.pause");
        } else {
          stop();
          pause.textContent = ctx.t("qrgen.resume");
        }
      });

      close.addEventListener("click", function () { ctx.closeOverlay(); });

      render();
      start();

      var nodes = [image];
      if (caption) {
        nodes.push(U.el("div", { class: "qr-flash-caption", text: caption }));
      }
      nodes.push(meta, actions);
      U.append(root, nodes);
      if (share) {
        root.appendChild(U.el("div", { class: "qr-flash-hint", text: ctx.t("qrgen.share_hint") }));
      }
      return {
        el: root,
        onLeave: function () {
          disposed = true;
          stop();
        }
      };
    }
  });
})(window);
