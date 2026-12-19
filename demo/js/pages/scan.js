/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/scan.js —— 扫码入口、原生事件收口与扫码结果浮层
 *
 * Web 只负责入口、结果与错误提示；相机采集与协议解码在原生。
 * 新增协议不改这里的方法/事件，只需补 scan.protocol.* 文案。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  var PROTOCOL_KEYS = {
    plain: "scan.protocol.plain",
    rcqr1: "scan.protocol.rcqr1",
    ur: "scan.protocol.ur",
    bbqr: "scan.protocol.bbqr"
  };

  var active = null;

  function protocolLabel(protocol) {
    return RC.i18n.t(PROTOCOL_KEYS[protocol] || "scan.protocol.unknown");
  }

  function stateMessage(payload) {
    var reason = payload && payload.reason;
    switch (reason) {
      case "permissionDenied": return RC.i18n.t("scan.error.permission");
      case "cameraUnavailable": return RC.i18n.t("scan.error.camera");
      case "timeout": return RC.i18n.t("scan.error.timeout");
      case "crcMismatch": return RC.i18n.t("scan.error.crc");
      case "invalidPayload": return RC.i18n.t("scan.error.invalid");
      case "unsupportedProtocol":
        return RC.i18n.t("scan.error.unsupported_protocol", {
          protocol: protocolLabel(payload.protocol)
        });
      default: return RC.i18n.t("scan.error.failed");
    }
  }

  function showStateError(payload) {
    RC.shell.alert({
      title: RC.i18n.t("scan.error.title"),
      message: stateMessage(payload),
      confirmText: RC.i18n.t("scan.ok")
    });
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy") ? resolve() : reject(new Error("copy failed"));
      } catch (err) {
        reject(err);
      } finally {
        document.body.removeChild(textarea);
      }
    });
  }

  function openResult(payload) {
    if (!payload || (payload.payloadType !== "text" && payload.payloadType !== "card")) {
      RC.shell.alert({
        title: RC.i18n.t("scan.error.title"),
        message: RC.i18n.t("scan.result.unsupported"),
        confirmText: RC.i18n.t("scan.ok")
      });
      return;
    }
    RC.shell.openSheet("scan-result", { result: payload });
  }

  /** 开始扫码；返回 Promise，结果到达时 resolve，取消时 resolve(null)，失败时 reject。 */
  function start() {
    if (active) return active.promise;
    if (!RC.bridge.supports("scan.start")) {
      return Promise.reject({ code: "CAPABILITY_ABSENT", message: "当前版本不支持扫码" });
    }

    var resolveFn;
    var rejectFn;
    var promise = new Promise(function (resolve, reject) {
      resolveFn = resolve;
      rejectFn = reject;
    });

    var offResult = RC.bridge.on("scan.onResult", function (payload) {
      finish();
      openResult(payload);
      resolveFn(payload);
    });
    var offState = RC.bridge.on("scan.onState", function (payload) {
      if (payload && payload.state === "failed") {
        finish();
        showStateError(payload);
        rejectFn({ code: payload.reason || "SCAN_FAILED", message: stateMessage(payload) });
        return;
      }
      finish();
      resolveFn(null);
    });

    function finish() {
      if (!active) return;
      var current = active;
      active = null;
      current.offResult();
      current.offState();
    }

    active = {
      promise: promise,
      offResult: offResult,
      offState: offState,
      finish: finish
    };

    RC.bridge.call("scan.start", {}).catch(function (err) {
      finish();
      RC.bridge.call("scan.stop", {}).catch(function () {});
      RC.shell.toast(err.message || err.code || RC.i18n.t("scan.error.failed"));
      rejectFn(err);
    });

    return promise;
  }

  RC.scan = {
    start: start,
    protocolLabel: protocolLabel
  };

  RC.shell.register({
    id: "scan-result",
    kind: "sheet",
    title: "scan.result.title",

    mount: function (ctx) {
      var result = ctx.params.result || {};
      var root = U.el("div", { class: "scan-result" });
      root.appendChild(U.sheetHead(RC.i18n.t("scan.result.title"), function () {
        ctx.closeOverlay();
      }));

      var meta = U.el("div", { class: "scan-result-meta" });
      meta.appendChild(U.el("span", {
        class: "rc-badge rc-badge-phase2",
        text: protocolLabel(result.protocol)
      }));
      meta.appendChild(U.el("span", {
        class: "scan-result-size",
        text: RC.i18n.t("scan.result.size", { n: result.bytes || 0 })
      }));
      if (result.kind === "multi") {
        meta.appendChild(U.el("span", {
          class: "scan-result-size",
          text: RC.i18n.t("scan.result.frames", { n: result.frames || 0 })
        }));
      }
      root.appendChild(meta);

      if (result.payloadType === "text") {
        root.appendChild(U.el("div", {
          class: "scan-result-text",
          text: result.text || ""
        }));
      } else if (result.payloadType === "card") {
        var card = result.card || {};
        var cardContact = {
          callsign: card.callsign || "",
          nickname: card.nickname || "",
          avatarEmoji: card.avatarEmoji || ""
        };
        var cardBox = U.el("div", { class: "card-bubble" });
        cardBox.innerHTML =
          '<div class="card-bubble-head">' +
            RC.contacts.avatarHtml(cardContact, "lg", "card-bubble-avatar") +
            '<div class="card-bubble-main">' +
              '<div class="card-bubble-name">' +
                U.esc(RC.contacts.displayName(cardContact, cardContact.callsign)) + "</div>" +
              '<div class="card-bubble-callsign">' + U.esc(cardContact.callsign) + "</div>" +
              '<div class="card-bubble-label">' +
                U.esc(RC.i18n.t("cards.bubble.label")) + "</div>" +
            "</div>" +
          "</div>";
        root.appendChild(cardBox);

        var saveCard = U.el("button", {
          class: "rc-btn rc-btn-primary",
          text: RC.i18n.t("cards.bubble.save")
        });
        saveCard.addEventListener("click", function () {
          saveCard.setAttribute("disabled", "disabled");
          RC.contacts.saveCard(cardContact).then(function (res) {
            var preserved = res && res.preserved;
            var kept = preserved && (preserved.nickname || preserved.avatarEmoji);
            saveCard.removeAttribute("disabled");
            ctx.toast(RC.i18n.t(kept ? "cards.bubble.preserved" : "cards.bubble.saved"));
            RC.contacts.load().catch(function () {});
          }).catch(function (err) {
            saveCard.removeAttribute("disabled");
            ctx.toast(err.message || err.code);
          });
        });
        root.appendChild(saveCard);
      } else {
        root.appendChild(U.el("div", {
          class: "scan-result-unsupported",
          text: RC.i18n.t("scan.result.unsupported")
        }));
      }

      var actions = U.el("div", { class: "scan-result-actions" });

      if (result.payloadType === "text") {
        var copy = U.el("button", {
          class: "rc-btn rc-btn-primary",
          text: RC.i18n.t("scan.result.copy")
        });
        copy.addEventListener("click", function () {
          copyText(result.text || "").then(function () {
            ctx.toast(RC.i18n.t("scan.result.copied"));
          }).catch(function () {
            ctx.toast(RC.i18n.t("scan.error.failed"));
          });
        });
        actions.appendChild(copy);

        if (U.isHttpUrl(result.text)) {
          var open = U.el("button", {
            class: "rc-btn",
            text: RC.i18n.t("scan.result.open")
          });
          open.addEventListener("click", function () {
            ctx.confirm({
              title: RC.i18n.t("scan.result.open.title"),
              message: RC.i18n.t("scan.result.open.message"),
              confirmText: RC.i18n.t("scan.result.open.ok"),
              cancelText: RC.i18n.t("scan.cancel")
            }).then(function (ok) {
              if (!ok) return;
              RC.bridge.call("ui.openUrl", { url: String(result.text).trim() }).catch(function (err) {
                ctx.toast(err.message || err.code);
              });
            });
          });
          actions.appendChild(open);
        }
      }

      var rescan = U.el("button", {
        class: "rc-btn",
        text: RC.i18n.t("scan.result.rescan")
      });
      rescan.addEventListener("click", function () {
        ctx.closeOverlay();
        start().catch(function () {});
      });
      actions.appendChild(rescan);

      root.appendChild(actions);
      return { el: root };
    }
  });
})(window);
