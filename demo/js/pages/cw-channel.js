/* ============================================================
 * RadioChat · CW 频道（演示页先行）
 *
 * 独立频道：发送/接收 CW 文本，低置信字符红色高亮并可修正；
 * 支持自动音调、5~200 WPM、prosign、附加本台呼号与 VOX 唤醒音设置。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  var CALLSIGN_RE = /\b[A-Z]{1,3}[0-9][A-Z]{0,4}(?:-[A-Z0-9]{1,3})?(?:\/[A-Z])?\b/g;
  var openSettingsHandler = null;

  // 顶部声音瀑布：只看 CW 音调所在的声音频率范围，横向 300–1200 Hz。
  var WF_MIN_HZ = 300;
  var WF_MAX_HZ = 1200;
  var WF_BINS = 64;
  var WF_ROWS = 62;
  var WF_INTERVAL_MS = 50;
  var WF_IDLE_MS = 600;
  // 瀑布样式候选：演示台可切换，确认后再收敛到生产默认样式
  var WF_STYLE_ORDER = ["a", "b", "c", "d", "e", "f"];
  var WF_STYLE_DEFS = {
    a: { label: "A 高对比", palette: "hot", bins: 64, gamma: 0.62, gain: 1.25, dither: 0.06, stipple: 0, smoothing: false },
    b: { label: "B 硬像素", palette: "contrast", bins: 48, gamma: 0.70, gain: 1.22, dither: 0.05, stipple: 0, smoothing: false },
    c: { label: "C 粗颗粒", palette: "contrast", bins: 40, gamma: 0.62, gain: 1.30, dither: 0.20, stipple: 0, smoothing: false },
    d: { label: "D 点阵", palette: "contrast", bins: 56, gamma: 0.66, gain: 1.25, dither: 0.16, stipple: 0.35, smoothing: false },
    e: { label: "E 热色", palette: "heat", bins: 64, gamma: 0.66, gain: 1.30, dither: 0.08, stipple: 0, smoothing: false },
    f: { label: "F 胶片", palette: "mono", bins: 52, gamma: 0.78, gain: 1.35, dither: 0.26, stipple: 0, smoothing: false }
  };
  var wfStyleKey = global.RC_WF_STYLE || "a";

  // 高对比色带：低端压到纯黑/纯白，中高段更快冲到亮色
  var WF_PALETTE_STOPS = {
    contrast: {
      dark: [
        [0.00, [0, 0, 0]],
        [0.16, [0, 9, 16]],
        [0.34, [0, 44, 64]],
        [0.54, [0, 118, 148]],
        [0.72, [45, 224, 232]],
        [0.88, [190, 252, 255]],
        [1.00, [255, 255, 255]]
      ],
      light: [
        [0.00, [255, 255, 255]],
        [0.16, [236, 247, 252]],
        [0.34, [170, 214, 234]],
        [0.54, [36, 148, 188]],
        [0.72, [0, 70, 112]],
        [0.88, [0, 28, 54]],
        [1.00, [0, 0, 0]]
      ]
    },
    hot: {
      dark: [
        [0.00, [16, 0, 0]],
        [0.16, [92, 4, 0]],
        [0.32, [190, 40, 0]],
        [0.46, [255, 150, 0]],
        [0.58, [255, 232, 60]],
        [0.70, [120, 230, 240]],
        [0.84, [30, 150, 220]],
        [1.00, [190, 240, 255]]
      ],
      light: [
        [0.00, [255, 252, 236]],
        [0.16, [255, 226, 150]],
        [0.32, [250, 150, 40]],
        [0.46, [190, 50, 0]],
        [0.58, [90, 20, 0]],
        [0.70, [40, 130, 180]],
        [0.84, [0, 70, 130]],
        [1.00, [0, 20, 50]]
      ]
    },
    heat: {
      dark: [
        [0.00, [0, 0, 0]],
        [0.20, [26, 0, 0]],
        [0.42, [120, 8, 0]],
        [0.62, [226, 60, 0]],
        [0.80, [255, 178, 0]],
        [0.92, [255, 242, 170]],
        [1.00, [255, 255, 255]]
      ],
      light: [
        [0.00, [255, 255, 255]],
        [0.20, [255, 238, 210]],
        [0.42, [255, 178, 0]],
        [0.62, [226, 60, 0]],
        [0.80, [120, 8, 0]],
        [0.92, [30, 0, 0]],
        [1.00, [0, 0, 0]]
      ]
    },
    mono: {
      dark: [
        [0.00, [0, 0, 0]],
        [0.22, [12, 12, 12]],
        [0.44, [58, 58, 58]],
        [0.64, [120, 120, 120]],
        [0.82, [200, 200, 200]],
        [0.94, [245, 245, 245]],
        [1.00, [255, 255, 255]]
      ],
      light: [
        [0.00, [255, 255, 255]],
        [0.22, [240, 240, 240]],
        [0.44, [196, 196, 196]],
        [0.64, [128, 128, 128]],
        [0.82, [44, 44, 44]],
        [0.94, [12, 12, 12]],
        [1.00, [0, 0, 0]]
      ]
    }
  };

  /** 演示台切换瀑布样式；生产默认样式由 wfStyleKey 初值决定 */
  RC.setWaterfallStyle = function (key) {
    if (!WF_STYLE_DEFS[key]) return;
    wfStyleKey = key;
    global.RC_WF_STYLE = key;
    global.dispatchEvent(new CustomEvent("rc:wf-style", { detail: key }));
  };
  RC.wfStyleOrder = WF_STYLE_ORDER;
  RC.wfStyleLabel = function (key) {
    return WF_STYLE_DEFS[key] ? WF_STYLE_DEFS[key].label : "";
  };

  /** SDR 瀑布色带：按当前主题选择冷暖不同的色阶 */
  function buildWaterfallPalette(stops) {
    var colors = [];
    for (var i = 0; i <= 64; i++) {
      var t = i / 64;
      var lo = stops[0];
      var hi = stops[stops.length - 1];
      for (var s = 0; s < stops.length - 1; s++) {
        if (t >= stops[s][0]) {
          lo = stops[s];
          hi = stops[s + 1];
        }
      }
      var span = hi[0] - lo[0] || 1;
      var k = Math.max(0, Math.min(1, (t - lo[0]) / span));
      colors.push("rgb(" +
        Math.round(lo[1][0] + (hi[1][0] - lo[1][0]) * k) + "," +
        Math.round(lo[1][1] + (hi[1][1] - lo[1][1]) * k) + "," +
        Math.round(lo[1][2] + (hi[1][2] - lo[1][2]) * k) + ")");
    }
    return colors;
  }

  function parseLowConfidence(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === "string" && value) {
      return value.split(",").map(function (v) { return parseInt(v, 10); })
        .filter(function (v) { return !isNaN(v); });
    }
    return [];
  }

  function highlightCallsigns(escaped) {
    return escaped.replace(CALLSIGN_RE, function (call) {
      return '<mark class="cw-callsign" data-call="' + call + '">' + call + "</mark>";
    });
  }

  function renderText(text, lowConfidence) {
    var low = {};
    parseLowConfidence(lowConfidence).forEach(function (i) { low[i] = true; });
    var out = "";
    var buffer = "";
    var chars = Array.from(String(text || ""));
    function flush() {
      if (!buffer) return;
      out += highlightCallsigns(U.esc(buffer));
      buffer = "";
    }
    chars.forEach(function (ch, index) {
      if (low[index]) {
        flush();
        out += '<span class="cw-lowconf" data-index="' + index + '">' + U.esc(ch) + "</span>";
      } else {
        buffer += ch;
      }
    });
    flush();
    return out;
  }

  function fmtTime(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    return (date.getMonth() + 1) + "/" + date.getDate() + " " +
      ("0" + date.getHours()).slice(-2) + ":" + ("0" + date.getMinutes()).slice(-2);
  }

  function estimateDuration(text, wpm) {
    var chars = Array.from(String(text || "")).length;
    return Math.round(chars * 10 * 1200 / Math.max(5, wpm || 20));
  }

  RC.shell.register({
    id: "cw-channel",
    icon: "cw",
    title: "cw.title",
    subtitle: "cw.subtitle",
    fixed: true,

    actions: function () {
      return [{
        icon: "settings",
        title: RC.i18n.t("cw.settings.title"),
        onClick: function () { if (openSettingsHandler) openSettingsHandler(); }
      }];
    },

    mount: function (ctx) {
      var messages = [];
      var settings = {
        autoTone: true, toneHz: 600, txWpm: 20, appendCallsign: true,
        rxToneMinHz: 500, rxToneMaxHz: 900, rxWpmMin: 5, rxWpmMax: 50,
        voxWakeMs: 1000, voxWakeHz: 1500, listening: true
      };
      var audioLinkAvailable = true;
      var live = { text: "", low: [], wpm: 0, tone: 0, confidence: 1, active: false };
      var alive = true;
      var sending = {};
      var listenBusy = false;

      var page = U.el("div", { class: "cw-page" });
      var scroll = U.el("div", { class: "cw-scroll" });
      var liveBar = U.el("div", { class: "cw-live" });
      var statusBar = U.el("div", { class: "cw-statusbar" });
      var wfCanvas = U.el("canvas", { class: "cw-waterfall", "aria-hidden": "true" });
      // 识别到的音调频率：叠在瀑布上方的一条竖线，避免被导航栏渐变遮住
      var toneMarker = U.el("div", { class: "cw-tone-marker", "aria-hidden": "true" });
      var statusMain = U.el("div", { class: "cw-status-main" });
      var statusMeta = null;
      var listenToggle = U.el("button", { class: "cw-listen-toggle", type: "button" });
      var listenDot = U.el("span", { class: "cw-dot" });
      var listenText = U.el("span", { class: "cw-listen-text" });
      U.append(listenToggle, [listenDot, listenText]);
      var wfSpanHz = WF_MAX_HZ - WF_MIN_HZ;
      var wfAxis = U.el("div", {
        class: "cw-waterfall-axis",
        "aria-hidden": "true",
        html:
          '<span class="cw-wf-tick is-start" style="left:0">' + WF_MIN_HZ + "</span>" +
          '<span class="cw-wf-tick" style="left:33.333%">' +
            Math.round(WF_MIN_HZ + wfSpanHz / 3) + "</span>" +
          '<span class="cw-wf-tick" style="left:66.667%">' +
            Math.round(WF_MIN_HZ + wfSpanHz * 2 / 3) + "</span>" +
          '<span class="cw-wf-tick is-end" style="right:0">' + WF_MAX_HZ + " Hz</span>"
      });
      U.append(statusBar, [statusMain, wfAxis]);
      var toolbar = U.el("div", { class: "cw-toolbar" });
      var input = U.el("input", {
        class: "rc-input cw-input",
        type: "text",
        placeholder: RC.i18n.t("cw.input.placeholder")
      });
      var sendBtn = U.el("button", {
        class: "chat-send",
        html: U.icon("send", 18),
        disabled: "disabled"
      });
      var hint = U.el("div", { class: "cw-hint" });
      U.append(toolbar, [input, sendBtn]);
      U.append(page, [scroll, liveBar, hint, toolbar]);

      // 瀑布铺在频道导航栏本身，返回/标题/设置与状态刻度都叠在上面
      var navbar = document.querySelector("#rcNavbar");
      if (navbar) {
        navbar.classList.add("cw-nav-mode");
        navbar.appendChild(wfCanvas);
        navbar.appendChild(toneMarker);
        navbar.appendChild(statusBar);
        navbar.appendChild(listenToggle);
      } else {
        statusBar.insertBefore(wfCanvas, statusBar.firstChild);
        statusBar.appendChild(toneMarker);
        statusBar.appendChild(listenToggle);
        page.insertBefore(statusBar, page.firstChild);
      }

      /** 与右侧 i 图标垂直居中、水平留出固定间距 */
      function alignListenToggle() {
        if (!navbar) return;
        var icon = navbar.querySelector(".rc-nav-actions .rc-iconbtn");
        if (!icon) return;
        var navRect = navbar.getBoundingClientRect();
        var iconRect = icon.getBoundingClientRect();
        if (!iconRect.height) return;
        var top = iconRect.top - navRect.top + (iconRect.height - listenToggle.offsetHeight) / 2;
        listenToggle.style.top = Math.round(top) + "px";
        listenToggle.style.right = Math.round(navRect.right - iconRect.left + 6) + "px";
      }

      global.addEventListener("resize", alignListenToggle);
      global.requestAnimationFrame(alignListenToggle);
      global.setTimeout(alignListenToggle, 60);

      function visible() { return alive && !document.hidden; }
      function markRead() {
        if (!visible()) return;
        ctx.bridge.call("cw.markRead").catch(function () {});
        RC.unread.setCw(0);
      }

      // ---- 顶部 SDR 声音瀑布：原生推频谱，这里只负责滚动绘制 ----
      var wfCtx = wfCanvas.getContext("2d");
      var wfBuf = document.createElement("canvas");
      wfBuf.width = WF_BINS;
      wfBuf.height = WF_ROWS;
      var wfBufCtx = wfBuf.getContext("2d");
      var wfStyle = WF_STYLE_DEFS[wfStyleKey] || WF_STYLE_DEFS.a;
      var wfPalettes = { dark: [], light: [] };
      var wfTheme = "";
      var wfPalette = wfPalettes.light;

      /** 按当前样式重建两套主题色带 */
      function wfBuildPalettes() {
        var stops = WF_PALETTE_STOPS[wfStyle.palette] || WF_PALETTE_STOPS.contrast;
        wfPalettes = {
          dark: buildWaterfallPalette(stops.dark),
          light: buildWaterfallPalette(stops.light)
        };
        wfPalette = wfPalettes[wfTheme || wfThemeName()] || wfPalettes.light;
      }

      function wfApplyStyle(key) {
        wfStyleKey = key;
        wfStyle = WF_STYLE_DEFS[key] || WF_STYLE_DEFS.a;
        wfBuildPalettes();
        if (wfCtx) wfCtx.imageSmoothingEnabled = wfStyle.smoothing;
        if (wfWidth && wfHeight) wfClear();
      }

      function onWfStyleEvent(event) {
        wfApplyStyle(event.detail);
      }
      global.addEventListener("rc:wf-style", onWfStyleEvent);
      wfBuildPalettes();
      var wfWidth = 0;
      var wfHeight = 0;
      var wfRowCursor = 0;
      var wfRaf = 0;
      var wfLastFrameAt = 0;
      var wfLatest = null;
      var wfLatestAt = 0;

      function wfNow() {
        return global.performance ? global.performance.now() : Date.now();
      }

      function wfThemeName() {
        return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      }

      /** 主题切换后重选色带并清空历史，避免同一张瀑布混用两套颜色 */
      function wfApplyTheme() {
        var theme = wfThemeName();
        if (theme === wfTheme) return false;
        wfTheme = theme;
        wfPalette = wfPalettes[theme];
        return true;
      }

      function wfBackground() {
        return (wfTheme || wfThemeName()) === "dark" ? "#040c16" : "#eef4fa";
      }

      function wfClear() {
        var background = wfBackground();
        wfBufCtx.fillStyle = background;
        wfBufCtx.fillRect(0, 0, WF_BINS, WF_ROWS);
        wfRowCursor = 0;
        if (wfWidth && wfHeight) {
          wfCtx.clearRect(0, 0, wfWidth, wfHeight);
          wfCtx.fillStyle = background;
          wfCtx.fillRect(0, 0, wfWidth, wfHeight);
        }
      }

      function wfResize() {
        var rect = wfCanvas.getBoundingClientRect();
        var width = Math.max(1, Math.round(rect.width));
        var height = Math.max(1, Math.round(rect.height));
        if (width === wfWidth && height === wfHeight) return;
        wfWidth = width;
        wfHeight = height;
        var dpr = Math.min(global.devicePixelRatio || 1, 3);
        wfCanvas.width = Math.round(width * dpr);
        wfCanvas.height = Math.round(height * dpr);
        wfCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        wfCtx.imageSmoothingEnabled = wfStyle.smoothing;
      }

      /** 原生频点数与画布列数可能不同，线性重采样到样式指定的列数 */
      function wfResample(bins, count) {
        var values = new Array(count);
        if (!bins || !bins.length) {
          for (var n = 0; n < count; n++) values[n] = Math.random() * 0.05;
          return values;
        }
        var last = bins.length - 1;
        for (var i = 0; i < count; i++) {
          var pos = last === 0 ? 0 : (i / (count - 1)) * last;
          var left = Math.floor(pos);
          var right = Math.min(last, left + 1);
          var mix = pos - left;
          var value = bins[left] * (1 - mix) + bins[right] * mix;
          values[i] = Math.max(0, Math.min(1, Number(value) || 0));
        }
        return values;
      }

      /** 新行写在光标处并让光标后退，读取时光标越靠前越新（新数据在顶部，向下滚动） */
      function wfWriteRow(bins) {
        var style = wfStyle;
        var values = wfResample(bins, style.bins);
        var y = ((wfRowCursor % WF_ROWS) + WF_ROWS) % WF_ROWS;
        for (var i = 0; i < WF_BINS; i++) {
          // 样式列数少于画布列数时按块填充，形成更粗的颗粒
          var src = Math.min(style.bins - 1, Math.floor(i * style.bins / WF_BINS));
          var value = values[src] * style.gain;
          if (style.dither) value += (Math.random() - 0.5) * style.dither;
          value = Math.max(0, Math.min(1, value));
          value = Math.pow(value, style.gamma);
          // 点阵样式随机压暗部分像素，制造更明显的颗粒/抖动
          if (style.stipple && value > 0.08 && Math.random() < style.stipple) value *= 0.45;
          wfBufCtx.fillStyle = wfPalette[Math.round(value * 64)];
          wfBufCtx.fillRect(i, y, 1, 1);
        }
        wfRowCursor -= 1;
      }

      function liveToneHz() {
        if (live.active && live.tone) return live.tone;
        if (wfLatest && wfLatest.toneHz && wfNow() - wfLatestAt <= WF_IDLE_MS) {
          return wfLatest.toneHz;
        }
        return 0;
      }

      function currentToneHz() {
        // 停止守听或关闭自动音调时，读数回到当前配置音调；
        // 自动音调且尚未锁定时返回 0，由界面显示“搜索中”，不画假的识别线
        if (!settings.listening || !settings.autoTone) return settings.toneHz;
        return liveToneHz();
      }

      function updateToneMarker() {
        var hz = currentToneHz();
        var ratio = (hz - WF_MIN_HZ) / (WF_MAX_HZ - WF_MIN_HZ);
        if (!settings.listening || hz <= 0 || ratio < 0 || ratio > 1) {
          toneMarker.style.display = "none";
          return;
        }
        toneMarker.style.display = "block";
        toneMarker.style.left = (ratio * 100).toFixed(2) + "%";
      }

      /** 与底部 600 / 900 Hz 刻度对齐的参考线 */
      function wfDrawGrid() {
        wfCtx.fillStyle = wfTheme === "dark"
          ? "rgba(160, 235, 255, .10)"
          : "rgba(18, 60, 96, .12)";
        [1 / 3, 2 / 3].forEach(function (ratio) {
          var x = Math.round(ratio * wfWidth) + 0.5;
          wfCtx.fillRect(x, 0, 1, wfHeight);
        });
      }

      var lastStatusMeta = "";
      function updateStatusMeta() {
        if (!statusMeta) return;
        updateToneMarker();
        // 音调读数按 5 Hz 取整并去重，避免 20Hz 刷新时文字持续跳动
        var hz = currentToneHz();
        var tone = hz > 0
          ? Math.round(hz / 5) * 5 + " Hz"
          : RC.i18n.t("cw.tone.scanning");
        if (settings.autoTone) tone = RC.i18n.t("cw.tone.auto_short") + " " + tone;
        var text = tone + " · " + Math.round(settings.txWpm) + " WPM";
        if (text === lastStatusMeta) return;
        lastStatusMeta = text;
        statusMeta.textContent = text;
      }

      function wfPaint() {
        if (!wfWidth || !wfHeight) return;
        var start = ((wfRowCursor + 1) % WF_ROWS + WF_ROWS) % WF_ROWS;
        var rowHeight = wfHeight / WF_ROWS;
        var firstHeight = (WF_ROWS - start) * rowHeight;
        wfCtx.clearRect(0, 0, wfWidth, wfHeight);
        wfCtx.drawImage(wfBuf, 0, start, WF_BINS, WF_ROWS - start, 0, 0, wfWidth, firstHeight);
        if (start > 0) {
          wfCtx.drawImage(wfBuf, 0, 0, WF_BINS, start, 0, firstHeight, wfWidth, start * rowHeight);
        }
        wfDrawGrid();
      }

      function wfFrame(now) {
        if (!alive) { wfRaf = 0; return; }
        wfRaf = global.requestAnimationFrame(wfFrame);
        if (now - wfLastFrameAt < WF_INTERVAL_MS) return;
        wfLastFrameAt = now;
        wfResize();
        if (wfApplyTheme()) wfClear();
        var bins = wfLatest && now - wfLatestAt <= WF_IDLE_MS ? wfLatest.bins : null;
        wfWriteRow(bins);
        wfPaint();
        updateToneMarker();
      }

      function wfStart() {
        if (!alive) return;
        statusBar.classList.add("is-listening");
        wfResize();
        if (wfRaf) return;
        wfApplyTheme();
        wfLatest = null;
        wfLatestAt = 0;
        wfLastFrameAt = 0;
        wfClear();
        wfRaf = global.requestAnimationFrame(wfFrame);
      }

      function wfStop() {
        if (wfRaf) global.cancelAnimationFrame(wfRaf);
        wfRaf = 0;
        statusBar.classList.remove("is-listening");
        wfApplyTheme();
        wfClear();
        // 停止时让画布透明，由 CSS 跟随日夜主题；开始守听时再铺瀑布底色
        if (wfWidth && wfHeight) wfCtx.clearRect(0, 0, wfWidth, wfHeight);
      }

      function renderStatus() {
        statusMain.innerHTML = '<span class="cw-meta"></span>';
        statusMeta = statusMain.querySelector(".cw-meta");
        lastStatusMeta = "";
        updateStatusMeta();

        var effectiveListening = audioLinkAvailable && !!settings.listening;
        toolbar.style.display = audioLinkAvailable ? "" : "none";
        listenToggle.style.display = audioLinkAvailable ? "" : "none";
        listenText.textContent = RC.i18n.t(effectiveListening ? "cw.status.listening" : "cw.status.stopped");
        listenDot.className = "cw-dot" + (effectiveListening ? " is-on" : "");
        listenToggle.setAttribute("aria-pressed", String(effectiveListening));
        listenToggle.disabled = !audioLinkAvailable;
        listenToggle.setAttribute("aria-disabled", String(!audioLinkAvailable));
        listenToggle.setAttribute("title", RC.i18n.t(!audioLinkAvailable
          ? "cw.link_required"
          : effectiveListening ? "cw.listen.pause" : "cw.listen.resume"));

        if (effectiveListening) wfStart();
        else wfStop();
      }

      /** 点击导航栏「守听中」暂停/继续守听，状态仍以原生 onState 为准 */
      listenToggle.addEventListener("click", function () {
        if (listenBusy) return;
        if (!audioLinkAvailable) {
          ctx.toast(RC.i18n.t("cw.link_required"));
          return;
        }
        listenBusy = true;
        var next = !settings.listening;
        settings.listening = next;
        renderStatus();
        ctx.bridge.call(next ? "cw.listen.start" : "cw.listen.stop")
          .then(function (res) {
            if (res && typeof res.listening === "boolean" && res.listening !== settings.listening) {
              settings.listening = res.listening;
              renderStatus();
            }
          })
          .catch(function (err) {
            settings.listening = !next;
            renderStatus();
            ctx.toast(err.message || err.code);
          })
          .then(function () { listenBusy = false; });
      });

      function renderLive() {
        updateStatusMeta();
        if (!live.active || !live.text) {
          liveBar.style.display = "none";
          liveBar.innerHTML = "";
          return;
        }
        liveBar.style.display = "";
        var discardTitle = RC.i18n.t("cw.live.discard");
        liveBar.innerHTML =
          '<div class="cw-live-head"><span>' + U.esc(RC.i18n.t("cw.live.decoding")) + "</span>" +
            '<span class="cw-meta">' + Math.round(live.wpm || 0) + " WPM · " +
              Math.round(live.tone || 0) + " Hz · " + Math.round((live.confidence || 0) * 100) + "%</span>" +
            '<button class="cw-live-close" type="button" title="' + U.esc(discardTitle) +
              '" aria-label="' + U.esc(discardTitle) + '">' + U.icon("x", 13) + "</button></div>" +
          '<div class="cw-live-text"><div class="cw-live-lines">' +
            renderText(live.text, live.low) + "</div></div>";
        var closeBtn = liveBar.querySelector(".cw-live-close");
        if (closeBtn) closeBtn.addEventListener("click", discardLive);
        liveBar.querySelectorAll(".cw-lowconf").forEach(function (node) {
          node.addEventListener("click", function () {
            correctLive(parseInt(node.getAttribute("data-index"), 10));
          });
        });
      }

      /** 放弃当前还没落库的实时解码 */
      function discardLive() {
        if (!live.active) return;
        ctx.bridge.call("cw.discardLive").then(function () {
          live = { text: "", low: [], wpm: 0, tone: 0, confidence: 1, active: false };
          renderLive();
        }).catch(function (err) { ctx.toast(err.message || err.code); });
      }

      function renderMessages() {
        scroll.innerHTML = "";
        if (!messages.length) {
          scroll.innerHTML = '<div class="cw-empty"><div class="cw-empty-icon">' + U.icon("cw", 34) + "</div>" +
            "<b>" + U.esc(RC.i18n.t("cw.empty.title")) + "</b>" +
            "<span>" + U.esc(RC.i18n.t("cw.empty.body")) + "</span></div>";
          return;
        }
        messages.forEach(function (message) {
          var row = U.el("div", { class: "cw-row " + (message.direction === "tx" ? "tx" : "rx") });
          var status = "";
          if (message.direction === "tx") {
            var p = sending[message.id];
            if (p != null && p < 1) status = '<div class="cw-progress"><span style="width:' + Math.round(p * 100) + '%"></span></div>';
            else if (message.status === "failed") status = '<em class="cw-failed">' + U.esc(RC.i18n.t("cw.status.failed")) + "</em>";
          }
          row.innerHTML = '<div class="cw-bubble"><div class="cw-text">' +
            renderText(message.content, message.lowConfidence) + "</div>" +
            '<div class="cw-foot"><span>' + U.esc(fmtTime(message.timestamp)) + "</span>" +
              '<span class="cw-tag">CW</span></div>' + status + "</div>";
          row.querySelectorAll(".cw-callsign").forEach(function (node) {
            node.addEventListener("click", function (event) { showCallMenu(node.getAttribute("data-call"), event); });
            node.addEventListener("contextmenu", function (event) {
              event.preventDefault();
              showCallMenu(node.getAttribute("data-call"), event);
            });
          });
          // 收发消息都可以长按/右键删除；修正与合并只对接收消息开放
          var timer = null;
          row.addEventListener("contextmenu", function (event) {
            event.preventDefault();
            showMessageMenu(message, event);
          });
          row.addEventListener("touchstart", function () { timer = setTimeout(function () { showMessageMenu(message, null); }, 650); });
          row.addEventListener("touchend", function () { clearTimeout(timer); });
          row.addEventListener("touchmove", function () { clearTimeout(timer); });
          if (message.direction === "rx") {
            row.querySelectorAll(".cw-lowconf").forEach(function (node) {
              node.addEventListener("click", function (event) {
                event.stopPropagation();
                correctMessage(message);
              });
            });
          }
          scroll.appendChild(row);
        });
      }

      function appendMessage(message) {
        messages.push(message);
        renderMessages();
        scroll.scrollTop = scroll.scrollHeight;
      }

      function showCallMenu(call, event) {
        ctx.openMenu([
          {
            text: RC.i18n.t("cw.call.copy"),
            onClick: function () {
              if (navigator.clipboard) navigator.clipboard.writeText(call);
              ctx.toast(RC.i18n.t("cw.call.copied"));
            }
          },
          {
            text: RC.i18n.t("cw.call.contact"),
            onClick: function () { ctx.navigate("contacts"); }
          }
        ], event ? { x: event.clientX, y: event.clientY } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
      }

      function showMessageMenu(message, event) {
        var items = [];
        if (message.direction === "rx") {
          items.push(
            { text: RC.i18n.t("cw.message.correct"), onClick: function () { correctMessage(message); } },
            {
              text: RC.i18n.t("cw.message.merge"),
              onClick: function () {
                ctx.bridge.call("cw.mergeMessage", { id: message.id }).then(function (res) {
                  if (!res || !res.message) return;
                  var index = messages.findIndex(function (m) { return m.id === message.id; });
                  if (index >= 0) messages.splice(index, 1);
                  var prev = messages.filter(function (m) { return m.id !== res.message.id; });
                  messages = prev.concat([res.message]).sort(function (a, b) {
                    return String(a.timestamp).localeCompare(String(b.timestamp));
                  });
                  renderMessages();
                }).catch(function (err) { ctx.toast(err.message || err.code); });
              }
            }
          );
        }
        items.push({
          icon: "trash",
          text: RC.i18n.t("cw.message.delete"),
          danger: true,
          onClick: function () {
            ctx.bridge.call("chat.delete", { id: message.id }).then(function () {
              messages = messages.filter(function (m) { return m.id !== message.id; });
              renderMessages();
              ctx.toast(RC.i18n.t("web.toast.deleted"));
            }).catch(function (err) { ctx.toast(err.message || err.code); });
          }
        });
        ctx.openMenu(items, event ? { x: event.clientX, y: event.clientY } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
      }

      function openEditor(title, value, onSave) {
        var overlay = U.el("div", { class: "cw-modal-mask" });
        var panel = U.el("div", { class: "cw-modal" });
        panel.innerHTML = '<div class="cw-modal-title">' + U.esc(title) + "</div>";
        var area = U.el("textarea", { class: "cw-editor" });
        area.value = value;
        var actions = U.el("div", { class: "cw-modal-actions" });
        var cancel = U.el("button", { class: "rc-btn", text: RC.i18n.t("common.cancel") });
        var save = U.el("button", { class: "rc-btn rc-btn-primary", text: RC.i18n.t("common.save") });
        cancel.addEventListener("click", function () { overlay.remove(); });
        save.addEventListener("click", function () { onSave(area.value); overlay.remove(); });
        U.append(actions, [cancel, save]);
        U.append(panel, [area, actions]);
        overlay.appendChild(panel);
        page.appendChild(overlay);
        area.focus();
      }

      function correctLive(index) {
        var chars = Array.from(live.text || "");
        if (index < 0 || index >= chars.length) return;
        openEditor(RC.i18n.t("cw.correct.one"), chars[index], function (value) {
          var replacement = Array.from(value)[0] || "";
          if (!replacement) return;
          ctx.bridge.call("cw.correctLive", { index: index, char: replacement })
            .then(function (res) {
              if (!res) return;
              live.text = res.text || live.text;
              live.low = parseLowConfidence(res.lowConfidence);
              renderLive();
            }).catch(function (err) { ctx.toast(err.message || err.code); });
        });
      }

      function correctMessage(message) {
        openEditor(RC.i18n.t("cw.correct.message"), message.content, function (value) {
          ctx.bridge.call("cw.correctMessage", { id: message.id, content: value })
            .then(function (res) {
              if (!res || !res.message) return;
              var index = messages.findIndex(function (m) { return m.id === message.id; });
              if (index >= 0) messages[index] = res.message;
              renderMessages();
            }).catch(function (err) { ctx.toast(err.message || err.code); });
        });
      }

      openSettingsHandler = openSettings;

      function switchRow(label, checked, onChange) {
        var row = U.el("div", { class: "cw-field cw-field-switch" });
        row.innerHTML = "<span>" + U.esc(label) + "</span>";
        var sw = U.el("button", {
          class: "rc-switch",
          "aria-label": label,
          "aria-checked": String(!!checked)
        });
        sw.addEventListener("click", function () {
          var next = sw.getAttribute("aria-checked") !== "true";
          sw.setAttribute("aria-checked", String(next));
          onChange(next);
        });
        row.appendChild(sw);
        return row;
      }

      /** 拖动只更新数值，松手（change）才落库 */
      function sliderRow(label, value, min, max, step, format, onCommit) {
        var box = U.el("div", { class: "rc-slider-box cw-slider" });
        box.innerHTML =
          '<div class="rc-slider-head"><span class="cw-slider-label">' + U.esc(label) + "</span>" +
          '<span class="rc-slider-val"></span></div>';
        var range = U.el("input", {
          class: "rc-slider", type: "range", min: min, max: max, step: step, value: value
        });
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

      /** 双滑块区间：一条轨道两个手柄，松手才落库 */
      function rangeRow(label, minValue, maxValue, min, max, step, format, mustInclude, onCommit) {
        var box = U.el("div", { class: "rc-slider-box cw-range" });
        box.innerHTML =
          '<div class="rc-slider-head"><span class="cw-slider-label">' + U.esc(label) + "</span>" +
          '<span class="rc-slider-val"></span></div>' +
          '<div class="cw-range-track">' +
            '<div class="cw-range-fill"></div>' +
            '<input type="range" class="cw-range-input is-min" min="' + min + '" max="' + max + '" step="' + step + '">' +
            '<input type="range" class="cw-range-input is-max" min="' + min + '" max="' + max + '" step="' + step + '">' +
          "</div>";
        var out = box.querySelector(".rc-slider-val");
        var fill = box.querySelector(".cw-range-fill");
        var inputMin = box.querySelector(".cw-range-input.is-min");
        var inputMax = box.querySelector(".cw-range-input.is-max");
        inputMin.value = minValue;
        inputMax.value = maxValue;

        function pct(value) {
          return ((value - min) / (max - min)) * 100;
        }

        function paint(active) {
          var lo = parseFloat(inputMin.value);
          var hi = parseFloat(inputMax.value);
          // 音调范围必须包含 600Hz：下限不超过 600、上限不低于 600
          if (mustInclude != null) {
            if (lo > mustInclude) { lo = mustInclude; inputMin.value = lo; }
            if (hi < mustInclude) { hi = mustInclude; inputMax.value = hi; }
          }
          if (lo > hi) {
            if (active === inputMin) { lo = hi; inputMin.value = hi; }
            else { hi = lo; inputMax.value = lo; }
          }
          var left = pct(Math.min(lo, hi));
          var width = pct(Math.max(lo, hi)) - left;
          fill.style.left = left + "%";
          fill.style.width = width + "%";
          out.textContent = format(Math.min(lo, hi)) + " – " + format(Math.max(lo, hi));
        }

        function commitRange() {
          onCommit(parseFloat(inputMin.value), parseFloat(inputMax.value));
        }

        inputMin.addEventListener("input", function () { paint(inputMin); });
        inputMax.addEventListener("input", function () { paint(inputMax); });
        inputMin.addEventListener("change", commitRange);
        inputMax.addEventListener("change", commitRange);
        paint(null);
        return box;
      }

      function commit(payload) {
        return ctx.bridge.call("cw.settings.set", payload).then(function (res) {
          if (res) settings = Object.assign(settings, res);
          renderStatus();
          return res;
        }).catch(function (err) { ctx.toast(err.message || err.code); });
      }

      function openSettings() {
        var overlay = U.el("div", { class: "cw-modal-mask" });
        var panel = U.el("div", { class: "cw-modal cw-settings" });
        panel.innerHTML = '<div class="cw-modal-title">' + U.esc(RC.i18n.t("cw.settings.title")) + "</div>";
        // 小屏（iPhone XR）上设置项可能超过一屏：中间滚动，底部按钮固定可点
        var body = U.el("div", { class: "cw-modal-body" });

        var autoRow = switchRow(RC.i18n.t("cw.settings.auto_tone"), settings.autoTone, function (next) {
          commit({ autoTone: next }).then(function () {
            toneLabel.textContent = toneLabelText();
            hint.textContent = RC.i18n.t("cw.settings.hint");
          });
        });
        body.appendChild(autoRow);

        var toneLabel = U.el("span", {
          class: "cw-slider-label",
          text: toneLabelText()
        });
        var toneBox = sliderRow(toneLabel.textContent, settings.toneHz, 300, 1200, 10,
          function (v) { return Math.round(v) + " Hz"; },
          function (v) { commit({ toneHz: v }); });
        toneBox.querySelector(".cw-slider-label").replaceWith(toneLabel);
        body.appendChild(toneBox);

        body.appendChild(U.el("div", { class: "cw-settings-group", text: RC.i18n.t("cw.settings.rx_range") }));
        body.appendChild(rangeRow(RC.i18n.t("cw.settings.rx_tone_range"), settings.rxToneMinHz, settings.rxToneMaxHz, 300, 1200, 10,
          function (v) { return Math.round(v) + " Hz"; }, 600,
          function (lo, hi) { commit({ rxToneMinHz: lo, rxToneMaxHz: hi }); }));
        body.appendChild(rangeRow(RC.i18n.t("cw.settings.rx_wpm_range"), settings.rxWpmMin, settings.rxWpmMax, 5, 200, 1,
          function (v) { return Math.round(v) + " WPM"; }, null,
          function (lo, hi) { commit({ rxWpmMin: lo, rxWpmMax: hi }); }));

        body.appendChild(sliderRow(RC.i18n.t("cw.settings.wpm"), settings.txWpm, 5, 60, 1,
          function (v) { return Math.round(v) + " WPM"; },
          function (v) { commit({ txWpm: v }); updateHint(); }));

        body.appendChild(switchRow(RC.i18n.t("cw.settings.append"), settings.appendCallsign, function (next) {
          commit({ appendCallsign: next });
        }));

        body.appendChild(sliderRow(RC.i18n.t("cw.settings.wake_ms"), settings.voxWakeMs, 300, 1500, 50,
          function (v) { return Math.round(v) + " ms"; },
          function (v) { commit({ voxWakeMs: v }); }));

        body.appendChild(sliderRow(RC.i18n.t("cw.settings.wake_hz"), settings.voxWakeHz, 800, 2000, 50,
          function (v) { return Math.round(v) + " Hz"; },
          function (v) { commit({ voxWakeHz: v }); }));

        var hint = U.el("div", { class: "cw-hint" });
        hint.textContent = RC.i18n.t("cw.settings.hint");
        body.appendChild(hint);
        panel.appendChild(body);

        var actions = U.el("div", { class: "cw-modal-actions" });
        var test = U.el("button", { class: "rc-btn", text: RC.i18n.t("cw.settings.test_wake") });
        var done = U.el("button", { class: "rc-btn rc-btn-primary", text: RC.i18n.t("common.done") });
        test.addEventListener("click", function () {
          if (!audioLinkAvailable) {
            ctx.toast(RC.i18n.t("cw.link_required"));
            return;
          }
          ctx.bridge.call("cw.testWake").then(function () { ctx.toast(RC.i18n.t("cw.settings.wake_played")); })
            .catch(function (err) { ctx.toast(err.message || err.code); });
        });
        done.addEventListener("click", function () { overlay.remove(); });
        U.append(actions, [test, done]);
        panel.appendChild(actions);
        overlay.appendChild(panel);
        page.appendChild(overlay);

        function toneLabelText() {
          return settings.autoTone ? RC.i18n.t("cw.settings.tx_tone") : RC.i18n.t("cw.settings.rx_tx_tone");
        }
      }

      function updateHint() {
        if (!audioLinkAvailable) {
          hint.style.display = "none";
          hint.textContent = "";
          sendBtn.setAttribute("disabled", "disabled");
          return;
        }
        hint.style.display = "";
        var text = input.value.trim();
        var chars = Array.from(text).length;
        if (!text) {
          hint.textContent = "";
          hint.classList.remove("is-over");
          sendBtn.setAttribute("disabled", "disabled");
          return;
        }
        var duration = estimateDuration(text, settings.txWpm);
        var over = chars > 120 || duration > 180000;
        hint.textContent = RC.i18n.t("cw.input.hint", { count: chars, seconds: Math.ceil(duration / 1000) });
        hint.classList.toggle("is-over", over);
        if (over) sendBtn.setAttribute("disabled", "disabled");
        else sendBtn.removeAttribute("disabled");
      }

      input.addEventListener("input", updateHint);
      sendBtn.addEventListener("click", function () {
        if (!audioLinkAvailable) {
          ctx.toast(RC.i18n.t("cw.link_required"));
          updateHint();
          return;
        }
        var text = input.value.trim();
        if (!text) return;
        sendBtn.setAttribute("disabled", "disabled");
        ctx.bridge.call("cw.send", { text: text }).then(function (res) {
          if (res && res.id) {
            sending[res.id] = 0;
            appendMessage({
              id: res.id, content: text, direction: "tx", status: "transmitting",
              timestamp: new Date().toISOString(), lowConfidence: []
            });
          }
          input.value = "";
          updateHint();
          scroll.scrollTop = scroll.scrollHeight;
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
          updateHint();
        });
      });

      var offSpectrum = ctx.bridge.on("cw.onSpectrum", function (payload) {
        if (!payload || !payload.bins) return;
        wfLatest = payload;
        wfLatestAt = wfNow();
        updateStatusMeta();
      });
      var offLive = ctx.bridge.on("cw.onLive", function (payload) {
        live = {
          text: payload.text || "",
          low: parseLowConfidence(payload.lowConfidence),
          wpm: payload.wpm || 0,
          tone: payload.toneHz || 0,
          confidence: payload.confidence || 0,
          active: !!payload.text
        };
        renderLive();
        if (visible()) markRead();
      });
      var offMessage = ctx.bridge.on("cw.onMessage", function (payload) {
        if (payload && payload.message) appendMessage(payload.message);
        if (visible()) markRead();
      });
      var offUnread = ctx.bridge.on("cw.onUnread", function (payload) {
        RC.unread.setCw(payload && payload.count ? payload.count : 0);
        RC.shell.updateNav();
      });
      var offProgress = ctx.bridge.on("cw.onProgress", function (payload) {
        if (payload && payload.id) {
          sending[payload.id] = payload.state === "sent" ? 1 : (payload.progress || 0);
          renderMessages();
        }
      });
      var offState = ctx.bridge.on("cw.onState", function (payload) {
        settings.listening = !!(payload && payload.listening);
        renderStatus();
      });

      renderStatus();
      renderLive();
      renderMessages();
      updateHint();
      ctx.bridge.call("cw.setVisible", { visible: true }).catch(function () {});
      ctx.bridge.call("cw.markRead").catch(function () { RC.unread.setCw(0); });
      ctx.bridge.call("cw.settings.get").then(function (res) {
        if (res) settings = Object.assign(settings, res);
        renderStatus();
        updateHint();
      }).catch(function () {});
      ctx.bridge.call("config.get").then(function (cfg) {
        if (!alive) return;
        audioLinkAvailable = !cfg || (cfg.aprsLinkMode || "audio") === "audio";
        renderStatus();
        updateHint();
      }).catch(function () {});
      ctx.onNative("config.onChanged", function (payload) {
        if (!alive) return;
        var mode = payload && typeof payload.aprsLinkMode === "string"
          ? payload.aprsLinkMode
          : null;
        if (mode === null) return;
        audioLinkAvailable = (mode || "audio") === "audio";
        ctx.bridge.call("cw.settings.get").then(function (res) {
          if (!alive) return;
          if (res) settings = Object.assign(settings, res);
          renderStatus();
          updateHint();
        }).catch(function () {
          renderStatus();
          updateHint();
        });
      });
      ctx.bridge.call("cw.listMessages", { limit: 100 }).then(function (res) {
        if (!alive || !res) return;
        messages = res.items || [];
        if (typeof res.unread === "number") RC.unread.setCw(res.unread);
        renderMessages();
        scroll.scrollTop = scroll.scrollHeight;
        if (res.items && res.items.length) ctx.bridge.call("cw.markRead").catch(function () {});
      }).catch(function (err) {
        ctx.toast(err.message || err.code);
        renderMessages();
      });

      return {
        el: page,
        onResume: function () {
          if (!alive) return;
          ctx.bridge.call("cw.setVisible", { visible: true }).catch(function () {});
          markRead();
          global.requestAnimationFrame(alignListenToggle);
        },
        onLeave: function () {
          alive = false;
          global.removeEventListener("resize", alignListenToggle);
          wfStop();
          if (navbar) {
            navbar.classList.remove("cw-nav-mode");
            if (wfCanvas.parentNode) wfCanvas.parentNode.removeChild(wfCanvas);
            if (toneMarker.parentNode) toneMarker.parentNode.removeChild(toneMarker);
            if (statusBar.parentNode) statusBar.parentNode.removeChild(statusBar);
            if (listenToggle.parentNode) listenToggle.parentNode.removeChild(listenToggle);
          }
          global.removeEventListener("rc:wf-style", onWfStyleEvent);
          if (offSpectrum) offSpectrum();
          if (offLive) offLive();
          if (offMessage) offMessage();
          if (offUnread) offUnread();
          if (offProgress) offProgress();
          if (offState) offState();
          ctx.bridge.call("cw.setVisible", { visible: false }).catch(function () {});
        }
      };
    }
  });
})(window);
