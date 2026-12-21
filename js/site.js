/* ============================================================
 * RadioChat 官网 · 交互入口
 *
 * 负责：
 *   1. 站点主题（深 / 浅）与中英文切换；
 *   2. 嵌入演示页的缩放适配与演示事件日志；
 *   3. Hero 3D RC 点阵云、APRS-IS 实时走马灯与滚动入场动画。
 * ============================================================ */

(function (global) {
  var I18N = global.RC_SITE_I18N;
  var DEMO = global.RC_DEMO_EVENTS;

  function byId(id) {
    return document.getElementById(id);
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function clockText(ts) {
    var date = new Date(ts);
    return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
  }

  // ---------------------------------------------------------------
  // 主题
  // ---------------------------------------------------------------
  function readStored(key, fallback) {
    try {
      return global.localStorage.getItem(key) || fallback;
    } catch (err) {
      return fallback;
    }
  }

  function writeStored(key, value) {
    try { global.localStorage.setItem(key, value); } catch (err) { /* ignore */ }
  }

  var currentTheme = "light";

  function syncThemeUI() {
    var toggle = byId("siteThemeToggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(currentTheme === "dark"));
      toggle.setAttribute(
        "aria-label",
        I18N.t(currentTheme === "dark" ? "nav.theme.toLight" : "nav.theme.toDark")
      );
      toggle.setAttribute(
        "title",
        I18N.t(currentTheme === "dark" ? "nav.theme.toLight" : "nav.theme.toDark")
      );
      var sun = toggle.querySelector(".theme-icon-sun");
      var moon = toggle.querySelector(".theme-icon-moon");
      if (sun) sun.style.display = currentTheme === "dark" ? "" : "none";
      if (moon) moon.style.display = currentTheme === "dark" ? "none" : "";
      var label = toggle.querySelector(".theme-toggle-label");
      if (label) {
        label.textContent = I18N.t(currentTheme === "dark" ? "nav.theme.light" : "nav.theme.dark");
      }
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", currentTheme === "dark" ? "#16140f" : "#f0e9db");
    document.documentElement.setAttribute("data-theme", currentTheme);
    document.querySelectorAll("[data-demo-theme]").forEach(function (button) {
      var target = button.getAttribute("data-demo-target");
      var value = button.getAttribute("data-demo-theme");
      var active = DEMO.getTheme(target) === value;
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function setSiteTheme(theme, opts) {
    currentTheme = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", currentTheme);
    if (!opts || opts.persist !== false) writeStored("rc-site-theme", currentTheme);
    if (DEMO) DEMO.setTheme(currentTheme);
    syncThemeUI();
  }

  function initTheme() {
    var stored = readStored("rc-site-theme", "");
    currentTheme = stored === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", currentTheme);
    var toggle = byId("siteThemeToggle");
    if (toggle) {
      toggle.addEventListener("click", function () {
        setSiteTheme(currentTheme === "dark" ? "light" : "dark");
      });
    }
    document.querySelectorAll("[data-demo-theme]").forEach(function (button) {
      button.addEventListener("click", function () {
        if (!DEMO) return;
        var target = button.getAttribute("data-demo-target");
        var value = button.getAttribute("data-demo-theme");
        DEMO.setThemeFor(target, value);
        syncThemeUI();
      });
    });
    syncThemeUI();
  }

  // ---------------------------------------------------------------
  // 语言
  // ---------------------------------------------------------------
  function syncLanguageUI() {
    var lang = I18N.getLanguage();
    document.querySelectorAll("[data-lang]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-lang") === lang));
    });
  }

  function initLanguage() {
    I18N.init();
    document.querySelectorAll("[data-lang]").forEach(function (button) {
      button.addEventListener("click", function () {
        I18N.setLanguage(button.getAttribute("data-lang"));
      });
    });
    syncLanguageUI();
    I18N.onChange(function (lang) {
      syncLanguageUI();
      syncThemeUI();
      if (DEMO) DEMO.setLanguage(lang);
      syncDemoFrameUrls(lang);
      renderLog();
      updateDemoStatus();
      updateConsoleControls();
    });
  }

  // ---------------------------------------------------------------
  // 演示事件日志
  // ---------------------------------------------------------------
  var logEntries = [];
  var demoState = {
    ready: { mobile: false, desktop: false },
    allReady: false,
    paused: false,
    started: false
  };

  function sourceLabel(source) {
    if (source === "mobile") return I18N.t("demo.log.mobile");
    if (source === "desktop") return I18N.t("demo.log.desktop");
    return I18N.t("demo.log.system");
  }

  function renderLog() {
    var host = byId("demoEventLog");
    if (!host) return;
    if (!logEntries.length) {
      host.innerHTML = '<div class="event-log-empty">' + I18N.t("demo.waiting") + "</div>";
      return;
    }
    host.innerHTML = logEntries.slice().reverse().map(function (entry) {
      var text = I18N.t(entry.key);
      if (entry.detail) text += " · " + entry.detail;
      return (
        '<div class="event-log-row" data-source="' + entry.source + '">' +
          '<time>' + clockText(entry.time) + "</time>" +
          '<span class="event-log-source">' + sourceLabel(entry.source) + "</span>" +
          "<span class=\"event-log-text\">" + escapeHtml(text) + "</span>" +
        "</div>"
      );
    }).join("");
    var latest = logEntries[logEntries.length - 1];
    var current = byId("demoLiveNow");
    if (current && latest) {
      current.textContent = I18N.t(latest.key);
    }
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateDemoStatus() {
    var status = byId("demoStatusText");
    var dot = byId("demoStatusDot");
    var pauseBtn = byId("demoPauseBtn");
    var pauseLabel = pauseBtn ? pauseBtn.querySelector(".demo-pause-label") : null;
    var allReady = demoState.allReady || demoState.started;
    if (status) {
      status.textContent = I18N.t(
        demoState.paused ? "demo.status.paused"
          : allReady ? "demo.status.ready"
            : "demo.status.connecting"
      );
    }
    if (dot) {
      dot.className = "status-dot" +
        (demoState.paused ? " is-paused" : allReady ? " is-live" : " is-waiting");
    }
    if (pauseBtn) {
      pauseBtn.setAttribute("aria-pressed", String(!!demoState.paused));
    }
    if (pauseLabel) {
      pauseLabel.textContent = I18N.t(demoState.paused ? "demo.resume" : "demo.pause");
    }
  }

  function onDemoLog(entry) {
    logEntries.push(entry);
    if (logEntries.length > 14) logEntries.shift();
    renderLog();
  }

  function onDemoState(state) {
    demoState = state || demoState;
    updateDemoStatus();
  }

  var consoleMinimized = false;
  var consoleClosed = false;
  var demoInView = false;

  function updateConsoleControls() {
    var panel = byId("demoConsole");
    var minBtn = byId("demoMinBtn");
    var closeBtn = byId("demoCloseBtn");
    var reopenBtn = byId("demoReopenBtn");
    if (!panel) return;
    var panelVisible = !consoleClosed && demoInView;
    panel.classList.toggle("is-visible", panelVisible);
    panel.setAttribute("aria-hidden", String(!panelVisible));
    if ("inert" in panel) panel.inert = !panelVisible;
    panel.classList.toggle("is-minimized", consoleMinimized && panelVisible);
    if (minBtn) {
      var minLabel = I18N.t(consoleMinimized ? "demo.console.max" : "demo.console.min");
      minBtn.setAttribute("aria-label", minLabel);
      minBtn.setAttribute("title", minLabel);
      minBtn.setAttribute("aria-expanded", String(!consoleMinimized));
    }
    if (closeBtn) {
      var closeLabel = I18N.t("demo.console.close");
      closeBtn.setAttribute("aria-label", closeLabel);
      closeBtn.setAttribute("title", closeLabel);
    }
    if (reopenBtn) {
      var reopenVisible = consoleClosed && demoInView;
      reopenBtn.classList.toggle("is-visible", reopenVisible);
      reopenBtn.setAttribute("aria-hidden", String(!reopenVisible));
      if ("inert" in reopenBtn) reopenBtn.inert = !reopenVisible;
    }
  }

  /** 事件流仅在移动端 / 桌面端两个演示页进入视口时显示，其余位置隐藏 */
  function updateDemoInView() {
    var screens = document.querySelectorAll(".demo-screen");
    var viewportH = global.innerHeight || document.documentElement.clientHeight || 0;
    var margin = Math.min(120, viewportH * 0.16);
    var visible = false;
    Array.prototype.forEach.call(screens, function (screen) {
      var rect = screen.getBoundingClientRect();
      if (rect.bottom > margin && rect.top < viewportH - margin) visible = true;
    });
    if (visible === demoInView) return;
    demoInView = visible;
    updateConsoleControls();
  }

  function initConsoleVisibility() {
    var ticking = false;
    function schedule() {
      if (ticking) return;
      ticking = true;
      var run = function () {
        ticking = false;
        updateDemoInView();
      };
      if (global.requestAnimationFrame) global.requestAnimationFrame(run);
      else global.setTimeout(run, 60);
    }
    global.addEventListener("scroll", schedule, { passive: true });
    global.addEventListener("resize", schedule);
    updateDemoInView();
    global.setTimeout(updateDemoInView, 300);
    global.setTimeout(updateDemoInView, 1000);
  }

  function bindConsoleControls() {
    var minBtn = byId("demoMinBtn");
    var closeBtn = byId("demoCloseBtn");
    var reopenBtn = byId("demoReopenBtn");
    if (minBtn) {
      minBtn.addEventListener("click", function () {
        consoleMinimized = !consoleMinimized;
        updateConsoleControls();
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        consoleClosed = true;
        updateConsoleControls();
      });
    }
    if (reopenBtn) {
      reopenBtn.addEventListener("click", function () {
        consoleClosed = false;
        consoleMinimized = false;
        updateConsoleControls();
      });
    }
    updateConsoleControls();
  }

  /** 同步演示 iframe 地址中的语言与主题参数；语言切换时重载以重置演示数据语言 */
  function syncDemoFrameUrls(lang) {
    var nextLang = lang === "en" ? "en" : "zh-Hans";
    var nextTheme = currentTheme === "dark" ? "dark" : "light";
    ["mobileDemoFrame", "desktopDemoFrame"].forEach(function (id) {
      var frame = byId(id);
      if (!frame) return;
      var src = frame.getAttribute("src") || "";
      var next = src
        .replace(/([?&])lang=[^&]*/, "$1lang=" + nextLang)
        .replace(/([?&])theme=[^&]*/, "$1theme=" + nextTheme);
      if (next && next !== src) frame.setAttribute("src", next);
    });
  }

  var DEMO_EPHEMERIS_IDS = [
    "25544", "26931", "59112", "62656", "67683",
    "60237", "27607", "44879", "50466"
  ];

  /** 进入官网即预取卫星星历：成功则写入本地缓存供演示页复用，失败由演示页固定兜底值接管 */
  function preloadDemoEphemeris() {
    var eph = global.RC && global.RC.satelliteEphemeris;
    if (!eph || typeof eph.ensureLoaded !== "function") return;
    try {
      var pending = eph.ensureLoaded(DEMO_EPHEMERIS_IDS);
      if (pending && typeof pending.catch === "function") pending.catch(function () {});
    } catch (err) { /* 星历预取失败不阻塞页面 */ }
  }

  function initDemo() {
    var mobileFrame = byId("mobileDemoFrame");
    var desktopFrame = byId("desktopDemoFrame");
    if (!DEMO || !mobileFrame || !desktopFrame) return;
    // 让 iframe 的初始 lang/theme 参数与官网当前状态一致，避免启动瞬间按旧参数渲染
    syncDemoFrameUrls(I18N.getLanguage());
    DEMO.init({
      mobileFrame: mobileFrame,
      desktopFrame: desktopFrame,
      theme: currentTheme,
      lang: I18N.getLanguage(),
      onLog: onDemoLog,
      onState: onDemoState
    });
    var pauseBtn = byId("demoPauseBtn");
    if (pauseBtn) {
      pauseBtn.addEventListener("click", function () {
        DEMO.togglePause();
      });
    }
    bindConsoleControls();
  }

  // ---------------------------------------------------------------
  // 演示 iframe 等比缩放
  // ---------------------------------------------------------------
  function fitFrames() {
    document.querySelectorAll("[data-fit-frame]").forEach(function (viewport) {
      var frame = viewport.querySelector("iframe");
      var desktop = viewport.getAttribute("data-fit-frame") === "desktop";
      var baseW = desktop ? 1180 : 448;
      var baseH = desktop ? 800 : 900;
      var available = viewport.clientWidth;
      var scale = Math.min(1, available / baseW);
      if (!frame) return;
      frame.style.width = baseW + "px";
      frame.style.height = baseH + "px";
      frame.style.transform = "scale(" + scale + ")";
      viewport.style.height = Math.round(baseH * scale) + "px";
    });
  }

  function initFrameFit() {
    fitFrames();
    if (typeof ResizeObserver === "function") {
      var observer = new ResizeObserver(fitFrames);
      document.querySelectorAll("[data-fit-frame]").forEach(function (viewport) {
        observer.observe(viewport);
      });
    }
    global.addEventListener("resize", fitFrames);
    // 字体加载等布局稳定后再算一次
    global.setTimeout(fitFrames, 300);
    global.setTimeout(fitFrames, 1000);
  }

  // ---------------------------------------------------------------
  // 滚动入场动画
  // ---------------------------------------------------------------
  function initReveal() {
    var nodes = document.querySelectorAll("[data-reveal]");
    var reduce = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof IntersectionObserver !== "function") {
      nodes.forEach(function (node) { node.classList.add("is-visible"); });
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    nodes.forEach(function (node) { observer.observe(node); });
  }

  // ---------------------------------------------------------------
  // 头部滚动状态
  // ---------------------------------------------------------------
  function initHeader() {
    var header = byId("siteHeader");
    if (!header) return;
    function update() {
      header.classList.toggle("is-scrolled", global.scrollY > 16);
    }
    update();
    global.addEventListener("scroll", update, { passive: true });
  }

  // ---------------------------------------------------------------
  // Hero 点阵云：3D 挤出 RC 字符点阵，位于首屏内容下方，随 Hero 滚动，响应鼠标 / 触摸滑动
  // ---------------------------------------------------------------
  function initHeroDotCloud() {
    var hero = document.querySelector(".hero");
    var canvas = byId("dotMatrixCanvas");
    if (!hero || !canvas) return;
    var reduce = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    var width = 0;
    var height = 0;
    var cloudDots = [];
    var layers = [];
    var frontSparks = [];
    var palette = {
      ink: "#1d1810",
      accent: "#c8571f",
      spark: "#c58a23",
      cloudAlpha: 0.26,
      frontAlpha: 0.16,
      backAlpha: 0.06,
      sparkAlpha: 0.22
    };
    var pointer = { x: -9999, y: -9999, active: false };
    var smooth = { x: -9999, y: -9999, strength: 0 };
    var rafId = 0;
    var fontMask = buildFontMask();

    function readPalette() {
      var styles = global.getComputedStyle(document.documentElement);
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      palette.ink = styles.getPropertyValue("--text").trim() || "#1d1810";
      palette.accent = styles.getPropertyValue("--accent").trim() || "#c8571f";
      palette.spark = styles.getPropertyValue("--amber").trim() || "#c58a23";
      palette.cloudAlpha = dark ? 0.27 : 0.26;
      palette.frontAlpha = dark ? 0.18 : 0.16;
      palette.backAlpha = dark ? 0.06 : 0.06;
      palette.sparkAlpha = dark ? 0.24 : 0.22;
    }

    // 在离屏画布绘制一次 "RC"，取实际字形边界作为点阵采样源
    function buildFontMask() {
      var tmp = document.createElement("canvas");
      tmp.width = 900;
      tmp.height = 520;
      var tctx = tmp.getContext("2d");
      if (!tctx) return null;
      tctx.fillStyle = "#000";
      tctx.textAlign = "center";
      tctx.textBaseline = "middle";
      tctx.font = '900 360px "Arial Black", "Helvetica Neue", Impact, Arial, sans-serif';
      tctx.fillText("RC", tmp.width / 2, tmp.height / 2 + 6);
      var data = tctx.getImageData(0, 0, tmp.width, tmp.height).data;
      var minX = tmp.width;
      var minY = tmp.height;
      var maxX = 0;
      var maxY = 0;
      for (var y = 0; y < tmp.height; y += 1) {
        for (var x = 0; x < tmp.width; x += 1) {
          if (data[(y * tmp.width + x) * 4 + 3] > 32) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) return null;
      return { data: data, w: tmp.width, minX: minX, maxX: maxX, minY: minY, maxY: maxY };
    }

    function buildDots() {
      var rect = hero.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      cloudDots = [];
      layers = [];
      frontSparks = [];
      if (!fontMask) return;

      var ticker = hero.querySelector(".ticker");
      var tickerH = ticker ? ticker.getBoundingClientRect().height : 0;
      var usableH = Math.max(240, height - tickerH);
      var firstScreenH = Math.min(usableH, global.innerHeight || usableH);
      var compact = width < 720;
      var boxW = fontMask.maxX - fontMask.minX + 1;
      var boxH = fontMask.maxY - fontMask.minY + 1;
      var aspect = boxW / boxH;

      function maskAlphaAt(u, v) {
        var mx = Math.floor(fontMask.minX + u * boxW);
        var my = Math.floor(fontMask.minY + v * boxH);
        if (mx < fontMask.minX || mx > fontMask.maxX || my < fontMask.minY || my > fontMask.maxY) return 0;
        return fontMask.data[(my * fontMask.w + mx) * 4 + 3] / 255;
      }

      // 正面采样：把字形归一化到模型坐标（高度 1）
      var rows = compact ? 14 : 24;
      var cols = Math.max(8, Math.round(rows * aspect));
      var gridPoints = [];
      for (var gy = 0; gy < rows; gy += 1) {
        for (var gx = 0; gx < cols; gx += 1) {
          var u = (gx + 0.5) / cols;
          var v = (gy + 0.5) / rows;
          var alpha = maskAlphaAt(u, v);
          if (alpha < 0.3) continue;
          var hash = (gx * 37 + gy * 61 + gx * gy * 7) % 100;
          gridPoints.push({
            x: (u - 0.5) * aspect,
            y: v - 0.5,
            edge: alpha > 0.72,
            hash: hash
          });
        }
      }
      if (!gridPoints.length) return;

      // 3D 投影：绕 Y / X 轻微旋转 + 透视，沿 -Z 挤出多层形成立体厚度
      var rotY = -0.26;
      var rotX = 0.11;
      var cosY = Math.cos(rotY);
      var sinY = Math.sin(rotY);
      var cosX = Math.cos(rotX);
      var sinX = Math.sin(rotX);
      var focal = 4.5;
      function project(mx, my, mz) {
        var x1 = mx * cosY + mz * sinY;
        var z1 = -mx * sinY + mz * cosY;
        var y1 = my * cosX - z1 * sinX;
        var z2 = my * sinX + z1 * cosX;
        var persp = focal / (focal + z2);
        return { x: x1 * persp, y: y1 * persp };
      }

      var depthTotal = compact ? 0.18 : 0.2;
      var layerCount = compact ? 5 : 7;
      var rawLayers = [];
      var minX = Infinity;
      var minY = Infinity;
      var maxX = -Infinity;
      var maxY = -Infinity;
      for (var li = 0; li < layerCount; li += 1) {
        var t = layerCount > 1 ? li / (layerCount - 1) : 0;
        var mz = -depthTotal * t;
        var dots = [];
        for (var pi = 0; pi < gridPoints.length; pi += 1) {
          var gp = gridPoints[pi];
          var pr = project(gp.x, gp.y, mz);
          if (pr.x < minX) minX = pr.x;
          if (pr.x > maxX) maxX = pr.x;
          if (pr.y < minY) minY = pr.y;
          if (pr.y > maxY) maxY = pr.y;
          dots.push({ x: pr.x, y: pr.y, edge: gp.edge, hash: gp.hash, depth: t });
        }
        rawLayers.push({ t: t, dots: dots });
      }

      var maxW = Math.min(width * (compact ? 0.98 : 0.96), 1500);
      var maxH = firstScreenH * (compact ? 0.62 : 0.86);
      var scale = Math.min(maxW / (maxX - minX), maxH / (maxY - minY));
      var drawW = (maxX - minX) * scale;
      var drawH = (maxY - minY) * scale;
      var offsetX = (width - drawW) / 2 - minX * scale;
      var offsetY = (firstScreenH - drawH) / 2 - minY * scale + firstScreenH * 0.015;
      var frontR = Math.max(compact ? 1.35 : 1.8, Math.min(compact ? 2 : 3.2, (drawH / rows) * 0.15));

      // 背面 / 挤出层：从最深处向正面绘制
      for (var lj = rawLayers.length - 1; lj >= 1; lj -= 1) {
        var layer = rawLayers[lj];
        var mapped = [];
        for (var di = 0; di < layer.dots.length; di += 1) {
          var d = layer.dots[di];
          mapped.push({
            x: offsetX + d.x * scale,
            y: offsetY + d.y * scale,
            r: frontR * (0.72 + 0.18 * (1 - layer.t)) * (d.edge ? 1.06 : 1),
            depth: d.depth
          });
        }
        layers.push({
          dots: mapped,
          t: layer.t,
          tone: "ink"
        });
      }

      // 正面层与少量高光点
      var frontDots = [];
      var frontRaw = rawLayers[0];
      for (var fi = 0; fi < frontRaw.dots.length; fi += 1) {
        var fd = frontRaw.dots[fi];
        var dot = {
          x: offsetX + fd.x * scale,
          y: offsetY + fd.y * scale,
          r: frontR * (fd.edge ? 1.06 : 0.84) + (fd.hash % 5) * 0.08,
          depth: 0
        };
        frontDots.push(dot);
        if (fd.hash % 13 === 0) {
          frontSparks.push({ x: dot.x, y: dot.y, r: dot.r * 0.82, depth: 0 });
        }
      }
      layers.push({ dots: frontDots, t: 0, tone: "accent" });

      // 稀疏散点云：铺在首屏范围内的背景层
      var cloudSpacing = compact ? 24 : 30;
      var cloudCols = Math.ceil(width / cloudSpacing) + 1;
      var cloudRows = Math.ceil(firstScreenH / cloudSpacing) + 1;
      for (var row = 0; row < cloudRows; row += 1) {
        for (var col = 0; col < cloudCols; col += 1) {
          var cx = (col + (row % 2 ? 0.5 : 0)) * cloudSpacing;
          var cy = row * cloudSpacing;
          if (cx > width + 4 || cy > firstScreenH + 4) continue;
          var ch = (col * 53 + row * 97 + col * row * 11) % 100;
          if (ch < 34) continue;
          cloudDots.push({ x: cx, y: cy, r: 0.85 + (ch % 5) * 0.1, depth: 0 });
        }
      }
    }

    function draw() {
      var ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      var strength = smooth.strength;
      var parX = 0;
      var parY = 0;
      if (strength > 0.004) {
        parX = Math.max(-1, Math.min(1, (smooth.x - width / 2) / (width / 2))) * 22 * strength;
        parY = Math.max(-1, Math.min(1, (smooth.y - height / 2) / (height / 2))) * 14 * strength;
      }
      var highlights = [];

      function renderDots(dots, fill, alpha, limit, shiftMax, useDepth) {
        if (!dots.length) return;
        ctx.fillStyle = fill;
        ctx.globalAlpha = alpha;
        for (var i = 0; i < dots.length; i += 1) {
          var dot = dots[i];
          var x = dot.x + (useDepth ? parX * dot.depth : 0);
          var y = dot.y + (useDepth ? parY * dot.depth : 0);
          var near = 0;
          if (strength > 0.004) {
            var dx = x - smooth.x;
            var dy = y - smooth.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < limit) {
              var t = 1 - dist / limit;
              near = t * t * (3 - 2 * t) * strength;
              var len = dist || 1;
              var shift = shiftMax * near;
              x += (dx / len) * shift;
              y += (dy / len) * shift;
            }
          }
          var rr = dot.r * (1 + near * 0.55);
          ctx.beginPath();
          ctx.arc(x, y, rr, 0, Math.PI * 2);
          ctx.fill();
          if (near > 0.08) highlights.push({ x: x, y: y, r: rr, near: near });
        }
      }

      renderDots(cloudDots, palette.ink, palette.cloudAlpha, 150, 16, false);
      for (var li = 0; li < layers.length; li += 1) {
        var layer = layers[li];
        var isFront = layer.tone === "accent";
        renderDots(
          layer.dots,
          isFront ? palette.accent : palette.ink,
          isFront ? palette.frontAlpha : palette.backAlpha * (0.35 + 0.65 * (1 - layer.t)),
          200,
          isFront ? 28 : 22,
          true
        );
      }
      renderDots(frontSparks, palette.spark, palette.sparkAlpha, 200, 28, true);

      if (highlights.length) {
        ctx.fillStyle = palette.spark;
        for (var h = 0; h < highlights.length; h += 1) {
          var item = highlights[h];
          ctx.globalAlpha = Math.min(1, item.near * 0.65);
          ctx.beginPath();
          ctx.arc(item.x, item.y, item.r * (1 + item.near * 0.35), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    function animate() {
      rafId = 0;
      if (!width || !height) return;
      if (reduce) {
        smooth.x = pointer.x;
        smooth.y = pointer.y;
        smooth.strength = pointer.active ? 1 : 0;
        draw();
        return;
      }
      var settled = false;
      if (pointer.active) {
        if (smooth.strength < 0.01) {
          smooth.x = pointer.x;
          smooth.y = pointer.y;
        } else {
          smooth.x += (pointer.x - smooth.x) * 0.18;
          smooth.y += (pointer.y - smooth.y) * 0.18;
        }
        smooth.strength += (1 - smooth.strength) * 0.18;
        if (Math.abs(pointer.x - smooth.x) < 0.1) smooth.x = pointer.x;
        if (Math.abs(pointer.y - smooth.y) < 0.1) smooth.y = pointer.y;
        if (smooth.strength > 0.995) smooth.strength = 1;
        settled = smooth.strength === 1 && smooth.x === pointer.x && smooth.y === pointer.y;
      } else {
        smooth.strength += (0 - smooth.strength) * 0.16;
        if (smooth.strength < 0.004) {
          smooth.strength = 0;
          settled = true;
        }
      }
      draw();
      if (!settled && (pointer.active || smooth.strength > 0.004)) {
        rafId = global.requestAnimationFrame(animate);
      }
    }

    function requestDraw() {
      if (!rafId) rafId = global.requestAnimationFrame(animate);
    }

    var lastClient = { x: 0, y: 0 };

    function updatePointer(clientX, clientY) {
      lastClient.x = clientX;
      lastClient.y = clientY;
      var rect = canvas.getBoundingClientRect();
      pointer.x = clientX - rect.left;
      pointer.y = clientY - rect.top;
      if (pointer.x < -90 || pointer.y < -90 || pointer.x > rect.width + 90 || pointer.y > rect.height + 90) {
        if (pointer.active) clearPointer();
        return;
      }
      pointer.active = true;
      requestDraw();
    }

    function clearPointer() {
      if (!pointer.active) return;
      pointer.active = false;
      requestDraw();
    }

    function refresh() {
      readPalette();
      buildDots();
      if (rafId) {
        global.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      smooth.strength = 0;
      draw();
    }

    global.addEventListener("pointermove", function (event) {
      updatePointer(event.clientX, event.clientY);
    }, { passive: true });
    global.addEventListener("pointerdown", function (event) {
      updatePointer(event.clientX, event.clientY);
    }, { passive: true });
    global.addEventListener("pointerup", function (event) {
      if (event.pointerType === "touch") clearPointer();
    }, { passive: true });
    global.addEventListener("scroll", function () {
      if (pointer.active) updatePointer(lastClient.x, lastClient.y);
    }, { passive: true });
    document.addEventListener("pointerleave", clearPointer);
    document.addEventListener("pointercancel", clearPointer);
    global.addEventListener("blur", clearPointer);

    if (typeof ResizeObserver === "function") {
      var resizeRaf = 0;
      var observer = new ResizeObserver(function () {
        if (resizeRaf) return;
        resizeRaf = global.requestAnimationFrame(function () {
          resizeRaf = 0;
          refresh();
        });
      });
      observer.observe(hero);
    } else {
      global.addEventListener("resize", refresh);
    }

    if (typeof MutationObserver === "function") {
      var themeObserver = new MutationObserver(function () {
        readPalette();
        draw();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
      });
    }

    refresh();
  }

  // ---------------------------------------------------------------
  // 走马灯：订阅 APRS-IS 官方 WebSocket 端口，展示真实空口 / iGate 数据
  // 连接失败或暂无数据时保留静态兜底内容；有新包时在滚动循环边界刷新，避免跳变
  // ---------------------------------------------------------------
  function initTicker() {
    var track = document.querySelector(".ticker-track");
    if (!track) return;
    var staticItems = [];
    Array.prototype.forEach.call(track.querySelectorAll("span"), function (node) {
      var text = node.textContent;
      if (text && text !== "◆" && staticItems.indexOf(text) < 0) staticItems.push(text);
    });
    var LOGIN = "user anonymous pass -1 vers RadioChatSite 1.0 filter r/39.92/116.51/150\r\n";
    // APRS-IS 官方公开 WebSocket 端点：HTTPS 页面只能走 wss，
    // 本机 http/file 环境再附加两个同服务器的 ws 端口用于轮换兜底。
    var WS_URLS = ["wss://ametx.com:8888/"];
    if (global.location && global.location.protocol !== "https:") {
      WS_URLS.push("ws://srvr.aprs-is.net:8080/");
      WS_URLS.push("ws://srvr.aprs-is.net:14501/");
    }
    var MAX_PACKETS = 10;
    var packets = [];
    var pendingUpdate = false;
    var liveStarted = false;
    var firstTimer = null;
    var socket = null;
    var handshakeTimer = null;
    var reconnectTimer = null;
    var failureCount = 0;
    var urlIndex = 0;

    // 原文着色：与 App「消息记录」的 raw-token 配色/分段保持一致
    function appendRawToken(parent, cls, text) {
      if (!text) return;
      var span = document.createElement("span");
      span.className = cls;
      span.textContent = text;
      parent.appendChild(span);
    }

    function appendRawBody(parent, body) {
      if (!body) return;
      var tail = "";
      var brace = body.match(/^(.*?)(\{[A-Za-z0-9]+\})$/);
      if (brace) {
        body = brace[1];
        tail = brace[2];
      }
      var coord = body.match(/^(\d{2,3}\d{2}\.\d{2}[NS]\/\d{3,4}\d{2}\.\d{2}[EW])(.*)$/);
      if (coord) {
        appendRawToken(parent, "raw-coord", coord[1]);
        appendRawToken(parent, "raw-info", coord[2]);
      } else {
        appendRawToken(parent, "raw-info", body);
      }
      appendRawToken(parent, "raw-msgid", tail);
    }

    function appendRawInfo(parent, info) {
      if (!info) return;
      if (info.charAt(0) === ":") {
        var rest = info.slice(1);
        var sep = rest.indexOf(":");
        if (sep >= 0) {
          appendRawToken(parent, "raw-sep", ":");
          appendRawToken(parent, "raw-address", rest.slice(0, sep));
          appendRawToken(parent, "raw-sep", ":");
          appendRawBody(parent, rest.slice(sep + 1));
          return;
        }
      }
      appendRawBody(parent, info);
    }

    /** 仅对形如 FROM>DEST[,PATH]:INFO 的 APRS 报文着色，普通提示文本保持原色 */
    function appendPacket(parent, raw) {
      var text = String(raw == null ? "" : raw);
      if (text.indexOf(">") < 0 || text.indexOf(":") < 0) {
        parent.textContent = text;
        return;
      }
      var colon = text.indexOf(":");
      var header = text.slice(0, colon);
      var info = text.slice(colon + 1);
      var gt = header.indexOf(">");
      if (gt < 0) {
        parent.textContent = text;
        return;
      }
      var from = header.slice(0, gt);
      var parts = header.slice(gt + 1).split(",");
      appendRawToken(parent, "raw-callsign", from);
      appendRawToken(parent, "raw-sep", ">");
      appendRawToken(parent, "raw-dest", parts[0]);
      for (var i = 1; i < parts.length; i += 1) {
        var digi = parts[i];
        var used = /\*$/.test(digi);
        appendRawToken(parent, "raw-sep", ",");
        appendRawToken(parent, "raw-digi" + (used ? " is-used" : ""), digi);
      }
      appendRawToken(parent, "raw-sep", ":");
      appendRawInfo(parent, info);
    }

    function renderTicker(items, live) {
      var list = items && items.length ? items : staticItems;
      if (!list.length) return;
      track.innerHTML = "";
      for (var round = 0; round < 2; round += 1) {
        list.forEach(function (text) {
          var item = document.createElement("span");
          item.className = "ticker-item";
          appendPacket(item, text);
          track.appendChild(item);
          var sep = document.createElement("span");
          sep.textContent = "◆";
          sep.setAttribute("aria-hidden", "true");
          track.appendChild(sep);
        });
      }
      track.setAttribute("data-source", live ? "aprs-is" : "fallback");
      var totalChars = list.reduce(function (sum, text) { return sum + String(text).length + 3; }, 0);
      track.style.animationDuration = Math.max(28, Math.min(96, totalChars * 0.16)) + "s";
    }

    function commitLive() {
      if (!packets.length) return;
      renderTicker(packets.slice(), true);
      liveStarted = true;
      pendingUpdate = false;
      if (firstTimer) {
        global.clearTimeout(firstTimer);
        firstTimer = null;
      }
    }

    function acceptPacket(line) {
      var text = String(line || "").replace(/[\r\n]+$/, "").trim();
      if (!text || text.charAt(0) === "#") return;
      if (text.length < 8 || text.length > 260) return;
      if (text.indexOf(">") < 0 || text.indexOf(":") < 0) return;
      // 只保留可打印字符，避免控制字符进入走马灯
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return;
      if (packets.indexOf(text) >= 0) return;
      packets.push(text);
      if (packets.length > MAX_PACKETS) packets.shift();
      if (liveStarted) {
        pendingUpdate = true;
      } else if (packets.length >= 4) {
        commitLive();
      } else if (!firstTimer) {
        firstTimer = global.setTimeout(commitLive, 2500);
      }
    }

    track.addEventListener("animationiteration", function () {
      if (liveStarted && pendingUpdate) commitLive();
    });

    function scheduleReconnect() {
      if (reconnectTimer) return;
      var delay = Math.min(30000, 1500 * Math.pow(2, Math.min(failureCount, 4)));
      failureCount += 1;
      reconnectTimer = global.setTimeout(function () {
        reconnectTimer = null;
        connect();
      }, delay);
    }

    function connect() {
      if (socket || !global.WebSocket || !WS_URLS.length) return;
      var url = WS_URLS[urlIndex % WS_URLS.length];
      var ws;
      try {
        ws = new global.WebSocket(url);
      } catch (err) {
        urlIndex += 1;
        scheduleReconnect();
        return;
      }
      ws.binaryType = "arraybuffer";
      socket = ws;
      var decoder = typeof global.TextDecoder === "function" ? new global.TextDecoder() : null;
      var buffer = "";
      var gotPacket = false;
      var loggedIn = false;
      var closed = false;

      function finish() {
        if (closed) return;
        closed = true;
        if (socket === ws) socket = null;
        if (handshakeTimer) {
          global.clearTimeout(handshakeTimer);
          handshakeTimer = null;
        }
        urlIndex += 1;
        if (gotPacket) failureCount = 0;
        scheduleReconnect();
      }

      ws.onopen = function () {
        global.setTimeout(function () {
          if (socket !== ws || ws.readyState !== 1) return;
          try { ws.send(LOGIN); } catch (err) { try { ws.close(); } catch (e) { /* ignore */ } }
        }, 120);
        handshakeTimer = global.setTimeout(function () {
          if (!loggedIn) {
            finish();
            try { ws.close(); } catch (err) { /* ignore */ }
          }
        }, 8000);
      };

      ws.onmessage = function (event) {
        var chunk = typeof event.data === "string"
          ? event.data
          : (decoder ? decoder.decode(event.data, { stream: true }) : "");
        if (!chunk) return;
        buffer += chunk;
        var lines = buffer.split(/\r?\n/);
        var tail = lines.pop();
        // javAPRSSrvr 的 WebSocket 端口每条消息就是一整行（不带换行），需直接处理
        if (!lines.length && tail) {
          lines = [tail];
          tail = "";
        }
        buffer = tail;
        lines.forEach(function (line) {
          if (!line) return;
          if (line.charAt(0) === "#") {
            if (line.indexOf("logresp") >= 0) {
              loggedIn = true;
              failureCount = 0;
              track.setAttribute("data-server", url);
              if (handshakeTimer) {
                global.clearTimeout(handshakeTimer);
                handshakeTimer = null;
              }
            }
            return;
          }
          gotPacket = true;
          failureCount = 0;
          acceptPacket(line);
        });
      };

      ws.onerror = function () { /* 统一由 onclose 重连 */ };
      ws.onclose = function () { finish(); };
    }

    renderTicker(staticItems, false);
    connect();
  }

  // ---------------------------------------------------------------
  // 页脚大字：按容器宽度自适应缩放，避免右侧裁切
  // ---------------------------------------------------------------
  function initFooterWordmark() {
    var wrap = document.querySelector(".footer-wordmark-wrap");
    var mark = document.querySelector(".footer-wordmark");
    if (!wrap || !mark) return;
    function fit() {
      mark.style.fontSize = "";
      var available = wrap.clientWidth;
      var needed = mark.getBoundingClientRect().width;
      if (!available || !needed) return;
      var limit = available * 0.985;
      if (needed > limit) {
        var size = parseFloat(global.getComputedStyle(mark).fontSize);
        mark.style.fontSize = (size * limit / needed).toFixed(2) + "px";
      }
    }
    fit();
    if (typeof ResizeObserver === "function") {
      var timer = 0;
      new ResizeObserver(function () {
        if (timer) return;
        timer = global.requestAnimationFrame(function () {
          timer = 0;
          fit();
        });
      }).observe(wrap);
    } else {
      global.addEventListener("resize", fit);
    }
  }

  // ---------------------------------------------------------------
  // 启动
  // ---------------------------------------------------------------
  function boot() {
    initLanguage();
    initTheme();
    preloadDemoEphemeris();
    initDemo();
    syncThemeUI();
    initFrameFit();
    initReveal();
    initHeader();
    initHeroDotCloud();
    initTicker();
    initFooterWordmark();
    initConsoleVisibility();
    if (DEMO) DEMO.setLanguage(I18N.getLanguage());
    renderLog();
    updateDemoStatus();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
