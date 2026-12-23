/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/settings.js —— 设置首页（多级目录）+ 电台与 APRS 子页
 *
 * 设置首页只展示分类入口与摘要；设备、音频、通讯录、存储均为子页。
 * 所有修改经 config.set 下发原生层，Web 侧不持有持久化。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  // APRS 规范允许 0~15 全部 SSID；这里只给常用值加说明，其余统一显示「其他」
  var SSIDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  var SSID_NAMED = { 0: true, 1: true, 2: true, 5: true, 7: true, 9: true, 14: true, 15: true };

  /** 智能信标默认参数（标准组合：5 km/h / 30 min，100 km/h / 90 s） */
  var BEACON_DEFAULTS = {
    beaconMode: "smart",
    beaconPreset: "drive",
    beaconSlowSpeed: 5,
    beaconSlowInterval: 1800,
    beaconFastSpeed: 100,
    beaconFastInterval: 90,
    beaconTurnAngle: 30,
    beaconTurnMinInterval: 15,
    beaconMinDistance: 50,
    beaconFixedInterval: 1800
  };

  /** 固定间隔的可设置范围（秒）：10 秒 ~ 120 分钟，界面上按秒填写 */
  var FIXED_INTERVAL_MIN_SECONDS = 10;
  var FIXED_INTERVAL_MAX_SECONDS = 7200;

  /** 间隔秒数展示：整分钟用分钟，其余用秒 */
  function formatIntervalSeconds(seconds) {
    var value = Math.round(seconds);
    return value >= 60 && value % 60 === 0
      ? value / 60 + " " + RC.i18n.t("unit.minutes")
      : value + " " + RC.i18n.t("unit.seconds");
  }

  /** 预设只覆盖算法参数，固定台由 beaconMode 控制 */
  var BEACON_PRESETS = {
    walk: {
      beaconSlowSpeed: 2, beaconSlowInterval: 600,
      beaconFastSpeed: 15, beaconFastInterval: 90,
      beaconTurnAngle: 30, beaconTurnMinInterval: 15, beaconMinDistance: 30
    },
    bike: {
      beaconSlowSpeed: 2, beaconSlowInterval: 600,
      beaconFastSpeed: 40, beaconFastInterval: 60,
      beaconTurnAngle: 30, beaconTurnMinInterval: 15, beaconMinDistance: 30
    },
    drive: {
      beaconSlowSpeed: 5, beaconSlowInterval: 1800,
      beaconFastSpeed: 100, beaconFastInterval: 90,
      beaconTurnAngle: 30, beaconTurnMinInterval: 15, beaconMinDistance: 50
    }
  };

  // 实验功能分组只在当前 Web 会话内可见；重启 App 后恢复隐藏。
  var experimentalVisible = false;

  // 从正则示例页返回时恢复「转发限制」弹窗草稿
  var digiLimitsDraft = null;
  var pendingDigiLimitsState = null;

  function section(title) {
    var node = U.el("section", { class: "rc-section" });
    node.innerHTML = '<div class="rc-section-title">' + U.esc(title) + "</div>";
    return node;
  }

  function categoryRow(iconName, title, subtitle, onClick, subtitleClass) {
    var row = U.el("button", { class: "rc-row settings-category" });
    row.innerHTML =
      '<div class="rc-row-label">' + U.icon(iconName, 18) + "<span>" + U.esc(title) + "</span></div>" +
      '<div class="rc-row-grow"></div>' +
      (subtitle
        ? '<div class="rc-row-sub' + (subtitleClass ? " " + subtitleClass : "") + '">' +
          U.esc(subtitle) + "</div>"
        : "") +
      '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
    row.addEventListener("click", onClick);
    return row;
  }

  function plainRow(label, iconName, valueHtml) {
    var row = U.el("div", { class: "rc-row" });
    row.innerHTML =
      '<div class="rc-row-label">' + (iconName ? U.icon(iconName, 18) : "") +
      "<span>" + U.esc(label) + "</span></div>" +
      '<div class="rc-row-grow"></div>' +
      '<div class="rc-row-value">' + (valueHtml || "") + "</div>";
    return row;
  }

  RC.shell.register({
    id: "settings",
    tab: "settings",
    icon: "gear",

    title: "settings.title",

    mount: function (ctx) {
      var config = {};
      var mapSettings = null;
      var permissions = null;
      var kissSummary = null;
      var quanshengSummary = null;
      var desktopSummary = null;
      var recordBlocked = false;
      var backgroundStatus = null;
      var backgroundBusy = false;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var featuresSection = section(RC.i18n.t("settings.section.features"));
      var experimentalSection = section(RC.i18n.t("settings.section.experimental"));
      experimentalSection.id = "rcExperimentalSection";
      experimentalSection.style.display = experimentalVisible ? "" : "none";
      var aboutSection = section(RC.i18n.t("settings.section.about"));
      U.append(wrap, [featuresSection, aboutSection, experimentalSection]);

      function renderExperimental() {
        experimentalSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("settings.section.experimental")) + "</div>";
        if (!experimentalVisible) return;
        var card = U.el("div", { class: "rc-card" });
        card.appendChild(categoryRow(
          "scan",
          RC.i18n.t("settings.item.qrGenerator"),
          RC.i18n.t("settings.item.qrGenerator.sub"),
          function () { ctx.navigate("qr-generator"); }
        ));
        card.appendChild(categoryRow(
          "key",
          RC.i18n.t("settings.item.aprsPasscode"),
          RC.i18n.t("settings.item.aprsPasscode.sub"),
          function () { ctx.navigate("aprs-passcode"); }
        ));
        experimentalSection.appendChild(card);
      }

      function applyExperimentalVisibility(visible) {
        experimentalVisible = visible;
        experimentalSection.style.display = visible ? "" : "none";
        renderExperimental();
      }

      function setExperimentalVisible(visible) {
        var previous = experimentalVisible;
        applyExperimentalVisibility(visible);
        ctx.bridge.call("config.set", {
          values: { experimentalEnabled: visible }
        }).then(function (res) {
          config.experimentalEnabled = visible;
          if (res && res.config) config = res.config;
          ctx.toast(RC.i18n.t(visible ? "settings.experimental.enabled" : "settings.experimental.disabled"));
        }).catch(function (err) {
          applyExperimentalVisibility(previous);
          ctx.toast(err.message || err.code || RC.i18n.t("settings.experimental.save_failed"));
        });
      }

      function pct(value) {
        var number = Number(value);
        return isFinite(number) ? (number * 100).toFixed(0) + "%" : "--";
      }

      /** 未授权数量：设备不支持的权限不计入缺失 */
      function missingPermissionCount() {
        if (!permissions) return 0;
        return permissions.filter(function (item) {
          return item.status !== "granted" && item.status !== "unavailable" &&
            item.status !== "builtin";
        }).length;
      }

      function permissionSummary() {
        if (!permissions) return RC.i18n.t("settings.permissions.summary.default");
        if (recordBlocked) return RC.i18n.t("settings.permissions.summary.blocked");
        var missing = missingPermissionCount();
        return missing
          ? RC.i18n.t("settings.permissions.summary.missing", { count: missing })
          : RC.i18n.t("settings.permissions.summary.ok");
      }

      function loadPermissions() {
        if (!RC.bridge.supports("permissions.status")) return Promise.resolve();
        return ctx.bridge.call("permissions.status").then(function (res) {
          permissions = (res && res.permissions) || [];
          recordBlocked = !!(res && res.recordBlocked);
        }).catch(function () {
          permissions = null;
          recordBlocked = false;
        });
      }

      // ---------------------- 后台运行 ----------------------

      function permissionLabel(id) {
        var key = "settings.permissions." + id;
        var label = RC.i18n.t(key);
        return label === key ? RC.i18n.t("settings.permissions.unknown") : label;
      }

      function backgroundNames(ids) {
        return (ids || []).map(permissionLabel)
          .join(RC.i18n.t("settings.background.separator"));
      }

      function backgroundEnabled() {
        return !!(backgroundStatus && backgroundStatus.enabled);
      }

      function backgroundLimited() {
        return backgroundEnabled() &&
          (!backgroundStatus.active ||
            (backgroundStatus.missing && backgroundStatus.missing.length > 0));
      }

      function backgroundSummary() {
        if (!backgroundEnabled()) return RC.i18n.t("settings.background.sub.off");
        return backgroundLimited()
          ? RC.i18n.t("settings.background.sub.limited")
          : RC.i18n.t("settings.background.sub.on");
      }

      function backgroundPending() {
        return ((backgroundStatus && backgroundStatus.permissions) || []).filter(function (item) {
          return item.status !== "granted" && item.status !== "unavailable";
        });
      }

      function backgroundWarning() {
        if (!backgroundEnabled()) return "";
        if (!backgroundStatus.active) return RC.i18n.t("settings.background.warning.inactive");
        if (backgroundStatus.missing && backgroundStatus.missing.length) {
          return RC.i18n.t("settings.background.warning.missing", {
            list: backgroundNames(backgroundStatus.missing)
          });
        }
        return "";
      }

      function backgroundReasonToast(reason) {
        var key = reason === "microphone_denied" ? "settings.background.toast.microphoneDenied"
          : reason === "notification_denied" ? "settings.background.toast.notificationDenied"
          : reason === "background_location_denied" ? "settings.background.toast.locationDenied"
          : reason === "service_start_failed" ? "settings.background.toast.serviceFailed"
          : "";
        if (key) ctx.toast(RC.i18n.t(key));
      }

      function missingToastKey(id) {
        return id === "microphone" ? "settings.background.toast.microphoneDenied"
          : id === "notification" ? "settings.background.toast.notificationDenied"
          : id === "backgroundLocation" ? "settings.background.toast.locationDenied"
          : "";
      }

      function loadBackgroundStatus() {
        if (!RC.bridge.supports("background.status")) return Promise.resolve();
        return ctx.bridge.call("background.status").then(function (res) {
          backgroundStatus = res || null;
        }).catch(function () {
          backgroundStatus = null;
        });
      }

      function applyBackgroundStatus(res) {
        if (res) backgroundStatus = res;
        backgroundBusy = false;
        render();
      }

      function enableBackground() {
        backgroundBusy = true;
        render();
        ctx.bridge.call("background.enable").then(function (res) {
          applyBackgroundStatus(res);
          if (!res || res.enabled !== true) {
            backgroundReasonToast((res && res.reason) || "microphone_denied");
            return;
          }
          ctx.toast(RC.i18n.t("settings.background.toast.enabled"));
          if (res.reason) {
            backgroundReasonToast(res.reason);
          } else if (res.missing && res.missing.length) {
            var key = missingToastKey(res.missing[0]);
            if (key) ctx.toast(RC.i18n.t(key));
          }
        }).catch(function (err) {
          backgroundBusy = false;
          render();
          ctx.toast(err.message || err.code || RC.i18n.t("settings.background.toast.failed"));
        });
      }

      function disableBackground() {
        backgroundBusy = true;
        render();
        ctx.bridge.call("background.disable").then(function (res) {
          applyBackgroundStatus(res);
          ctx.toast(RC.i18n.t("settings.background.toast.disabled"));
        }).catch(function (err) {
          backgroundBusy = false;
          render();
          ctx.toast(err.message || err.code || RC.i18n.t("settings.background.toast.failed"));
        });
      }

      /** 开启前二次确认：取消时不调用原生，也不触发权限弹窗 */
      function requestEnableBackground() {
        var pending = backgroundPending();
        var message = RC.i18n.t("settings.background.confirm.message");
        message += "\n\n" + (pending.length
          ? RC.i18n.t("settings.background.confirm.pending", {
              list: backgroundNames(pending.map(function (item) { return item.id; }))
            })
          : RC.i18n.t("settings.background.confirm.none"));
        RC.shell.alert({
          title: RC.i18n.t("settings.background.confirm.title"),
          message: message,
          actions: [
            { text: RC.i18n.t("settings.background.confirm.cancel") },
            {
              text: RC.i18n.t("settings.background.confirm.confirm"),
              primary: true,
              onClick: enableBackground
            }
          ]
        });
      }

      function onBackgroundToggle() {
        if (backgroundBusy) return;
        if (backgroundEnabled()) {
          disableBackground();
        } else {
          requestEnableBackground();
        }
      }

      function deviceSummary() {
        if ((config && config.aprsLinkMode === "gateway") ||
            (kissSummary && kissSummary.config && kissSummary.config.aprsLinkMode === "gateway") ||
            (quanshengSummary && quanshengSummary.config &&
              quanshengSummary.config.aprsLinkMode === "gateway")) {
          return RC.i18n.t("settings.link.transport.gateway");
        }
        if (quanshengSummary && quanshengSummary.config &&
            quanshengSummary.config.aprsLinkMode === "quanshengBle") {
          return RC.i18n.t("settings.link.brand.quansheng");
        }
        if (kissSummary && kissSummary.config && kissSummary.config.aprsLinkMode === "kiss") {
          var transport = kissSummary.config.kissTransport;
          var key = transport === "usb" ? "usb"
            : transport === "bluetoothClassic" ? "btClassic" : "ble";
          return RC.i18n.t("settings.link.mode." + key);
        }
        return RC.i18n.t("connection_mode." + (config.connectionMode || "wired"));
      }

      function loadKissSummary() {
        if (!RC.bridge.supports("kiss.settings.get")) return Promise.resolve();
        return ctx.bridge.call("kiss.settings.get").then(function (res) {
          kissSummary = res || null;
          render();
        }).catch(function () {});
      }

      function loadQuanshengSummary() {
        if (!RC.bridge.supports("quansheng.settings.get")) return Promise.resolve();
        return ctx.bridge.call("quansheng.settings.get").then(function (res) {
          quanshengSummary = res || null;
          render();
        }).catch(function () {});
      }

      function desktopSummaryText() {
        if (!desktopSummary || !desktopSummary.enabled) {
          return RC.i18n.t("settings.desktop.summary.off");
        }
        return desktopSummary.connected
          ? RC.i18n.t("settings.desktop.summary.connected")
          : RC.i18n.t("settings.desktop.summary.on");
      }

      function loadDesktopSummary() {
        if (!RC.bridge.supports("desktop.status.get")) return Promise.resolve();
        return ctx.bridge.call("desktop.status.get").then(function (res) {
          desktopSummary = res || null;
          render();
        }).catch(function () {});
      }

      function render() {
        featuresSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("settings.section.features")) + "</div>";
        var card = U.el("div", { class: "rc-card" });

        card.appendChild(categoryRow(
          "antenna",
          RC.i18n.t("settings.item.radio"),
          config.myCallsign ? config.myCallsign + "-" + config.ssid : "--",
          function () { ctx.navigate("settings-station"); }
        ));

        card.appendChild(categoryRow(
          "map",
          RC.i18n.t("settings.item.map"),
          RC.i18n.t("settings.map.provider." + mapProviderLabel()),
          function () { ctx.navigate("settings-map"); }
        ));

        card.appendChild(categoryRow(
          "plug",
          RC.i18n.t("settings.item.deviceAudio"),
          deviceSummary(),
          function () { ctx.navigate("device"); }
        ));

        if (RC.bridge.supports("desktop.status.get")) {
          card.appendChild(categoryRow(
            "code",
            RC.i18n.t("settings.item.desktop"),
            desktopSummaryText(),
            function () { ctx.navigate("settings-desktop"); }
          ));
        }

        if (RC.bridge.supports("permissions.status")) {
          card.appendChild(categoryRow(
            "shield",
            RC.i18n.t("settings.item.permissions"),
            permissionSummary(),
            function () { ctx.navigate("settings-permissions"); },
            missingPermissionCount() > 0 ? "is-warning" : ""
          ));
        }

        if (RC.bridge.supports("background.status")) {
          var bgSummary = backgroundSummary();
          var bgWarning = backgroundWarning();
          var bgRow = U.el("div", { class: "rc-row background-row" });
          bgRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' +
            U.icon("refresh", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.item.background")) + "</span></div>" +
            '<div class="rc-row-sub' + (backgroundLimited() ? " is-warning" : "") + '">' +
            U.esc(bgSummary + (bgWarning ? " · " + bgWarning : "")) + "</div></div>";
          var bgSwitch = U.el("button", {
            class: "rc-switch",
            type: "button",
            role: "switch",
            "aria-label": RC.i18n.t("settings.item.background"),
            "aria-checked": String(backgroundEnabled())
          });
          if (backgroundBusy) bgSwitch.disabled = true;
          bgSwitch.addEventListener("click", onBackgroundToggle);
          bgRow.appendChild(bgSwitch);
          card.appendChild(bgRow);
        }

        featuresSection.appendChild(card);

        // 界面语言直接放在设置首页，切换后骨架会重挂当前页
        var languageCard = U.el("div", { class: "rc-card" });
        var languageRow = U.el("div", { class: "rc-row" });
        languageRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("code", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.item.language")) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        var currentLang = RC.i18n.languages.filter(function (lang) {
          return lang.id === RC.i18n.getLanguage();
        })[0] || RC.i18n.languages[0];
        var languageButton = U.el("button", {
          class: "rc-select rc-select-button",
          type: "button",
          text: currentLang ? currentLang.label : ""
        });
        languageButton.setAttribute("aria-label", RC.i18n.t("settings.item.language"));
        languageButton.addEventListener("click", function () {
          ctx.openSheet("option-picker", {
            title: RC.i18n.t("settings.item.language"),
            options: RC.i18n.languages.map(function (lang) {
              return { value: lang.id, label: lang.label };
            }),
            value: RC.i18n.getLanguage(),
            onPick: function (language) { RC.i18n.setLanguage(language); }
          });
        });
        languageRow.appendChild(languageButton);
        languageCard.appendChild(languageRow);
        var signalLogRow = U.el("button", { class: "rc-row" });
        signalLogRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("chat", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.item.signalLog")) + "</span></div>" +
          '<div class="rc-row-grow"></div><div class="rc-row-sub">' +
          U.esc(RC.i18n.t("settings.item.signalLog.sub")) + "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        signalLogRow.addEventListener("click", function () { ctx.navigate("settings-signal-log"); });
        if (RC.bridge.supports("signal.list")) languageCard.appendChild(signalLogRow);
        languageCard.style.marginTop = "12px";
        featuresSection.appendChild(languageCard);

        experimentalVisible = !!config.experimentalEnabled;
        experimentalSection.style.display = experimentalVisible ? "" : "none";
        renderExperimental();

        aboutSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("settings.section.about")) + "</div>";
        var aboutCard = U.el("div", { class: "rc-card" });
        var versionValue = U.el("span", { text: "--" });
        var versionRow = plainRow(RC.i18n.t("settings.version"), "info", null);
        versionRow.querySelector(".rc-row-value").appendChild(versionValue);
        var versionTaps = 0;
        var versionTapTimer = null;
        versionRow.addEventListener("click", function () {
          versionTaps += 1;
          clearTimeout(versionTapTimer);
          versionTapTimer = setTimeout(function () { versionTaps = 0; }, 1500);
          if (versionTaps < 10) return;
          versionTaps = 0;
          clearTimeout(versionTapTimer);
          setExperimentalVisible(!experimentalVisible);
        });
        var legalRow = U.el("button", { class: "rc-row" });
        legalRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("doc", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.item.legal")) + "</span></div>" +
          '<div class="rc-row-grow"></div><span class="rc-chevron">' +
          U.icon("chevron", 16) + "</span>";
        legalRow.addEventListener("click", function () { ctx.navigate("legal-agreement"); });
        var storageRow = U.el("button", { class: "rc-row" });
        storageRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("layers", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.item.storage")) + "</span></div>" +
          '<div class="rc-row-grow"></div><span class="rc-chevron">' +
          U.icon("chevron", 16) + "</span>";
        storageRow.addEventListener("click", function () { ctx.navigate("storage"); });
        var contactRow = plainRow(
          RC.i18n.t("legal.contact.title"),
          "info",
          U.esc(RC.i18n.t("legal.contact.info"))
        );
        var aboutRows = [versionRow, contactRow, legalRow, storageRow];
        U.append(aboutCard, aboutRows);
        aboutSection.appendChild(aboutCard);

        ctx.bridge.call("app.version").then(function (res) {
          versionValue.textContent = res.appVersion + " (" + res.build + ")";
        }).catch(function () {});
      }

      function mapProviderLabel() {
        if (!mapSettings) return "grid";
        var tianditu = (mapSettings.providers || {}).tianditu || {};
        return tianditu.enabled ? "tianditu" : "grid";
      }

      var offBackground = ctx.bridge.on("background.onChanged", function (payload) {
        backgroundStatus = payload || null;
        backgroundBusy = false;
        render();
      });

      ctx.bridge.call("config.get").then(function (res) {
        config = res || {};
        return ctx.bridge.call("map.settings.get").then(function (map) {
          mapSettings = map;
        }).catch(function () {});
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
      }).then(loadPermissions).then(loadKissSummary).then(loadQuanshengSummary)
        .then(loadDesktopSummary).then(loadBackgroundStatus).then(function () {
        render();
      });

      ctx.onNative("desktop.onStatus", function (payload) {
        if (!payload) return;
        desktopSummary = Object.assign({}, desktopSummary || {}, payload);
        render();
      });

      return {
        el: wrap,
        onResume: function () {
          ctx.bridge.call("config.get").then(function (res) {
            config = res || {};
            return loadPermissions();
          }).then(loadKissSummary).then(loadQuanshengSummary)
            .then(loadDesktopSummary).then(loadBackgroundStatus).then(render).catch(function () {});
        },
        onLeave: function () {
          if (offBackground) offBackground();
        }
      };
    }
  });

  // ============================================================
  // 消息记录（接收信号日志）
  // ============================================================

  /** 当前消息记录页的控制器：供导航栏「清空记录」按钮调用 */
  var activeSignalLog = null;

  var SIGNAL_FILTER_TAGS = ["tx", "rx", "rf", "aprsIs", "text", "position", "status", "relay", "micE", "other"];

  /** 消息记录筛选标签谓词：方向与链路可组合，中继命中已中继或中继转发 */
  function matchesSignalTag(record, tag) {
    var source = record.source || "rf";
    if (tag === "tx") return source === "tx";
    if (tag === "rx") return source === "rf" || source === "aprsIs" || source === "relay";
    if (tag === "rf") return source === "tx" || source === "rf" || source === "relay";
    if (tag === "aprsIs") return source === "aprsIs";
    if (tag === "relay") return source === "relay" || record.relayed === true;
    if (tag === "micE") return !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
    if (tag === "other") return ["text", "position", "status"].indexOf(record.kind) < 0;
    return record.kind === tag;
  }

  RC.shell.register({
    id: "settings-signal-log",
    icon: "chat",
    title: "signalLog.title",

    actions: function () {
      var active = !!(activeSignalLog && activeSignalLog.alwaysRaw);
      return [{
        icon: "lyrics",
        title: RC.i18n.t("signalLog.rawAlways"),
        active: active,
        onClick: function () { if (activeSignalLog) activeSignalLog.toggleAlwaysRaw(); }
      }, {
        icon: "trash",
        title: RC.i18n.t("signalLog.clear"),
        onClick: function () { if (activeSignalLog) activeSignalLog.clear(); }
      }];
    },

    mount: function (ctx) {
      var records = [];
      var tagStates = {};
      var keyword = "";
      var regexMode = !!(ctx.params && ctx.params.regexMode);
      var regexCompiled = null;
      var regexInvalid = false;
      var alwaysRaw = false;
      var rawOverrides = {};
      var SIGNAL_BATCH_SIZE = 40;
      var visibleCache = [];
      var renderedCount = 0;
      var itemsById = {};
      var moreObserver = null;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var body = U.el("div");
      U.append(wrap, [body]);

      var search = U.el("div", { class: "signal-search" });
      var searchInput = U.el("input", {
        class: "rc-input signal-search-input",
        id: "signalSearchInput",
        type: "search",
        placeholder: RC.i18n.t("signalLog.search"),
        "aria-label": RC.i18n.t("signalLog.search")
      });
      var searchClear = U.el("button", {
        class: "signal-search-clear",
        type: "button",
        "aria-label": RC.i18n.t("signalLog.search.clear"),
        title: RC.i18n.t("signalLog.search.clear"),
        hidden: "hidden",
        html: U.icon("x", 14)
      });
      var regexToggle = U.el("button", {
        class: "signal-regex-toggle",
        type: "button",
        "aria-pressed": String(regexMode),
        "aria-label": RC.i18n.t("signalLog.search.regex.title"),
        title: RC.i18n.t("signalLog.search.regex.title"),
        text: ".*"
      });
      if (regexMode) {
        searchInput.placeholder = RC.i18n.t("signalLog.search.regex.placeholder");
      }
      search.appendChild(searchInput);
      search.appendChild(regexToggle);
      search.appendChild(searchClear);
      function refreshKeyword() {
        keyword = searchInput.value.trim();
        searchClear.hidden = !keyword;
        regexInvalid = false;
        regexCompiled = null;
        if (regexMode && keyword) {
          try {
            regexCompiled = new RegExp(keyword);
          } catch (e) {
            regexInvalid = true;
          }
        }
        renderList();
      }
      searchInput.addEventListener("input", refreshKeyword);
      searchClear.addEventListener("click", function () {
        searchInput.value = "";
        refreshKeyword();
        searchInput.focus();
      });
      regexToggle.addEventListener("click", function () {
        regexMode = !regexMode;
        regexToggle.setAttribute("aria-pressed", String(regexMode));
        searchInput.placeholder = RC.i18n.t(regexMode
          ? "signalLog.search.regex.placeholder"
          : "signalLog.search");
        refreshKeyword();
      });

      var toolbar = U.el("div", { class: "signal-toolbar" });
      var countEl = U.el("div", { class: "signal-count" });
      var filterRow = U.el("div", { class: "signal-filter-row" });
      var filters = U.el("div", { class: "signal-filters" });
      filterRow.appendChild(filters);
      toolbar.appendChild(countEl);
      toolbar.appendChild(filterRow);

      var list = U.el("div", { class: "signal-list" });
      var listMore = U.el("button", {
        class: "signal-more",
        type: "button",
        text: RC.i18n.t("signalLog.loadMore"),
        hidden: "hidden"
      });
      var empty = U.el("div", { class: "signal-empty" });
      U.append(body, [search, toolbar, list, listMore, empty]);

      function kindLabelFor(kind) {
        return RC.i18n.t("signalLog.kind." + (kind || "unknown"));
      }

      function sourceLabelFor(source) {
        return RC.i18n.t("signalLog.source." + (source || "rf"));
      }

      /** 兼容旧记录：摘要里不再重复显示「中继转发/已中继 → 路径 ·」前缀（徽标与路由行已展示） */
      function displaySummary(record) {
        var summary = String((record && record.summary) || "");
        if (!record || !record.relayed || !summary) return summary;
        var labels = [
          RC.i18n.t("signalLog.relayForward"),
          RC.i18n.t("signalLog.relayed"),
          "中继转发",
          "已中继"
        ];
        for (var i = 0; i < labels.length; i += 1) {
          var prefix = labels[i] + " → ";
          if (summary.indexOf(prefix) === 0) {
            var sep = summary.indexOf(" · ", prefix.length);
            if (sep >= 0) return summary.slice(sep + 3);
          }
        }
        return summary;
      }

      /** 多标签约束之间为「且」：选中必须命中，排除必须不命中 */
      function matchesTags(record) {
        return SIGNAL_FILTER_TAGS.every(function (tag) {
          var state = tagStates[tag];
          if (!state) return true;
          var hit = matchesSignalTag(record, tag);
          return state === "selected" ? hit : !hit;
        });
      }

      function hasActiveFilter() {
        return SIGNAL_FILTER_TAGS.some(function (tag) { return !!tagStates[tag]; });
      }

      /** 关键字同时匹配呼号、路径、摘要、原文与类型/来源文案；正则模式按原文匹配 */
      function matchesKeyword(record) {
        if (!keyword) return true;
        if (regexMode) {
          if (!regexCompiled) return false;
          return regexCompiled.test(String(record.raw || ""));
        }
        var isMicE = !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
        var deviceName = !isMicE && record.to && RC.aprsDevices
          ? RC.aprsDevices.deviceLabel(record.to) : "";
        var haystack = [
          record.from, record.to, deviceName, record.path, displaySummary(record), record.raw,
          kindLabelFor(record.kind), sourceLabelFor(record.source)
        ].join("\n").toLowerCase();
        return haystack.indexOf(keyword.toLowerCase()) >= 0;
      }

      function matches(record) {
        return matchesTags(record) && matchesKeyword(record);
      }

      function visibleRecords() {
        return records.filter(matches);
      }

      function updateCount() {
        if (!hasActiveFilter() && !keyword) {
          countEl.textContent = RC.i18n.t("signalLog.count", { count: records.length });
          return;
        }
        countEl.textContent = RC.i18n.t("signalLog.count.filtered", {
          shown: visibleRecords().length,
          total: records.length
        });
      }

      /** 原文着色：区分呼号、目的、路径、已用中继、分隔符、地址、坐标与消息号 */
      function rawToken(cls, text) {
        return text ? '<span class="' + cls + '">' + U.esc(text) + "</span>" : "";
      }

      function colorizeBody(body) {
        if (!body) return "";
        var tail = "";
        var brace = body.match(/^(.*?)(\{[A-Za-z0-9]+\})$/);
        if (brace) {
          body = brace[1];
          tail = rawToken("raw-msgid", brace[2]);
        }
        var coord = body.match(/^(\d{2,3}\d{2}\.\d{2}[NS]\/\d{3,4}\d{2}\.\d{2}[EW])(.*)$/);
        if (coord) {
          return rawToken("raw-coord", coord[1]) + rawToken("raw-info", coord[2]) + tail;
        }
        return rawToken("raw-info", body) + tail;
      }

      function colorizeInfo(info) {
        if (!info) return "";
        if (info.charAt(0) === ":") {
          var rest = info.slice(1);
          var sep = rest.indexOf(":");
          if (sep >= 0) {
            return rawToken("raw-sep", ":") +
              rawToken("raw-address", rest.slice(0, sep)) +
              rawToken("raw-sep", ":") +
              colorizeBody(rest.slice(sep + 1));
          }
        }
        return colorizeBody(info);
      }

      function colorizeRaw(raw) {
        var text = String(raw == null ? "" : raw);
        if (!text) return "";
        var colon = text.indexOf(":");
        if (colon < 0) return rawToken("raw-hex", text);
        var header = text.slice(0, colon);
        var info = text.slice(colon + 1);
        var gt = header.indexOf(">");
        if (gt < 0) return rawToken("raw-info", text);
        var from = header.slice(0, gt);
        var parts = header.slice(gt + 1).split(",");
        var html = rawToken("raw-callsign", from) + rawToken("raw-sep", ">") +
          rawToken("raw-dest", parts[0]);
        for (var i = 1; i < parts.length; i++) {
          var digi = parts[i];
          var used = /\*$/.test(digi);
          html += rawToken("raw-sep", ",") +
            rawToken("raw-digi" + (used ? " is-used" : ""), digi);
        }
        return html + rawToken("raw-sep", ":") + colorizeInfo(info);
      }

      function isExpanded(record) {
        if (!record || !record.raw) return false;
        if (Object.prototype.hasOwnProperty.call(rawOverrides, record.id)) {
          return !!rawOverrides[record.id];
        }
        return alwaysRaw;
      }

      function syncRaw(item, record) {
        var rawEl = item.querySelector(".signal-raw");
        var routeEl = item.querySelector(".signal-route");
        var summaryEl = item.querySelector(".signal-summary");
        var hasRaw = !!(record.raw || "");
        var open = hasRaw && isExpanded(record);
        // 原文按需着色：未展开的条目不再预先构建高亮 DOM
        if (open && rawEl.getAttribute("data-filled") !== "1") {
          rawEl.innerHTML = colorizeRaw(record.raw || "");
          rawEl.setAttribute("data-filled", "1");
        }
        rawEl.hidden = !open;
        // 展开原文时用原文替换「设备 / 解析摘要」两行，卡片高度保持接近
        routeEl.hidden = open || !routeEl.textContent;
        summaryEl.hidden = open;
        item.setAttribute("aria-expanded", String(!!open));
      }

      function syncAllRaw() {
        for (var i = 0; i < list.children.length; i += 1) {
          var item = list.children[i];
          if (item.__record) syncRaw(item, item.__record);
        }
      }

      function findRecord(id) {
        return records.filter(function (record) { return record.id === id; })[0] || null;
      }

      function findItem(id) {
        return itemsById[id] || null;
      }

      function toggleExpanded(record) {
        if (!record || !record.raw) return;
        rawOverrides[record.id] = !isExpanded(record);
        var item = findItem(record.id);
        if (item) syncRaw(item, record);
      }

      function copyRecord(record) {
        var text = record.raw || record.summary || "";
        try {
          if (navigator.clipboard) navigator.clipboard.writeText(text);
        } catch (e) { /* file:// 下剪贴板可能不可用，忽略 */ }
        ctx.toast(RC.i18n.t("signalLog.copied"));
      }

      function makeItem(record) {
        var relayed = record.source === "relay" || record.relayed === true;
        var relayLabel = record.source === "tx" && record.relayed === true
          ? RC.i18n.t("signalLog.relayForward")
          : RC.i18n.t("signalLog.relayed");
        var source = record.source || "rf";
        var isMicE = !!(record.raw && RC.aprsDevices && RC.aprsDevices.isMicE(record.raw));
        // 只有定向私聊才展示「发送方 → 收件人」；普通 APRS 的 to 是设备号（TOCALL）
        var privateAddressee = RC.aprsDevices
          ? RC.aprsDevices.privateAddressee(record.raw)
          : "";
        var fromText = record.from || "";
        var item = U.el("div", { class: "signal-item" });
        item.setAttribute("data-id", record.id);
        item.innerHTML =
          '<div class="signal-item-head">' +
            '<span class="signal-source is-' + U.esc(source) + '">' +
            U.esc(sourceLabelFor(source)) + "</span>" +
            '<span class="signal-kind is-' + U.esc(record.kind || "unknown") + '">' +
            U.esc(kindLabelFor(record.kind)) + "</span>" +
            (isMicE
              ? '<span class="signal-kind is-mice">' +
                U.esc(RC.i18n.t("signalLog.filter.micE")) + "</span>"
              : "") +
            (relayed
              ? '<span class="signal-relayed">' +
                U.esc(relayLabel) + "</span>"
              : "") +
            (privateAddressee || !fromText
              ? ""
              : '<span class="signal-from">' + U.esc(fromText) + "</span>") +
            '<span class="signal-time">' +
            U.esc(U.fmtDateTime(record.timestamp)) + "</span>" +
          "</div>" +
          '<div class="signal-route"></div>' +
          '<div class="signal-summary">' + U.esc(displaySummary(record)) + "</div>" +
          '<pre class="signal-raw" hidden></pre>';

        var routeParts = [];
        if (privateAddressee) {
          routeParts.push(fromText ? fromText + " → " + privateAddressee : privateAddressee);
        } else if (!isMicE && record.to && RC.aprsDevices) {
          routeParts.push(RC.i18n.t("signalLog.device", {
            name: RC.aprsDevices.deviceLabel(record.to)
          }));
        }
        if (record.path) routeParts.push(record.path);
        var routeEl = item.querySelector(".signal-route");
        routeEl.textContent = routeParts.join("  ·  ");
        routeEl.hidden = routeParts.length === 0;

        item.__record = record;
        syncRaw(item, record);
        return item;
      }

      function openRecordMenu(record, point) {
        if (!record) return;
        var items = [];
        if (record.raw) {
          var open = isExpanded(record);
          items.push({
            icon: "doc",
            text: RC.i18n.t(open ? "signalLog.collapse" : "signalLog.expand"),
            onClick: function () { toggleExpanded(record); }
          });
        }
        items.push({
          icon: "copy",
          text: RC.i18n.t("signalLog.copy"),
          onClick: function () { copyRecord(record); }
        });
        ctx.openMenu(items, point);
      }

      var press = { timer: null, item: null, x: 0, y: 0 };
      var suppressSignalClick = false;
      var lastSignalClick = { time: 0, id: "", x: 0, y: 0 };

      function cancelPress() {
        if (press.timer) clearTimeout(press.timer);
        press.timer = null;
        press.item = null;
      }

      list.addEventListener("pointerdown", function (e) {
        var target = e.target.closest ? e.target.closest(".signal-item") : null;
        if (!target || (e.target.closest && e.target.closest("button"))) return;
        cancelPress();
        suppressSignalClick = false;
        press.item = target;
        press.x = e.clientX;
        press.y = e.clientY;
        press.timer = setTimeout(function () {
          var row = press.item;
          var point = { x: press.x, y: press.y };
          cancelPress();
          suppressSignalClick = true;
          if (row) openRecordMenu(findRecord(row.getAttribute("data-id")), point);
        }, 480);
      });
      list.addEventListener("pointermove", function (e) {
        if (!press.item) return;
        if (Math.abs(e.clientX - press.x) > 8 || Math.abs(e.clientY - press.y) > 8) cancelPress();
      });
      ["pointerup", "pointerleave", "pointercancel", "scroll"].forEach(function (type) {
        list.addEventListener(type, cancelPress);
      });
      list.addEventListener("contextmenu", function (e) {
        var row = e.target.closest ? e.target.closest(".signal-item") : null;
        if (!row) return;
        e.preventDefault();
        cancelPress();
        openRecordMenu(findRecord(row.getAttribute("data-id")), { x: e.clientX, y: e.clientY });
      });
      list.addEventListener("click", function (e) {
        var row = e.target.closest ? e.target.closest(".signal-item") : null;
        if (!row) return;
        if (suppressSignalClick) {
          suppressSignalClick = false;
          return;
        }
        var record = findRecord(row.getAttribute("data-id"));
        if (!record) return;
        if (record.raw) toggleExpanded(record);
        var now = Date.now();
        if (lastSignalClick.id === record.id && now - lastSignalClick.time < 350 &&
            Math.abs(e.clientX - lastSignalClick.x) < 14 &&
            Math.abs(e.clientY - lastSignalClick.y) < 14) {
          lastSignalClick = { time: 0, id: "", x: 0, y: 0 };
          copyRecord(record);
        } else {
          lastSignalClick = { time: now, id: record.id, x: e.clientX, y: e.clientY };
        }
      });
      list.addEventListener("dblclick", function (e) {
        if (e.target.closest && e.target.closest(".signal-item")) e.preventDefault();
      });

      function filterAriaLabel(tag) {
        var label = RC.i18n.t("signalLog.filter." + tag);
        var state = tagStates[tag];
        return state ? label + " · " + RC.i18n.t("signalLog.filter.state." + state) : label;
      }

      function toggleTag(tag) {
        var state = tagStates[tag];
        if (!state) tagStates[tag] = "selected";
        else if (state === "selected") tagStates[tag] = "excluded";
        else delete tagStates[tag];
      }

      function renderFilters() {
        filters.innerHTML = "";
        SIGNAL_FILTER_TAGS.forEach(function (tag) {
          var state = tagStates[tag] || "none";
          var button = U.el("button", {
            class: "signal-filter" + (state === "excluded" ? " is-excluded" : ""),
            type: "button",
            "data-state": state,
            "aria-pressed": String(state === "selected"),
            "aria-label": filterAriaLabel(tag),
            title: filterAriaLabel(tag)
          });
          button.textContent = RC.i18n.t("signalLog.filter." + tag);
          button.addEventListener("click", function () {
            toggleTag(tag);
            renderFilters();
            renderList();
          });
          filters.appendChild(button);
        });
      }

      function appendNextPage() {
        if (renderedCount >= visibleCache.length) {
          listMore.hidden = true;
          return;
        }
        var end = Math.min(renderedCount + SIGNAL_BATCH_SIZE, visibleCache.length);
        var fragment = document.createDocumentFragment();
        for (; renderedCount < end; renderedCount += 1) {
          var record = visibleCache[renderedCount];
          var item = makeItem(record);
          itemsById[record.id] = item;
          fragment.appendChild(item);
        }
        list.appendChild(fragment);
        var hasMore = renderedCount < visibleCache.length;
        listMore.hidden = !hasMore;
        if (hasMore && moreObserver) {
          moreObserver.unobserve(listMore);
          moreObserver.observe(listMore);
        }
      }

      listMore.addEventListener("click", appendNextPage);
      if (typeof IntersectionObserver === "function") {
        moreObserver = new IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i += 1) {
            if (entries[i].isIntersecting) {
              appendNextPage();
              break;
            }
          }
        }, { rootMargin: "320px 0px" });
        moreObserver.observe(listMore);
      }

      function renderList() {
        var visible = visibleRecords();
        visibleCache = visible;
        renderedCount = 0;
        itemsById = {};
        list.innerHTML = "";
        appendNextPage();
        empty.textContent = regexInvalid
          ? RC.i18n.t("signalLog.search.regex.invalid")
          : RC.i18n.t(records.length
            ? "signalLog.empty.filtered"
            : "signalLog.empty");
        empty.style.display = visible.length ? "none" : "";
        updateCount();
      }

      function load() {
        var registryReady = RC.aprsDevices
          ? RC.aprsDevices.loadOnce(ctx.bridge)
          : Promise.resolve(null);
        var configReady = ctx.bridge.call("config.get").catch(function () { return null; });
        Promise.all([ctx.bridge.call("signal.list", { limit: 1000 }), registryReady, configReady])
          .then(function (results) {
          var res = results[0];
          var cfg = results[2];
          if (cfg) applyAlwaysRaw(cfg.signalRawAlways === true);
          records = (res && res.items) || [];
          renderList();
        }).catch(function (err) {
          records = [];
          renderList();
          ctx.toast((err && (err.message || err.code)) || RC.i18n.t("signalLog.load_failed"));
        });
      }

      function clearLog() {
        if (!records.length) return;
        ctx.confirm({
          title: RC.i18n.t("signalLog.clear.title"),
          message: RC.i18n.t("signalLog.clear.message"),
          confirmText: RC.i18n.t("signalLog.clear"),
          cancelText: RC.i18n.t("phrases.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          ctx.bridge.call("signal.clear").then(function () {
            records = [];
            rawOverrides = {};
            renderList();
            ctx.toast(RC.i18n.t("signalLog.clear.done"));
          }).catch(function (err) {
            ctx.toast(err.message || err.code);
          });
        });
      }

      function scheduleRenderListOrRender() {
        renderList();
      }

      function applyAlwaysRaw(value) {
        alwaysRaw = !!value;
        if (activeSignalLog) activeSignalLog.alwaysRaw = alwaysRaw;
        RC.shell.updateNav();
      }

      function toggleAlwaysRaw() {
        var next = !alwaysRaw;
        applyAlwaysRaw(next);
        rawOverrides = {};
        syncAllRaw();
        ctx.bridge.call("config.set", { values: { signalRawAlways: next } })
          .catch(function (err) {
            applyAlwaysRaw(!next);
            rawOverrides = {};
            syncAllRaw();
            ctx.toast((err && (err.message || err.code)) || RC.i18n.t("signalLog.load_failed"));
          });
      }

      var off = ctx.bridge.on("signal.onRecord", function (payload) {
        var record = payload && payload.record;
        if (!record) return;
        var existing = records.some(function (item) { return item.id === record.id; });
        if (existing) {
          records = records.map(function (item) {
            return item.id === record.id ? record : item;
          });
          var nowMatches = matches(record);
          var item = itemsById[record.id];
          if (item) {
            if (nowMatches) {
              var nextItem = makeItem(record);
              itemsById[record.id] = nextItem;
              if (item.parentNode) item.parentNode.replaceChild(nextItem, item);
            } else {
              item.remove();
              delete itemsById[record.id];
            }
          }
          var visibleIndex = -1;
          for (var vi = 0; vi < visibleCache.length; vi += 1) {
            if (visibleCache[vi].id === record.id) { visibleIndex = vi; break; }
          }
          if (visibleIndex >= 0 && !nowMatches) {
            visibleCache.splice(visibleIndex, 1);
          } else if (visibleIndex >= 0) {
            visibleCache[visibleIndex] = record;
          } else if (nowMatches) {
            scheduleRenderListOrRender();
            return;
          }
          updateCount();
          return;
        }
        records.unshift(record);
        if (records.length > 1000) records.length = 1000;
        // 只插入匹配当前筛选的记录，保留其他条目的展开状态与滚动位置
        if (matches(record)) {
          var newItem = makeItem(record);
          itemsById[record.id] = newItem;
          list.insertBefore(newItem, list.firstChild);
          visibleCache.unshift(record);
          renderedCount += 1;
          listMore.hidden = renderedCount >= visibleCache.length;
          if (!listMore.hidden && moreObserver) {
            moreObserver.unobserve(listMore);
            moreObserver.observe(listMore);
          }
          empty.style.display = "none";
        }
        updateCount();
      });

      activeSignalLog = {
        clear: clearLog,
        toggleAlwaysRaw: toggleAlwaysRaw,
        alwaysRaw: alwaysRaw
      };
      renderFilters();
      load();

      return {
        el: wrap,
        onResume: function () { load(); },
        onLeave: function () {
          if (off) off();
          if (moreObserver) { moreObserver.disconnect(); moreObserver = null; }
          activeSignalLog = null;
        }
      };
    }
  });

  // ============================================================
  // 权限总览子页
  // ============================================================

  var PERMISSION_ICONS = {
    microphone: "mic",
    camera: "scan",
    location: "location",
    bluetooth: "plug",
    network: "antenna"
  };

  RC.shell.register({
    id: "settings-permissions",
    icon: "shield",
    title: "settings.permissions.title",

    mount: function (ctx) {
      var items = null;
      var recordBlocked = false;
      var networkAssistEnabled = true;
      var networkAssistBusy = false;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var body = U.el("div");
      U.append(wrap, [body]);

      function texts(id) {
        var key = "settings.permissions." + (id || "unknown");
        return {
          name: RC.i18n.t(key),
          why: RC.i18n.t(key + ".why")
        };
      }

      function statusKey(status) {
        return ["granted", "denied", "undetermined", "unavailable", "builtin"].indexOf(status) >= 0
          ? status
          : "unknown";
      }

      /** 某项权限当前状态；未加载时按未知处理 */
      function statusOf(id) {
        var found = (items || []).filter(function (item) { return item.id === id; })[0];
        return found ? found.status : "unknown";
      }

      function saveNetworkAssist(next) {
        networkAssistEnabled = next;
        ctx.bridge.call("config.set", {
          values: { networkAssistEnabled: next }
        }).then(function () {
          ctx.toast(RC.i18n.t(next
            ? "settings.network_assist.on"
            : "settings.network_assist.off"));
          render();
        }).catch(function (err) {
          networkAssistEnabled = !next;
          ctx.toast(err.message || err.code);
          render();
        });
      }

      /** 网络与位置是公共网络定位的前置权限：一起申请，就绪后再开启 */
      function requestPrerequisites() {
        networkAssistBusy = true;
        render();
        Promise.all([
          ctx.bridge.call("permissions.request", { id: "network" }).catch(function () {}),
          ctx.bridge.call("permissions.request", { id: "location" }).catch(function () {})
        ]).then(function () {
          // 系统授权是异步回调：稍后重新拉取状态再决定是否真正开启
          global.setTimeout(function () { verifyAndEnable(0); }, 1200);
        });
      }

      function verifyAndEnable(attempt) {
        load().then(function () {
          var networkReady = statusOf("network") === "granted" ||
            statusOf("network") === "builtin";
          var locationReady = statusOf("location") === "granted";
          if (networkReady && locationReady) {
            networkAssistBusy = false;
            saveNetworkAssist(true);
            return;
          }
          if (attempt < 2) {
            global.setTimeout(function () { verifyAndEnable(attempt + 1); }, 800);
            return;
          }
          networkAssistBusy = false;
          ctx.toast(RC.i18n.t("settings.network_assist.need_permission"));
          render();
        });
      }

      /** 原生只负责发起系统授权或跳系统设置，结果经 permissions.onChanged 回推 */
      function request(item) {
        ctx.bridge.call("permissions.request", { id: item.id }).then(function (res) {
          ctx.toast(RC.i18n.t(res && res.openedSettings
            ? "settings.permissions.toast.settings"
            : "settings.permissions.toast.prompt"));
          if (res && res.status) item.status = res.status;
          render();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function renderItem(item) {
        var text = texts(item.id);
        var blocked = item.id === "microphone" && recordBlocked;
        var state = blocked ? "blocked" : statusKey(item.status);
        var actionKey = blocked || state === "denied"
          ? "settings.permissions.action.settings"
          : "settings.permissions.action.grant";
        var box = U.el("div", { class: "permissions-item" });
        var row = U.el("div", { class: "rc-row permissions-row" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon(PERMISSION_ICONS[item.id] || "shield", 18) +
          "<span>" + U.esc(text.name) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="permission-state is-' + state + '">' +
          U.esc(RC.i18n.t("settings.permissions.status." + state)) + "</span>";
        if (blocked || state === "denied" || state === "undetermined") {
          var action = U.el("button", {
            class: "permission-action",
            text: RC.i18n.t(actionKey),
            "aria-label": text.name + " · " + RC.i18n.t(actionKey)
          });
          action.addEventListener("click", function () { request(item); });
          row.appendChild(action);
        }
        box.appendChild(row);
        box.appendChild(U.el("div", { class: "permission-desc", text: text.why }));
        return box;
      }

      function render() {
        body.innerHTML = "";
        var block = U.el("section", { class: "rc-section" });
        block.innerHTML =
          '<div class="rc-section-title">' +
          U.esc(RC.i18n.t("settings.permissions.section")) + "</div>";
        if (recordBlocked) {
          block.appendChild(U.el("div", {
            class: "rc-note is-warn",
            text: RC.i18n.t("settings.permissions.record_blocked")
          }));
        }
        var card = U.el("div", { class: "rc-card" });
        if (!items) {
          card.appendChild(U.el("div", {
            class: "rc-row permission-loading",
            text: RC.i18n.t("settings.permissions.loading")
          }));
        } else {
          items.forEach(function (item) { card.appendChild(renderItem(item)); });
          if (!items.length) {
            card.appendChild(U.el("div", {
              class: "rc-row permission-loading",
              text: RC.i18n.t("settings.permissions.status.unknown")
            }));
          }
        }
        var note = U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("settings.permissions.footer")
        });
        note.style.whiteSpace = "normal";
        card.appendChild(note);
        block.appendChild(card);
        body.appendChild(block);

        // 公共网络定位：仅具备该能力的平台展示（iOS 由系统自带）
        var platform = RC.shell.getPlatform ? RC.shell.getPlatform() : RC.bridge.platform();
        if (platform === "android") {
          var assistBlock = U.el("section", { class: "rc-section" });
          var assistHead = U.el("div", { class: "rc-section-title rc-section-title-row" });
          assistHead.innerHTML = "<span>" +
            U.esc(RC.i18n.t("settings.network_assist.title")) + "</span>";
          var assistSwitch = U.el("button", {
            class: "rc-switch",
            type: "button",
            role: "switch",
            "aria-label": RC.i18n.t("settings.permissions.public_network"),
            "aria-checked": String(networkAssistEnabled)
          });
          assistSwitch.disabled = networkAssistBusy;
          assistSwitch.addEventListener("click", function () {
            if (networkAssistBusy) return;
            if (networkAssistEnabled) {
              saveNetworkAssist(false);
              return;
            }
            var networkReady = statusOf("network") === "granted" ||
              statusOf("network") === "builtin";
            var locationReady = statusOf("location") === "granted";
            if (networkReady && locationReady) {
              saveNetworkAssist(true);
              return;
            }
            ctx.confirm({
              title: RC.i18n.t("settings.network_assist.confirm.title"),
              message: RC.i18n.t("settings.network_assist.confirm.message"),
              confirmText: RC.i18n.t("settings.network_assist.confirm.ok"),
              cancelText: RC.i18n.t("phrases.cancel")
            }).then(function (ok) {
              if (!ok) return;
              requestPrerequisites();
            });
          });
          assistHead.appendChild(assistSwitch);
          assistBlock.appendChild(assistHead);

          var assistCard = U.el("div", { class: "rc-card" });
          var assistRow = U.el("div", { class: "rc-row" });
          assistRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-sub">' +
            U.esc(RC.i18n.t("settings.network_assist.hint")) + "</div></div>";
          assistCard.appendChild(assistRow);
          assistBlock.appendChild(assistCard);
          body.appendChild(assistBlock);
        }
      }

      function load() {
        return Promise.all([
          ctx.bridge.call("permissions.status"),
          ctx.bridge.call("config.get").catch(function () { return {}; })
        ]).then(function (res) {
          items = (res[0] && res[0].permissions) || [];
          recordBlocked = !!(res[0] && res[0].recordBlocked);
          networkAssistEnabled = !(res[1] && res[1].networkAssistEnabled === false);
          render();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
          items = [];
          recordBlocked = false;
          render();
        });
      }

      var off = ctx.bridge.on("permissions.onChanged", function () { load(); });
      render();
      load();

      return {
        el: wrap,
        onResume: function () { load(); },
        onLeave: function () { if (off) off(); }
      };
    }
  });

  // ============================================================
  // 智能信标设置（独立页：地图页与电台与 APRS 子页都可进入）
  // ============================================================

  RC.shell.register({
    id: "settings-beacon",
    icon: "timer",
    title: "settings.section.smart_beacon",

    mount: function (ctx) {
      var config = {};
      var aprs = null;
      var beaconMode = "smart";
      var wrap = U.el("div", { class: "rc-scrollpad" });

      function save(values) {
        Object.assign(config, values);
        ctx.bridge.call("config.set", { values: values }).then(function (res) {
          if (res && res.config) config = res.config;
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      /** 智能信标页的网络发送开关读取 aprs.settings 里的 sendPositionOnline，默认开启 */
      function sendPositionOnline() {
        return !aprs || aprs.sendPositionOnline !== false;
      }

      function loadAprsSettings() {
        ctx.bridge.call("aprs.settings.get").then(function (res) {
          aprs = res || null;
          render();
        }).catch(function () { aprs = null; });
      }

      function toggleSendPositionOnline() {
        var next = !sendPositionOnline();
        aprs = Object.assign({}, aprs || {}, { sendPositionOnline: next });
        render();
        ctx.bridge.call("aprs.settings.set", { sendPositionOnline: next })
          .then(function (res) {
            if (res) aprs = res;
            render();
          })
          .catch(function (err) {
            aprs = Object.assign({}, aprs || {}, { sendPositionOnline: !next });
            render();
            ctx.toast(err.message || err.code);
          });
      }

      /** 所有下拉统一用应用内选择器，避免系统原生 select 弹层与主题不一致 */
      function select(options, value, onChange) {
        var current = options.filter(function (option) {
          return String(option.value) === String(value);
        })[0];
        var node = U.el("button", { class: "rc-select rc-select-button", type: "button" });
        node.textContent = current ? current.label : String(value == null ? "" : value);
        node.addEventListener("click", function () {
          ctx.openSheet("option-picker", {
            title: node.getAttribute("aria-label") || "",
            options: options,
            value: value,
            onPick: function (picked) {
              var option = options.filter(function (item) {
                return String(item.value) === String(picked);
              })[0];
              node.textContent = option ? option.label : String(picked == null ? "" : picked);
              onChange(picked);
            }
          });
        });
        return node;
      }

      function row(label, iconName, control) {
        var node = U.el("div", { class: "rc-row" });
        node.innerHTML =
          '<div class="rc-row-label">' + (iconName ? U.icon(iconName, 18) : "") +
          "<span>" + U.esc(label) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        if (control) {
          if (!control.getAttribute("aria-label")) control.setAttribute("aria-label", label);
          node.appendChild(control);
        }
        return node;
      }

      function sliderRow(label, value, min, max, step, format, onCommit) {
        var box = U.el("div", { class: "rc-slider-box" });
        box.innerHTML =
          '<div class="rc-slider-head"><span>' + U.esc(label) + "</span>" +
          '<span class="rc-slider-val"></span></div>';
        var range = U.el("input", { class: "rc-slider", type: "range",
          min: min, max: max, step: step, value: value });
        var out = box.querySelector(".rc-slider-val");
        out.textContent = format(value);
        range.addEventListener("input", function () {
          out.textContent = format(parseFloat(range.value));
        });
        range.addEventListener("change", function () {
          onCommit(parseFloat(range.value));
        });
        box.appendChild(range);
        return box;
      }

      /** 秒数输入行：失焦或回车时落库，超范围按上下限收敛，非法值回退原值 */
      function secondsInputRow(label, value, min, max, onCommit) {
        var node = U.el("div", { class: "rc-row" });
        node.innerHTML =
          '<div class="rc-row-label">' + U.icon("timer", 18) +
          "<span>" + U.esc(label) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        var input = U.el("input", {
          class: "rc-input rc-input-inline",
          type: "number",
          inputmode: "numeric",
          min: String(min),
          max: String(max),
          step: "1",
          value: String(Math.round(value))
        });
        input.style.width = "88px";
        var unit = U.el("span", {
          class: "rc-row-value",
          text: RC.i18n.t("unit.seconds")
        });
        unit.style.marginLeft = "6px";

        function commit() {
          var parsed = Math.round(Number(input.value));
          var next = isFinite(parsed) && parsed > 0
            ? Math.min(Math.max(parsed, min), max)
            : Math.round(value);
          input.value = String(next);
          if (next !== Math.round(value)) onCommit(next);
        }

        input.addEventListener("change", commit);
        input.addEventListener("blur", commit);
        node.appendChild(input);
        node.appendChild(unit);
        return node;
      }

      function beaconValue(key) {
        var value = Number(config[key]);
        return isFinite(value) && value > 0 ? value : BEACON_DEFAULTS[key];
      }

      /** 固定间隔：读取后收敛到 10 秒 ~ 120 分钟，兼容旧配置里的超范围值 */
      function fixedIntervalSeconds() {
        return Math.min(Math.max(beaconValue("beaconFixedInterval"),
          FIXED_INTERVAL_MIN_SECONDS), FIXED_INTERVAL_MAX_SECONDS);
      }

      function estimateText() {
        if (beaconMode === "manual") return RC.i18n.t("settings.beacon.manual_hint");
        if (beaconMode === "fixed") {
          var seconds = Math.round(fixedIntervalSeconds());
          var rate = (3600 / seconds).toFixed(1);
          return RC.i18n.t("settings.beacon.estimate.fixed",
            { interval: formatIntervalSeconds(seconds), rate: rate });
        }
        var fast = Math.max(1, Math.round(3600 / beaconValue("beaconFastInterval")));
        var slow = Math.max(1, Math.round(3600 / beaconValue("beaconSlowInterval")));
        return RC.i18n.t("settings.beacon.estimate.smart", { fast: fast, slow: slow });
      }

      function resetRow(render) {
        var reset = U.el("button", { class: "rc-row beacon-reset" });
        reset.innerHTML =
          '<div class="rc-row-label">' + U.icon("refresh", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.beacon.reset")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        reset.addEventListener("click", function () {
          save(Object.assign({}, BEACON_DEFAULTS));
          render();
          ctx.toast(RC.i18n.t("settings.beacon.reset.done"));
        });
        return reset;
      }

      function beaconFooter() {
        return U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("settings.beacon.footer")
        });
      }

      /** 手动发送一次标准 APRS 信标：不生成会话消息 */
      function sendManualBeacon(button) {
        RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
          if (!allowed) return;
          ctx.confirm({
            title: RC.i18n.t("beacon.confirm.title"),
            message: RC.i18n.t("beacon.confirm.message"),
            confirmText: RC.i18n.t("beacon.send"),
            cancelText: RC.i18n.t("phrases.cancel")
          }).then(function (ok) {
            if (!ok) return;
            button.setAttribute("disabled", "disabled");
            ctx.bridge.call("location.sendBeacon").then(function (res) {
              button.removeAttribute("disabled");
              ctx.toast(RC.i18n.t(res && res.sent ? "beacon.sent" : "beacon.failed"));
            }).catch(function (err) {
              button.removeAttribute("disabled");
              ctx.toast(RC.i18n.t(err && err.code === "PERMISSION_DENIED"
                ? "beacon.no_fix"
                : "beacon.failed"));
            });
          });
        });
      }

      /** 「立即发送一次」行：与上报方式放在同一设置组 */
      function manualBeaconRow() {
        var button = U.el("button", { class: "rc-row", type: "button" });
        button.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.beacon.send_now")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        button.addEventListener("click", function () { sendManualBeacon(button); });
        return button;
      }

      /** 信标附带文案：最多 32 字，随标准位置报文发送 */
      function commentRow() {
        var node = U.el("div", { class: "rc-row rc-row-stack" });
        node.innerHTML =
          '<div class="rc-row-label">' + U.icon("doc", 18) +
          "<span>" + U.esc(RC.i18n.t("settings.beacon.comment")) + "</span></div>" +
          '<div class="rc-row-sub">' +
          U.esc(RC.i18n.t("settings.beacon.comment.footer")) + "</div>";
        var input = U.el("input", {
          class: "rc-input",
          type: "text",
          maxlength: "32",
          placeholder: RC.i18n.t("settings.beacon.comment.placeholder"),
          value: config.beaconComment || ""
        });
        input.addEventListener("change", function () {
          var next = String(input.value || "").slice(0, 32);
          input.value = next;
          save({ beaconComment: next });
        });
        node.appendChild(input);
        return node;
      }

      function networkSection() {
        // 网络发送：与「APRS网关-iGate」共用同一个开关
        var block = section(RC.i18n.t("settings.section.position_network"));
        var card = U.el("div", { class: "rc-card" });
        var networkRow = U.el("div", { class: "rc-row" });
        networkRow.innerHTML =
          '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("antenna", 18) +
          "<span>" + U.esc(RC.i18n.t("settings.aprsIs.send_position")) + "</span></div>" +
          '<div class="rc-row-sub">' +
          U.esc(RC.i18n.t(sendPositionOnline()
            ? "settings.aprsIs.send_position.hint_on"
            : "settings.aprsIs.send_position.hint_off")) + "</div></div>";
        var sendSwitch = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": RC.i18n.t("settings.aprsIs.send_position"),
          "aria-checked": String(sendPositionOnline())
        });
        sendSwitch.addEventListener("click", toggleSendPositionOnline);
        networkRow.appendChild(sendSwitch);
        card.appendChild(networkRow);
        block.appendChild(card);
        return block;
      }

      function render() {
        wrap.innerHTML = "";
        beaconMode = config.beaconMode || BEACON_DEFAULTS.beaconMode;

        var modeSection = section(RC.i18n.t("settings.beacon.section.mode"));
        var modeCard = U.el("div", { class: "rc-card" });
        modeCard.appendChild(row(RC.i18n.t("settings.beacon.mode"), "timer",
          select([
            { value: "smart", label: RC.i18n.t("settings.beacon.mode.smart") },
            { value: "fixed", label: RC.i18n.t("settings.beacon.mode.fixed") },
            { value: "manual", label: RC.i18n.t("settings.beacon.mode.manual") }
          ], beaconMode, function (value) {
            save({ beaconMode: value });
            render();
          })));
        modeCard.appendChild(manualBeaconRow());
        var manualFooter = U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("beacon.hint")
        });
        manualFooter.style.whiteSpace = "normal";
        modeCard.appendChild(manualFooter);
        modeSection.appendChild(modeCard);
        wrap.appendChild(modeSection);

        var beaconSection = section(RC.i18n.t("settings.section.smart_beacon"));
        var beaconCard = U.el("div", { class: "rc-card" });
        var estimateEl = U.el("div", { class: "rc-section-footer beacon-estimate" });

        if (beaconMode === "manual") {
          beaconCard.appendChild(commentRow());
          beaconCard.appendChild(beaconFooter());
          beaconSection.appendChild(beaconCard);
          beaconSection.appendChild(estimateEl);
          wrap.appendChild(beaconSection);
          wrap.appendChild(networkSection());
          estimateEl.textContent = RC.i18n.t("settings.beacon.manual_hint");
          return;
        }

        if (beaconMode === "fixed") {
          beaconCard.appendChild(secondsInputRow(
            RC.i18n.t("settings.beacon.fixed_interval"),
            fixedIntervalSeconds(),
            FIXED_INTERVAL_MIN_SECONDS, FIXED_INTERVAL_MAX_SECONDS,
            function (value) {
              save({ beaconFixedInterval: value });
              estimateEl.textContent = estimateText();
            }
          ));
        } else {
          var presetRow = U.el("div", { class: "beacon-presets" });
          ["walk", "bike", "drive", "custom"].forEach(function (name) {
            var btn = U.el("button", {
              class: "beacon-preset",
              "data-preset": name,
              "aria-pressed": String((config.beaconPreset || "drive") === name)
            });
            btn.textContent = RC.i18n.t("settings.beacon.preset." + name);
            btn.addEventListener("click", function () {
              if (name === "custom") {
                save({ beaconPreset: "custom" });
                render();
                return;
              }
              save(Object.assign({ beaconPreset: name }, BEACON_PRESETS[name]));
              render();
            });
            presetRow.appendChild(btn);
          });
          beaconCard.appendChild(presetRow);

          var advancedToggle = U.el("button", {
            class: "rc-row beacon-advanced-toggle",
            "aria-expanded": "false"
          });
          advancedToggle.innerHTML =
            '<div class="rc-row-label">' + U.icon("settings", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.beacon.advanced")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          var advanced = U.el("div", { class: "beacon-advanced is-hidden" });

          function commitAdvanced(values) {
            values.beaconPreset = "custom";
            save(values);
            Array.prototype.forEach.call(
              presetRow.querySelectorAll("[data-preset]"),
              function (btn) {
                btn.setAttribute("aria-pressed",
                  String(btn.getAttribute("data-preset") === "custom"));
              }
            );
            estimateEl.textContent = estimateText();
          }

          var minUnit = RC.i18n.t("unit.minutes");
          var secUnit = RC.i18n.t("unit.seconds");
          var meterUnit = RC.i18n.t("unit.meters");
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.slow_speed"),
            beaconValue("beaconSlowSpeed"), 1, 20, 1,
            function (value) { return value + " km/h"; },
            function (value) { commitAdvanced({ beaconSlowSpeed: value }); }));
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.slow_interval"),
            beaconValue("beaconSlowInterval") / 60, 5, 60, 1,
            function (value) { return value + " " + minUnit; },
            function (value) { commitAdvanced({ beaconSlowInterval: value * 60 }); }));
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.fast_speed"),
            beaconValue("beaconFastSpeed"), 10, 200, 5,
            function (value) { return value + " km/h"; },
            function (value) { commitAdvanced({ beaconFastSpeed: value }); }));
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.fast_interval"),
            beaconValue("beaconFastInterval"), 60, 300, 10,
            function (value) { return value + " " + secUnit; },
            function (value) { commitAdvanced({ beaconFastInterval: value }); }));
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.turn_angle"),
            beaconValue("beaconTurnAngle"), 10, 60, 1,
            function (value) { return value + "°"; },
            function (value) { commitAdvanced({ beaconTurnAngle: value }); }));
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.turn_min_interval"),
            beaconValue("beaconTurnMinInterval"), 15, 60, 5,
            function (value) { return value + " " + secUnit; },
            function (value) { commitAdvanced({ beaconTurnMinInterval: value }); }));
          advanced.appendChild(sliderRow(RC.i18n.t("settings.beacon.min_distance"),
            beaconValue("beaconMinDistance"), 10, 500, 10,
            function (value) { return value + " " + meterUnit; },
            function (value) { commitAdvanced({ beaconMinDistance: value }); }));
          advancedToggle.addEventListener("click", function () {
            var hidden = advanced.classList.toggle("is-hidden");
            advancedToggle.setAttribute("aria-expanded", String(!hidden));
          });
          beaconCard.appendChild(advancedToggle);
          beaconCard.appendChild(advanced);
        }

        beaconCard.appendChild(commentRow());
        beaconCard.appendChild(beaconFooter());
        beaconCard.appendChild(resetRow(render));
        beaconSection.appendChild(beaconCard);
        // 预计上报量放在分组底部，作为额外说明，不占设置行
        beaconSection.appendChild(estimateEl);
        wrap.appendChild(beaconSection);
        wrap.appendChild(networkSection());
        estimateEl.textContent = estimateText();
        var fastRate = beaconMode === "smart" ? 3600 / beaconValue("beaconFastInterval") : 0;
        estimateEl.classList.toggle("is-warn", fastRate > 60);
      }

      ctx.bridge.call("config.get").then(function (res) {
        config = res || {};
        render();
        loadAprsSettings();
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
      });

      return { el: wrap };
    }
  });

  // ============================================================
  // 中继可转发路径选择（底部弹层，多选）
  // ============================================================

  RC.shell.register({
    id: "digipeater-paths",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var wide1 = params.wide1 !== false;
      var wide2 = !!params.wide2;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(RC.i18n.t("settings.digipeater.paths"), function () {
        ctx.closeOverlay();
      }));

      var card = U.el("div", { class: "rc-card" });
      var footer = U.el("div", { class: "rc-section-footer" });

      function syncFooter() {
        footer.textContent = wide1 || wide2
          ? RC.i18n.t("settings.digipeater.footer")
          : RC.i18n.t("settings.digipeater.path_required");
        footer.classList.toggle("is-warn", !wide1 && !wide2);
      }

      function pathRow(label, checked, onChange) {
        var on = !!checked;
        var row = U.el("button", {
          class: "rc-row rc-multi-row" + (on ? " is-selected" : ""),
          type: "button",
          "aria-pressed": String(on)
        });
        row.innerHTML =
          '<div class="rc-row-label"><span>' + U.esc(label) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-row-check">' + (on ? U.icon("check", 18) : "") + "</span>";
        row.addEventListener("click", function () {
          on = !on;
          row.classList.toggle("is-selected", on);
          row.setAttribute("aria-pressed", String(on));
          row.querySelector(".rc-row-check").innerHTML = on ? U.icon("check", 18) : "";
          onChange(on);
          syncFooter();
        });
        return row;
      }

      card.appendChild(pathRow(RC.i18n.t("settings.digipeater.wide1"), wide1, function (value) {
        wide1 = value;
      }));
      card.appendChild(pathRow(RC.i18n.t("settings.digipeater.wide2"), wide2, function (value) {
        wide2 = value;
      }));
      wrap.appendChild(card);
      wrap.appendChild(footer);
      syncFooter();

      var save = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        type: "button",
        text: RC.i18n.t("settings.digipeater.paths.save")
      });
      save.addEventListener("click", function () {
        if (!wide1 && !wide2) {
          ctx.toast(RC.i18n.t("settings.digipeater.path_required"));
          return;
        }
        if (params.onSave) params.onSave(wide1, wide2);
        ctx.closeOverlay();
      });
      var buttonRow = U.el("div", { class: "rc-btnrow" });
      buttonRow.appendChild(save);
      wrap.appendChild(buttonRow);

      return { el: wrap };
    }
  });

  // ============================================================
  // 中继转发限制（转发频率 + 过滤正则）
  // ============================================================

  RC.shell.register({
    id: "digipeater-limits",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var maxPerMinute = parseInt(params.maxPerMinute, 10);
      if (!(maxPerMinute >= 1 && maxPerMinute <= 120)) maxPerMinute = 30;
      var regex = typeof params.regex === "string" ? params.regex : "";
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(RC.i18n.t("settings.digipeater.limits.title"), function () {
        ctx.closeOverlay();
      }));

      var card = U.el("div", { class: "rc-card" });
      var freqRow = U.el("div", { class: "rc-row" });
      freqRow.innerHTML =
        '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("timer", 18) +
        "<span>" + U.esc(RC.i18n.t("settings.digipeater.max_per_minute")) + "</span></div>" +
        '<div class="rc-row-sub">' +
        U.esc(RC.i18n.t("settings.digipeater.max_per_minute.hint")) + "</div></div>";
      var freqInput = U.el("input", {
        class: "rc-input rc-input-inline",
        type: "number",
        min: "1",
        max: "120",
        step: "1",
        value: String(maxPerMinute)
      });
      freqInput.setAttribute("aria-label", RC.i18n.t("settings.digipeater.max_per_minute"));
      freqRow.appendChild(freqInput);
      card.appendChild(freqRow);

      var regexRow = U.el("div", { class: "rc-row rc-row-stack" });
      regexRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("search", 18) +
        "<span>" + U.esc(RC.i18n.t("settings.digipeater.filter_regex")) + "</span></div>" +
        '<div class="rc-row-sub">' +
        U.esc(RC.i18n.t("settings.digipeater.filter_regex.hint")) + "</div>";
      var regexInput = U.el("input", {
        class: "rc-input",
        type: "text",
        maxlength: "128",
        value: regex
      });
      regexInput.setAttribute("aria-label", RC.i18n.t("settings.digipeater.filter_regex"));
      regexRow.appendChild(regexInput);
      var regexHelp = U.el("button", {
        class: "map-help-link",
        type: "button",
        text: RC.i18n.t("settings.digipeater.filter_regex.help_link")
      });
      regexHelp.style.marginLeft = "0";
      regexHelp.addEventListener("click", function () {
        var draftRate = parseInt(freqInput.value, 10);
        if (!(draftRate >= 1 && draftRate <= 120)) draftRate = 30;
        digiLimitsDraft = { maxPerMinute: draftRate, regex: regexInput.value };
        pendingDigiLimitsState = {
          maxPerMinute: draftRate,
          regex: regexInput.value
        };
        ctx.closeOverlay(true);
        ctx.navigate("digipeater-regex-help");
      });
      regexRow.appendChild(regexHelp);
      card.appendChild(regexRow);
      wrap.appendChild(card);

      var save = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        type: "button",
        text: RC.i18n.t("phrases.save")
      });
      save.addEventListener("click", function () {
        var nextFreq = parseInt(freqInput.value, 10);
        if (!(nextFreq >= 1 && nextFreq <= 120)) {
          ctx.toast(RC.i18n.t("settings.digipeater.max_per_minute.invalid"));
          return;
        }
        var nextRegex = String(regexInput.value || "");
        if (nextRegex.length > 128) {
          ctx.toast(RC.i18n.t("settings.digipeater.filter_regex.too_long"));
          return;
        }
        if (nextRegex) {
          try { new RegExp(nextRegex); }
          catch (e) {
            ctx.toast(RC.i18n.t("settings.digipeater.filter_regex.invalid"));
            return;
          }
        }
        if (params.onSave) params.onSave(nextFreq, nextRegex);
        ctx.closeOverlay();
      });
      var buttonRow = U.el("div", { class: "rc-btnrow" });
      buttonRow.appendChild(save);
      wrap.appendChild(buttonRow);

      return { el: wrap };
    }
  });

  /** 轻量正则着色：不做语法解析，只按常见元字符分组上色，非法正则也能安全显示 */
  function highlightRegex(pattern) {
    var text = String(pattern || "");
    var out = "";
    function span(cls, value) {
      return '<span class="regex-tok ' + cls + '">' + U.esc(value) + "</span>";
    }
    var i = 0;
    while (i < text.length) {
      var ch = text.charAt(i);
      if (ch === "\\" && i + 1 < text.length) {
        out += span("is-escape", text.slice(i, i + 2));
        i += 2;
      } else if (ch === "^" || ch === "$") {
        out += span("is-anchor", ch); i += 1;
      } else if (ch === "[" ) {
        var end = i + 1;
        while (end < text.length) {
          if (text.charAt(end) === "\\" && end + 1 < text.length) { end += 2; continue; }
          if (text.charAt(end) === "]") { end += 1; break; }
          end += 1;
        }
        out += span("is-class", text.slice(i, end)); i = end;
      } else if (ch === "{") {
        var close = text.indexOf("}", i);
        if (close > i && /^[0-9,]+$/.test(text.slice(i + 1, close))) {
          out += span("is-quant", text.slice(i, close + 1)); i = close + 1;
        } else {
          out += span("is-group", ch); i += 1;
        }
      } else if (ch === "(" || ch === ")" || ch === "?" || ch === ":") {
        out += span("is-group", ch); i += 1;
      } else if (ch === "*" || ch === "+") {
        out += span("is-quant", ch); i += 1;
      } else if (ch === "|") {
        out += span("is-alt", ch); i += 1;
      } else if (ch === ".") {
        out += span("is-dot", ch); i += 1;
      } else {
        out += U.esc(ch); i += 1;
      }
    }
    return out;
  }

  // ============================================================
  // 中继转发常用正则示例
  // ============================================================

  RC.shell.register({
    id: "digipeater-regex-help",
    icon: "info",
    title: "settings.digipeater.regex_help.title",

    mount: function (ctx) {
      var examples = [
        { key: "ex1", pattern: "^BI1STF" },
        { key: "ex2", pattern: ">APRS[,:]" },
        { key: "ex3", pattern: ":[!/=@]" },
        { key: "ex4", pattern: "::" },
        { key: "ex5", pattern: ",WIDE2-1[,:]" },
        { key: "ex6", pattern: "WX|[Bb]eacon" }
      ];
      var wrap = U.el("div", { class: "rc-scrollpad" });
      function copyPattern(pattern, toastKey) {
        try {
          if (navigator.clipboard) navigator.clipboard.writeText(pattern);
        } catch (e) { /* 剪贴板不可用时忽略 */ }
        ctx.toast(RC.i18n.t(toastKey));
      }

      var card = U.el("div", { class: "rc-card" });
      examples.forEach(function (item) {
        var row = U.el("div", { class: "rc-row rc-row-stack regex-example-row" });
        row.innerHTML =
          '<div class="regex-example-head">' +
            '<span class="regex-example-title">' +
            U.esc(RC.i18n.t("settings.digipeater.regex_help." + item.key + ".title")) +
            "</span>" +
            '<span class="regex-example-desc">' +
            U.esc(RC.i18n.t("settings.digipeater.regex_help." + item.key + ".desc")) +
            "</span>" +
          "</div>" +
          '<div class="regex-example-line">' +
            '<code class="regex-pattern">' + highlightRegex(item.pattern) + "</code>" +
            '<div class="regex-example-actions"></div>' +
          "</div>";
        var actions = row.querySelector(".regex-example-actions");
        var copyBtn = U.el("button", {
          class: "map-help-link",
          type: "button",
          text: RC.i18n.t("settings.digipeater.regex_help.copy")
        });
        copyBtn.style.marginLeft = "0";
        copyBtn.addEventListener("click", function () {
          copyPattern(item.pattern, "settings.digipeater.regex_help.copied");
        });
        var useBtn = U.el("button", {
          class: "map-help-link",
          type: "button",
          text: RC.i18n.t("settings.digipeater.regex_help.use")
        });
        useBtn.style.marginLeft = "0";
        useBtn.addEventListener("click", function () {
          pendingDigiLimitsState = {
            maxPerMinute: (digiLimitsDraft && digiLimitsDraft.maxPerMinute) || 30,
            regex: item.pattern
          };
          ctx.back();
        });
        actions.appendChild(copyBtn);
        actions.appendChild(useBtn);
        card.appendChild(row);
      });
      // 问问 AI：给出一段简短提示词并可一键复制
      var aiPrompt = RC.i18n.t("settings.digipeater.regex_help.ai.prompt");
      var aiRow = U.el("div", { class: "rc-row rc-row-stack regex-example-row regex-ai-row" });
      aiRow.innerHTML =
        '<div class="regex-example-head">' +
          '<span class="regex-example-title">' +
          U.esc(RC.i18n.t("settings.digipeater.regex_help.ai.title")) + "</span>" +
          '<span class="regex-example-desc">' +
          U.esc(RC.i18n.t("settings.digipeater.regex_help.ai.desc")) + "</span>" +
        "</div>" +
        '<div class="regex-example-line">' +
          '<div class="regex-prompt">' + U.esc(aiPrompt) + "</div>" +
          '<div class="regex-example-actions"></div>' +
        "</div>";
      var aiActions = aiRow.querySelector(".regex-example-actions");
      var aiCopy = U.el("button", {
        class: "map-help-link",
        type: "button",
        text: RC.i18n.t("settings.digipeater.regex_help.ai.copy")
      });
      aiCopy.style.marginLeft = "0";
      aiCopy.addEventListener("click", function () {
        copyPattern(aiPrompt, "settings.digipeater.regex_help.ai.copied");
      });
      aiActions.appendChild(aiCopy);
      card.appendChild(aiRow);
      wrap.appendChild(card);
      var note = U.el("div", { class: "rc-section-footer", text: RC.i18n.t("settings.digipeater.regex_help.note") });
      note.style.whiteSpace = "normal";
      wrap.appendChild(note);

      var tryButton = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        type: "button",
        text: RC.i18n.t("settings.digipeater.regex_help.try")
      });
      tryButton.addEventListener("click", function () {
        ctx.navigate("settings-signal-log", { regexMode: true });
      });
      var tryRow = U.el("div", { class: "rc-btnrow" });
      tryRow.appendChild(tryButton);
      wrap.appendChild(tryRow);

      return { el: wrap };
    }
  });

  // ============================================================
  // 电台与 APRS 子页
  // ============================================================

  RC.shell.register({
    id: "settings-station",
    icon: "antenna",

    title: "settings.station.title",

    mount: function (ctx) {
      var config = {};
      var mapSettings = null;
      // APRS-IS 在线设置与呼号凭据草稿（校验码只在输入框中短暂停留）
      var aprs = null;
      var callsignDraft = null;
      var passcodeDraft = "";
      var licenseChecked = false;
      var serverPreset = null;
      var deviceDbUpdating = false;
      var pendingRender = false;
      var wrap = U.el("div", { class: "rc-scrollpad" });

      function deviceDbStatusText() {
        if (deviceDbUpdating) return RC.i18n.t("settings.aprsDevices.updating");
        var registry = RC.aprsDevices ? RC.aprsDevices.status() : { count: 0, updatedAt: "" };
        var date = registry.updatedAt ? String(registry.updatedAt).slice(0, 10) : "—";
        return RC.i18n.t("settings.aprsDevices.value", {
          count: registry.count || 0,
          date: date
        });
      }

      function updateDeviceDb() {
        if (deviceDbUpdating || !RC.aprsDevices) return;
        deviceDbUpdating = true;
        render();
        RC.aprsDevices.refresh(ctx.bridge).then(function (outcome) {
          deviceDbUpdating = false;
          var state = outcome && outcome.state;
          if (wrap.isConnected) render();
          ctx.toast(RC.i18n.t("settings.aprsDevices.done", {
            count: (state && state.count) || 0
          }));
        }).catch(function (err) {
          deviceDbUpdating = false;
          if (wrap.isConnected) render();
          ctx.toast((err && (err.message || err.code)) || RC.i18n.t("settings.aprsDevices.failed"));
        });
      }

      function buildDeviceDbRow() {
        var row = U.el("button", {
          class: "rc-row",
          type: "button",
          "aria-label": RC.i18n.t("settings.aprsDevices.title")
        });
        row.disabled = deviceDbUpdating;
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.aprsDevices.title")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value">' + U.esc(deviceDbStatusText()) + "</div>" +
          '<span class="rc-chevron">' + U.icon("refresh", 16) + "</span>";
        row.addEventListener("click", updateDeviceDb);
        return row;
      }

      function save(values) {
        Object.assign(config, values);
        ctx.bridge.call("config.set", { values: values }).then(function () {
          // 呼号/SSID 修改后立即同步顶栏，无需等聊天页重新挂载
          if (values.myCallsign !== undefined || values.ssid !== undefined) {
            RC.shell.updateStation({
              callsign: config.myCallsign + "-" + config.ssid
            });
          }
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function textInput(value, extraClass, onChange) {
        var input = U.el("input", {
          class: "rc-input" + (extraClass ? " " + extraClass : ""),
          type: "text",
          inputmode: "text",
          autocomplete: "off",
          autocorrect: "off",
          autocapitalize: "off",
          spellcheck: "false"
        });
        input.value = value == null ? "" : String(value);
        input.addEventListener("change", function () { onChange(input.value); });
        return input;
      }

      /** 所有下拉统一用应用内选择器，避免系统原生 select 弹层与主题不一致 */
      function select(options, value, onChange) {
        var current = options.filter(function (option) {
          return String(option.value) === String(value);
        })[0];
        var node = U.el("button", { class: "rc-select rc-select-button", type: "button" });
        node.textContent = current ? current.label : String(value == null ? "" : value);
        node.addEventListener("click", function () {
          ctx.openSheet("option-picker", {
            title: node.getAttribute("aria-label") || "",
            options: options,
            value: value,
            onPick: function (picked) {
              var option = options.filter(function (item) {
                return String(item.value) === String(picked);
              })[0];
              node.textContent = option ? option.label : String(picked == null ? "" : picked);
              onChange(picked);
            }
          });
        });
        return node;
      }

      function row(label, iconName, control) {
        var node = U.el("div", { class: "rc-row" });
        node.innerHTML =
          '<div class="rc-row-label">' + (iconName ? U.icon(iconName, 18) : "") +
          "<span>" + U.esc(label) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        if (control) {
          if (!control.getAttribute("aria-label")) control.setAttribute("aria-label", label);
          node.appendChild(control);
        }
        return node;
      }

      /** 与音频设置一致的滑块行：拖动只更新数值，松手才落库 */
      function sliderRow(label, value, min, max, step, format, onCommit) {
        var box = U.el("div", { class: "rc-slider-box" });
        box.innerHTML =
          '<div class="rc-slider-head"><span>' + U.esc(label) + "</span>" +
          '<span class="rc-slider-val"></span></div>';
        var range = U.el("input", { class: "rc-slider", type: "range",
          min: min, max: max, step: step, value: value });
        var out = box.querySelector(".rc-slider-val");
        out.textContent = format(value);
        range.addEventListener("input", function () {
          out.textContent = format(parseFloat(range.value));
        });
        range.addEventListener("change", function () {
          onCommit(parseFloat(range.value));
        });
        box.appendChild(range);
        return box;
      }

      // ---------------------- APRS-IS 凭据与在线设置 ----------------------

      function normalizeCallsign(value) {
        return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      }

      function aprsEnabled() { return !!(aprs && aprs.enabled); }
      function licenseDeclared() { return !!(aprs && aprs.licenseDeclared); }
      function hasPasscode() { return !!(aprs && aprs.hasPasscode); }

      function reloadAprs() {
        ctx.bridge.call("aprs.settings.get").then(function (res) {
          aprs = res || null;
          render();
        }).catch(function () {});
      }

      function saveAprs(values) {
        ctx.bridge.call("aprs.settings.set", values).then(function (res) {
          if (res) aprs = Object.assign({}, aprs || {}, res);
          serverPreset = null;
          reloadAprs();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function statusText(status) {
        return RC.i18n.t("settings.aprsIs.status." + (status || "disconnected"));
      }

      /** 校验码 + 声明 + 保存：校验通过后由原生写入安全存储 */
      function saveCallsign() {
        var callsign = normalizeCallsign(
          callsignDraft != null ? callsignDraft : config.myCallsign
        );
        if (!callsign) {
          ctx.toast(RC.i18n.t("settings.callsign.invalid"));
          return;
        }
        if (!licenseChecked) {
          ctx.toast(RC.i18n.t("settings.callsign.declare_required"));
          return;
        }
        if (!passcodeDraft) {
          ctx.toast(RC.i18n.t("settings.callsign.passcode_required"));
          return;
        }
        ctx.bridge.call("aprs.passcode.verify", {
          callsign: callsign, passcode: passcodeDraft
        }).then(function (res) {
          if (!res || !res.ok) {
            var error = new Error(RC.i18n.t("settings.callsign.passcode_invalid"));
            error.code = "PASSCODE_INVALID";
            throw error;
          }
          return ctx.bridge.call("aprs.license.declare", {});
        }).then(function () {
          return ctx.bridge.call("config.set", { values: { myCallsign: callsign } });
        }).then(function () {
          config.myCallsign = callsign;
          callsignDraft = callsign;
          passcodeDraft = "";
          RC.shell.updateStation({ callsign: callsign + "-" + config.ssid });
          ctx.toast(RC.i18n.t("settings.callsign.saved"));
          reloadAprs();
        }).catch(function (err) {
          ctx.toast(err.message || err.code || RC.i18n.t("settings.callsign.save_failed"));
        });
      }

      function canSaveCallsign() {
        var callsign = normalizeCallsign(
          callsignDraft != null ? callsignDraft : config.myCallsign
        );
        return !!callsign && !!passcodeDraft && (licenseChecked || licenseDeclared());
      }

      function syncCallsignSave() {
        var button = wrap.querySelector(".settings-callsign-save");
        if (button) button.disabled = !canSaveCallsign();
      }

      function buildCallsignSaveRow() {
        var row = U.el("div", { class: "settings-callsign-save-row" });
        var button = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block settings-callsign-save",
          type: "button",
          text: RC.i18n.t("settings.callsign.save")
        });
        button.disabled = !canSaveCallsign();
        button.addEventListener("click", saveCallsign);
        row.appendChild(button);
        return row;
      }

      // ---------------------- APRS 图标选择 ----------------------

      var symbolPreview = null;

      function paintSymbolPreview() {
        if (!symbolPreview) return;
        var context = symbolPreview.getContext("2d");
        context.clearRect(0, 0, symbolPreview.width, symbolPreview.height);
        RC.aprsSymbols.draw(
          context,
          config.symbolTable || "/",
          config.symbolCode || ">",
          symbolPreview.width / 2,
          symbolPreview.height / 2,
          36,
          {}
        );
      }

      function buildSymbolRow() {
        var table = config.symbolTable || "/";
        var code = config.symbolCode || ">";
        var row = U.el("button", { class: "rc-row settings-symbol-row", type: "button" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon("layers", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.symbol.pick")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-sub">' +
          U.esc(RC.aprsSymbols.label(table, code) || (table + code)) + "</div>";
        var preview = U.el("canvas", {
          class: "aprs-symbol-preview", width: "48", height: "48"
        });
        symbolPreview = preview;
        paintSymbolPreview();
        row.appendChild(preview);
        row.appendChild(U.html('<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>"));
        row.addEventListener("click", function () {
          ctx.openSheet("aprs-symbol-picker", {
            table: table,
            code: code,
            onPick: function (symbol) {
              save({ symbolTable: symbol.table, symbolCode: symbol.code });
              render();
            }
          });
        });
        return row;
      }

      function focusedInputInside() {
        var active = document.activeElement;
        if (!active || !wrap.contains(active)) return false;
        var tag = active.tagName;
        return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      }

      function render(options) {
        // 输入中收到异步状态刷新时暂缓整页重绘，避免销毁焦点导致键盘收起
        if (!(options && options.force) && focusedInputInside()) {
          pendingRender = true;
          return;
        }
        pendingRender = false;
        wrap.innerHTML = "";

        var radioSection = section(RC.i18n.t("settings.section.radio"));
        var radioCard = U.el("div", { class: "rc-card" });
        var callsign = callsignDraft != null ? callsignDraft : (config.myCallsign || "");
        var callsignInput = textInput(callsign, "rc-input-inline settings-callsign-input", function (value) {
          callsignDraft = normalizeCallsign(value);
          // 呼号变化后必须重新输入校验码
          passcodeDraft = "";
          render({ force: true });
        });
        callsignInput.setAttribute("autocapitalize", "characters");
        callsignInput.setAttribute("enterkeyhint", "done");
        var callsignRow = row(RC.i18n.t("settings.callsign"), "person", callsignInput);
        callsignRow.classList.add("settings-callsign-row");
        callsignRow.addEventListener("click", function (event) {
          if (event.target !== callsignInput) callsignInput.focus();
        });
        var verified = hasPasscode() && callsign === (config.myCallsign || "");
        var check = U.el("span", {
          class: "callsign-verified" + (verified ? " is-on" : ""),
          title: RC.i18n.t("settings.callsign.verified"),
          "aria-label": RC.i18n.t("settings.callsign.verified")
        });
        check.innerHTML =
          '<svg viewBox="0 0 24 24" aria-hidden="true">' +
            '<circle cx="12" cy="12" r="10" fill="#10b981"></circle>' +
            '<path d="M7 12.4l3.2 3.2L17 9" fill="none" stroke="#fff" ' +
              'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path>' +
          "</svg>";
        callsignRow.appendChild(check);
        radioCard.appendChild(callsignRow);

        // 首次配置或修改呼号：必须输入校验码并确认持证声明
        if (!hasPasscode() || callsign !== (config.myCallsign || "")) {
          var passcodeInput = U.el("input", {
            class: "rc-input rc-input-inline",
            type: "text",
            inputmode: "numeric",
            autocomplete: "off",
            autocorrect: "off",
            spellcheck: "false",
            placeholder: RC.i18n.t("settings.callsign.passcode_hint")
          });
          passcodeInput.value = passcodeDraft;
          passcodeInput.addEventListener("input", function () {
            passcodeDraft = passcodeInput.value.replace(/[^0-9]/g, "").slice(0, 5);
            syncCallsignSave();
          });
          radioCard.appendChild(row(RC.i18n.t("settings.callsign.passcode"), "key", passcodeInput));

          var declare = U.el("label", { class: "aprs-declare" });
          declare.innerHTML = '<input type="checkbox" data-declare>' +
            '<span>' + U.esc(RC.i18n.t("settings.callsign.declare")) + "</span>";
          var declareBox = declare.querySelector("[data-declare]");
          declareBox.checked = licenseChecked || licenseDeclared();
          declareBox.addEventListener("change", function () {
            licenseChecked = declareBox.checked;
            syncCallsignSave();
          });
          radioCard.appendChild(declare);

          radioCard.appendChild(buildCallsignSaveRow());
        }
        radioCard.appendChild(row("SSID", "antenna",
          select(SSIDS.map(function (id) {
            var labelKey = SSID_NAMED[id] ? "ssid." + id : "ssid.other";
            return { value: id, label: id + " · " + RC.i18n.t(labelKey) };
          }), config.ssid, function (value) {
            save({ ssid: parseInt(value, 10) });
          })));
        radioCard.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("settings.callsign.footer")
        }));
        radioSection.appendChild(radioCard);

        var aprsSection = section(RC.i18n.t("settings.section.aprs"));
        var aprsCard = U.el("div", { class: "rc-card" });
        aprsCard.appendChild(buildSymbolRow());

        // 中继路径只提供标准三档；旧配置不在三档内时显示「自定义」且不改写
        var DIGI_PATHS = [
          { value: "", key: "settings.digi.path.none" },
          { value: "WIDE1-1", key: "settings.digi.path.w1" },
          { value: "WIDE1-1,WIDE2-1", key: "settings.digi.path.w1w2" }
        ];
        var digiPathValue = String(config.digiPath || "").toUpperCase();
        var digiOptions = DIGI_PATHS.map(function (item) {
          return { value: item.value, label: RC.i18n.t(item.key) };
        });
        var isPresetPath = DIGI_PATHS.some(function (item) {
          return item.value === digiPathValue;
        });
        if (!isPresetPath) {
          digiOptions.push({
            value: "__custom",
            label: RC.i18n.t("settings.digi.path.custom") + " · " + digiPathValue
          });
        }
        aprsCard.appendChild(row(RC.i18n.t("settings.digi.path"), "fork",
          select(digiOptions, isPresetPath ? digiPathValue : "__custom", function (value) {
            if (value === "__custom") return;
            save({ digiPath: value });
            render();
          })));

        var beaconPreset = config.beaconPreset || BEACON_DEFAULTS.beaconPreset;
        var beaconSummary = (config.beaconMode || BEACON_DEFAULTS.beaconMode) === "smart"
          ? RC.i18n.t("settings.beacon.preset." + beaconPreset)
          : RC.i18n.t("settings.beacon.mode." + (config.beaconMode || BEACON_DEFAULTS.beaconMode));
        aprsCard.appendChild(categoryRow(
          "timer",
          RC.i18n.t("settings.section.smart_beacon"),
          beaconSummary,
          function () { ctx.navigate("settings-beacon"); }
        ));
        aprsCard.appendChild(buildDeviceDbRow());
        aprsSection.appendChild(aprsCard);

        // ---------------------- 中继转发 ----------------------
        var digipeaterSection = section(RC.i18n.t("settings.section.digipeater"));
        var digipeaterCard = U.el("div", { class: "rc-card" });
        var digiEnabled = config.digipeaterEnabled === true;
        var legacyHops = parseInt(config.digipeaterMaxHops, 10);
        if (!(legacyHops >= 1 && legacyHops <= 2)) legacyHops = 2;
        // 老配置只有 maxHops：>=2 视为 W1+W2，缺失按默认只开 W1
        var digiWide1 = config.digipeaterWide1 !== false;
        var digiWide2 = config.digipeaterWide2 === true ||
          (config.digipeaterWide2 === undefined && legacyHops >= 2);
        if (!digiWide1 && !digiWide2) digiWide1 = true;
        var digiMaxPerMinute = parseInt(config.digipeaterMaxPerMinute, 10);
        if (!(digiMaxPerMinute >= 1 && digiMaxPerMinute <= 120)) digiMaxPerMinute = 30;
        var digiRegex = typeof config.digipeaterFilterRegex === "string"
          ? config.digipeaterFilterRegex : "";

        function saveDigiPaths(wide1, wide2) {
          if (!wide1 && !wide2) {
            ctx.toast(RC.i18n.t("settings.digipeater.path_required"));
            render();
            return;
          }
          save({
            digipeaterWide1: wide1,
            digipeaterWide2: wide2,
            digipeaterMaxHops: wide2 ? 2 : 1
          });
          render();
        }

        function saveDigiLimits(maxPerMinute, regex) {
          save({
            digipeaterMaxPerMinute: maxPerMinute,
            digipeaterFilterRegex: regex
          });
          render();
        }

        var digiSwitch = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": RC.i18n.t("settings.digipeater.enabled"),
          "aria-checked": String(digiEnabled)
        });
        digiSwitch.addEventListener("click", function () {
          var next = !digiEnabled;
          var callsign = normalizeCallsign(config.myCallsign);
          if (next && (!callsign || callsign === "N0CALL")) {
            ctx.toast(RC.i18n.t("settings.digipeater.callsign_required"));
            return;
          }
          if (next && !digiWide1 && !digiWide2) {
            ctx.toast(RC.i18n.t("settings.digipeater.path_required"));
            return;
          }
          digiEnabled = next;
          save({ digipeaterEnabled: next });
          render();
        });
        digipeaterCard.appendChild(row(
          RC.i18n.t("settings.digipeater.enabled"), "fork", digiSwitch));

        if (digiEnabled) {
          var pathSummary = [digiWide1 ? "W1" : "", digiWide2 ? "W2" : ""]
            .filter(Boolean).join(" + ");
          var pathsRow = U.el("button", { class: "rc-row", type: "button" });
          pathsRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("fork", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.digipeater.paths")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value">' + U.esc(pathSummary) + "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          pathsRow.addEventListener("click", function () {
            ctx.openSheet("digipeater-paths", {
              wide1: digiWide1,
              wide2: digiWide2,
              onSave: saveDigiPaths
            });
          });
          digipeaterCard.appendChild(pathsRow);

          var limitsSummary =
            RC.i18n.t("settings.digipeater.max_per_minute.value", { n: digiMaxPerMinute }) +
            " · " +
            (digiRegex || RC.i18n.t("settings.digipeater.filter_regex.unset"));
          var limitsRow = U.el("button", { class: "rc-row", type: "button" });
          limitsRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("timer", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.digipeater.limits.title")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value" style="max-width:55vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
            U.esc(limitsSummary) + "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          limitsRow.addEventListener("click", function () {
            ctx.openSheet("digipeater-limits", {
              maxPerMinute: digiMaxPerMinute,
              regex: digiRegex,
              onSave: saveDigiLimits
            });
          });
          digipeaterCard.appendChild(limitsRow);
        }
        if (digiEnabled) {
          digipeaterCard.appendChild(U.el("div", {
            class: "rc-section-footer",
            text: RC.i18n.t("settings.digipeater.footer")
          }));
        }
        digipeaterSection.appendChild(digipeaterCard);

        // ---------------------- APRS 网关-iGate ----------------------
        var onlineFooter = null;
        var onlineSection = U.el("section", { class: "rc-section" });
        var onlineHead = U.el("div", { class: "rc-section-title rc-section-title-row rc-section-title-brand" });
        onlineHead.innerHTML = "<span>" +
          U.esc(RC.i18n.t("settings.section.aprsIs")) + "</span>";
        onlineSection.appendChild(onlineHead);

        var onlineCard = U.el("div", { class: "rc-card" });
        var host = (aprs && aprs.host) || "china.aprs2.net";
        var port = (aprs && aprs.port) || 14580;
        var tls = !!(aprs && aprs.tls);
        var enabled = aprsEnabled();
        var receiveOnline = !aprs || aprs.receiveOnline !== false;
        var sendOnline = !aprs || aprs.sendPositionOnline !== false;
        var igateEnabled = !!(aprs && aprs.igateEnabled);
        var igateTwoWay = !!(aprs && aprs.igateTwoWay);
        var igateCounts = (aprs && aprs.igateCounts) || {};
        var igateMissing = (aprs && aprs.igateMissing) || [];
        var privateContact = config.privateMessageRecordsContact !== false;
        var canEnable = hasPasscode() && licenseDeclared();

        if (enabled) {
          var status = (aprs && aprs.status) || "disconnected";
          var statusValue = U.el("span", { class: "rc-section-status is-" + status });
          statusValue.innerHTML = '<span class="aprs-status-dot is-' + status + '"></span>' +
            U.esc(statusText(status));
          onlineHead.appendChild(statusValue);
        }

        // 总开关：凭据未齐备时置灰，避免先连再报错
        var enableRow = U.el("div", { class: "rc-row" });
        enableRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.aprsIs.enabled")) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        var enableSwitch = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": RC.i18n.t("settings.aprsIs.enabled"),
          "aria-checked": String(enabled)
        });
        enableSwitch.disabled = !canEnable && !enabled;
        enableSwitch.addEventListener("click", function () {
          if (!canEnable && !enabled) {
            ctx.toast(RC.i18n.t("settings.callsign.declare_required"));
            return;
          }
          var next = !enabled;
          saveAprs({ enabled: next });
          if (next) ctx.toast(RC.i18n.t("settings.aprsIs.upload"));
        });
        enableRow.appendChild(enableSwitch);
        onlineCard.appendChild(enableRow);

        if (enabled) {
          // 在线接收：独立闸门，关闭后地图不再展示在线台站
          var receiveRow = U.el("div", { class: "rc-row" });
          receiveRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("antenna", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.aprsIs.receive")) + "</span></div>" +
            '<div class="rc-row-sub">' +
            U.esc(RC.i18n.t("settings.aprsIs.receive.hint")) + "</div></div>";
          var receiveSwitch = U.el("button", {
            class: "rc-switch",
            type: "button",
            role: "switch",
            "aria-label": RC.i18n.t("settings.aprsIs.receive"),
            "aria-checked": String(receiveOnline)
          });
          receiveSwitch.addEventListener("click", function () {
            saveAprs({ receiveOnline: !receiveOnline });
          });
          receiveRow.appendChild(receiveSwitch);
          onlineCard.appendChild(receiveRow);

          // 双向网关：依赖在线接收，关闭在线接收后隐藏并回落关闭
          if (receiveOnline) {
            var twoWayMissing = igateTwoWay ? [] : igateMissing;
            // 「在线接收」未开启只禁用开关，不额外列出提示
            var twoWayMissingHints = twoWayMissing.filter(function (key) {
              return key !== "receiveOnline";
            });
            var twoWayRow = U.el("div", { class: "rc-row rc-row-forward" });
            var twoWaySub = '<div class="rc-row-sub">' +
              U.esc(RC.i18n.t("settings.aprsIs.igateTwoWay.hint")) + "</div>";
            twoWayMissingHints.forEach(function (key) {
              twoWaySub += '<div class="rc-row-sub is-warning">' +
                U.esc(RC.i18n.t("settings.aprsIs.igate.missing." + key)) + "</div>";
            });
            twoWayRow.innerHTML =
              '<div class="rc-row-grow"><div class="rc-row-label">' +
              '<span class="rc-row-icon-placeholder" aria-hidden="true"></span>' +
              "<span>" + U.esc(RC.i18n.t("settings.aprsIs.igateTwoWay")) + "</span></div>" +
              twoWaySub + "</div>";
            var twoWaySwitch = U.el("button", {
              class: "rc-switch",
              type: "button",
              role: "switch",
              "aria-label": RC.i18n.t("settings.aprsIs.igateTwoWay"),
              "aria-checked": String(igateTwoWay)
            });
            twoWaySwitch.disabled = twoWayMissing.length > 0;
            twoWaySwitch.addEventListener("click", function () {
              if (igateTwoWay) {
                saveAprs({ igateTwoWay: false });
                return;
              }
              ctx.confirm({
                title: RC.i18n.t("settings.aprsIs.igateTwoWay.confirm.title"),
                message: RC.i18n.t("settings.aprsIs.igateTwoWay.confirm.message"),
                confirmText: RC.i18n.t("settings.aprsIs.igateTwoWay.confirm.ok"),
                cancelText: RC.i18n.t("phrases.cancel")
              }).then(function (ok) {
                if (ok) saveAprs({ igateTwoWay: true });
              });
            });
            twoWayRow.appendChild(twoWaySwitch);
            onlineCard.appendChild(twoWayRow);
          }

          // 在线发送：网关模式下决定是否允许发送位置与消息（与智能信标页共用开关值）
          var sendRow = U.el("div", { class: "rc-row" });
          sendRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("paperplane", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.aprsIs.send")) + "</span></div>" +
            '<div class="rc-row-sub">' +
            U.esc(RC.i18n.t("settings.aprsIs.send.hint")) + "</div></div>";
          var sendSwitch = U.el("button", {
            class: "rc-switch",
            type: "button",
            role: "switch",
            "aria-label": RC.i18n.t("settings.aprsIs.send"),
            "aria-checked": String(sendOnline)
          });
          sendSwitch.addEventListener("click", function () {
            var nextSend = !sendOnline;
            ctx.bridge.call("aprs.settings.set", { sendPositionOnline: nextSend }).then(function (res) {
              aprs = res || Object.assign({}, aprs || {}, { sendPositionOnline: nextSend });
              render();
            }).catch(function (err) {
              ctx.toast(err.message || err.code);
            });
          });
          sendRow.appendChild(sendSwitch);
          onlineCard.appendChild(sendRow);

          // 射频 → 互联网：依赖在线发送，关闭在线发送后隐藏并回落关闭
          if (sendOnline) {
            var igateRow = U.el("div", { class: "rc-row rc-row-forward" });
            igateRow.innerHTML =
              '<div class="rc-row-grow"><div class="rc-row-label">' +
              '<span class="rc-row-icon-placeholder" aria-hidden="true"></span>' +
              "<span>" + U.esc(RC.i18n.t("settings.aprsIs.igate")) + "</span></div>" +
              '<div class="rc-row-sub">' +
              U.esc(RC.i18n.t("settings.aprsIs.igate.hint")) + "</div></div>";
            var igateSwitch = U.el("button", {
              class: "rc-switch",
              type: "button",
              role: "switch",
              "aria-label": RC.i18n.t("settings.aprsIs.igate"),
              "aria-checked": String(igateEnabled)
            });
            igateSwitch.addEventListener("click", function () {
              saveAprs({ igateEnabled: !igateEnabled });
            });
            igateRow.appendChild(igateSwitch);
            onlineCard.appendChild(igateRow);
          }

          // 有射频帧后展示五项计数
          var rfReceived = Number(igateCounts.rfReceived) || 0;
          if (rfReceived > 0) {
            var countLine = [
              ["rfReceived", "settings.aprsIs.igate.count.rfReceived"],
              ["injected", "settings.aprsIs.igate.count.injected"],
              ["loopDropped", "settings.aprsIs.igate.count.loopDropped"],
              ["dedupeDropped", "settings.aprsIs.igate.count.dedupeDropped"],
              ["injectFailed", "settings.aprsIs.igate.count.injectFailed"]
            ].map(function (item) {
              return RC.i18n.t(item[1]) + " " + (Number(igateCounts[item[0]]) || 0);
            }).join(" · ");
            var countRow = U.el("div", { class: "rc-row rc-row-stack" });
            countRow.innerHTML = '<div class="rc-row-sub">' + U.esc(countLine) + "</div>";
            onlineCard.appendChild(countRow);
          }

          // 联系人策略：只影响定向私聊，不影响位置台站
          var contactRow = U.el("div", { class: "rc-row" });
          contactRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("person", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.aprsIs.private_contact")) + "</span></div>" +
            '<div class="rc-row-sub">' +
            U.esc(RC.i18n.t("settings.aprsIs.private_contact.hint")) + "</div></div>";
          var contactSwitch = U.el("button", {
            class: "rc-switch",
            type: "button",
            role: "switch",
            "aria-label": RC.i18n.t("settings.aprsIs.private_contact"),
            "aria-checked": String(privateContact)
          });
          contactSwitch.addEventListener("click", function () {
            privateContact = !privateContact;
            contactSwitch.setAttribute("aria-checked", String(privateContact));
            save({ privateMessageRecordsContact: privateContact });
          });
          contactRow.appendChild(contactSwitch);
          onlineCard.appendChild(contactRow);

          var preset = serverPreset || (host === "china.aprs2.net" ? "china" : "custom");
          onlineCard.appendChild(row(RC.i18n.t("settings.aprsIs.server"), "map",
            select([
              { value: "china", label: "china.aprs2.net" },
              { value: "custom", label: RC.i18n.t("settings.aprsIs.custom") }
            ], preset, function (value) {
              serverPreset = value;
              if (value === "china") saveAprs({ host: "china.aprs2.net" });
              else render();
            })));

          if (preset === "custom") {
            onlineCard.appendChild(row(RC.i18n.t("settings.aprsIs.host"), "antenna",
              textInput(host, "", function (value) {
                var next = String(value || "").trim();
                if (!next || /\s/.test(next)) {
                  ctx.toast(RC.i18n.t("settings.aprsIs.host_invalid"));
                  render();
                  return;
                }
                saveAprs({ host: next });
              })));
            onlineCard.appendChild(row(RC.i18n.t("settings.aprsIs.port"), "antenna",
              textInput(String(port), "rc-input-inline", function (value) {
                var next = parseInt(value, 10);
                if (!isFinite(next) || next < 1 || next > 65535) {
                  ctx.toast(RC.i18n.t("settings.aprsIs.port_invalid"));
                  render();
                  return;
                }
                saveAprs({ port: next });
              })));
          }

          var tlsRow = U.el("div", { class: "rc-row" });
          tlsRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("shield", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.aprsIs.tls")) + "</span></div>" +
            '<div class="rc-row-sub">' +
            U.esc(RC.i18n.t("settings.aprsIs.tls.hint")) + "</div></div>";
          var tlsSwitch = U.el("button", {
            class: "rc-switch",
            type: "button",
            role: "switch",
            "aria-label": RC.i18n.t("settings.aprsIs.tls"),
            "aria-checked": String(tls)
          });
          tlsSwitch.addEventListener("click", function () {
            saveAprs({ tls: !tls });
          });
          tlsRow.appendChild(tlsSwitch);
          onlineCard.appendChild(tlsRow);

          onlineSection.appendChild(onlineCard);
          onlineFooter = U.el("div", {
            class: "rc-section-footer",
            text: RC.i18n.t("settings.aprsIs.footer")
          });
          onlineFooter.style.whiteSpace = "normal";
        } else {
          onlineSection.appendChild(onlineCard);
        }

        U.append(wrap, [radioSection, aprsSection, digipeaterSection, onlineSection]);
        if (onlineFooter) wrap.appendChild(onlineFooter);
        if (pendingDigiLimitsState) {
          var restoreLimits = pendingDigiLimitsState;
          pendingDigiLimitsState = null;
          ctx.openSheet("digipeater-limits", {
            maxPerMinute: restoreLimits.maxPerMinute,
            regex: restoreLimits.regex,
            onSave: saveDigiLimits
          });
        }
      }

      ctx.bridge.call("config.get").then(function (res) {
        config = res || {};
        if (callsignDraft == null) callsignDraft = config.myCallsign || "";
        render();
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
      });
      reloadAprs();
      if (RC.aprsDevices && !RC.aprsDevices.isLoaded()) {
        RC.aprsDevices.loadOnce(ctx.bridge).then(function () {
          if (wrap.isConnected) render();
        });
      }
      var offAprsStatus = ctx.bridge.on("aprs.status", function (payload) {
        if (!payload || payload.igateCounts === undefined) return;
        aprs = Object.assign({}, aprs || {}, payload);
        render();
      });
      // 射频链路状态变化会影响双向开关门禁，重新读取网关快照
      var aprsReloadTimer = null;
      function reloadAprsSoon() {
        if (aprsReloadTimer) clearTimeout(aprsReloadTimer);
        aprsReloadTimer = setTimeout(function () {
          aprsReloadTimer = null;
          reloadAprs();
        }, 300);
      }
      var offKissStatus = ctx.bridge.on("kiss.onStatus", reloadAprsSoon);
      var offQuanshengStatus = ctx.bridge.on("quansheng.onStatus", reloadAprsSoon);
      if (RC.aprsSymbols && RC.aprsSymbols.onReady) {
        RC.aprsSymbols.onReady(paintSymbolPreview);
      }
      wrap.addEventListener("focusout", function () {
        if (!pendingRender) return;
        setTimeout(function () {
          if (pendingRender && wrap.isConnected && !focusedInputInside()) render({ force: true });
        }, 0);
      });

      return {
        el: wrap,
        onResume: function () { reloadAprs(); },
        onLeave: function () {
          if (offAprsStatus) offAprsStatus();
          if (offKissStatus) offKissStatus();
          if (offQuanshengStatus) offQuanshengStatus();
          if (aprsReloadTimer) clearTimeout(aprsReloadTimer);
        }
      };
    }
  });

  // ============================================================
  // 地图底图设置：天地图单独成组，开关展开 Key/审图号
  // ============================================================

  var TIANDITU_CONSOLE_URL = "https://cloudcenter.tianditu.gov.cn/center/development/myApp";

  RC.shell.register({
    id: "settings-map",
    icon: "map",
    title: "settings.map.title",

    mount: function (ctx) {
      var settings = null;
      var expandedLocal = false;
      var expandedCustom = {};

      var wrap = U.el("div", { class: "rc-scrollpad" });
      var body = U.el("div");
      U.append(wrap, [body]);

      function tianditu() {
        return (settings && settings.providers && settings.providers.tianditu) || {};
      }

      function customSources() {
        return (settings && settings.customSources) || [];
      }

      function customSourceHost(urlTemplate) {
        try {
          return new URL(String(urlTemplate || "")).host || "—";
        } catch (e) {
          var match = /^[a-z]+:\/\/([^\/?#]+)/i.exec(String(urlTemplate || ""));
          return match ? match[1] : "—";
        }
      }

      function openCustomSheet(source) {
        ctx.openSheet("map-custom-source", { source: source || null });
      }

      function approval() {
        return (settings && settings.approval) || {};
      }

      function expanded() {
        return !!tianditu().enabled || expandedLocal;
      }

      function loadSettings() {
        return ctx.bridge.call("map.settings.get").then(function (res) {
          settings = res;
        }).catch(function () {});
      }

      function openKeySheet() {
        ctx.openSheet("map-key-update", { hasKey: !!tianditu().hasKey });
      }

      function render() {
        body.innerHTML = "";

        // 离线底图
        var baseCard = U.el("div", { class: "rc-card" });
        var baseRow = U.el("div", { class: "rc-row" });
        baseRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("layers", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.map.provider.grid")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value">' + U.esc(RC.i18n.t("settings.map.always_available")) + "</div>";
        baseCard.appendChild(baseRow);
        body.appendChild(baseCard);

        // 天地图
        var groupCard = U.el("div", { class: "rc-card" });
        groupCard.style.marginTop = "12px";
        var titleRow = U.el("div", { class: "rc-row" });
        titleRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("map", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.map.group.tianditu")) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        var enableSwitch = U.el("button", {
          class: "rc-switch",
          "aria-label": RC.i18n.t("settings.map.group.tianditu"),
          "aria-checked": String(!!tianditu().enabled)
        });
        enableSwitch.addEventListener("click", function () {
          var turningOn = !tianditu().enabled;
          if (turningOn && !tianditu().hasKey) {
            expandedLocal = true;
            render();
            ctx.toast(RC.i18n.t("settings.map.key.required"));
            openKeySheet();
            return;
          }
          if (!turningOn) expandedLocal = false;
          ctx.bridge.call("map.settings.set", {
            provider: "tianditu",
            enabled: turningOn
          }).then(function (res) {
            settings = res;
            render();
          }).catch(function (err) { ctx.toast(err.message || err.code); });
        });
        titleRow.appendChild(enableSwitch);
        groupCard.appendChild(titleRow);

        if (expanded()) {
          // Key：整行可点击进入更新弹层，行尾使用统一箭头
          var keyRow = U.el("div", { class: "rc-row", role: "button", tabindex: "0", "data-key-update": "1" });
          keyRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("key", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.map.key")) + "</span>" +
            '<button class="map-help-link" data-help>' +
            U.esc(RC.i18n.t("settings.map.help.link")) + "</button></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value">' +
            U.esc(tianditu().hasKey ? RC.i18n.t("settings.map.key.saved") : "--") + "</div>" +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
          keyRow.addEventListener("click", openKeySheet);
          keyRow.addEventListener("keydown", function (event) {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openKeySheet();
            }
          });
          keyRow.querySelector("[data-help]").addEventListener("click", function (e) {
            e.stopPropagation();
            ctx.navigate("map-key-help");
          });
          groupCard.appendChild(keyRow);

          // 离线地图：开关本身即「已获得离线使用授权」的声明
          var offlineRow = U.el("div", { class: "rc-row" });
          var offlineOn = !!tianditu().offlineEnabled;
          var offlineUsable = !!tianditu().enabled && !!tianditu().hasKey;
          offlineRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("layers", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.map.offline.enable")) + "</span></div>" +
            '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.map.offline.enable.hint")) + "</div></div>";
          var offlineSwitch = U.el("button", {
            class: "rc-switch",
            "aria-label": RC.i18n.t("settings.map.offline.enable"),
            "aria-checked": String(offlineOn),
            "aria-disabled": String(!offlineUsable)
          });
          if (!offlineUsable) offlineSwitch.style.opacity = "0.45";
          offlineSwitch.addEventListener("click", function () {
            if (!offlineUsable) {
              ctx.toast(RC.i18n.t("settings.map.offline.enable.need_tianditu"));
              return;
            }
            ctx.bridge.call("map.settings.set", {
              provider: "tianditu",
              offlineEnabled: !tianditu().offlineEnabled
            }).then(function (res) {
              settings = res;
              render();
            }).catch(function (err) { ctx.toast(err.message || err.code); });
          });
          offlineRow.appendChild(offlineSwitch);
          groupCard.appendChild(offlineRow);

          // 开启后才出现管理入口：各 provider 各自管理自己的离线能力
          if (offlineOn) {
            var manageRow = U.el("div", { class: "rc-row", role: "button", tabindex: "0" });
            manageRow.innerHTML =
              '<div class="rc-row-label">' + U.icon("layers", 18) + "<span>" +
              U.esc(RC.i18n.t("settings.map.offline.manage")) + "</span></div>" +
              '<div class="rc-row-grow"></div>' +
              '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
            manageRow.addEventListener("click", function () {
              ctx.navigate("map-offline-regions", { provider: "tianditu" });
            });
            groupCard.appendChild(manageRow);
          }

          // 审图号：末尾小刷新图标
          var approvalRow = U.el("div", { class: "rc-row" });
          var current = approval();
          var approvalText = current.approvalNumber
            ? current.approvalNumber + (current.approvalDescription ? " - " + current.approvalDescription : "")
            : RC.i18n.t("settings.map.approval.unavailable");
          approvalRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("info", 18) + "<span>" +
            U.esc(RC.i18n.t("settings.map.approval")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value map-approval-value">' + U.esc(approvalText) + "</div>";
          var refreshBtn = U.el("button", { class: "map-refresh-icon", "aria-label": RC.i18n.t("settings.map.approval.refresh") });
          refreshBtn.innerHTML = U.icon("refresh", 15);
          refreshBtn.addEventListener("click", function () {
            refreshBtn.classList.add("is-spinning");
            ctx.bridge.call("map.approval.get", { refresh: true }).then(function (res) {
              if (settings) settings.approval = res;
              if (res && res.approvalNumber) {
                ctx.toast(RC.i18n.t("settings.map.approval.updated", { code: res.approvalNumber }));
              } else {
                ctx.toast(RC.i18n.t("settings.map.approval.unavailable"));
              }
              render();
            }).catch(function (err) {
              refreshBtn.classList.remove("is-spinning");
              ctx.toast(err.message || err.code);
            });
          });
          approvalRow.appendChild(refreshBtn);
          groupCard.appendChild(approvalRow);

        }

        // 分组说明：位于分组卡片下方、页面背景上，随展开/收起显隐（对齐系统设置）
        var groupBlock = U.el("div");
        groupBlock.appendChild(groupCard);
        if (expanded()) {
          var note = U.el("div", { class: "rc-section-footer" });
          note.textContent = RC.i18n.t("settings.map.note");
          note.style.whiteSpace = "normal";
          groupBlock.appendChild(note);
        }
        body.appendChild(groupBlock);

        // 自定义图源：每个图源沿用与天地图相同的分组卡片/开关/展开行/说明格式
        customSources().forEach(function (source) {
          var customBlock = U.el("div");
          customBlock.appendChild(renderCustomGroup(source));
          body.appendChild(customBlock);
        });

        // 新增自定义图源入口
        var addCard = U.el("div", { class: "rc-card" });
        addCard.style.marginTop = "12px";
        var addRow = U.el("div", { class: "rc-row", role: "button", tabindex: "0" });
        addRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("plus", 18, "add") + "<span>" +
          U.esc(RC.i18n.t("settings.map.custom.add")) + "</span></div>" +
          '<div class="rc-row-grow"></div><span class="rc-chevron">' +
          U.icon("chevron", 16) + "</span>";
        addRow.addEventListener("click", function () { openCustomSheet(null); });
        addRow.addEventListener("keydown", function (event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openCustomSheet(null);
          }
        });
        addCard.appendChild(addRow);
        body.appendChild(addCard);
      }

      function renderCustomGroup(source) {
        var group = U.el("div");
        var groupCard = U.el("div", { class: "rc-card" });
        groupCard.style.marginTop = "12px";

        var isExpanded = !!source.enabled || !!expandedCustom[source.id];
        // 分组首行整体可点击：名称 /「自定义地图」标识 / 右侧箭头均打开编辑弹层
        var titleRow = U.el("div", {
          class: "rc-row",
          role: "button",
          tabindex: "0",
          "aria-label": RC.i18n.t("settings.map.custom.edit") + " " + source.name
        });
        titleRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("map", 18) + "<span>" +
          U.esc(source.name) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<div class="rc-row-value map-custom-badge">' +
          U.esc(RC.i18n.t("settings.map.custom.badge")) + "</div>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        titleRow.addEventListener("click", function () { openCustomSheet(source); });
        titleRow.addEventListener("keydown", function (event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openCustomSheet(source);
          }
        });
        groupCard.appendChild(titleRow);

        // 启用开关单独成行，与其它带开关的设置分组一致
        var enableRow = U.el("div", { class: "rc-row" });
        enableRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("map", 18) + "<span>" +
          U.esc(RC.i18n.t("settings.map.custom.enable")) + "</span></div>" +
          '<div class="rc-row-grow"></div>';
        var enableSwitch = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": source.name,
          "aria-checked": String(!!source.enabled)
        });
        enableSwitch.addEventListener("click", function () {
          var turningOn = !source.enabled;
          if (turningOn && !source.validatedAt) {
            expandedCustom[source.id] = true;
            ctx.toast(RC.i18n.t("settings.map.custom.need_test"));
            openCustomSheet(source);
            return;
          }
          if (!turningOn) expandedCustom[source.id] = false;
          ctx.bridge.call("map.settings.set", {
            customAction: "setEnabled",
            providerId: source.id,
            enabled: turningOn
          }).then(function (res) {
            settings = res;
            render();
          }).catch(function (err) { ctx.toast(err.message || err.code); });
        });
        enableRow.appendChild(enableSwitch);
        groupCard.appendChild(enableRow);

        if (isExpanded) {
          // 离线地图：开关与说明文案和天地图完全一致
          var offlineRow = U.el("div", { class: "rc-row" });
          var offlineOn = !!source.offlineEnabled;
          var offlineUsable = !!source.enabled;
          offlineRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("layers", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.map.offline.enable")) + "</span></div>" +
            '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.map.offline.enable.hint")) + "</div></div>";
          var offlineSwitch = U.el("button", {
            class: "rc-switch",
            "aria-label": RC.i18n.t("settings.map.offline.enable"),
            "aria-checked": String(offlineOn),
            "aria-disabled": String(!offlineUsable)
          });
          if (!offlineUsable) offlineSwitch.style.opacity = "0.45";
          offlineSwitch.addEventListener("click", function () {
            if (!offlineUsable) {
              ctx.toast(RC.i18n.t("settings.map.custom.offline.need_enabled"));
              return;
            }
            ctx.bridge.call("map.settings.set", {
              customAction: "setOfflineEnabled",
              providerId: source.id,
              offlineEnabled: !source.offlineEnabled
            }).then(function (res) {
              settings = res;
              render();
            }).catch(function (err) { ctx.toast(err.message || err.code); });
          });
          offlineRow.appendChild(offlineSwitch);
          groupCard.appendChild(offlineRow);

          if (offlineOn) {
            var manageRow = U.el("div", { class: "rc-row", role: "button", tabindex: "0" });
            manageRow.innerHTML =
              '<div class="rc-row-label">' + U.icon("layers", 18) + "<span>" +
              U.esc(RC.i18n.t("settings.map.offline.manage_named", { name: source.name })) + "</span></div>" +
              '<div class="rc-row-grow"></div>' +
              '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
            manageRow.addEventListener("click", function () {
              ctx.navigate("map-offline-regions", { provider: source.id, providerName: source.name });
            });
            groupCard.appendChild(manageRow);
          }
        }

        group.appendChild(groupCard);
        if (isExpanded) {
          var datumValue = source.datum === "gcj02" || source.datum === "bd09" ? source.datum : "wgs84";
          var note = U.el("div", { class: "rc-section-footer" });
          note.style.whiteSpace = "normal";
          var metaKey = source.labelUrlTemplate
            ? "settings.map.custom.source_meta_label"
            : "settings.map.custom.source_meta";
          var metaArgs = {
            host: customSourceHost(source.urlTemplate),
            datum: RC.i18n.t("settings.map.custom.datum." + datumValue)
          };
          if (source.labelUrlTemplate) {
            metaArgs.labelHost = customSourceHost(source.labelUrlTemplate);
          }
          var meta = U.el("div", { text: RC.i18n.t(metaKey, metaArgs) });
          var desc = U.el("div", { text: RC.i18n.t("settings.map.custom.note") });
          desc.style.marginTop = "4px";
          note.appendChild(meta);
          note.appendChild(desc);
          group.appendChild(note);
        }
        return group;
      }

      function reload() {
        loadSettings().then(render);
      }

      // Key 更新弹层保存后，原生会发 map.onSettingsChanged
      var off = ctx.bridge.on("map.onSettingsChanged", function () { reload(); });

      loadSettings().then(function () {
        return ctx.bridge.call("map.approval.get", {}).then(function (res) {
          if (settings) settings.approval = res;
        }).catch(function () {});
      }).then(render);

      return {
        el: wrap,
        onResume: function () { reload(); },
        onLeave: function () { if (off) off(); }
      };
    }
  });

  // ============================================================
  // 更新天地图 Key（弹层）
  // ============================================================

  RC.shell.register({
    id: "map-key-update",
    kind: "sheet",
    mount: function (ctx) {
      var hasStored = !!(ctx.params && ctx.params.hasKey);
      // 未修改时不把掩码当成新 Key 提交
      var keyDirty = false;
      var key = "";
      var testing = false;
      var state = null; // {ok,ms} | {ok:false,reason}
      var MASK = "••••••••••••";

      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [ctx.sheetHead(ctx.t("settings.map.key.update_title"), function () {
        ctx.closeOverlay();
      })]);

      // 统一风格：卡片承载输入与测试结果，底部按钮行
      var card = U.el("div", { class: "rc-card" });
      card.style.marginTop = "4px";

      var keyRow = U.el("div", { class: "rc-row" });
      keyRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("key", 18) + "<span>" +
        U.esc(ctx.t("settings.map.key")) + "</span></div>" +
        '<div class="rc-row-grow"></div>' +
        '<div class="rc-row-value">' +
        U.esc((ctx.params && ctx.params.hasKey) ? RC.i18n.t("settings.map.key.saved") : "--") + "</div>";
      card.appendChild(keyRow);

      var inputWrap = U.el("div");
      inputWrap.style.padding = "4px 14px 12px";
      var input = U.el("input", {
        class: "rc-input",
        type: "password",
        autocomplete: "off",
        placeholder: ctx.t("settings.map.key.placeholder")
      });
      input.style.width = "100%";
      input.value = hasStored ? MASK : "";
      // 掩码只作展示：聚焦/点击即清空，真正输入后才视为修改
      function clearMask() {
        if (hasStored && !keyDirty) input.value = "";
      }
      input.addEventListener("focus", clearMask);
      input.addEventListener("pointerdown", clearMask);
      input.addEventListener("input", function () {
        key = input.value;
        keyDirty = input.value.length > 0;
      });
      inputWrap.appendChild(input);
      card.appendChild(inputWrap);

      var testRow = U.el("button", { class: "rc-row" });
      testRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("refresh", 18) + "<span>" +
        U.esc(ctx.t("settings.map.test")) + "</span></div>" +
        '<div class="rc-row-grow"></div><span class="rc-chevron">' +
        U.icon("chevron", 16) + "</span>";
      card.appendChild(testRow);

      var status = U.el("div", { class: "rc-row-sub" });
      status.style.cssText = "padding: 0 14px 14px; line-height: 1.4";
      card.appendChild(status);

      var footer = U.el("div", { class: "rc-btnrow" });
      footer.style.cssText = "display:flex;gap:10px;margin-top:18px";
      var cancel = U.el("button", { class: "rc-btn rc-btn-block", text: ctx.t("input.cancel") });
      var save = U.el("button", { class: "rc-btn rc-btn-primary rc-btn-block", text: ctx.t("settings.map.save") });
      U.append(footer, [cancel, save]);

      U.append(wrap, [card, footer]);

      function reasonText(reason) {
        var text = String(reason || "");
        if (text === "network") return RC.i18n.t("settings.map.error.network");
        if (text === "http_418" || text === "http_403") return RC.i18n.t("settings.map.error.blocked");
        if (text === "http_401") return RC.i18n.t("settings.map.error.forbidden");
        if (text === "not_image" || text === "empty") return RC.i18n.t("settings.map.error.not_image");
        return text || RC.i18n.t("settings.map.error.unknown");
      }

      function renderStatus() {
        var text = testing
          ? ctx.t("settings.map.testing")
          : state
            ? (state.ok
              ? ctx.t("settings.map.test.ok", { ms: state.ms })
              : ctx.t("settings.map.test.failed", { reason: reasonText(state.reason) }))
            : "";
        status.textContent = text;
        // 无内容时不占位，保持表单紧凑
        status.style.display = text ? "" : "none";
      }
      renderStatus();

      testRow.addEventListener("click", function () {
        if (keyDirty && !key.trim()) {
          ctx.toast(ctx.t("settings.map.key.required"));
          return;
        }
        if (!keyDirty && !hasStored) {
          ctx.toast(ctx.t("settings.map.key.required"));
          return;
        }
        testing = true;
        state = null;
        renderStatus();
        var payload = { provider: "tianditu" };
        if (keyDirty) payload.key = key.trim();
        ctx.bridge.call("map.provider.test", payload)
          .then(function (res) {
            var patch = { provider: "tianditu", validated: !!res.ok };
            if (keyDirty) patch.key = key.trim();
            return ctx.bridge.call("map.settings.set", patch).then(function () {
              testing = false;
              state = res.ok ? { ok: true, ms: res.latencyMs } : { ok: false, reason: res.error || "unknown" };
              renderStatus();
              if (res.ok) {
                ctx.toast(ctx.t("settings.map.key.updated"));
                setTimeout(function () { ctx.closeOverlay(); }, 600);
              }
            });
          })
          .catch(function (err) {
            testing = false;
            state = { ok: false, reason: err.message || err.code };
            renderStatus();
          });
      });

      cancel.addEventListener("click", function () { ctx.closeOverlay(); });

      save.addEventListener("click", function () {
        if (!keyDirty) {
          // 未修改：沿用已保存 Key，直接关闭
          ctx.closeOverlay();
          return;
        }
        if (!key.trim()) {
          ctx.toast(ctx.t("settings.map.key.required"));
          return;
        }
        save.setAttribute("disabled", "disabled");
        ctx.bridge.call("map.settings.set", { provider: "tianditu", key: key.trim() })
          .then(function () {
            ctx.toast(ctx.t("settings.map.key.updated"));
            ctx.closeOverlay();
          })
          .catch(function (err) {
            save.removeAttribute("disabled");
            ctx.toast(err.message || err.code);
          });
      });

      return { el: wrap };
    }
  });

  // ============================================================
  // 新增/编辑自定义图源（弹层）
  // ============================================================

  RC.shell.register({
    id: "map-custom-source",
    kind: "sheet",
    mount: function (ctx) {
      var source = ctx.params && ctx.params.source ? ctx.params.source : null;
      var editing = !!source;
      var testing = false;
      var testedUrl = "";
      var testedLabelUrl = "";
      var state = null;

      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [ctx.sheetHead(
        ctx.t(editing ? "settings.map.custom.title_edit" : "settings.map.custom.title_add"),
        function () { ctx.closeOverlay(); }
      )]);

      var card = U.el("div", { class: "rc-card" });
      card.style.marginTop = "4px";

      function fieldRow(iconName, labelKey, inputType, placeholderKey) {
        var row = U.el("div", { class: "rc-row" });
        row.innerHTML =
          '<div class="rc-row-label">' + U.icon(iconName, 18) + "<span>" +
          U.esc(ctx.t(labelKey)) + "</span></div>";
        card.appendChild(row);
        var inputWrap = U.el("div");
        inputWrap.style.padding = "4px 14px 12px";
        var input = U.el("input", {
          class: "rc-input",
          type: inputType,
          autocomplete: "off",
          placeholder: ctx.t(placeholderKey)
        });
        input.style.width = "100%";
        inputWrap.appendChild(input);
        card.appendChild(inputWrap);
        return input;
      }

      var nameInput = fieldRow("map", "settings.map.custom.name", "text", "settings.map.custom.name.placeholder");
      nameInput.value = editing ? source.name : "";
      if (nameInput.setAttribute) nameInput.setAttribute("maxlength", "10");
      var urlInput = fieldRow("doc", "settings.map.custom.url", "url", "settings.map.custom.url.placeholder");
      urlInput.value = editing ? source.urlTemplate : "";
      var labelUrlInput = fieldRow("layers", "settings.map.custom.label_url", "url",
        "settings.map.custom.label_url.placeholder");
      labelUrlInput.value = editing ? (source.labelUrlTemplate || "") : "";

      var datumCardRow = U.el("div", { class: "rc-row" });
      datumCardRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("map", 18) + "<span>" +
        U.esc(ctx.t("settings.map.custom.datum")) + "</span></div>";
      card.appendChild(datumCardRow);
      var datumWrap = U.el("div");
      datumWrap.style.padding = "4px 14px 12px";
      var datumSelect = U.el("select", { class: "rc-input" });
      datumSelect.style.width = "100%";
      ["wgs84", "gcj02", "bd09"].forEach(function (value) {
        var option = U.el("option", { value: value, text: ctx.t("settings.map.custom.datum." + value) });
        datumSelect.appendChild(option);
      });
      datumSelect.value = editing &&
        (source.datum === "gcj02" || source.datum === "bd09") ? source.datum : "wgs84";
      datumWrap.appendChild(datumSelect);
      var datumHint = U.el("div", {
        class: "rc-row-sub",
        text: ctx.t("settings.map.custom.datum.hint")
      });
      datumHint.style.cssText = "margin-top:6px;line-height:1.4";
      datumWrap.appendChild(datumHint);
      card.appendChild(datumWrap);

      var testRow = U.el("button", { class: "rc-row" });
      testRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("refresh", 18) + "<span>" +
        U.esc(ctx.t("settings.map.test")) + "</span></div>" +
        '<div class="rc-row-grow"></div><span class="rc-chevron">' +
        U.icon("chevron", 16) + "</span>";
      card.appendChild(testRow);

      var status = U.el("div", { class: "rc-row-sub" });
      status.style.cssText = "padding: 0 14px 14px; line-height: 1.4";
      card.appendChild(status);

      var footer = U.el("div", { class: "rc-btnrow" });
      footer.style.cssText = "display:flex;gap:10px;margin-top:18px";
      var cancel = U.el("button", { class: "rc-btn rc-btn-block", text: ctx.t("input.cancel") });
      var save = U.el("button", { class: "rc-btn rc-btn-primary rc-btn-block", text: ctx.t("settings.map.save") });
      U.append(footer, [cancel, save]);

      var deleteBtn = null;
      if (editing) {
        deleteBtn = U.el("button", {
          class: "rc-btn rc-btn-block",
          text: ctx.t("settings.map.custom.delete")
        });
        deleteBtn.style.cssText = "margin-top:12px;color:#d93025";
        wrap.appendChild(card);
        wrap.appendChild(deleteBtn);
        wrap.appendChild(footer);
      } else {
        U.append(wrap, [card, footer]);
      }

      /** 名称权重：非 ASCII 字符算 1 个汉字，ASCII 半角字符算半个汉字，上限 5 个汉字 */
      function nameWeight(name) {
        var chars = Array.from ? Array.from(name) : name.split("");
        var weight = 0;
        chars.forEach(function (ch) {
          weight += (ch.codePointAt(0) < 128) ? 1 : 2;
        });
        return weight;
      }

      function validateName() {
        var value = String(nameInput.value || "").trim();
        if (!value || nameWeight(value) > 10) {
          ctx.toast(ctx.t("settings.map.custom.name.invalid"));
          return null;
        }
        if (value === "网格" || value === "天地图") {
          ctx.toast(ctx.t("settings.map.custom.name.duplicate"));
          return null;
        }
        return value;
      }

      function validateUrl() {
        var value = String(urlInput.value || "").trim();
        if (!/^https:\/\//i.test(value) ||
            value.indexOf("{z}") < 0 || value.indexOf("{x}") < 0 || value.indexOf("{y}") < 0) {
          ctx.toast(ctx.t("settings.map.custom.url.invalid"));
          return null;
        }
        return value;
      }

      function validateLabelUrl() {
        var value = String(labelUrlInput.value || "").trim();
        if (!value) return "";
        if (!/^https:\/\//i.test(value) ||
            value.indexOf("{z}") < 0 || value.indexOf("{x}") < 0 || value.indexOf("{y}") < 0) {
          ctx.toast(ctx.t("settings.map.custom.label_url.invalid"));
          return null;
        }
        return value;
      }

      function renderStatus() {
        var text = testing
          ? ctx.t("settings.map.testing")
          : state
            ? (state.ok
              ? ctx.t("settings.map.test.ok", { ms: state.ms })
              : ctx.t("settings.map.test.failed", { reason: state.reason || "unknown" }))
            : "";
        status.textContent = text;
        status.style.display = text ? "" : "none";
      }
      renderStatus();

      [nameInput, urlInput, labelUrlInput].forEach(function (input) {
        input.addEventListener("input", function () {
          if (testing) return;
          if (state) {
            state = null;
            renderStatus();
          }
        });
      });

      testRow.addEventListener("click", function () {
        var url = validateUrl();
        if (!url) return;
        var labelUrl = validateLabelUrl();
        if (labelUrl === null) return;
        if (!validateName()) return;
        testing = true;
        state = null;
        renderStatus();
        var payload = { provider: "custom", urlTemplate: url, labelUrlTemplate: labelUrl };
        if (editing && source.id) payload.customId = source.id;
        ctx.bridge.call("map.provider.test", payload)
          .then(function (res) {
            testing = false;
            if (res && res.ok) {
              testedUrl = url;
              testedLabelUrl = labelUrl;
              state = { ok: true, ms: res.latencyMs };
            } else {
              state = { ok: false, reason: (res && res.error) || "unknown" };
            }
            renderStatus();
          })
          .catch(function (err) {
            testing = false;
            state = { ok: false, reason: (err && (err.message || err.code)) || "unknown" };
            renderStatus();
          });
      });

      cancel.addEventListener("click", function () { ctx.closeOverlay(); });

      save.addEventListener("click", function () {
        var name = validateName();
        if (!name) return;
        var url = validateUrl();
        if (!url) return;
        var labelUrl = validateLabelUrl();
        if (labelUrl === null) return;
        save.setAttribute("disabled", "disabled");
        var payload = {
          customAction: "save",
          source: {
            id: editing ? source.id : null,
            name: name,
            urlTemplate: url,
            labelUrlTemplate: labelUrl,
            datum: datumSelect.value
          }
        };
        if (testedUrl && testedUrl === url && testedLabelUrl === labelUrl) {
          payload.validatedUrl = testedUrl;
          payload.validatedLabelUrl = testedLabelUrl;
        }
        ctx.bridge.call("map.settings.set", payload)
          .then(function () {
            ctx.toast(ctx.t("settings.map.custom.saved"));
            ctx.closeOverlay();
          })
          .catch(function (err) {
            save.removeAttribute("disabled");
            ctx.toast(err.message || err.code);
          });
      });

      if (deleteBtn) {
        deleteBtn.addEventListener("click", function () {
          ctx.confirm({
            title: ctx.t("settings.map.custom.delete_title"),
            message: ctx.t("settings.map.custom.delete_message"),
            confirmText: ctx.t("settings.map.custom.delete")
          }).then(function (ok) {
            if (!ok) return;
            return ctx.bridge.call("map.settings.set", {
              customAction: "delete",
              providerId: source.id
            }).then(function () {
              ctx.toast(ctx.t("settings.map.custom.deleted"));
              ctx.closeOverlay();
            }).catch(function (err) {
              ctx.toast(err.message || err.code);
            });
          });
        });
      }

      return { el: wrap };
    }
  });

  // ============================================================
  // 桌面界面（局域网远程访问）
  // ============================================================

  RC.shell.register({
    id: "settings-desktop",
    icon: "code",
    title: "settings.desktop.title",

    mount: function (ctx) {
      var status = null;
      var devices = [];
      var devicesLoaded = false;
      var portDraft = "";
      var loaded = false;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var body = U.el("div", { class: "desktop-settings-page" });
      U.append(wrap, [body]);

      function errText(err) {
        return (err && (err.message || err.code)) || RC.i18n.t("settings.desktop.enable.failed", { reason: "—" });
      }

      function formatDeviceTime(ms) {
        if (!ms) return "—";
        var d = new Date(ms);
        function p(v) { return String(v).padStart(2, "0"); }
        return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
          " " + p(d.getHours()) + ":" + p(d.getMinutes());
      }

      function loadDevices() {
        if (!ctx.bridge.supports || !ctx.bridge.supports("desktop.devices.list")) {
          devicesLoaded = true;
          render();
          return Promise.resolve();
        }
        return ctx.bridge.call("desktop.devices.list").then(function (res) {
          devices = (res && res.devices) || [];
          devicesLoaded = true;
          render();
        }).catch(function () {
          devicesLoaded = true;
          render();
        });
      }

      function revokeDevice(device) {
        ctx.confirm({
          title: RC.i18n.t("settings.desktop.devices.revoke"),
          message: RC.i18n.t("settings.desktop.devices.revokeConfirm", { name: device.name }),
          confirmText: RC.i18n.t("settings.desktop.devices.revoke"),
          cancelText: RC.i18n.t("phrases.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          ctx.bridge.call("desktop.devices.revoke", { id: device.id }).then(function (res) {
            devices = (res && res.devices) || devices.filter(function (item) { return item.id !== device.id; });
            ctx.toast(RC.i18n.t("settings.desktop.devices.revoked", { name: device.name }));
            render();
          }).catch(function (err) {
            ctx.toast(RC.i18n.t("settings.desktop.devices.revokeFailed", { reason: errText(err) }));
            render();
          });
        });
      }

      var statusSeq = 0;
      var portDirty = false;
      var portEditing = false;

      function applyStatus(next, resetDraft) {
        status = next || null;
        if (status && (resetDraft || !portDirty)) {
          portDraft = String(status.configuredPort || status.port || "");
          portDirty = false;
        }
        render();
      }

      function setStatus(next) {
        // 主动动作（保存端口/开关/断开）的结果优先于在途的 status.get 回调
        statusSeq += 1;
        applyStatus(next, true);
      }

      function load() {
        var seq = ++statusSeq;
        return ctx.bridge.call("desktop.status.get").then(function (res) {
          if (seq !== statusSeq) return;
          loaded = true;
          applyStatus(res);
        }).catch(function (err) {
          if (seq !== statusSeq) return;
          loaded = true;
          ctx.toast(errText(err));
          render();
        });
      }

      function applyEnabled(next) {
        ctx.bridge.call("desktop.access.set", { enabled: next }).then(function (res) {
          setStatus(res);
        }).catch(function (err) {
          ctx.toast(RC.i18n.t("settings.desktop.enable.failed", { reason: errText(err) }));
          render();
        });
      }

      function savePort() {
        var raw = String(portDraft || "").trim();
        if (!/^\d+$/.test(raw)) {
          ctx.toast(RC.i18n.t("settings.desktop.port.invalid"));
          return;
        }
        var port = parseInt(raw, 10);
        if (!(port >= 1024 && port <= 65535)) {
          ctx.toast(RC.i18n.t("settings.desktop.port.invalid"));
          return;
        }
        ctx.bridge.call("desktop.port.set", { port: port }).then(function (res) {
          setStatus(res);
          ctx.toast(RC.i18n.t("settings.desktop.port.changed"));
        }).catch(function (err) {
          ctx.toast(err && err.code === "NATIVE_ERROR"
            ? RC.i18n.t("settings.desktop.port.inUse")
            : errText(err));
          render();
        });
      }

      function regenerate() {
        ctx.bridge.call("desktop.pairing.regenerate").then(function (res) {
          setStatus(res);
        }).catch(function (err) { ctx.toast(errText(err)); });
      }

      function resetLockout() {
        ctx.confirm({
          title: RC.i18n.t("settings.desktop.password.reset"),
          message: RC.i18n.t("settings.desktop.password.resetConfirm"),
          confirmText: RC.i18n.t("settings.desktop.password.reset"),
          cancelText: RC.i18n.t("phrases.cancel")
        }).then(function (ok) {
          if (!ok) return;
          ctx.bridge.call("desktop.lock.reset").then(function (res) {
            setStatus(res);
            ctx.toast(RC.i18n.t("settings.desktop.password.reset.done"));
          }).catch(function (err) { ctx.toast(errText(err)); });
        });
      }

      function disconnect() {
        ctx.confirm({
          title: RC.i18n.t("settings.desktop.disconnect"),
          message: RC.i18n.t("settings.desktop.disconnect.confirm"),
          confirmText: RC.i18n.t("settings.desktop.disconnect"),
          cancelText: RC.i18n.t("phrases.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          ctx.bridge.call("desktop.disconnect").then(function (res) {
            setStatus(res);
            ctx.toast(RC.i18n.t("settings.desktop.disconnect.done"));
          }).catch(function (err) { ctx.toast(errText(err)); });
        });
      }

      function render() {
        body.innerHTML = "";
        if (!status) {
          var loading = U.el("div", { class: "rc-section-footer" });
          loading.textContent = loaded ? "—" : RC.i18n.t("settings.desktop.address.empty");
          body.appendChild(loading);
          return;
        }
        var enabled = !!status.enabled;
        var card = U.el("div", { class: "rc-card" });
        var toggleRow = U.el("div", { class: "rc-row" });
        toggleRow.innerHTML =
          '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("code", 18) +
          "<span>" + U.esc(RC.i18n.t("settings.desktop.toggle")) + "</span></div>" +
          '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.desktop.toggle.hint")) + "</div></div>";
        var toggle = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": RC.i18n.t("settings.desktop.toggle"),
          "aria-checked": String(enabled)
        });
        toggle.addEventListener("click", function () { applyEnabled(!enabled); });
        toggleRow.appendChild(toggle);
        card.appendChild(toggleRow);

        if (enabled) {
          // 访问地址
          var addressRow = U.el("div", { class: "rc-row" });
          addressRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("map", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.desktop.address")) + "</span></div>" +
            '<div class="rc-row-grow"></div>' +
            '<div class="rc-row-value" data-desktop-address>' +
            U.esc(status.address || "—") + "</div>";
          card.appendChild(addressRow);
        }

        // 端口：关闭状态也允许修改，避免开启失败（如端口被占用）后无法改端口
        var portRow = U.el("div", { class: "rc-row" });
        portRow.innerHTML =
          '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("plug", 18) +
          "<span>" + U.esc(RC.i18n.t("settings.desktop.port")) + "</span></div>" +
          '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.desktop.port.hint")) + "</div></div>";
        var portInput = U.el("input", {
          class: "rc-input desktop-port-input",
          type: "number",
          inputmode: "numeric",
          value: portDraft
        });
        portInput.addEventListener("focus", function () { portEditing = true; });
        portInput.addEventListener("blur", function () { portEditing = false; });
        portInput.addEventListener("input", function () {
          portDraft = portInput.value;
          portDirty = true;
        });
        var portSave = U.el("button", {
          class: "rc-button",
          type: "button",
          text: RC.i18n.t("settings.desktop.port.save")
        });
        portSave.addEventListener("click", function () {
          portInput.blur();
          savePort();
        });
        portRow.appendChild(portInput);
        portRow.appendChild(portSave);
        card.appendChild(portRow);

        // 登录密码：仅手机端可设置，电脑端只提交校验，不读取密码
        var passwordRow = U.el("div", { class: "rc-row" });
        passwordRow.innerHTML =
          '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("key", 18) +
          "<span>" + U.esc(RC.i18n.t("settings.desktop.password")) + "</span></div>" +
          '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.desktop.password.hint")) + "</div></div>" +
          '<div class="rc-row-value">' + U.esc(RC.i18n.t(
            status.passwordConfigured ? "settings.desktop.password.configured" : "settings.desktop.password.notSet"
          )) + "</div>";
        var passwordButton = U.el("button", {
          class: "rc-button",
          type: "button",
          text: RC.i18n.t(status.passwordConfigured ? "settings.desktop.password.change" : "settings.desktop.password.set")
        });
        passwordButton.addEventListener("click", function () {
          ctx.openSheet("desktop-password", { hasPassword: !!status.passwordConfigured });
        });
        passwordRow.appendChild(passwordButton);
        card.appendChild(passwordRow);

        if (status.loginLocked) {
          var lockRow = U.el("div", { class: "rc-row" });
          lockRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("shield", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.desktop.password.locked")) + "</span></div>" +
            '<div class="rc-row-sub is-warning">' +
            U.esc(RC.i18n.t("settings.desktop.password.lockedDesc")) + "</div></div>";
          var resetButton = U.el("button", {
            class: "rc-button rc-danger",
            type: "button",
            text: RC.i18n.t("settings.desktop.password.reset")
          });
          resetButton.addEventListener("click", resetLockout);
          lockRow.appendChild(resetButton);
          card.appendChild(lockRow);
        }

        if (enabled) {
          // 配对码：有效码用等宽大字；过期/作废显示警告状态，操作按钮始终保留
          var pairRow = U.el("div", { class: "rc-row desktop-pair-row" });
          var pairInvalid = !!(status.pairingVoided || status.pairingExpired);
          var pairText = status.pairingVoided
            ? RC.i18n.t("settings.desktop.pairing.voided")
            : status.pairingExpired
              ? RC.i18n.t("settings.desktop.pairing.expired")
              : (status.pairingCode || "--");
          var pairValue = U.el("div", {
            class: "rc-row-value " + (pairInvalid ? "desktop-pair-state is-warning" : "desktop-pair-code"),
            text: pairText
          });
          pairRow.innerHTML =
            '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("key", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.desktop.pairing")) + "</span></div>" +
            '<div class="rc-row-sub">' + U.esc(RC.i18n.t("settings.desktop.pairing.hint")) + "</div></div>";
          pairRow.appendChild(pairValue);
          var regen = U.el("button", {
            class: "rc-button",
            type: "button",
            text: RC.i18n.t("settings.desktop.pairing.regenerate")
          });
          regen.addEventListener("click", regenerate);
          pairRow.appendChild(regen);
          card.appendChild(pairRow);

          // 连接状态
          var connRow = U.el("div", { class: "rc-row" });
          connRow.innerHTML =
            '<div class="rc-row-label">' + U.icon("antenna", 18) +
            "<span>" + U.esc(RC.i18n.t("settings.desktop.connected", { peer: status.peerAddress || "—" })) +
            "</span></div>";
          if (!status.connected) {
            connRow.innerHTML =
              '<div class="rc-row-label">' + U.icon("antenna", 18) +
              "<span>" + U.esc(RC.i18n.t("settings.desktop.disconnected")) + "</span></div>";
          }
          if (status.connected) {
            var disc = U.el("button", {
              class: "rc-button rc-danger",
              type: "button",
              text: RC.i18n.t("settings.desktop.disconnect")
            });
            disc.addEventListener("click", disconnect);
            connRow.appendChild(disc);
          }
          card.appendChild(connRow);
        }

        body.appendChild(card);

        var deviceTitle = U.el("div", { class: "rc-section-title desktop-devices-title" });
        deviceTitle.textContent = RC.i18n.t("settings.desktop.devices");
        body.appendChild(deviceTitle);
        var devicesCard = U.el("div", { class: "rc-card" });
        if (!devices.length) {
          var emptyDevices = U.el("div", { class: "rc-row-sub desktop-empty-note" });
          emptyDevices.textContent = devicesLoaded
            ? RC.i18n.t("settings.desktop.devices.empty")
            : "—";
          devicesCard.appendChild(emptyDevices);
        } else {
          devices.forEach(function (device) {
            var row = U.el("div", { class: "rc-row" });
            row.innerHTML =
              '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("shield", 18) +
              "<span>" + U.esc(device.name || "—") + "</span>" +
              (device.connected
                ? ' <span class="rc-badge rc-badge-web">' + U.esc(RC.i18n.t("settings.desktop.devices.connected")) + "</span>"
                : "") + "</div>" +
              '<div class="rc-row-sub">' +
              U.esc(RC.i18n.t("settings.desktop.devices.created", { time: formatDeviceTime(device.createdAt) })) +
              " · " +
              U.esc(RC.i18n.t("settings.desktop.devices.used", { time: formatDeviceTime(device.lastUsedAt) })) +
              "</div></div>";
            var revoke = U.el("button", {
              class: "rc-button rc-danger",
              type: "button",
              text: RC.i18n.t("settings.desktop.devices.revoke")
            });
            revoke.addEventListener("click", function () { revokeDevice(device); });
            row.appendChild(revoke);
            devicesCard.appendChild(row);
          });
        }
        body.appendChild(devicesCard);

        var footer = U.el("div", { class: "rc-section-footer desktop-page-footer" });
        footer.textContent = RC.i18n.t("settings.desktop.footer");
        body.appendChild(footer);
      }

      ctx.onNative("desktop.onStatus", function () {
        // 正在编辑端口时不被连接状态刷新打断，避免输入内容/焦点被重绘覆盖
        if (portEditing) return;
        load();
        loadDevices();
      });
      ctx.onNative("desktop.onDevicesChanged", function (payload) {
        if (payload && payload.devices) {
          devices = payload.devices;
          devicesLoaded = true;
        } else {
          loadDevices();
          return;
        }
        render();
      });
      render();
      load();
      loadDevices();

      return {
        el: wrap,
        onResume: function () { load(); loadDevices(); },
        onLeave: function () {}
      };
    }
  });

  // ============================================================
  // 桌面界面：设置登录密码
  // ============================================================

  RC.shell.register({
    id: "desktop-password",
    kind: "sheet",
    mount: function (ctx) {
      var hasPassword = !!(ctx.params && ctx.params.hasPassword);
      var saving = false;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [ctx.sheetHead(ctx.t(
        hasPassword ? "settings.desktop.password.changeTitle" : "settings.desktop.password.title"
      ), function () {
        ctx.closeOverlay();
      })]);

      var card = U.el("div", { class: "rc-card desktop-sheet-card" });

      function fieldRow(labelKey, placeholderKey) {
        var row = U.el("div", { class: "rc-row rc-row-stack" });
        row.innerHTML =
          '<div class="rc-row-label"><span>' + U.esc(ctx.t(labelKey)) + "</span></div>";
        var input = U.el("input", {
          class: "rc-input",
          type: "password",
          autocomplete: "new-password",
          placeholder: ctx.t(placeholderKey)
        });
        row.appendChild(input);
        card.appendChild(row);
        return input;
      }

      var newInput = fieldRow("settings.desktop.password.new", "settings.desktop.password.placeholder");
      var confirmInput = fieldRow("settings.desktop.password.confirm", "settings.desktop.password.confirmPlaceholder");

      var rule = U.el("div", { class: "rc-row-sub desktop-sheet-note" });
      rule.textContent = ctx.t("settings.desktop.password.rule");
      card.appendChild(rule);

      var error = U.el("div", { class: "rc-row-sub is-warning desktop-sheet-note desktop-sheet-error" });
      error.hidden = true;
      card.appendChild(error);

      var footer = U.el("div", { class: "rc-btnrow desktop-sheet-actions" });
      var cancel = U.el("button", { class: "rc-btn rc-btn-block", text: ctx.t("input.cancel") });
      var save = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        text: ctx.t("settings.desktop.password.save")
      });
      U.append(footer, [cancel, save]);
      U.append(wrap, [card, footer]);

      function showError(message) {
        error.textContent = message || "";
        error.hidden = !message;
      }

      cancel.addEventListener("click", function () { ctx.closeOverlay(); });

      save.addEventListener("click", function () {
        if (saving) return;
        var password = newInput.value;
        var confirmPassword = confirmInput.value;
        showError("");
        if (password.length < 6 || password.length > 64 || !password.trim()) {
          showError(ctx.t("settings.desktop.password.tooShort"));
          newInput.focus();
          return;
        }
        if (password !== confirmPassword) {
          showError(ctx.t("settings.desktop.password.mismatch"));
          confirmInput.focus();
          return;
        }
        saving = true;
        save.setAttribute("disabled", "disabled");
        ctx.bridge.call("desktop.lock.password.set", { password: password })
          .then(function () {
            saving = false;
            newInput.value = "";
            confirmInput.value = "";
            ctx.toast(ctx.t("settings.desktop.password.saved"));
            ctx.closeOverlay();
          })
          .catch(function (err) {
            saving = false;
            save.removeAttribute("disabled");
            showError(ctx.t("settings.desktop.password.saveFailed", {
              reason: (err && (err.message || err.code)) || "—"
            }));
          });
      });

      return { el: wrap };
    }
  });

  // ============================================================
  // 天地图 Key 获取说明
  // ============================================================

  RC.shell.register({
    id: "map-key-help",
    icon: "info",
    title: "settings.map.help.title",

    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var card = U.el("div", { class: "rc-card" });

      var steps = [
        "settings.map.help.step1",
        "settings.map.help.step2",
        "settings.map.help.step3",
        "settings.map.help.step4",
        "settings.map.help.step5"
      ];
      steps.forEach(function (key, index) {
        var row = U.el("div", { class: "rc-row" });
        row.innerHTML =
          '<div class="rc-row-label"><span class="rc-badge rc-badge-web">' + (index + 1) +
          "</span></div>" +
          '<div class="rc-row-grow"><div class="rc-row-sub" style="white-space:normal">' +
          U.esc(RC.i18n.t(key)) + "</div></div>";
        card.appendChild(row);
      });

      var openRow = U.el("button", { class: "rc-row" });
      openRow.innerHTML =
        '<div class="rc-row-label">' + U.icon("paperplane", 18) + "<span>" +
        U.esc(RC.i18n.t("settings.map.help.open_console")) + "</span></div>" +
        '<div class="rc-row-grow"></div><span class="rc-chevron">' +
        U.icon("chevron", 16) + "</span>";
      openRow.addEventListener("click", function () {
        ctx.bridge.call("ui.openUrl", { url: TIANDITU_CONSOLE_URL })
          .catch(function (err) { ctx.toast(err.message || err.code); });
      });
      card.appendChild(openRow);

      var note = U.el("div", { class: "rc-section-footer" });
      note.textContent = RC.i18n.t("settings.map.help.note");
      note.style.whiteSpace = "normal";

      U.append(wrap, [card, note]);
      return { el: wrap };
    }
  });
})(window);
