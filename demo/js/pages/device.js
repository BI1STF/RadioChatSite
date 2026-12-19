/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/device.js —— 设备设置子页 + 音频设备选择器 + 语音通路自检
 *
 * 设备页只负责音频路由、链路检测与语音通路自检；
 * 输入/输出增益、VOX、预设与校准统一在「设置 → 音频」。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  /** 类型标签对应的图标 */
  var CATEGORY_ICON = { wired: "plug", bluetooth: "antenna", builtin: "mic" };

  /** 设备显示名：内置设备用本地化文案，其余用系统名称 */
  function deviceLabel(device) {
    if (!device) return RC.i18n.t("device.none");
    if (device.category === "builtin") {
      return device.kind === "tx"
        ? RC.i18n.t("device.builtin_speaker")
        : RC.i18n.t("device.builtin_mic");
    }
    return device.name || RC.i18n.t("device.device_type." + device.category);
  }

  /** 类型标签文案 */
  function categoryLabel(category) {
    return RC.i18n.t("device.device_type." + (CATEGORY_ICON[category] ? category : "builtin"));
  }

  var PRESETS = [
    { name: "Kenwood TH-D75", params: { voxPreambleDuration: 300, txGain: 0.8, rxGain: 0.75, connectionMode: "bluetooth" } },
    { name: "Yaesu FT-3DR", params: { voxPreambleDuration: 400, txGain: 0.7, rxGain: 0.85, connectionMode: "wired" } },
    { name: "Baofeng UV-5R", params: { voxPreambleDuration: 500, txGain: 0.9, rxGain: 0.6, connectionMode: "wired" } }
  ];

  /** 通用滑块行：标签 + 数值 + range。
   *  拖动过程中只更新数值与内存状态，松手（change）才落库——
   *  每个 input 事件都走一次原生存盘会让滑块明显卡顿。 */
  function sliderRow(label, value, min, max, step, format, onLive, onCommit) {
    var box = U.el("div", { class: "rc-slider-box" });
    box.innerHTML =
      '<div class="rc-slider-head"><span>' + U.esc(label) + "</span>" +
      '<span class="rc-slider-val">' + U.esc(format(value)) + "</span></div>";
    var range = U.el("input", { class: "rc-slider", type: "range", min: min, max: max, step: step, value: value });
    var out = box.querySelector(".rc-slider-val");
    range.addEventListener("input", function () {
      var current = parseFloat(range.value);
      out.textContent = format(current);
      onLive(current);
    });
    range.addEventListener("change", function () {
      onCommit(parseFloat(range.value));
    });
    box.appendChild(range);
    return box;
  }

  RC.shell.register({
    id: "device",
    icon: "plug",

    title: "device.title",
    subtitle: function () {
      return RC.i18n.t("device.subtitle");
    },

    mount: function (ctx) {
      var config = {};
      var route = {};
      var inputs = [];
      var outputs = [];

      var wrap = U.el("div", { class: "rc-scrollpad" });
      var routeSection = U.el("section", { class: "rc-section" });
      var audioSection = U.el("section", { class: "rc-section" });
      var presetSection = U.el("section", { class: "rc-section" });
      var calibSection = U.el("section", { class: "rc-section" });
      var linkSection = U.el("section", { class: "rc-section" });
      var kissSection = U.el("section", { class: "rc-section" });
      var quanshengSection = U.el("section", { class: "rc-section" });
      U.append(wrap, [linkSection, kissSection, quanshengSection, routeSection, audioSection, presetSection, calibSection]);

      /** 首屏骨架：连接方式先出现，其余分组显示等高占位，避免整页白屏 */
      function skeletonCard(rows) {
        var card = U.el("div", { class: "rc-card" });
        for (var i = 0; i < rows; i += 1) {
          card.appendChild(U.el("div", { class: "rc-skeleton-row" }));
        }
        return card;
      }

      function renderSkeleton() {
        linkSection.innerHTML = '<div class="rc-section-title">' +
          U.esc(RC.i18n.t("device.section.link")) + "</div>";
        linkSection.appendChild(skeletonCard(2));
        [kissSection, quanshengSection, routeSection, audioSection, presetSection, calibSection]
          .forEach(function (section) {
            section.innerHTML = "";
            section.appendChild(skeletonCard(1));
          });
        kissSection.style.display = "none";
        quanshengSection.style.display = "none";
      }

      renderSkeleton();

      // ---------------------- 连接方式（音频 / KISS TNC） ----------------------

      var kiss = null;
      var quansheng = null;
      var kissAdvancedOpen = false;
      var KISS_BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400];

      function section(title) {
        var node = U.el("section", { class: "rc-section" });
        node.innerHTML = '<div class="rc-section-title">' + U.esc(title) + "</div>";
        return node;
      }

      function plainRow(label, iconName, valueHtml) {
        var node = U.el("div", { class: "rc-row" });
        node.innerHTML =
          '<div class="rc-row-label">' + (iconName ? U.icon(iconName, 18) : "") +
          "<span>" + U.esc(label) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value">' + (valueHtml || "") + "</div>";
        return node;
      }

      function kissRow(label, iconName, control) {
        var node = U.el("div", { class: "rc-row" });
        node.innerHTML =
          '<div class="rc-row-label">' + (iconName ? U.icon(iconName, 18) : "") +
          "<span>" + U.esc(label) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        if (control) node.appendChild(control);
        return node;
      }

      function reloadKiss() {
        if (!RC.bridge.supports("kiss.settings.get")) return Promise.resolve();
        return ctx.bridge.call("kiss.settings.get").then(function (res) {
          kiss = res || null;
          renderMode();
        }).catch(function () {});
      }

      function reloadQuansheng() {
        if (!RC.bridge.supports("quansheng.settings.get")) return Promise.resolve();
        return ctx.bridge.call("quansheng.settings.get").then(function (res) {
          quansheng = res || null;
          renderMode();
        }).catch(function () {});
      }

      function saveKiss(values) {
        return ctx.bridge.call("kiss.settings.set", values).then(function (res) {
          kiss = res || kiss;
          renderMode();
          // 连接方式可能切换：同步会话页顶栏的守听 / 链路状态
          if (RC.shell.refreshStatus) RC.shell.refreshStatus();
          return kiss;
        }).catch(function (err) {
          ctx.toast(kissErrorText(err.code) || err.message || err.code);
          throw err;
        });
      }

      function saveQuansheng(values) {
        return ctx.bridge.call("quansheng.settings.set", values).then(function (res) {
          quansheng = res || quansheng;
          renderMode();
          // 连接方式可能切换：同步会话页顶栏的守听 / 链路状态
          if (RC.shell.refreshStatus) RC.shell.refreshStatus();
          return quansheng;
        }).catch(function (err) {
          ctx.toast(quanshengErrorText(err.code) || err.message || err.code);
          throw err;
        });
      }

      function kissDeviceKey(transport) {
        return transport === "usb" ? "kissUsbDeviceId"
          : transport === "bluetoothClassic" ? "kissBtDeviceId"
          : transport === "bluetoothLE" ? "kissBleDeviceId"
          : "";
      }

      function linkMode() {
        var q = quansheng && quansheng.config ? quansheng.config.aprsLinkMode : "";
        var k = kiss && kiss.config ? kiss.config.aprsLinkMode : "";
        if (q === "gateway" || k === "gateway") return "gateway";
        if (q === "quanshengBle") return q;
        if (k === "kiss") return k;
        return "audio";
      }

      function transportValue() {
        var mode = linkMode();
        if (mode === "gateway") return "gateway";
        if (mode === "quanshengBle") return "bluetoothLE";
        if (mode === "kiss" && kiss && kiss.config) {
          return kiss.config.kissTransport || "bluetoothLE";
        }
        return "audio";
      }

      function brandValue() {
        var transport = transportValue();
        if (transport !== "bluetoothLE") return "";
        return linkMode() === "quanshengBle" ? "quansheng" : "kiss";
      }

      function kissErrorText(value) {
        var map = {
          KISS_UNSUPPORTED: "settings.link.error.unsupported",
          KISS_NO_DEVICE: "settings.link.error.noDevice",
          KISS_PERMISSION_DENIED: "settings.link.error.permission",
          KISS_CONNECT_FAILED: "settings.link.error.connect",
          KISS_DISCONNECTED: "settings.link.error.disconnected",
          KISS_INVALID_PARAM: "settings.link.error.invalidParam"
        };
        return map[value] ? RC.i18n.t(map[value]) : value;
      }

      function quanshengErrorText(value) {
        var map = {
          QBL_UNSUPPORTED: "settings.link.quansheng.error.unsupported",
          QBL_NO_DEVICE: "settings.link.quansheng.error.noDevice",
          QBL_PERMISSION_DENIED: "settings.link.quansheng.error.permission",
          QBL_CONNECT_FAILED: "settings.link.quansheng.error.connect",
          QBL_IDENTIFY_FAILED: "settings.link.quansheng.error.identify",
          QBL_NOT_K8: "settings.link.quansheng.error.notK8",
          QBL_PASSWORD_SET: "settings.link.quansheng.error.password",
          QBL_FRAME_TOO_LONG: "settings.link.quansheng.error.frameTooLong",
          QBL_INVALID_TEXT: "settings.link.quansheng.error.invalidText",
          QBL_WRITE_FAILED: "settings.link.quansheng.error.writeFailed",
          QBL_TIMEOUT: "settings.link.quansheng.error.timeout",
          QBL_DEVICE_REJECTED: "settings.link.quansheng.error.deviceRejected",
          QBL_DISCONNECTED: "settings.link.quansheng.error.disconnected"
        };
        return map[value] ? RC.i18n.t(map[value]) : value;
      }

      function openKissDevicePicker() {
        if (!kiss) return;
        var transport = kiss.config.kissTransport;
        var key = kissDeviceKey(transport);
        ctx.openSheet("kiss-device-picker", {
          domain: "kiss",
          transport: transport,
          selectedId: kiss.device ? kiss.device.id : (kiss.config[key] || ""),
          onPick: function (device) {
            var values = { kissTransport: transport };
            values[key] = device.id;
            saveKiss(values).then(function () {
              return ctx.bridge.call("kiss.connect", {
                transport: transport,
                deviceId: device.id
              });
            }).then(reloadKiss).catch(function () {});
          }
        });
      }

      function openQuanshengDevicePicker() {
        if (!quansheng) return;
        ctx.openSheet("kiss-device-picker", {
          domain: "quansheng",
          transport: "quansheng",
          selectedId: quansheng.device
            ? quansheng.device.id
            : ((quansheng.config && quansheng.config.quanshengDeviceId) || ""),
          onPick: function (device) {
            ctx.bridge.call("quansheng.settings.set", {
              quanshengDeviceId: device.id
            }).then(function () {
              return ctx.bridge.call("quansheng.connect", { deviceId: device.id });
            }).then(reloadQuansheng).catch(function () {});
          }
        });
      }

      function setLink(transport, brand) {
        if (transport === "gateway") {
          var saveGateway = RC.bridge.supports("kiss.settings.set")
            ? saveKiss({ aprsLinkMode: "gateway" })
            : saveQuansheng({ aprsLinkMode: "gateway" });
          return saveGateway.then(function () {
            return Promise.all([reloadKiss(), reloadQuansheng()]);
          }).then(function () {
            ctx.alert({
              title: RC.i18n.t("device.link.gatewayTitle"),
              message: RC.i18n.t("device.link.gatewayAlert"),
              confirmText: RC.i18n.t("device.link.gatewayOk")
            });
          });
        }
        if (transport === "audio") {
          var call = RC.bridge.supports("kiss.settings.set")
            ? saveKiss({ aprsLinkMode: "audio" })
            : saveQuansheng({ aprsLinkMode: "audio" });
          return call.then(function () {
            return Promise.all([reloadKiss(), reloadQuansheng()]);
          });
        }
        if (transport === "bluetoothLE" && brand === "quansheng") {
          return saveQuansheng({ aprsLinkMode: "quanshengBle" }).then(function () {
            return Promise.all([reloadKiss(), reloadQuansheng()]).then(function () {
              if (!quansheng || !quansheng.device) openQuanshengDevicePicker();
            });
          });
        }
        return saveKiss({ aprsLinkMode: "kiss", kissTransport: transport }).then(function () {
          return Promise.all([reloadKiss(), reloadQuansheng()]).then(function () {
            if (kiss && !kiss.device) openKissDevicePicker();
          });
        });
      }

      function openOptionPicker(title, options, value, onPick) {
        ctx.openSheet("option-picker", {
          title: title,
          options: options,
          value: value,
          onPick: onPick
        });
      }

      function optionLabel(options, value) {
        var found = options.filter(function (option) {
          return String(option.value) === String(value);
        })[0];
        return found ? found.label : String(value);
      }

      function renderLink() {
        linkSection.innerHTML = '<div class="rc-section-title">' +
          U.esc(RC.i18n.t("device.section.link")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        var transports = kiss && kiss.supportedTransports ? kiss.supportedTransports : [];
        var quanshengSupported = !!(quansheng && quansheng.supported);
        var bleSupported = transports.indexOf("bluetoothLE") >= 0 || quanshengSupported;
        var transport = transportValue();
        var brand = brandValue();

        var transportOptions = [{ value: "audio", label: RC.i18n.t("settings.link.transport.audio") }];
        if (bleSupported) {
          transportOptions.push({ value: "bluetoothLE", label: RC.i18n.t("settings.link.transport.ble") });
        }
        if (transports.indexOf("bluetoothClassic") >= 0) {
          transportOptions.push({ value: "bluetoothClassic", label: RC.i18n.t("settings.link.transport.spp") });
        }
        if (transports.indexOf("usb") >= 0) {
          transportOptions.push({ value: "usb", label: RC.i18n.t("settings.link.transport.usb") });
        }
        transportOptions.push({ value: "gateway", label: RC.i18n.t("settings.link.transport.gateway") });

        var transportRow = U.el("button", { class: "rc-row", type: "button" });
        transportRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(RC.i18n.t("device.link.mode")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value">' + U.esc(optionLabel(transportOptions, transport)) + "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        transportRow.addEventListener("click", function () {
          openOptionPicker(RC.i18n.t("device.link.pick"), transportOptions, transport, function (value) {
            if (value === "bluetoothLE" && !brand) {
              openBrandPicker();
              return;
            }
            setLink(value, value === "bluetoothLE" ? brand : null);
          });
        });
        card.appendChild(transportRow);

        if (transport === "bluetoothLE") {
          var brandOptions = [];
          if (transports.indexOf("bluetoothLE") >= 0) {
            brandOptions.push({ value: "kiss", label: RC.i18n.t("settings.link.brand.kiss") });
          }
          if (quanshengSupported) {
            brandOptions.push({ value: "quansheng", label: RC.i18n.t("settings.link.brand.quansheng") });
          }
          var brandRow = U.el("button", { class: "rc-row", type: "button" });
          brandRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.link.brand")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value">' + U.esc(optionLabel(brandOptions, brand || "kiss")) + "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          brandRow.addEventListener("click", openBrandPicker);
          card.appendChild(brandRow);
        }

        var footers = transport === "gateway" ? ["settings.link.footer.gateway"]
          : transport === "audio" ? ["settings.link.footer.audio"] : [];
        if (bleSupported && transports.length === 1 && transports[0] === "bluetoothLE") {
          footers.push("settings.link.footer.ios");
        }
        footers.forEach(function (key) {
          card.appendChild(U.el("div", { class: "rc-section-footer", text: RC.i18n.t(key) }));
        });
        linkSection.appendChild(card);
      }

      function openBrandPicker() {
        var transports = kiss && kiss.supportedTransports ? kiss.supportedTransports : [];
        var options = [];
        if (transports.indexOf("bluetoothLE") >= 0) {
          options.push({ value: "kiss", label: RC.i18n.t("settings.link.brand.kiss") });
        }
        if (quansheng && quansheng.supported) {
          options.push({ value: "quansheng", label: RC.i18n.t("settings.link.brand.quansheng") });
        }
        openOptionPicker(RC.i18n.t("settings.link.brand"), options, brandValue() || "kiss", function (value) {
          setLink("bluetoothLE", value);
        });
      }

      function renderKiss() {
        kissSection.innerHTML = '<div class="rc-section-title">' +
          U.esc(RC.i18n.t("device.section.kiss")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        var transport = kiss.config.kissTransport;
        var transportIcon = transport === "usb" ? "plug" : "antenna";
        var deviceName = kiss.device && kiss.device.name
          ? kiss.device.name : RC.i18n.t("settings.link.device.none");
        var deviceRow = U.el("button", { class: "rc-row", type: "button" });
        deviceRow.innerHTML =
          '<div class="rc-row-label">' + U.icon(transportIcon, 18) + "<span>" +
          U.esc(RC.i18n.t("settings.link.device")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-sub">' + U.esc(deviceName) + "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        deviceRow.addEventListener("click", openKissDevicePicker);
        card.appendChild(deviceRow);

        if (transport === "usb") {
          var baud = parseInt(kiss.config.kissBaudRate, 10) || 115200;
          var baudRates = KISS_BAUD_RATES.slice();
          if (baudRates.indexOf(baud) < 0) baudRates.push(baud);
          baudRates.sort(function (a, b) { return a - b; });
          var baudOptions = baudRates.map(function (rate) {
            return { value: rate, label: rate + " bps" };
          });
          var baudRow = U.el("button", { class: "rc-row", type: "button" });
          baudRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("timer", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.link.baud")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value">' + U.esc(optionLabel(baudOptions, baud)) + "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          baudRow.addEventListener("click", function () {
            openOptionPicker(RC.i18n.t("settings.link.baud"), baudOptions, baud, function (value) {
              saveKiss({ kissBaudRate: parseInt(value, 10) || 115200 });
            });
          });
          card.appendChild(baudRow);
        }

        var advanced = U.el("button", {
          class: "rc-row beacon-advanced-toggle", type: "button",
          "aria-expanded": String(kissAdvancedOpen)
        });
        advanced.innerHTML =
          '<div class="rc-row-label">' + U.icon("gear", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.link.advanced")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        advanced.addEventListener("click", function () {
          kissAdvancedOpen = !kissAdvancedOpen;
          renderMode();
        });
        card.appendChild(advanced);

        if (kissAdvancedOpen) {
          var initRow = U.el("div", { class: "rc-row beacon-advanced" });
          initRow.style.display = "block";
          initRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("key", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.link.init")) + "</span></div>" +
            '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.link.init.hint")) + "</div>";
          var initInput = U.el("input", {
            class: "rc-input", type: "text", autocomplete: "off",
            value: kiss.config.kissInitString || ""
          });
          initInput.style.cssText = "width:100%;margin-top:8px";
          initInput.addEventListener("change", function () {
            saveKiss({ kissInitString: initInput.value });
          });
          initRow.appendChild(initInput);
          card.appendChild(initRow);
        }

        var status = kiss.status || {};
        var state = status.state || "disconnected";
        var statusText = RC.i18n.t("settings.link.status." + state);
        var detail = state === "connected" && (status.framesTx || status.framesRx)
          ? " · TX " + (status.framesTx || 0) + " / RX " + (status.framesRx || 0)
          : status.lastError ? " · " + kissErrorText(status.lastError) : "";
        var dotClass = "aprs-status-dot" +
          (state === "connected" ? " is-connected"
            : state === "connecting" ? " is-connecting"
            : state === "error" ? " is-error" : "");
        var statusValue = U.el("span", { class: "aprs-status" });
        statusValue.innerHTML = '<span class="' + dotClass + '"></span>' +
          U.esc(statusText + detail);
        card.appendChild(plainRow(RC.i18n.t("settings.link.status"), "info",
          statusValue.outerHTML));

        if (state !== "connected") {
          var reconnect = U.el("button", {
            class: "rc-btn rc-btn-block", type: "button",
            text: RC.i18n.t("settings.link.reconnect")
          });
          reconnect.style.marginTop = "10px";
          reconnect.addEventListener("click", function () {
            ctx.bridge.call("kiss.connect", {
              transport: transport,
              deviceId: kiss.device ? kiss.device.id : undefined
            }).then(reloadKiss).catch(function (err) {
              ctx.toast(kissErrorText(err.code) || err.message || err.code);
            });
          });
          card.appendChild(reconnect);
        }

        card.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("settings.link.footer.kiss")
        }));
        kissSection.appendChild(card);
      }

      function renderQuansheng() {
        quanshengSection.innerHTML = '<div class="rc-section-title">' +
          U.esc(RC.i18n.t("device.section.quansheng")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        var qs = quansheng || {};
        var status = qs.status || {};
        var deviceName = qs.device && qs.device.name
          ? qs.device.name : RC.i18n.t("settings.link.quansheng.device.none");
        var deviceRow = U.el("button", { class: "rc-row", type: "button" });
        deviceRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.link.quansheng.device")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-sub">' + U.esc(deviceName) + "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        deviceRow.addEventListener("click", openQuanshengDevicePicker);
        card.appendChild(deviceRow);

        var state = status.state || "disconnected";
        var statusText = RC.i18n.t("settings.link.status." + state);
        var detail = "";
        if (state === "connected") {
          detail = " · TX " + (status.framesTx || 0) + " / RX " + (status.framesRx || 0);
        } else if (status.lastError) {
          detail = " · " + quanshengErrorText(status.lastError);
        }
        var dotClass = "aprs-status-dot" +
          (state === "connected" ? " is-connected"
            : state === "connecting" || state === "identifying" || state === "scanning"
              ? " is-connecting"
              : state === "error" ? " is-error" : "");
        var statusValue = U.el("span", { class: "aprs-status" });
        statusValue.innerHTML = '<span class="' + dotClass + '"></span>' +
          U.esc(statusText + detail);
        card.appendChild(plainRow(RC.i18n.t("settings.link.status"), "info",
          statusValue.outerHTML));

        if (status.firmware) {
          var verified = status.firmware === "8.01.49" || status.firmware === "8.02.16";
          var firmware = status.firmware + (verified ? "" : " · " +
            RC.i18n.t("settings.link.quansheng.firmware.unverified"));
          card.appendChild(plainRow(RC.i18n.t("settings.link.quansheng.firmware"),
            "info", U.esc(firmware)));
        }

        if (state !== "connected") {
          var reconnect = U.el("button", {
            class: "rc-btn rc-btn-block", type: "button",
            text: RC.i18n.t("settings.link.reconnect")
          });
          reconnect.style.marginTop = "10px";
          reconnect.addEventListener("click", function () {
            var deviceId = qs.device ? qs.device.id
              : ((qs.config && qs.config.quanshengDeviceId) || "");
            if (!deviceId) {
              openQuanshengDevicePicker();
              return;
            }
            ctx.bridge.call("quansheng.connect", { deviceId: deviceId })
              .then(reloadQuansheng)
              .catch(function (err) {
                ctx.toast(quanshengErrorText(err.code) || err.message || err.code);
              });
          });
          card.appendChild(reconnect);
        }

        quanshengSection.appendChild(card);
        // 长边界说明放「菜单」之后，作为分组外说明，避免占满卡片底部
        quanshengSection.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("settings.link.footer.quansheng")
        }));
      }

      function renderMode(skipAudio) {
        var mode = linkMode();
        var isKiss = mode === "kiss";
        var isQuansheng = mode === "quanshengBle";
        var isAudio = mode === "audio";
        renderLink();
        [routeSection, audioSection, presetSection, calibSection].forEach(function (node) {
          node.style.display = isAudio ? "" : "none";
        });
        kissSection.style.display = isKiss ? "" : "none";
        quanshengSection.style.display = isQuansheng ? "" : "none";
        if (isKiss) {
          renderKiss();
        } else if (isQuansheng) {
          renderQuansheng();
        } else if (!skipAudio) {
          renderRoute();
          renderAudio();
          renderPresets();
          renderCalibration();
        }
      }

      // ---------------------- 路由与设备 ----------------------

      /** 输入与输出设备 id 不同，按 UID 在两侧都找一次 */
      function findDevice(uid) {
        if (!uid) return null;
        var all = inputs.concat(outputs);
        for (var i = 0; i < all.length; i += 1) {
          if (all[i].uid === uid) return all[i];
        }
        return null;
      }

      function builtInDevice() {
        for (var i = 0; i < inputs.length; i += 1) {
          if (inputs[i].category === "builtin") return inputs[i];
        }
        return null;
      }

      function deviceDisplayName(device) {
        return deviceLabel(device);
      }

      /** 设备类型标签；内置设备的名称已说明类型，不再重复显示标签 */
      function tagHtml(category) {
        if (category === "builtin") return "";
        return '<span class="rc-badge rc-badge-phase2">' + U.esc(categoryLabel(category)) + "</span>";
      }

      /** iOS 无法独立指定发射输出：只有跟随接收 */
      function isFollowOnly() {
        return RC.bridge.platform && RC.bridge.platform() === "ios";
      }

      function routeValueHtml() {
        var rx = findDevice(route.rxPortUID);
        var tx = findDevice(route.txPortUID);
        var ptt = findDevice(route.pttPortUID);
        return {
          rx: deviceDisplayName(rx) + " " + (rx ? tagHtml(rx.category) : ""),
          tx: tx
            ? deviceDisplayName(tx) + " " + tagHtml(tx.category)
            : U.esc(RC.i18n.t("device.follow_rx")) + " · " + U.esc(deviceDisplayName(rx)),
          ptt: deviceDisplayName(ptt || builtInDevice()) +
            " " + (ptt || builtInDevice() ? tagHtml((ptt || builtInDevice()).category) : "")
        };
      }

      function routeRow(labelKey, iconName, valueHtml, onClick, disabled) {
        var row = U.el("div", { class: "rc-row" });
        if (onClick && !disabled) {
          row = U.el("button", { class: "rc-row" });
          row.addEventListener("click", onClick);
        }
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon(iconName, 18) +
          "<span>" + U.esc(RC.i18n.t(labelKey)) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value">' + valueHtml + "</div>" +
          (onClick && !disabled ? '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>" : "");
        return row;
      }

      /** 选择器候选项：发射去向用输出设备，其余用输入设备 */
      function pickerOptions(target) {
        if (target === "tx") {
          var follow = {
            value: "",
            label: RC.i18n.t("device.follow_rx"),
            meta: "",
            icon: "antenna"
          };
          return [follow].concat(outputs.map(toOption));
        }
        // 设置阶段列出全部输入设备；与接收来源相同的非法组合在按下 PTT 时再拦截
        return inputs.map(toOption);
      }

      function toOption(device) {
        return {
          value: device.uid,
          label: deviceDisplayName(device),
          meta: categoryLabel(device.category),
          icon: CATEGORY_ICON[device.category] || "plug"
        };
      }

      /** 打开设备选择器（底部弹层） */
      function openPicker(target) {
        var options = pickerOptions(target);
        var current = target === "rx" ? route.rxPortUID
          : target === "tx" ? route.txPortUID
          : route.pttPortUID;

        var titleKey = target === "rx" ? "device.rx_source"
          : target === "tx" ? "device.tx_target"
          : "device.ptt_source";
        ctx.openSheet("device-picker", {
          title: RC.i18n.t(titleKey),
          options: options,
          value: current,
          target: target,
          onPick: function (uid) {
            if (target === "tx") {
              saveRoute({ txPortUID: uid });
            } else if (target === "ptt") {
              saveRoute({ pttPortUID: uid });
            } else {
              saveRoute({ rxPortUID: uid });
            }
          },
          onRefresh: function (done) {
            loadInputs().then(function () {
              done(pickerOptions(target), target === "rx" ? route.rxPortUID
                : target === "tx" ? route.txPortUID : route.pttPortUID);
            }).catch(function (err) {
              ctx.toast(err.message || err.code);
              done(options, current);
            });
          }
        });
      }

      function renderRoute() {
        routeSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("device.section.route")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        var values = routeValueHtml();
        var mode = route.connectionMode || "wired";

        card.appendChild(routeRow("device.connection_mode", "gear",
          '<span class="rc-row-sub">' + U.esc(RC.i18n.t("connection_mode." + mode)) + "</span>", null, true));
        card.appendChild(routeRow("device.rx_source", "plug", values.rx, function () { openPicker("rx"); }));
        card.appendChild(routeRow("device.tx_target", "antenna", values.tx, function () { openPicker("tx"); }, isFollowOnly()));
        card.appendChild(routeRow("device.ptt_source", "mic", values.ptt, function () { openPicker("ptt"); }));

        // 语音通路自检入口：保留连接状态，点开可播放测试音 + 查看接收电平
        var statusHtml =
          '<i class="rc-dot" data-state="' + (route.connected ? "idle" : "off") + '"></i> ' +
          U.esc(route.connected ? RC.i18n.t("device.connected") : RC.i18n.t("device.disconnected"));
        var statusRow = routeRow(
          "device.selftest.title",
          "waveform",
          '<span class="rc-row-sub" style="display:inline-flex;align-items:center;gap:6px">' +
            statusHtml + "</span>",
          function () { ctx.openSheet("voice-selftest"); }
        );
        card.appendChild(statusRow);

        routeSection.appendChild(card);

        if (!route.supportsVoice) {
          routeSection.appendChild(U.el("div", {
            class: "rc-note",
            style: "margin-top:10px",
            html: U.icon("alert", 15) + "<span>" + U.esc(RC.i18n.t("device.speaker_mode_hint")) + "</span>"
          }));
        }
      }

      // ---------------------- 音频参数（并入设备页） ----------------------

      function saveConfig(values) {
        Object.assign(config, values);
        return ctx.bridge.call("config.set", { values: values }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function renderAudio() {
        audioSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("settings.section.audio")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        U.append(card, [
          sliderRow(RC.i18n.t("device.tx_gain"), config.txGain, 0, 1, 0.01,
            function (v) { return (v * 100).toFixed(0) + "%"; },
            function (v) { config.txGain = v; },
            function (v) { saveConfig({ txGain: v }); }),
          sliderRow(RC.i18n.t("device.rx_gain"), config.rxGain, 0, 1, 0.01,
            function (v) { return (v * 100).toFixed(0) + "%"; },
            function (v) { config.rxGain = v; },
            function (v) { saveConfig({ rxGain: v }); }),
          sliderRow(RC.i18n.t("device.vox_preamble"), config.voxPreambleDuration, 100, 2000, 10,
            function (v) { return v + " ms"; },
            function (v) { config.voxPreambleDuration = v; },
            function (v) { saveConfig({ voxPreambleDuration: v }); }),
          sliderRow(RC.i18n.t("device.tx_tail"), config.txTailDuration, 10, 600, 10,
            function (v) { return v + " ms"; },
            function (v) { config.txTailDuration = v; },
            function (v) { saveConfig({ txTailDuration: v }); })
        ]);
        audioSection.appendChild(card);
      }

      function applyPreset(preset) {
        ctx.confirm({
          title: RC.i18n.t("settings.audio.preset.confirm.title"),
          message: RC.i18n.t("settings.audio.preset.confirm.message", { name: preset.name }),
          confirmText: RC.i18n.t("settings.audio.preset.confirm.ok"),
          cancelText: RC.i18n.t("contacts.cancel")
        }).then(function (ok) {
          if (!ok) return;
          saveConfig(preset.params);
          renderAudio();
          ctx.toast(RC.i18n.t("device.preset.applied"));
        });
      }

      function renderPresets() {
        presetSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("device.section.preset")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        var row = U.el("button", { class: "rc-row" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(RC.i18n.t("device.preset.pick")) + "</span></div>" +
          '<div class="rc-row-grow"></div><span class="rc-chevron">' +
          U.icon("chevron", 16) + "</span>";
        row.addEventListener("click", function () {
          ctx.openSheet("device-preset", { onPick: applyPreset });
        });
        card.appendChild(row);
        presetSection.appendChild(card);
      }

      function renderCalibration() {
        calibSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("device.section.calibration")) + "</div>" +
          '<div class="rc-card"><button class="rc-row">' +
          '<div class="rc-row-label">' + U.icon("waveform", 18) + "<span>" +
          U.esc(RC.i18n.t("device.start_calibration")) + "</span></div>" +
          '<div class="rc-row-grow"></div><span class="rc-chevron">' + U.icon("chevron", 16) + "</span></button></div>";
        calibSection.querySelector("button").addEventListener("click", function () {
          ctx.openSheet("calibration");
        });
      }

      function loadInputs() {
        return ctx.bridge.call("device.listInputs").then(function (res) {
          inputs = (res && res.inputs) || [];
          // outputs 仅 Android 提供；iOS 不支持独立选择输出，发射去向固定跟随接收
          outputs = (res && res.outputs) || [];
          return inputs;
        });
      }

      /**
       * 保存路由：三个槽位一起提交，未改动的沿用当前值。
       * 这样原生无需区分「未提供」与「清空」，txPortUID 为空即表示跟随接收。
       */
      function saveRoute(patch) {
        var body = {
          rxPortUID: patch.rxPortUID !== undefined ? (patch.rxPortUID || null) : (route.rxPortUID || null),
          txPortUID: patch.txPortUID !== undefined ? (patch.txPortUID || null) : (route.txPortUID || null),
          pttPortUID: patch.pttPortUID !== undefined ? (patch.pttPortUID || null) : (route.pttPortUID || null)
        };
        Object.assign(route, body);
        renderRoute();
        return ctx.bridge.call("device.route.set", body).then(function (res) {
          // 原生回包带最新路由快照与实际生效结果，以其为准
          if (res && res.route) route = res.route;
          if (res && res.supported === false) {
            ctx.toast(RC.i18n.t("device.route.unsupported"));
          }
          renderRoute();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
          refreshRoute();
        });
      }

      function refreshRoute() {
        return Promise.all([ctx.bridge.call("device.route.get"), loadInputs()])
          .then(function (res) {
            route = res[0] || {};
            renderRoute();
          });
      }

      ctx.onNative("device.onRouteChanged", function (payload) {
        if (payload && payload.rxPortUID !== undefined) {
          route.rxPortUID = payload.rxPortUID;
          route.txPortUID = payload.txPortUID;
          route.pttPortUID = payload.pttPortUID;
          route.connectionMode = payload.connectionMode || route.connectionMode;
          route.connected = !!payload.connected;
        }
        loadInputs().then(renderRoute).catch(function () {});
      });

      ctx.onNative("quansheng.onStatus", function (payload) {
        if (!quansheng) {
          reloadQuansheng();
          return;
        }
        quansheng.status = payload || quansheng.status;
        if (payload && payload.deviceId) {
          quansheng.device = {
            id: payload.deviceId,
            name: payload.deviceName || payload.deviceId
          };
        }
        renderMode();
      });

      ctx.onNative("kiss.onStatus", function (payload) {
        if (!kiss) {
          reloadKiss();
          return;
        }
        kiss.status = payload || kiss.status;
        if (payload && payload.transport) {
          kiss.config.kissTransport = payload.transport;
          if (payload.deviceId) {
            kiss.config[kissDeviceKey(payload.transport)] = payload.deviceId;
          }
          kiss.device = payload.deviceId
            ? { id: payload.deviceId, name: payload.deviceName || payload.deviceId }
            : null;
        }
        renderMode();
      });

      function loadAll() {
        // 连接方式与音频设置各自加载、各自填充：慢查询不阻塞首屏
        var linkReady = Promise.all([
          RC.bridge.supports("kiss.settings.get")
            ? ctx.bridge.call("kiss.settings.get").catch(function () { return null; })
            : Promise.resolve(null),
          RC.bridge.supports("quansheng.settings.get")
            ? ctx.bridge.call("quansheng.settings.get").catch(function () { return null; })
            : Promise.resolve(null)
        ]).then(function (res) {
          kiss = res[0] || null;
          quansheng = res[1] || null;
          renderMode(false);
        }).catch(function () {});

        var audioReady = Promise.all([
          ctx.bridge.call("config.get"),
          ctx.bridge.call("device.route.get"),
          loadInputs()
        ]).then(function (res) {
          config = res[0] || {};
          route = res[1] || {};
          if (linkMode() === "audio") {
            renderRoute();
            renderAudio();
            renderPresets();
            renderCalibration();
          }
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });

        return Promise.all([linkReady, audioReady]).then(function () {
          renderMode();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      loadAll();

      return {
        el: wrap,
        onResume: function () { loadAll(); }
      };
    }
  });

  // ============================================================
  // 设备选择器 Sheet
  // ============================================================

  RC.shell.register({
    id: "device-picker",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(params.title || RC.i18n.t("device.section.route"), function () {
          ctx.closeOverlay();
        })
      ]);

      var card = U.el("div", { class: "rc-card" });
      card.style.marginTop = "12px";
      wrap.appendChild(card);

      function paintOptions(options, value) {
        params.options = options || [];
        params.value = value;
        card.innerHTML = "";
        if (!params.options.length) {
          card.appendChild(U.el("div", {
            class: "rc-note",
            html: U.icon("alert", 15) + "<span>" + U.esc(RC.i18n.t("device.picker.empty")) + "</span>"
          }));
          return;
        }
        params.options.forEach(function (option) {
          var row = U.el("button", { class: "rc-row" });
          row.innerHTML =
            '<div class="rc-row-label">' + U.icon(option.icon || "plug", 18) + "<span>" +
            U.esc(option.label) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            (option.meta ? '<span class="rc-row-sub">' + U.esc(option.meta) + "</span>" : "") +
            (option.value === params.value
              ? '<span class="rc-chevron">' + U.icon("check", 16) + "</span>"
              : "");
          row.addEventListener("click", function () {
            if (params.onPick) params.onPick(option.value);
            ctx.closeOverlay();
          });
          card.appendChild(row);
        });
      }

      paintOptions(params.options || [], params.value);

      var refreshing = false;
      var refresh = U.el("button", {
        class: "rc-btn rc-btn-block rc-btn-refresh",
        html: U.icon("refresh", 16) + "<span>" + U.esc(RC.i18n.t("device.picker.refresh")) + "</span>"
      });
      refresh.style.marginTop = "12px";
      refresh.addEventListener("click", function () {
        if (refreshing || !params.onRefresh) return;
        refreshing = true;
        refresh.setAttribute("disabled", "disabled");
        refresh.classList.add("is-spinning");
        refresh.querySelector("span").textContent = RC.i18n.t("device.picker.refreshing");
        params.onRefresh(function (options, value) {
          paintOptions(options, value);
          refreshing = false;
          refresh.removeAttribute("disabled");
          refresh.classList.remove("is-spinning");
          refresh.querySelector("span").textContent = RC.i18n.t("device.picker.refresh");
        });
      });
      wrap.appendChild(refresh);

      return { el: wrap };
    }
  });

  // ============================================================
  // 对讲机预设选择 Sheet（形式与设备选择一致）
  // ============================================================

  RC.shell.register({
    id: "device-preset",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(RC.i18n.t("device.preset.pick"), function () { ctx.closeOverlay(); })
      ]);

      var card = U.el("div", { class: "rc-card" });
      card.style.marginTop = "12px";
      PRESETS.forEach(function (preset) {
        var row = U.el("button", { class: "rc-row" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(preset.name) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-row-sub">VOX ' + preset.params.voxPreambleDuration + "ms · TX " +
          (preset.params.txGain * 100).toFixed(0) + "% · RX " +
          (preset.params.rxGain * 100).toFixed(0) + "%</span>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        row.addEventListener("click", function () {
          ctx.closeOverlay();
          if (params.onPick) params.onPick(preset);
        });
        card.appendChild(row);
      });
      wrap.appendChild(card);
      return { el: wrap };
    }
  });

  // ============================================================
  // 语音通路自检 Sheet
  // ============================================================

  RC.shell.register({
    id: "voice-selftest",
    kind: "sheet",
    mount: function (ctx) {
      var route = {};
      var devices = [];
      var actual = "";
      var playing = false;
      var level = 0;
      var peak = 0;
      var checks = null;

      var refs = {};

      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(RC.i18n.t("device.selftest.title"), function () { ctx.closeOverlay(); })
      ]);
      var body = U.el("div", {});
      wrap.appendChild(body);

      function findDevice(uid) {
        for (var i = 0; i < devices.length; i += 1) {
          if (devices[i].uid === uid) return devices[i];
        }
        return null;
      }

      function pct(value) {
        return Math.round(value * 100) + "%";
      }

      function sectionTitle(text) {
        return U.el("div", { class: "rc-section-title", text: text, style: "margin:16px 0 8px" });
      }

      function infoRow(labelKey, iconName, valueText) {
        var row = U.el("div", { class: "rc-row" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon(iconName, 18) + "<span>" +
          U.esc(RC.i18n.t(labelKey)) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value">' + U.esc(valueText) + "</div>";
        return row;
      }

      function note(key) {
        return U.el("div", {
          class: "rc-note",
          style: "margin:8px 0 0",
          html: U.icon("info", 15) + "<span>" + U.esc(RC.i18n.t(key)) + "</span>"
        });
      }

      function build() {
        body.innerHTML = "";

        // ① 发射通路：播放测试音 + 框架读回的实际输出
        var txCard = U.el("div", { class: "rc-card" });
        refs.txTarget = infoRow("device.tx_target", "antenna", "—");
        refs.actual = infoRow("device.selftest.actual", "check", "—");
        refs.play = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block",
          text: RC.i18n.t("device.selftest.play")
        });
        refs.play.style.cssText = "width:calc(100% - 24px);margin:10px 12px";
        refs.play.addEventListener("click", playTone);
        U.append(txCard, [refs.txTarget, refs.actual, refs.play]);
        U.append(body, [sectionTitle(RC.i18n.t("device.selftest.tx")), txCard,
          note("device.selftest.tx_hint")]);

        // ② 接收通路：实时电平条（voice.onLevel）
        var rxCard = U.el("div", { class: "rc-card" });
        refs.rxSource = infoRow("device.rx_source", "plug", "—");
        var meterBox = U.el("div", { class: "rc-slider-box" });
        meterBox.innerHTML =
          '<div class="rc-slider-head"><span>' + U.esc(RC.i18n.t("device.selftest.level")) +
          '</span><span class="rc-slider-val">0%</span></div>' +
          '<div class="level-meter"><i style="width:0%"></i></div>';
        refs.levelBar = meterBox.querySelector(".level-meter i");
        refs.levelText = meterBox.querySelector(".rc-slider-val");
        refs.peak = U.el("div", { class: "rc-row-sub", text: "" });
        refs.peak.style.padding = "0 12px 10px";
        U.append(rxCard, [refs.rxSource, meterBox, refs.peak]);
        U.append(body, [sectionTitle(RC.i18n.t("device.selftest.rx")), rxCard,
          note("device.selftest.rx_hint")]);

        // ③ 链路检测（config / port / level / tx / ptt）
        var linkCard = U.el("div", { class: "rc-card" });
        refs.run = U.el("button", {
          class: "rc-btn rc-btn-block",
          text: RC.i18n.t("device.selftest.run")
        });
        refs.run.style.cssText = "width:calc(100% - 24px);margin:10px 12px";
        refs.run.addEventListener("click", runCheck);
        refs.checks = U.el("div", {});
        U.append(linkCard, [refs.run, refs.checks]);
        U.append(body, [sectionTitle(RC.i18n.t("device.selftest.link")), linkCard]);

        paintTargets();
        paintActual();
        paintLevel();
        paintChecks();
      }

      function paintTargets() {
        if (!refs.txTarget) return;
        var tx = findDevice(route.txPortUID);
        var rx = findDevice(route.rxPortUID);
        var txText = tx
          ? deviceLabel(tx)
          : RC.i18n.t("device.follow_rx") + " · " + deviceLabel(rx);
        refs.txTarget.querySelector(".rc-row-value").textContent = txText;
        refs.rxSource.querySelector(".rc-row-value").textContent = deviceLabel(rx);
      }

      function paintActual() {
        if (!refs.actual) return;
        refs.actual.querySelector(".rc-row-value").textContent =
          actual || RC.i18n.t("device.selftest.unknown");
      }

      function paintLevel() {
        if (!refs.levelBar) return;
        var width = level <= 0 ? 0 : 16 + level * 84;
        refs.levelBar.style.width = width.toFixed(0) + "%";
        refs.levelBar.style.background = level > 0.92 ? "var(--rc-red)"
          : level > 0.7 ? "var(--rc-orange)"
          : "var(--rc-green)";
        refs.levelText.textContent = pct(level);
        refs.peak.textContent = RC.i18n.t("device.selftest.peak") + " " + pct(peak);
      }

      function paintChecks() {
        if (!refs.checks) return;
        if (!checks) {
          refs.checks.innerHTML = "";
          return;
        }
        refs.checks.innerHTML = checks.map(function (item) {
          return '<div class="rc-row">' +
            '<div class="rc-row-label">' + U.icon(item.ok ? "check" : "alert", 16) +
            "<span>" + U.esc(RC.i18n.t("device.selftest.check." + item.id)) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value">' +
            U.esc(item.ok ? RC.i18n.t("device.selftest.item.ok") : RC.i18n.t("device.selftest.item.fail")) +
            "</div></div>";
        }).join("");
      }

      function playTone() {
        if (playing) return;
        playing = true;
        refs.play.setAttribute("disabled", "disabled");
        refs.play.textContent = RC.i18n.t("device.selftest.playing");
        ctx.bridge.call("device.testTone").then(function (res) {
          var routed = res && res.routedUid ? findDevice(res.routedUid) : null;
          actual = routed ? deviceLabel(routed)
            : (res && (res.routedName || res.routedUid)) || "";
          playing = false;
          refs.play.removeAttribute("disabled");
          refs.play.textContent = RC.i18n.t("device.selftest.play");
          paintActual();
          ctx.toast(RC.i18n.t("device.selftest.played"));
        }).catch(function (err) {
          playing = false;
          refs.play.removeAttribute("disabled");
          refs.play.textContent = RC.i18n.t("device.selftest.play");
          ctx.toast(err.message || err.code);
        });
      }

      function runCheck() {
        refs.run.setAttribute("disabled", "disabled");
        ctx.bridge.call("device.selfTest").then(function (res) {
          checks = (res && res.checks) || [];
          refs.run.removeAttribute("disabled");
          paintChecks();
        }).catch(function (err) {
          refs.run.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      }

      ctx.onNative("voice.onLevel", function (payload) {
        var value = payload && typeof payload.level === "number" ? payload.level : 0;
        level = Math.max(0, Math.min(1, value));
        peak = Math.max(peak, level);
        paintLevel();
      });

      Promise.all([
        ctx.bridge.call("device.route.get"),
        ctx.bridge.call("device.listInputs")
      ]).then(function (res) {
        route = res[0] || {};
        var inputs = (res[1] && res[1].inputs) || [];
        var outputs = (res[1] && res[1].outputs) || [];
        devices = inputs.concat(outputs);
        build();
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
        build();
      });

      return { el: wrap };
    }
  });


})(window);
