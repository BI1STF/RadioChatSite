/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/aprs-passcode.js —— 实验功能：APRS-IS 校验码计算
 *
 * 计算本身由原生完成（aprs.passcode.compute），Web 不维护第二套算法；
 * 页面只显示结果，不写入日志、不提供分享导出。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text);
    }
    return Promise.reject(new Error("clipboard unavailable"));
  }

  RC.shell.register({
    id: "aprs-passcode",
    icon: "key",
    title: "aprsPasscode.title",

    mount: function (ctx) {
      var config = {};
      var aprs = null;
      var callsign = "";
      var passcode = "";
      var declared = false;
      var experimentalEnabled = false;
      // 配置与声明快照都到齐后，未声明时自动弹出声明弹窗
      var loaded = { config: false, aprs: false };
      var declarePrompted = false;
      var wrap = U.el("div", { class: "rc-scrollpad" });

      function syncCompute() {
        var btn = wrap.querySelector("[data-compute]");
        if (!btn) return;
        btn.disabled = !(experimentalEnabled && declared && !!callsign);
      }

      function normalize(value) {
        return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      }

      function openDeclareSheet() {
        ctx.openSheet("aprs-license-declare", {
          onConfirmed: function () {
            declared = true;
            render();
          }
        });
      }

      function promptDeclare() {
        if (declarePrompted || !loaded.config || !loaded.aprs) return;
        if (declared || !config.experimentalEnabled) return;
        declarePrompted = true;
        openDeclareSheet();
      }

      function compute() {
        var call = normalize(callsign);
        if (!call) {
          ctx.toast(ctx.t("aprsPasscode.invalid"));
          return;
        }
        if (!declared) {
          openDeclareSheet();
          return;
        }
        ctx.bridge.call("aprs.passcode.compute", { callsign: call }).then(function (res) {
          passcode = res && res.passcode != null ? String(res.passcode) : "";
          render();
        }).catch(function (err) {
          ctx.toast(err.message || err.code || ctx.t("aprsPasscode.failed"));
        });
      }

      function revokeDeclaration() {
        ctx.confirm({
          title: ctx.t("aprsPasscode.revoke"),
          message: ctx.t("aprsPasscode.revoke_confirm"),
          confirmText: ctx.t("aprsPasscode.revoke"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return ctx.bridge.call("aprs.license.revoke", {}).then(function () {
            declared = false;
            passcode = "";
            // 撤销后不再自动弹声明窗，由用户从声明行主动打开
            declarePrompted = true;
            render();
            ctx.toast(ctx.t("aprsPasscode.revoked"));
          });
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function buildDeclareRow() {
        var card = U.el("div", { class: "rc-card" });
        var row = U.el("button", { class: "rc-row", type: "button" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon("doc", 18) +
          "<span>" + U.esc(ctx.t("aprsPasscode.declare_title")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-sub">' +
          U.esc(ctx.t("aprsPasscode.declare_pending")) + "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        row.addEventListener("click", openDeclareSheet);
        card.appendChild(row);
        return card;
      }

      function render() {
        wrap.innerHTML = "";
        var experimental = !!config.experimentalEnabled;
        experimentalEnabled = experimental;

        var section = U.el("section", { class: "rc-section" });
        if (!declared) section.appendChild(buildDeclareRow());

        var card = U.el("div", { class: "rc-card" });
        var input = U.el("input", {
          class: "rc-input",
          value: callsign,
          placeholder: ctx.t("aprsPasscode.callsign_hint"),
          inputmode: "text",
          autocapitalize: "characters"
        });
        input.addEventListener("input", function () {
          callsign = normalize(input.value);
          input.value = callsign;
          syncCompute();
        });
        var inputRow = U.el("div", { class: "rc-row" });
        inputRow.innerHTML = '<div class="rc-row-label">' + U.icon("person", 18) +
          "<span>" + U.esc(ctx.t("aprsPasscode.callsign")) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        inputRow.appendChild(input);
        card.appendChild(inputRow);

        var actions = U.el("div", { class: "aprs-passcode-actions" });
        var computeBtn = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block",
          text: ctx.t("aprsPasscode.compute"),
          "data-compute": "1"
        });
        computeBtn.disabled = !(experimental && declared && !!callsign);
        computeBtn.addEventListener("click", compute);
        actions.appendChild(computeBtn);

        if (declared) {
          var revokeBtn = U.el("button", {
            class: "rc-btn rc-btn-danger rc-btn-block",
            type: "button",
            text: ctx.t("aprsPasscode.revoke")
          });
          revokeBtn.addEventListener("click", revokeDeclaration);
          actions.appendChild(revokeBtn);
        }
        card.appendChild(actions);
        section.appendChild(card);

        section.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: ctx.t("aprsPasscode.notice")
        }));
        if (!declared) {
          section.appendChild(U.el("div", {
            class: "rc-section-footer",
            text: ctx.t("aprsPasscode.declare_hint")
          }));
        }
        if (!experimental) {
          section.appendChild(U.el("div", {
            class: "rc-section-footer",
            text: ctx.t("aprsPasscode.need_experimental")
          }));
        }
        wrap.appendChild(section);

        if (passcode) {
          var resultSection = U.el("section", { class: "rc-section" });
          var resultCard = U.el("div", { class: "rc-card" });
          var result = U.el("div", { class: "aprs-result" });
          result.innerHTML = '<span class="aprs-result-value">' + U.esc(passcode) + "</span>";
          var copy = U.el("button", { class: "rc-btn", text: ctx.t("aprsPasscode.copy") });
          copy.addEventListener("click", function () {
            copyText(passcode).then(function () {
              ctx.toast(ctx.t("aprsPasscode.copied"));
            }).catch(function () {
              ctx.toast(ctx.t("aprsPasscode.copy_failed"));
            });
          });
          result.appendChild(copy);
          resultCard.appendChild(result);
          resultSection.appendChild(resultCard);
          resultSection.appendChild(U.el("div", {
            class: "rc-section-footer",
            text: ctx.t("aprsPasscode.result_hint", { callsign: callsign })
          }));
          wrap.appendChild(resultSection);
        }

        promptDeclare();
      }

      ctx.bridge.call("config.get").then(function (res) {
        config = res || {};
        loaded.config = true;
        render();
      });
      ctx.bridge.call("aprs.settings.get").then(function (res) {
        aprs = res || null;
        // 用户刚确认声明时快照可能更早返回，不能被旧值覆盖
        declared = declared || !!(aprs && aprs.licenseDeclared);
        loaded.aprs = true;
        render();
      }).catch(function () {});

      return { el: wrap };
    }
  });

  // 持证声明弹窗：勾选并确认后由原生记录声明时间
  RC.shell.register({
    id: "aprs-license-declare",
    kind: "sheet",
    title: "aprsPasscode.declare_title",

    mount: function (ctx) {
      var busy = false;
      var root = U.el("div", { class: "aprs-declare-sheet" });
      root.appendChild(ctx.sheetHead(ctx.t("aprsPasscode.declare_title"), function () {
        ctx.closeOverlay();
      }));

      var card = U.el("div", { class: "rc-card aprs-passcode-card" });
      var label = U.el("label", { class: "aprs-declare" });
      label.innerHTML = '<input type="checkbox" data-declare>' +
        "<span>" + U.esc(ctx.t("aprsPasscode.declare")) + "</span>";
      var box = label.querySelector("[data-declare]");

      var confirmBtn = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        text: ctx.t("aprsPasscode.declare_action")
      });
      confirmBtn.disabled = true;
      box.addEventListener("change", function () {
        confirmBtn.disabled = !box.checked;
      });
      confirmBtn.addEventListener("click", function () {
        if (busy || confirmBtn.disabled) return;
        busy = true;
        confirmBtn.disabled = true;
        ctx.bridge.call("aprs.license.declare", {}).then(function () {
          ctx.closeOverlay();
          if (ctx.params && ctx.params.onConfirmed) ctx.params.onConfirmed();
        }).catch(function (err) {
          busy = false;
          confirmBtn.disabled = !box.checked;
          ctx.toast(err.message || err.code);
        });
      });

      U.append(card, [label, confirmBtn]);
      root.appendChild(card);
      return { el: root };
    }
  });
})(window);
