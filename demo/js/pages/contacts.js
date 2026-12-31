/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/contacts.js —— 通讯录列表、联系人详情与 emoji 头像面板
 *
 * 数据来源：contact.list / contact.get；修改统一经 contact.save / contact.delete。
 * 清除头像只在单个联系人详情页执行，不提供批量入口。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;
  var C = RC.contacts;

  function sectionTitle(text) {
    return U.el("div", { class: "rc-section-title", text: text });
  }

  /** 呼号解析：1~6 位字母数字，可带 -0..15 的 SSID（与 AX.25 地址域一致） */
  function parseCallsign(value) {
    var text = String(value || "").trim().toUpperCase();
    var matched = /^([A-Z0-9]{1,6})(?:-([0-9]|1[0-5]))?$/.exec(text);
    if (!matched) return null;
    var ssid = matched[2] == null ? "" : matched[2];
    return {
      // -0 与不带后缀等价：AX.25 显示规则里 SSID 0 不写后缀
      callsign: ssid === "0" ? matched[1] : text,
      base: matched[1],
      ssid: ssid === "0" ? "" : ssid
    };
  }

  /** 本机基呼号与完整呼号：用于「本机」标记与「当前设备」判断 */
  function loadOwnIdentity(ctx) {
    return ctx.bridge.call("config.get").then(function (config) {
      var base = C.baseCallsign(config.myCallsign);
      return {
        base: base,
        callsign: config.ssid > 0 ? base + "-" + config.ssid : base
      };
    }).catch(function () {
      return { base: "", callsign: "" };
    });
  }

  RC.shell.register({
    id: "contacts",
    tab: "contacts",
    icon: "person",

    title: "contacts.title",

    actions: function (ctx) {
      var actions = [];
      if (RC.bridge.supports("scan.start")) {
        actions.push({
          icon: "scan",
          title: RC.i18n.t("scan.action"),
          onClick: function () { RC.scan.start().catch(function () {}); }
        });
      }
      actions.push({
        icon: "plus",
        title: RC.i18n.t("contacts.add.action"),
        onClick: function () { ctx.openSheet("contact-add"); }
      });
      actions.push({
        icon: "refresh",
        title: RC.i18n.t("web.action.foreground"),
        onClick: function () { ctx.refresh(); }
      });
      return actions;
    },

    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var listSection = U.el("section", { class: "rc-section" });
      var ownBase = "";
      var ownConfig = {};
      wrap.appendChild(listSection);

      /** 通讯录顶部的「我的」卡片：身份与名片入口，不参与联系人计数 */
      function myCardSection() {
        var section = U.el("section", { class: "rc-section rc-my-section" });
        section.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("contacts.mine")) + "</div>";
        var callsign = ownConfig.ssid > 0
          ? C.baseCallsign(ownConfig.myCallsign) + "-" + ownConfig.ssid
          : C.baseCallsign(ownConfig.myCallsign);
        var name = (ownConfig.myNickname || "").trim() || callsign || "—";
        var card = U.el("button", { class: "rc-card rc-my-card", type: "button" });
        card.innerHTML =
          C.avatarHtml({
            callsign: callsign,
            nickname: ownConfig.myNickname || "",
            avatarEmoji: ownConfig.myAvatarEmoji || ""
          }, "md") +
          '<div class="rc-row-grow">' +
            '<div class="rc-my-name">' + U.esc(name) + "</div>" +
            '<div class="rc-row-sub">' + U.esc(callsign || "—") + " · " +
              U.esc(RC.i18n.t("contacts.profile.entry")) + "</div>" +
          "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        card.addEventListener("click", function () { ctx.navigate("my-profile"); });
        section.appendChild(card);
        return section;
      }

      function contactRow(contact) {
        var isSelf = ownBase && C.baseCallsign(contact.callsign) === ownBase;
        var row = U.el("button", { class: "rc-row contact-row" });
        row.innerHTML =
          C.avatarHtml(contact, "md") +
          '<div class="rc-row-grow">' +
            '<div class="contact-name">' + U.esc(C.displayName(contact)) + "</div>" +
            '<div class="rc-row-sub">' + U.esc(contact.callsign) + " · " +
              U.esc(U.fmtRelative(contact.lastHeard)) + "</div>" +
          "</div>" +
          (isSelf
            ? '<span class="rc-badge rc-badge-self contact-self">' +
              U.esc(RC.i18n.t("contacts.self")) + "</span>"
            : "") +
          (RC.unread && RC.unread.countOf(contact.callsign)
            ? '<span class="contact-unread">' + RC.unread.countOf(contact.callsign) + "</span>"
            : "") +
          '<span class="contact-edit" title="' + U.esc(RC.i18n.t("contacts.edit")) + '">' +
            U.icon("pencil", 15) + "</span>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        row.querySelector(".contact-edit").addEventListener("click", function (e) {
          e.stopPropagation();
          ctx.navigate("contact-detail", { callsign: contact.callsign });
        });
        row.addEventListener("click", function () {
          // 上次选过该联系人的某台台站时沿用；否则取最近听到的一台台站（优先带 SSID）
          var remembered = RC.session.preferred(contact.callsign);
          if (remembered) {
            RC.shell.navigateWithin("chat", "chat", { callsign: remembered });
            return;
          }
          ctx.bridge.call("contact.devices", { callsign: contact.callsign }).then(function (res) {
            var devices = (res && res.devices) || [];
            var withSsid = devices.filter(function (device) { return device.ssid !== "0"; });
            var target = (withSsid[0] || devices[0] || {}).callsign || contact.callsign;
            // 聊天以 ALL 会话为栈底，返回时回到 ALL 而不是通讯录
            RC.shell.navigateWithin("chat", "chat", { callsign: target });
          }).catch(function () {
            RC.shell.navigateWithin("chat", "chat", { callsign: contact.callsign });
          });
        });
        return row;
      }

      function contactSection(titleKey, contacts) {
        var section = U.el("section", { class: "rc-section" });
        section.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t(titleKey)) +
          '<span class="rc-badge rc-badge-phase2" style="margin-left:8px">' +
          contacts.length + "</span></div>";
        if (!contacts.length) {
          section.appendChild(U.el("div", {
            class: "rc-section-sub",
            text: RC.i18n.t(titleKey === "contacts.saved" ? "contacts.saved.empty" : "contacts.recent.empty")
          }));
          return section;
        }
        var card = U.el("div", { class: "rc-card" });
        contacts.forEach(function (contact) { card.appendChild(contactRow(contact)); });
        section.appendChild(card);
        return section;
      }

      function render(contacts) {
        listSection.innerHTML = "";

        listSection.appendChild(myCardSection());

        // 独立频道分组：CW 不属于通讯录台站，也不参与已保存/最近分组；
        // 仅音频线链路支持 CW，其他连接方式下隐藏入口。
        if ((ownConfig.aprsLinkMode || "audio") === "audio") {
          var channelSection = U.el("section", { class: "rc-section" });
          channelSection.innerHTML =
            '<div class="rc-section-title">' + U.esc(RC.i18n.t("contacts.channels")) + "</div>";
          var channelCard = U.el("div", { class: "rc-card" });
          var cwRow = U.el("button", { class: "rc-row contact-row cw-entry-row" });
          var cwUnread = RC.unread && RC.unread.cwCount ? RC.unread.cwCount() : 0;
          cwRow.innerHTML =
            '<span class="cw-entry-avatar">' + U.icon("cw", 18) + "</span>" +
            '<div class="rc-row-grow">' +
              '<div class="contact-name">' + U.esc(RC.i18n.t("cw.entry")) + "</div>" +
              '<div class="rc-row-sub">' + U.esc(RC.i18n.t("cw.subtitle")) + "</div>" +
            "</div>" +
            (cwUnread ? '<span class="contact-unread">' + cwUnread + "</span>" : "") +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          cwRow.addEventListener("click", function () { ctx.navigateWithin("chat", "cw-channel"); });
          channelCard.appendChild(cwRow);
          channelSection.appendChild(channelCard);
          listSection.appendChild(channelSection);
        }

        if (!contacts.length) {
          listSection.appendChild(U.el("div", {
            class: "rc-empty",
            html: '<div class="rc-empty-icon">' + U.icon("person", 30) + "</div>" +
              '<div class="rc-empty-title">' + U.esc(RC.i18n.t("contacts.empty")) + "</div>"
          }));
          return;
        }

        var saved = contacts.filter(function (contact) { return contact.saved; });
        var recent = contacts.filter(function (contact) { return !contact.saved; });
        listSection.appendChild(contactSection("contacts.saved", saved));
        listSection.appendChild(contactSection("contacts.recent", recent));
      }

      function load(context) {
        Promise.all([
          C.load(),
          loadOwnIdentity(ctx),
          ctx.bridge.call("config.get").catch(function () { return {}; })
        ]).then(function (res) {
          ownBase = res[1].base;
          ownConfig = res[2] || {};
          render(res[0]);
        }).catch(function (err) {
          (context || ctx).toast(err.message || err.code);
        });
      }

      // 统一订阅：页面离开时由骨架自动退订，避免各页面重复维护 offsets
      ctx.onNative("contact.onChanged", function () { load(); });
      // 收到新消息后未读角标会变化：通讯录页停留时同步重绘
      ctx.onNative("chat.onMessage", function (payload) {
        if (!payload || !payload.message || payload.message.direction !== "rx") return;
        load();
      });
      ctx.onNative("config.onChanged", function (payload) {
        if (!payload || typeof payload.aprsLinkMode !== "string") return;
        if ((ownConfig.aprsLinkMode || "audio") !== payload.aprsLinkMode) load();
      });

      load();
      return {
        el: wrap,
        onResume: function () { load(); }
      };
    }
  });

  RC.shell.register({
    id: "my-profile",
    icon: "person",

    title: "contacts.profile.title",

    mount: function (ctx) {
      var config = {};
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var body = U.el("div", { class: "contact-detail my-profile" });
      wrap.appendChild(body);

      function save(values) {
        Object.assign(config, values);
        ctx.bridge.call("config.set", { values: values }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function callsign() {
        var base = C.baseCallsign(config.myCallsign);
        return config.ssid > 0 ? base + "-" + config.ssid : base;
      }

      function paint() {
        body.innerHTML = "";

        var head = U.el("div", { class: "contact-head my-profile-head" });
        head.innerHTML =
          '<div class="contact-head-avatar" data-avatar></div>' +
          '<div class="contact-head-main">' +
            '<div class="contact-head-name">' +
              U.esc((config.myNickname || "").trim() || callsign() || "—") + "</div>" +
            '<div class="contact-head-callsign">' + U.esc(callsign() || "—") + "</div>" +
            '<div class="rc-row-sub">' + U.esc(RC.i18n.t("contacts.mine")) + "</div>" +
          "</div>";
        head.querySelector("[data-avatar]").appendChild(U.html(C.avatarHtml({
          callsign: callsign(),
          nickname: config.myNickname || "",
          avatarEmoji: config.myAvatarEmoji || ""
        }, "lg")));
        body.appendChild(head);

        var nicknameSection = U.el("section", { class: "rc-section" });
        nicknameSection.appendChild(sectionTitle(RC.i18n.t("settings.profile.nickname")));
        var nicknameCard = U.el("div", { class: "rc-card" });
        var nicknameInput = U.el("input", {
          class: "rc-input",
          type: "text",
          maxlength: "24",
          value: config.myNickname || "",
          placeholder: RC.i18n.t("contacts.nickname.placeholder")
        });
        var nicknameField = U.el("div", { class: "contact-field" });
        nicknameField.appendChild(nicknameInput);
        nicknameCard.appendChild(nicknameField);
        nicknameSection.appendChild(nicknameCard);
        nicknameInput.addEventListener("change", function () {
          var next = String(nicknameInput.value || "").trim().slice(0, 24);
          nicknameInput.value = next;
          save({ myNickname: next });
          paint();
        });
        body.appendChild(nicknameSection);

        var avatarSection = U.el("section", { class: "rc-section" });
        avatarSection.appendChild(sectionTitle(RC.i18n.t("settings.profile.avatar")));
        var avatarCard = U.el("div", { class: "rc-card" });
        var avatarRow = U.el("button", { class: "rc-row" });
        avatarRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("smile", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.profile.avatar")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-row-value">' +
          U.esc(C.avatarLabel(config.myAvatarEmoji || "")) + "</span>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        avatarRow.addEventListener("click", function () {
          ctx.openSheet("contact-avatar", {
            callsign: callsign(),
            current: config.myAvatarEmoji || "",
            onPick: function (emoji) {
              save({ myAvatarEmoji: emoji || "" });
              paint();
            }
          });
        });
        avatarCard.appendChild(avatarRow);
        if (config.myAvatarEmoji) {
          var clearRow = U.el("button", { class: "rc-row" });
          clearRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("x", 18) + "<span>" +
            U.esc(RC.i18n.t("contacts.avatar.clear")) + "</span></div>";
          clearRow.addEventListener("click", function () {
            save({ myAvatarEmoji: "" });
            paint();
          });
          avatarCard.appendChild(clearRow);
        }
        avatarCard.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("settings.profile.footer")
        }));
        avatarSection.appendChild(avatarCard);
        body.appendChild(avatarSection);

        if (RC.bridge.supports("chat.sendCard")) {
          var cardSection = U.el("section", { class: "rc-section" });
          var shareCard = U.el("div", { class: "rc-card" });
          var cardRow = U.el("button", { class: "rc-row" });
          cardRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("paperplane", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.profile.card")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value">' +
            U.esc(RC.i18n.t("settings.profile.card.sub")) + "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          cardRow.addEventListener("click", function () {
            ctx.openSheet("card-share", { kind: "self", target: "" });
          });
          shareCard.appendChild(cardRow);
          cardSection.appendChild(shareCard);
          body.appendChild(cardSection);
        }
      }

      ctx.bridge.call("config.get").then(function (res) {
        config = res || {};
        paint();
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
      });

      return { el: wrap };
    }
  });

  RC.shell.register({
    id: "contact-detail",
    icon: "person",

    title: "contacts.detail.title",

    mount: function (ctx) {
      var callsign = C.baseCallsign(ctx.params.callsign);
      var contact = null;
      var devices = [];
      var ownBase = "";
      var ownStation = "";
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var body = U.el("div", { class: "contact-detail" });
      wrap.appendChild(body);

      function paint() {
        body.innerHTML = "";

        var head = U.el("div", { class: "contact-head" });
        head.innerHTML =
          '<div class="contact-head-avatar" data-avatar></div>' +
          '<div class="contact-head-main">' +
            '<div class="contact-head-name">' + U.esc(C.displayName(contact, callsign)) + "</div>" +
            '<div class="contact-head-callsign">' + U.esc(callsign) + "</div>" +
            '<div class="rc-row-sub">' +
              '<span class="rc-badge ' + (contact.saved ? "rc-badge-web" : "rc-badge-phase2") + '">' +
              U.esc(RC.i18n.t(contact.saved ? "contacts.saved" : "contacts.recent")) + "</span> · " +
              U.esc(RC.i18n.t("contacts.last_heard")) + " " +
              U.esc(U.fmtRelative(contact.lastHeard)) + "</div>" +
          "</div>" +
          (callsign === ownBase
            ? '<span class="rc-badge rc-badge-self contact-self">' +
              U.esc(RC.i18n.t("contacts.self")) + "</span>"
            : "");
        head.querySelector("[data-avatar]").appendChild(
          U.html(C.avatarHtml(contact, "lg"))
        );
        body.appendChild(head);

        var profileSection = U.el("section", { class: "rc-section" });
        profileSection.appendChild(sectionTitle(RC.i18n.t("contacts.nickname")));
        var profileCard = U.el("div", { class: "rc-card" });
        var nicknameInput = U.el("input", {
          class: "rc-input",
          type: "text",
          value: contact.nickname || "",
          placeholder: RC.i18n.t("contacts.nickname.placeholder")
        });
        var nicknameField = U.el("div", { class: "contact-field" });
        nicknameField.appendChild(nicknameInput);
        profileCard.appendChild(nicknameField);
        profileSection.appendChild(profileCard);

        var avatarSection = U.el("section", { class: "rc-section" });
        avatarSection.appendChild(sectionTitle(RC.i18n.t("contacts.avatar")));
        var avatarCard = U.el("div", { class: "rc-card" });
        var avatarRow = U.el("button", { class: "rc-row" });
        avatarRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("person", 18) + "<span>" +
          U.esc(RC.i18n.t("contacts.avatar.pick")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-row-value">' +
          U.esc(C.avatarLabel(contact.avatarEmoji)) + "</span>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        avatarRow.addEventListener("click", function () {
          ctx.openSheet("contact-avatar", {
            callsign: callsign,
            current: contact.avatarEmoji || "",
            onPick: function (emoji) { saveAvatar(emoji); }
          });
        });
        avatarCard.appendChild(avatarRow);
        avatarSection.appendChild(avatarCard);
        body.appendChild(profileSection);
        body.appendChild(avatarSection);

        // 台站：同一基呼号下出现过的 SSID，可加备注、可直接发起私聊
        var stationSection = U.el("section", { class: "rc-section" });
        stationSection.appendChild(sectionTitle(RC.i18n.t("contacts.station.title")));
        var stationCard = U.el("div", { class: "rc-card" });
        if (!devices.length) {
          stationCard.appendChild(U.el("div", {
            class: "rc-section-sub station-empty",
            text: RC.i18n.t("contacts.station.empty")
          }));
        }
        devices.forEach(function (device) {
          var heard = device.lastHeard
            ? U.fmtRelative(device.lastHeard)
            : RC.i18n.t("contacts.station.never");
          var row = U.el("button", { class: "rc-row station-row" });
          row.innerHTML =
            '<span class="station-avatar">' + U.icon("antenna", 17) + "</span>" +
            '<div class="rc-row-grow">' +
              '<div class="contact-name station-callsign">' + U.esc(device.callsign) + "</div>" +
              '<div class="rc-row-sub">' +
                U.esc(device.note ? device.note + " · " + heard : heard) + "</div>" +
            "</div>" +
            '<span class="contact-edit station-edit" title="' +
              U.esc(RC.i18n.t("contacts.station.note")) + '">' + U.icon("pencil", 15) + "</span>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          row.querySelector(".station-edit").addEventListener("click", function (e) {
            e.stopPropagation();
            ctx.openSheet("contact-station", {
              callsign: callsign,
              full: device.callsign,
              note: device.note || "",
              ownStation: ownStation,
              onSaved: reloadDevicesAndPaint
            });
          });
          row.addEventListener("click", function () {
            RC.session.remember(callsign, device.callsign);
            RC.shell.navigateWithin("chat", "chat", { callsign: device.callsign });
          });
          stationCard.appendChild(row);
        });
        var addStation = U.el("button", { class: "rc-row station-add" });
        addStation.innerHTML =
          '<div class="rc-row-label">' + U.icon("plus", 17) + "<span>" +
          U.esc(RC.i18n.t("contacts.station.add")) + "</span></div>";
        addStation.addEventListener("click", function () {
          ctx.openSheet("contact-station", {
            callsign: callsign,
            devices: devices,
            ownStation: ownStation,
            onSaved: reloadDevicesAndPaint
          });
        });
        stationCard.appendChild(addStation);
        stationSection.appendChild(stationCard);
        body.appendChild(stationSection);

        if (RC.bridge.supports("chat.sendCard") && callsign !== ownBase) {
          var shareSection = U.el("section", { class: "rc-section" });
          shareSection.appendChild(sectionTitle(RC.i18n.t("cards.share.title")));
          var shareCard = U.el("div", { class: "rc-card" });
          var shareRow = U.el("button", { class: "rc-row" });
          shareRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("paperplane", 18) + "<span>" +
            U.esc(RC.i18n.t("cards.share.entry")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          shareRow.addEventListener("click", function () {
            ctx.openSheet("card-share", {
              kind: "contact",
              callsign: callsign
            });
          });
          shareCard.appendChild(shareRow);
          shareSection.appendChild(shareCard);
          body.appendChild(shareSection);
        }

        var actions = U.el("div", { class: "contact-actions" });
        var save = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block",
          text: RC.i18n.t(contact.saved ? "contacts.save" : "contacts.save_to_contacts")
        });
        save.addEventListener("click", function () {
          save.setAttribute("disabled", "disabled");
          ctx.bridge.call("contact.save", {
            callsign: callsign,
            nickname: nicknameInput.value
          }).then(function (res) {
            contact = res.contact;
            save.removeAttribute("disabled");
            paint();
            ctx.toast(RC.i18n.t("contacts.toast.saved"));
          }).catch(function (err) {
            save.removeAttribute("disabled");
            ctx.toast(err.message || err.code);
          });
        });
        actions.appendChild(save);

        var remove = U.el("button", {
          class: "rc-btn rc-btn-block rc-btn-danger",
          text: RC.i18n.t("contacts.delete")
        });
        remove.addEventListener("click", function () { removeContact(); });
        actions.appendChild(remove);
        body.appendChild(actions);

        body.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("contacts.detail.edit_hint")
        }));
        body.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("contacts.detail.footer")
        }));
      }

      function reloadDevices() {
        return ctx.bridge.call("contact.devices", { callsign: callsign }).then(function (res) {
          devices = (res && res.devices) || [];
        }).catch(function () {
          devices = [];
        });
      }

      function reloadDevicesAndPaint() {
        reloadDevices().then(function () { paint(); });
      }

      function saveAvatar(emoji) {
        ctx.bridge.call("contact.save", {
          callsign: callsign,
          avatarEmoji: emoji
        }).then(function (res) {
          contact = res.contact;
          paint();
          ctx.toast(RC.i18n.t(emoji ? "contacts.toast.avatar" : "contacts.toast.avatar_cleared"));
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function removeContact() {
        ctx.confirm({
          title: RC.i18n.t("contacts.delete"),
          message: RC.i18n.t("contacts.delete.confirm"),
          confirmText: RC.i18n.t("contacts.delete.confirm.ok"),
          cancelText: RC.i18n.t("contacts.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return ctx.bridge.call("contact.delete", { callsign: callsign }).then(function () {
            // 联系人删了，记住的发送台站也一并清掉，避免下次用上已不存在的呼号
            RC.session.remember(callsign, "");
            ctx.toast(RC.i18n.t("contacts.toast.deleted"));
            ctx.back();
          });
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      Promise.all([
        ctx.bridge.call("contact.get", { callsign: callsign }),
        loadOwnIdentity(ctx)
      ]).then(function (res) {
        contact = res[0].contact;
        ownBase = res[1].base;
        ownStation = res[1].callsign;
        return reloadDevices();
      }).then(function () {
        paint();
      }).catch(function (err) {
        wrap.appendChild(U.el("div", {
          class: "rc-empty",
          html: '<div class="rc-empty-icon">' + U.icon("alert", 30) + "</div>" +
            '<div class="rc-empty-title">' + U.esc(err.message || err.code) + "</div>"
        }));
      });

      return { el: wrap };
    }
  });

  RC.shell.register({
    id: "contact-avatar",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(RC.i18n.t("contacts.avatar.pick"), function () { ctx.closeOverlay(); })
      ]);

      var grid = U.el("div", { class: "emoji-grid" });
      C.AVATAR_EMOJIS.forEach(function (emoji) {
        var supported = C.supportsEmoji(emoji);
        var button = U.el("button", {
          class: "emoji-cell" + (emoji === params.current ? " is-active" : "") +
            (supported ? "" : " is-disabled"),
          text: emoji,
          "aria-label": emoji
        });
        if (!supported) {
          button.setAttribute("disabled", "disabled");
          button.title = RC.i18n.t("contacts.avatar.unsupported");
        }
        button.addEventListener("click", function () {
          if (!supported) return;
          if (params.onPick) params.onPick(emoji);
          ctx.closeOverlay();
        });
        grid.appendChild(button);
      });
      wrap.appendChild(grid);

      var clear = U.el("button", {
        class: "rc-btn rc-btn-block",
        text: RC.i18n.t("contacts.avatar.clear")
      });
      clear.style.marginTop = "12px";
      clear.addEventListener("click", function () {
        if (params.onPick) params.onPick("");
        ctx.closeOverlay();
      });
      wrap.appendChild(clear);

      return { el: wrap };
    }
  });

  // ============================================================
  // 台站备注 Sheet：为某个 SSID 后缀登记/清除备注
  // ============================================================

  RC.shell.register({
    id: "contact-station",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var base = C.baseCallsign(params.callsign);
      var editing = !!params.full;
      var selected = editing ? C.ssidOf(params.full) : "";
      var used = {};
      (params.devices || []).forEach(function (device) {
        used[C.ssidOf(device.callsign)] = true;
      });
      // 当前设备不作为发送目标：对应 SSID 不可选
      var ownSsid = params.ownStation && C.baseCallsign(params.ownStation) === base
        ? C.ssidOf(params.ownStation)
        : "";

      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(
        RC.i18n.t(editing ? "contacts.station.note" : "contacts.station.add"),
        function () { ctx.closeOverlay(); }
      ));
      var body = U.el("div", { class: "contact-detail" });
      wrap.appendChild(body);

      var preview = U.el("div", { class: "station-preview" });
      body.appendChild(preview);

      var cells = [];
      if (!editing) {
        var ssidSection = U.el("section", { class: "rc-section" });
        ssidSection.appendChild(sectionTitle(RC.i18n.t("contacts.station.ssid")));
        var ssidCard = U.el("div", { class: "rc-card" });
        var grid = U.el("div", { class: "station-grid" });
        for (var ssid = 0; ssid < 16; ssid += 1) {
          (function (value) {
            var disabled = !!used[value] || value === ownSsid;
            var cell = U.el("button", {
              class: "station-cell",
              text: value,
              title: disabled
                ? RC.i18n.t(value === ownSsid ? "contacts.station.current" : "contacts.station.used")
                : "-" + value
            });
            if (disabled) cell.setAttribute("disabled", "disabled");
            cell.addEventListener("click", function () {
              if (disabled) return;
              selected = value;
              sync();
            });
            cells.push({ ssid: value, el: cell });
            grid.appendChild(cell);
          })(ssid);
        }
        ssidCard.appendChild(grid);
        ssidCard.appendChild(U.el("div", {
          class: "rc-section-footer station-zero-hint",
          text: RC.i18n.t("contacts.station.zero_hint")
        }));
        ssidSection.appendChild(ssidCard);
        body.appendChild(ssidSection);
      }

      var noteSection = U.el("section", { class: "rc-section" });
      noteSection.appendChild(sectionTitle(RC.i18n.t("contacts.station.note")));
      var noteCard = U.el("div", { class: "rc-card" });
      var noteField = U.el("div", { class: "contact-field" });
      var noteInput = U.el("input", {
        class: "rc-input",
        type: "text",
        value: params.note || "",
        placeholder: RC.i18n.t("contacts.station.note.placeholder"),
        maxlength: "16"
      });
      noteField.appendChild(noteInput);
      noteCard.appendChild(noteField);
      noteSection.appendChild(noteCard);
      body.appendChild(noteSection);

      var actions = U.el("div", { class: "contact-actions" });
      var save = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        text: RC.i18n.t("contacts.station.save")
      });
      actions.appendChild(save);
      body.appendChild(actions);
      body.appendChild(U.el("div", {
        class: "rc-section-footer",
        text: RC.i18n.t("contacts.station.clear_hint")
      }));

      function currentFull() {
        if (editing) return String(params.full || "").trim().toUpperCase();
        if (selected === "") return "";
        return selected === "0" ? base : base + "-" + selected;
      }

      function sync() {
        cells.forEach(function (cell) {
          cell.el.className = "station-cell" + (cell.ssid === selected ? " is-active" : "");
        });
        var full = currentFull();
        preview.textContent = full || RC.i18n.t("contacts.station.pick_ssid");
        save.disabled = !full;
      }

      save.addEventListener("click", function () {
        var full = currentFull();
        if (!full) {
          ctx.toast(RC.i18n.t("contacts.station.invalid"));
          return;
        }
        save.setAttribute("disabled", "disabled");
        ctx.bridge.call("contact.saveDeviceNote", {
          callsign: full,
          note: noteInput.value
        }).then(function () {
          ctx.toast(RC.i18n.t(
            String(noteInput.value || "").trim()
              ? "contacts.station.saved"
              : "contacts.station.removed"
          ));
          if (params.onSaved) params.onSaved();
          ctx.closeOverlay();
        }).catch(function (err) {
          save.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      });

      sync();
      return { el: wrap };
    }
  });

  // ============================================================
  // 新增联系人 Sheet：与联系人详情保持同一套视觉结构
  // ============================================================

  RC.shell.register({
    id: "contact-add",
    kind: "sheet",
    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(RC.i18n.t("contacts.add.title"), function () {
        ctx.closeOverlay();
      }));

      var body = U.el("div", { class: "contact-detail" });
      wrap.appendChild(body);

      var draft = {
        callsign: "",
        nickname: "",
        avatarEmoji: "",
        saved: false,
        lastHeard: new Date().toISOString()
      };
      var avatarTouched = false;
      var ownBase = "";
      var ownStation = "";
      loadOwnIdentity(ctx).then(function (identity) {
        ownBase = identity.base;
        ownStation = identity.callsign;
        updatePreview();
      });

      // 顶部实时预览：与 contact-detail 的 contact-head 一致
      var head = U.el("div", { class: "contact-head" });
      head.innerHTML =
        '<div class="contact-head-avatar" data-avatar></div>' +
        '<div class="contact-head-main">' +
          '<div class="contact-head-name" data-name></div>' +
          '<div class="contact-head-callsign" data-callsign></div>' +
          '<div class="rc-row-sub">' +
            '<span class="rc-badge rc-badge-phase2" data-badge></span>' +
          "</div>" +
        "</div>";
      body.appendChild(head);

      var avatarHost = head.querySelector("[data-avatar]");
      var nameNode = head.querySelector("[data-name]");
      var callsignNode = head.querySelector("[data-callsign]");
      head.querySelector("[data-badge]").textContent = RC.i18n.t("contacts.add.new_contact");

      // 呼号
      var callsignInput = U.el("input", {
        class: "rc-input",
        type: "text",
        placeholder: RC.i18n.t("contacts.add.callsign_placeholder"),
        autocapitalize: "characters",
        autocomplete: "off",
        spellcheck: "false"
      });
      var callsignSection = U.el("section", { class: "rc-section" });
      callsignSection.appendChild(sectionTitle(RC.i18n.t("contacts.add.callsign")));
      var callsignCard = U.el("div", { class: "rc-card" });
      var callsignField = U.el("div", { class: "contact-field" });
      callsignField.appendChild(callsignInput);
      callsignCard.appendChild(callsignField);
      // 本机呼号提示：允许保存自己的呼号，用于给另一台台站发消息
      var identityHint = U.el("div", { class: "rc-section-sub contact-identity-hint" });
      identityHint.style.display = "none";
      callsignCard.appendChild(identityHint);
      callsignSection.appendChild(callsignCard);
      body.appendChild(callsignSection);

      // 台站备注：呼号带 SSID 时才出现
      var stationNoteTitle = U.el("div", { class: "rc-section-title" });
      var stationNoteInput = U.el("input", {
        class: "rc-input",
        type: "text",
        placeholder: RC.i18n.t("contacts.station.note.placeholder"),
        maxlength: "16"
      });
      var stationNoteSection = U.el("section", { class: "rc-section" });
      stationNoteSection.appendChild(stationNoteTitle);
      var stationNoteCard = U.el("div", { class: "rc-card" });
      var stationNoteField = U.el("div", { class: "contact-field" });
      stationNoteField.appendChild(stationNoteInput);
      stationNoteCard.appendChild(stationNoteField);
      stationNoteSection.appendChild(stationNoteCard);
      stationNoteSection.style.display = "none";
      body.appendChild(stationNoteSection);

      // 昵称
      var nicknameInput = U.el("input", {
        class: "rc-input",
        type: "text",
        placeholder: RC.i18n.t("contacts.nickname.placeholder")
      });
      var nicknameSection = U.el("section", { class: "rc-section" });
      nicknameSection.appendChild(sectionTitle(RC.i18n.t("contacts.nickname")));
      var nicknameCard = U.el("div", { class: "rc-card" });
      var nicknameField = U.el("div", { class: "contact-field" });
      nicknameField.appendChild(nicknameInput);
      nicknameCard.appendChild(nicknameField);
      nicknameSection.appendChild(nicknameCard);
      body.appendChild(nicknameSection);

      // emoji 头像
      var avatarValue = U.el("span", {
        class: "rc-row-value",
        text: RC.i18n.t("contacts.avatar.default")
      });
      var avatarRow = U.el("button", { class: "rc-row" });
      avatarRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("person", 18) + "<span>" +
        U.esc(RC.i18n.t("contacts.avatar.pick")) + "</span></div>" +
        '<div class="rc-row-grow"></div>';
      avatarRow.appendChild(avatarValue);
      avatarRow.appendChild(U.html(
        '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>"
      ));

      var avatarSection = U.el("section", { class: "rc-section" });
      avatarSection.appendChild(sectionTitle(RC.i18n.t("contacts.avatar")));
      var avatarCard = U.el("div", { class: "rc-card" });
      avatarCard.appendChild(avatarRow);
      avatarSection.appendChild(avatarCard);
      body.appendChild(avatarSection);

      function updatePreview() {
        var parsed = parseCallsign(callsignInput.value);
        draft.callsign = parsed
          ? parsed.callsign
          : String(callsignInput.value || "").trim().toUpperCase();
        draft.nickname = nicknameInput.value;

        var display = draft.nickname.trim() || draft.callsign ||
          RC.i18n.t("contacts.add.new_contact");
        nameNode.textContent = display;
        callsignNode.textContent = draft.callsign || "—";
        avatarHost.innerHTML = C.avatarHtml(draft, "lg");
        avatarValue.textContent = C.avatarLabel(draft.avatarEmoji);

        // 带 SSID 才需要「台站备注」，备注只用于区分同一呼号下的设备
        var hasSsid = !!(parsed && parsed.ssid !== "");
        stationNoteSection.style.display = hasSsid ? "" : "none";
        if (hasSsid) {
          stationNoteTitle.textContent = RC.i18n.t("contacts.add.station_note", { ssid: parsed.ssid });
        }

        var hint = parsed && ownStation && draft.callsign === ownStation
          ? RC.i18n.t("contacts.add.current_hint")
          : parsed && ownBase && parsed.base === ownBase
            ? RC.i18n.t("contacts.add.self_hint")
            : "";
        identityHint.textContent = hint;
        identityHint.style.display = hint ? "" : "none";
      }

      callsignInput.addEventListener("input", updatePreview);
      nicknameInput.addEventListener("input", updatePreview);
      updatePreview();

      avatarRow.addEventListener("click", function () {
        ctx.openSheet("contact-avatar", {
          callsign: draft.callsign || "NEW",
          current: draft.avatarEmoji || "",
          onPick: function (emoji) {
            avatarTouched = true;
            draft.avatarEmoji = emoji || "";
            updatePreview();
          }
        });
      });

      // 保存
      var save = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        text: RC.i18n.t("contacts.add.save")
      });
      save.addEventListener("click", function () {
        var parsed = parseCallsign(callsignInput.value);
        if (!parsed) {
          ctx.toast(RC.i18n.t("contacts.add.invalid"));
          return;
        }

        // contact.save 是增量更新：只提交用户实际填写的字段，避免合并时清空已有资料
        var payload = { callsign: parsed.callsign };
        var nickname = String(nicknameInput.value || "").trim();
        if (nickname) payload.nickname = nickname;
        if (avatarTouched) payload.avatarEmoji = draft.avatarEmoji;
        // 带 SSID 时登记台站；备注为空也提交，表示只登记后缀
        if (parsed.ssid !== "") {
          payload.stationNote = String(stationNoteInput.value || "").trim();
        }

        save.setAttribute("disabled", "disabled");
        ctx.bridge.call("contact.save", payload).then(function () {
          ctx.closeOverlay();
          ctx.toast(RC.i18n.t("contacts.add.saved"));
          RC.contacts.load().then(function () { ctx.refresh(); }).catch(function () {});
        }).catch(function (err) {
          save.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      });

      var actions = U.el("div", { class: "contact-actions" });
      actions.appendChild(save);
      body.appendChild(actions);

      body.appendChild(U.el("div", {
        class: "rc-section-footer",
        text: RC.i18n.t("contacts.add.hint")
      }));

      return { el: wrap };
    }
  });
  // ============================================================
  // 名片分享 Sheet：发送目标（广播 / 私聊）+ 二维码
  // ============================================================

  RC.shell.register({
    id: "card-share",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var kind = params.kind === "self" ? "self" : "contact";
      var target = String(params.target !== undefined ? params.target : RC.session.target()).trim();
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(RC.i18n.t("cards.share.title"), function () {
        ctx.closeOverlay();
      }));
      var body = U.el("div", { class: "contact-detail" });
      wrap.appendChild(body);

      var contact = { callsign: params.callsign || "", nickname: "", avatarEmoji: "" };
      var ownCallsign = "";

      function previewHtml() {
        return '<div class="contact-head">' +
          '<div class="contact-head-avatar">' + C.avatarHtml(contact, "lg") + "</div>" +
          '<div class="contact-head-main">' +
            '<div class="contact-head-name">' + U.esc(C.displayName(contact, contact.callsign)) + "</div>" +
            '<div class="contact-head-callsign">' + U.esc(contact.callsign) + "</div>" +
            '<div class="rc-row-sub">' + U.esc(RC.i18n.t("cards.share.preview")) + "</div>" +
          "</div>" +
        "</div>";
      }

      /** 发送目标显示名：广播频道，或「昵称（基呼号）」 */
      function targetName() {
        if (!target) return RC.i18n.t("cards.share.target.broadcast");
        var selected = RC.contacts.get(target);
        var name = RC.contacts.displayName(selected, target);
        var base = RC.contacts.baseCallsign(target);
        return name === base ? base : name + "（" + base + "）";
      }

      function sendCard() {
        if (!ownCallsign || ownCallsign === "N0CALL") {
          ctx.toast(RC.i18n.t("cards.share.no_callsign"));
          return;
        }
        RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
          if (!allowed) return;
          var payload = { kind: kind, addressee: target };
          if (kind === "contact") payload.callsign = contact.callsign;
          ctx.bridge.call("chat.sendCard", payload).then(function (res) {
            var message = (res && res.message) || {};
            var fullNickname = String(contact.nickname || "").trim();
            if (fullNickname && message.cardNickname !== fullNickname) {
              ctx.toast(RC.i18n.t("cards.share.truncated"));
            }
            ctx.closeOverlay();
            var value = String(target || "ALL").toUpperCase();
            RC.shell.navigateWithin("chat", "chat", value === "ALL" ? {} : { callsign: value });
          }).catch(function (err) {
            ctx.toast(err.code === "INVALID_PARAM"
              ? RC.i18n.t("cards.share.failed")
              : (err.message || err.code));
          });
        });
      }

      function openTargetPicker() {
        ctx.openSheet("card-target", {
          exclude: kind === "self" ? contact.callsign : "",
          // 选完目标立即发送：不再退回分享面板二次确认
          onPick: function (value) { sendCard(value); }
        });
      }

      function linkRow(iconName, title, value, onClick) {
        var row = U.el("button", { class: "rc-row" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon(iconName, 18) + "<span>" + U.esc(title) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-row-value">' + U.esc(value) + "</span>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        row.addEventListener("click", onClick);
        return row;
      }

      function renderOptions() {
        body.innerHTML = "";
        body.appendChild(U.html(previewHtml()));

        var section = U.el("section", { class: "rc-section" });
        var card = U.el("div", { class: "rc-card" });
        card.appendChild(linkRow(
          "paperplane",
          RC.i18n.t("cards.share.target"),
          targetName(),
          openTargetPicker
        ));
        card.appendChild(linkRow(
          "scan",
          RC.i18n.t("cards.share.qr"),
          RC.i18n.t("cards.share.qr.sub"),
          function () {
            ctx.openSheet("qr-flash", {
              type: "card",
              text: C.encodeCard(contact),
              fps: 6,
              chunk: 120,
              title: RC.i18n.t("cards.qr.title"),
              caption: C.displayName(contact, contact.callsign) + " · " + contact.callsign
            });
          }
        ));
        section.appendChild(card);
        body.appendChild(section);

        var actions = U.el("div", { class: "contact-actions" });
        var send = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block",
          text: RC.i18n.t("cards.share.send")
        });
        send.addEventListener("click", sendCard);
        actions.appendChild(send);
        body.appendChild(actions);

        body.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("cards.share.footer")
        }));
        body.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("cards.share.send_hint")
        }));
      }

      if (kind === "self") {
        ctx.bridge.call("config.get").then(function (config) {
          ownCallsign = config.myCallsign + (config.ssid ? "-" + config.ssid : "");
          contact = {
            callsign: ownCallsign,
            nickname: config.myNickname || "",
            avatarEmoji: config.myAvatarEmoji || ""
          };
          renderOptions();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      } else {
        ctx.bridge.call("config.get").then(function (config) {
          ownCallsign = config.myCallsign + (config.ssid ? "-" + config.ssid : "");
        }).catch(function () {});
        ctx.bridge.call("contact.get", { callsign: contact.callsign }).then(function (res) {
          contact = res.contact || contact;
          renderOptions();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      return { el: wrap };
    }
  });

  // ============================================================
  // 发送目标 Sheet：广播频道或某个联系人
  // ============================================================

  RC.shell.register({
    id: "card-target",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var exclude = C.baseCallsign(params.exclude);
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(RC.i18n.t("cards.target.title"), function () {
        ctx.closeOverlay();
      }));

      var section = U.el("section", { class: "rc-section" });
      var card = U.el("div", { class: "rc-card" });
      section.appendChild(card);
      wrap.appendChild(section);

      function pick(value) {
        if (params.onPick) params.onPick(value);
      }

      // 广播频道置顶，视觉结构与联系人行一致：头像位 + 名称 + 说明
      var broadcast = U.el("button", { class: "rc-row contact-row" });
      broadcast.innerHTML =
        '<span class="rc-avatar rc-avatar-md rc-avatar-tone-0 rc-avatar-icon" role="img" ' +
          'aria-label="' + U.esc(RC.i18n.t("cards.share.target.broadcast")) + '">' +
          U.icon("chat", 18) + "</span>" +
        '<div class="rc-row-grow">' +
          '<div class="contact-name">' + U.esc(RC.i18n.t("cards.share.target.broadcast")) + "</div>" +
          '<div class="rc-row-sub">' + U.esc(RC.i18n.t("cards.share.target.broadcast.sub")) + "</div>" +
        "</div>" +
        '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
      broadcast.addEventListener("click", function () { pick(""); });
      card.appendChild(broadcast);

      C.load().then(function (contacts) {
        var options = (contacts || []).filter(function (contact) {
          return C.baseCallsign(contact.callsign) !== exclude;
        });
        options.forEach(function (contact) {
          var row = U.el("button", { class: "rc-row contact-row" });
          row.innerHTML =
            C.avatarHtml(contact, "md") +
            '<div class="rc-row-grow">' +
              '<div class="contact-name">' + U.esc(C.displayName(contact)) + "</div>" +
              '<div class="rc-row-sub">' + U.esc(contact.callsign) + "</div>" +
            "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          row.addEventListener("click", function () { pick(contact.callsign); });
          card.appendChild(row);
        });
        if (!options.length) {
          card.appendChild(U.el("div", {
            class: "rc-section-sub",
            text: RC.i18n.t("cards.target.empty")
          }));
        }
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
      });

      return { el: wrap };
    }
  });
})(window);
