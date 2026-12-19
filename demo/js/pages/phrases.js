/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/phrases.js —— 快捷短语页 + 短语编辑 Sheet
 *
 * 承接低频表单类页面（规格 D1）；发送短语经 chat.sendText 进入原生发送队列。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  var GROUP_ORDER = ["ham", "emergency", "custom"];

  function groupLabel(group) {
    return RC.i18n.t("group." + group);
  }

  RC.shell.register({
    id: "phrases",
    icon: "doc",

    title: "phrases.title",

    actions: function (ctx) {
      return [{
        icon: "plus",
        title: RC.i18n.t("phrases.add"),
        onClick: function () { ctx.openSheet("phrase-edit", {}); }
      }];
    },

    mount: function (ctx) {
      var phrases = [];
      // 收件人统一取当前会话：私聊发给对方，广播频道为空（群发）
      var addressee = RC.session.target();
      var wrap = U.el("div", { class: "rc-scrollpad" });

      // 一次发射在空口上约 1.5 秒，连点会把同一条短语重复排进发送队列。
      // 冷却期内忽略后续点击，并禁用发送按钮给出明确反馈。
      var SEND_COOLDOWN_MS = 1200;
      var lastSendAt = 0;

      function setSendEnabled(enabled) {
        Array.prototype.forEach.call(wrap.querySelectorAll(".phrase-send"), function (button) {
          if (enabled) {
            button.removeAttribute("disabled");
          } else {
            button.setAttribute("disabled", "disabled");
          }
        });
      }

      function sendPhrase(phrase) {
        var now = Date.now();
        if (now - lastSendAt < SEND_COOLDOWN_MS) return;
        RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
          if (!allowed) return;
          lastSendAt = now;
          setSendEnabled(false);
          setTimeout(function () { setSendEnabled(true); }, SEND_COOLDOWN_MS);
          var payload = { text: phrase.text };
          if (addressee) payload.addressee = addressee;
          ctx.bridge.call("chat.sendText", payload).then(function () {
            ctx.toast(RC.i18n.t("phrases.toast.sent"));
          }).catch(function (err) {
            ctx.toast(err.message || err.code);
          });
        });
      }

      function deletePhrase(phrase, row, event) {
        ctx.confirm({
          title: RC.i18n.t("chat.action.delete"),
          message: phrase.text,
          confirmText: RC.i18n.t("storage.confirm.ok"),
          cancelText: RC.i18n.t("phrases.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return ctx.bridge.call("phrase.delete", { id: phrase.id }).then(function (res) {
            phrases = res.phrases;
            render();
            ctx.toast(RC.i18n.t("phrases.toast.deleted"));
          });
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function render() {
        wrap.innerHTML = "";
        GROUP_ORDER.forEach(function (group) {
          var list = phrases.filter(function (phrase) { return phrase.group === group; });
          if (!list.length) return;

          var section = U.el("section", { class: "rc-section" });
          section.innerHTML = '<div class="phrase-group-head">' + U.esc(groupLabel(group)) +
            '<span class="rc-badge rc-badge-phase2">' + list.length + "</span></div>";
          var card = U.el("div", { class: "rc-card" });

          list.forEach(function (phrase) {
            var rowNode = U.el("div", { class: "phrase-row" });
            rowNode.innerHTML =
              '<span class="phrase-text">' + U.esc(phrase.text) + "</span>" +
              '<button class="phrase-send" title="' + U.esc(RC.i18n.t("phrases.toast.sent")) + '">' +
              U.icon("paperplane", 17) + "</button>" +
              '<button class="phrase-edit" title="' + U.esc(RC.i18n.t("phrases.edit")) + '">' +
              U.icon("pencil", 17) + "</button>";
            rowNode.querySelector(".phrase-send").addEventListener("click", function () {
              sendPhrase(phrase);
            });
            rowNode.querySelector(".phrase-edit").addEventListener("click", function () {
              ctx.openSheet("phrase-edit", { phrase: phrase });
            });
            // 自定义短语支持长按删除
            if (!phrase.isBuiltIn) {
              U.longPress(rowNode, function (event) {
                ctx.openMenu([{
                  icon: "trash",
                  text: RC.i18n.t("chat.action.delete"),
                  danger: true,
                  onClick: function () { deletePhrase(phrase, rowNode, event); }
                }], { x: event.clientX, y: event.clientY });
              });
            }
            card.appendChild(rowNode);
          });

          section.appendChild(card);
          wrap.appendChild(section);
        });

        if (!phrases.length) {
          wrap.appendChild(U.el("div", {
            class: "rc-empty",
            html: '<div class="rc-empty-icon">' + U.icon("doc", 30) + "</div>" +
              '<div class="rc-empty-title">' + U.esc(RC.i18n.t("phrases.title")) + "</div>"
          }));
        }
      }

      function load() {
        return ctx.bridge.call("phrase.list").then(function (res) {
          phrases = res.phrases || [];
          render();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      load();
      return {
        el: wrap,
        onResume: function () { load(); }
      };
    }
  });

  // ============================================================
  // 短语编辑 Sheet（新增 / 编辑共用）
  // ============================================================

  RC.shell.register({
    id: "phrase-edit",
    kind: "sheet",
    mount: function (ctx) {
      var editing = ctx.params.phrase || null;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [ctx.sheetHead(ctx.t(editing ? "phrases.edit" : "phrases.add"), function () {
        ctx.closeOverlay();
      })]);

      var form = U.el("div", { class: "phrase-sheet-form" });
      form.innerHTML =
        '<div class="rc-section-title">' + U.esc(ctx.t("phrases.content")) + "</div>";

      var input = U.el("input", {
        class: "rc-input", type: "text",
        placeholder: ctx.t("phrases.input"),
        value: editing ? editing.text : ""
      });
      input.style.width = "100%";
      form.appendChild(input);

      form.appendChild(U.el("div", { class: "rc-section-title", style: "margin-top:16px",
        text: ctx.t("phrases.group") }));

      var group = editing ? editing.group : "custom";
      var segmented = U.el("div", { class: "rc-segmented" });
      GROUP_ORDER.forEach(function (item) {
        var button = U.el("button", {
          "aria-pressed": String(group === item),
          text: groupLabel(item)
        });
        button.addEventListener("click", function () {
          group = item;
          Array.prototype.forEach.call(segmented.children, function (child) {
            child.setAttribute("aria-pressed", String(child === button));
          });
        });
        segmented.appendChild(button);
      });
      form.appendChild(segmented);

      var footer = U.el("div", { class: "calib-foot" });
      footer.style.marginTop = "20px";
      var cancel = U.el("button", { class: "rc-btn rc-btn-block", text: ctx.t("phrases.cancel") });
      var save = U.el("button", { class: "rc-btn rc-btn-primary rc-btn-block", text: ctx.t("phrases.save") });
      cancel.addEventListener("click", function () { ctx.closeOverlay(); });
      save.addEventListener("click", function () {
        var text = input.value.trim();
        if (!text) {
          ctx.toast(ctx.t("phrases.input"));
          return;
        }
        var phrase = { text: text, group: group };
        if (editing) phrase.id = editing.id;
        save.setAttribute("disabled", "disabled");
        ctx.bridge.call("phrase.save", { phrase: phrase }).then(function () {
          ctx.closeOverlay();
          ctx.toast(RC.i18n.t("phrases.toast.saved"));
          RC.shell.refresh();
        }).catch(function (err) {
          save.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      });
      U.append(footer, [cancel, save]);
      U.append(form, [footer]);
      U.append(wrap, [form]);

      return { el: wrap };
    }
  });
})(window);
