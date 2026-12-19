/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/kiss-device-picker.js —— KISS TNC 设备选择 Sheet
 *
 * USB / 蓝牙 SPP / 蓝牙 LE 共用同一个选择器；
 * 设备来源与空状态由当前传输方式决定。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  var ICONS = {
    usb: "plug",
    bluetoothClassic: "antenna",
    bluetoothLE: "antenna",
    quansheng: "antenna"
  };

  var EMPTY_KEYS = {
    usb: "settings.link.empty.usb",
    bluetoothClassic: "settings.link.empty.bt",
    bluetoothLE: "settings.link.empty.ble",
    quansheng: "settings.link.quansheng.empty"
  };

  RC.shell.register({
    id: "kiss-device-picker",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var domain = params.domain || "kiss";
      var transport = params.transport || (domain === "quansheng" ? "quansheng" : "usb");
      var selectedId = params.selectedId || "";
      var refreshing = false;

      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(RC.i18n.t(domain === "quansheng"
          ? "settings.link.quansheng.device.pick"
          : "settings.link.device.pick"), function () {
          ctx.closeOverlay();
        })
      ]);

      var card = U.el("div", { class: "rc-card" });
      card.style.marginTop = "12px";
      wrap.appendChild(card);

      var note = U.el("div", { class: "rc-note" });
      note.style.cssText = "margin-top:10px;display:none";
      wrap.appendChild(note);

      var refresh = U.el("button", {
        class: "rc-btn rc-btn-block rc-btn-refresh",
        html: U.icon("refresh", 16) + "<span>" +
          U.esc(RC.i18n.t(transport === "bluetoothLE"
            ? "settings.link.scan" : "settings.link.refresh")) + "</span>"
      });
      refresh.style.marginTop = "12px";
      wrap.appendChild(refresh);

      function setBusy(busy) {
        refreshing = busy;
        if (busy) {
          refresh.setAttribute("disabled", "disabled");
          refresh.classList.add("is-spinning");
          refresh.querySelector("span").textContent = RC.i18n.t("settings.link.scanning");
        } else {
          refresh.removeAttribute("disabled");
          refresh.classList.remove("is-spinning");
          refresh.querySelector("span").textContent = RC.i18n.t(transport === "bluetoothLE"
            ? "settings.link.scan" : "settings.link.refresh");
        }
      }

      function paint(devices) {
        card.innerHTML = "";
        if (!devices.length) {
          card.appendChild(U.el("div", {
            class: "rc-note",
            html: U.icon("alert", 15) + "<span>" +
              U.esc(RC.i18n.t(EMPTY_KEYS[transport])) + "</span>"
          }));
          return;
        }
        devices.forEach(function (device) {
          var row = U.el("button", { class: "rc-row" });
          row.innerHTML =
            '<div class="rc-row-label">' + U.icon(ICONS[transport] || "plug", 18) +
            "<span>" + U.esc(device.name || device.id) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            (device.detail
              ? '<span class="rc-row-sub">' + U.esc(device.detail) + "</span>"
              : "") +
            (device.id === selectedId
              ? '<span class="rc-chevron">' + U.icon("check", 16) + "</span>"
              : "");
          row.addEventListener("click", function () {
            if (params.onPick) params.onPick(device);
            ctx.closeOverlay();
          });
          card.appendChild(row);
        });
      }

      function showNote(text) {
        if (!text) {
          note.style.display = "none";
          note.innerHTML = "";
          return;
        }
        note.style.display = "";
        note.innerHTML = U.icon("alert", 15) + "<span>" + U.esc(text) + "</span>";
      }

      function load(forceRefresh) {
        if (refreshing) return;
        setBusy(true);
        if (!card.querySelector(".rc-row")) {
          card.innerHTML = '<div class="rc-note"><span>' +
            U.esc(RC.i18n.t("settings.link.scanning")) + "</span></div>";
        }
        var method = domain === "quansheng" ? "quansheng.devices.scan" : "kiss.devices.list";
        ctx.bridge.call(method, {
          transport: transport,
          refresh: !!forceRefresh
        }).then(function (res) {
          var devices = (res && res.devices) || [];
          paint(devices);
          showNote(res && res.permission && res.permission !== "granted"
            ? RC.i18n.t(domain === "quansheng"
              ? "settings.link.quansheng.error.permission"
              : "settings.link.error.permission") : "");
        }).catch(function (err) {
          paint([]);
          showNote(err && err.message ? err.message : RC.i18n.t("settings.link.error.noDevice"));
        }).then(function () {
          setBusy(false);
        });
      }

      refresh.addEventListener("click", function () { load(true); });

      paint([]);
      load(false);

      return { el: wrap };
    }
  });
})(window);
