/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * nav-wave.js —— 会话页导航栏声音频谱
 *
 * 数据来源：原生 `voice.onLevel` 事件，payload.level 为 0..1 的当前输入电平。
 * 绘制规则：每 SHIFT_MS 在左侧写入一列固定高度，之后整列只向右平移；
 *           已写入的高度不再变化，避免上下抖动和闪烁。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var COLS = 180;          // 历史采样列数；180 列更密，柱宽仍接近列宽
  var SHIFT_MS = 40;       // 每 40ms 写入一列并整体右移
  var GREEN_AT = 0.62;     // 柱高超过 62% 转青绿
  var RED_AT = 0.94;       // 柱高超过 94% 转红
  var MAX_WAVE_H = 28;     // 波形最高点上限（CSS px），给顶栏文字留空间
  var LEVEL_TIMEOUT = 800; // 超过该时间没收到电平，缓慢回落到静音
  var SILENT_BASE = 0.045; // 静音时保留的最矮柱高（0..1）
  var SILENT_JITTER = 0.035; // 静音柱的轻微高低差，保证右移时仍能看到流动

  var canvas = null;
  var ctx = null;
  var width = 0;
  var height = 0;
  var dpr = 1;

  var history = [];
  var level = 0;       // 平滑后的显示电平
  var target = 0;      // 原生最近一次下发的电平
  var lastLevelAt = 0;
  var lastShift = 0;
  var phase = 0;
  var tick = 0;
  var active = false;
  var raf = 0;
  var FRAME_MS = 40;      // 25fps（与 SHIFT_MS 对齐）：OS105 这类老机型上 60fps 满屏重绘要吃满一个核
  var lastFrameAt = 0;

  function clamp01(value) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
  }

  /** 稳定伪随机：同一列的纹理只生成一次，写入后不再变化 */
  function hash(n) {
    var s = Math.sin(n * 127.1) * 43758.5453;
    return s - Math.floor(s);
  }

  /** 静音柱高：保留最矮的彩色柱，并用稳定纹理让整列右移时可见 */
  function silentHeight(index) {
    return SILENT_BASE + SILENT_JITTER * hash(index * 1.7 + 2.3);
  }

  /** 把某一时刻的电平固化成这一列的高度（0..1） */
  function captureHeight(value, index) {
    if (value < 0.005) return silentHeight(index);
    var display = Math.min(1, Math.pow(value, 0.55) * 1.05);
    var base = 0.42 + 0.58 * hash(index * 1.13 + 0.7);
    var needle = hash(index * 2.31 + 4.1) > 0.82 ? 0.32 : 0;
    return Math.min(1, display * (base + needle) * 1.05);
  }

  function resize() {
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var nextWidth = Math.max(1, Math.round(rect.width));
    var nextHeight = Math.max(1, Math.round(rect.height));
    if (nextWidth === width && nextHeight === height) return;

    width = nextWidth;
    height = nextHeight;
    dpr = Math.min(global.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  var washAlpha = -1;
  var washGradient = null;

  /** 静态淡绿染色：只有亮度随电平变化，没有波纹（渐变对象缓存，避免每帧重建） */
  function drawWash() {
    var alpha = Math.min(0.4, level * 0.55);
    if (alpha <= 0.001) return;

    if (!washGradient || Math.abs(alpha - washAlpha) > 0.03) {
      washAlpha = alpha;
      washGradient = ctx.createLinearGradient(0, 0, width, 0);
      washGradient.addColorStop(0, "rgba(52, 199, 89, " + (0.55 * alpha).toFixed(3) + ")");
      washGradient.addColorStop(1, "rgba(52, 199, 89, " + (0.08 * alpha).toFixed(3) + ")");
    }
    ctx.fillStyle = washGradient;
    ctx.fillRect(0, 0, width, height);
  }

  /** 柱高映射颜色：低蓝、中青绿、高红，越高的柱子越醒目 */
  function barColor(value) {
    if (value >= RED_AT) return "rgba(255, 59, 48, 0.78)";
    if (value >= GREEN_AT) return "rgba(24, 190, 140, 0.36)";
    return "rgba(86, 142, 240, 0.28)";
  }

  /** 细柱频谱：柱高决定颜色；按颜色分桶后用单条 path 填充，减少状态切换 */
  function drawWave() {
    var base = height;
    var maxHeight = Math.min((height - 3) * 0.7, MAX_WAVE_H);
    if (maxHeight < 4) return;

    var colWidth = width / COLS;
    var offset = phase * colWidth;
    var buckets = [[], [], []];   // 0 蓝 / 1 青绿 / 2 红

    for (var i = 0; i < COLS; i++) {
      var value = history[i];
      if (value <= 0.001) continue;

      var left = Math.round((i * colWidth + offset) * dpr) / dpr;
      var right = Math.round(((i + 1) * colWidth + offset) * dpr) / dpr;
      var barWidth = Math.max(1 / dpr, right - left - 1 / dpr);
      if (left < -barWidth || left > width) continue;

      var barHeight = Math.max(1 / dpr, Math.round(value * maxHeight * dpr) / dpr);
      var bucket = value >= RED_AT ? 2 : value >= GREEN_AT ? 1 : 0;
      buckets[bucket].push(left, base - barHeight, barWidth, barHeight);
    }

    var colors = [
      "rgba(86, 142, 240, 0.28)",
      "rgba(24, 190, 140, 0.36)",
      "rgba(255, 59, 48, 0.78)"
    ];
    for (var b = 0; b < 3; b++) {
      var rects = buckets[b];
      if (!rects.length) continue;
      ctx.fillStyle = colors[b];
      ctx.beginPath();
      for (var r = 0; r < rects.length; r += 4) {
        ctx.rect(rects[r], rects[r + 1], rects[r + 2], rects[r + 3]);
      }
      ctx.fill();
    }
  }

  function frame(now) {
    if (!active) return;
    if (now - lastFrameAt < FRAME_MS) {
      raf = global.requestAnimationFrame(frame);
      return;
    }
    lastFrameAt = now;
    resize();
    ctx.clearRect(0, 0, width, height);

    // 原生电平 12.5Hz 下发，这里做平滑；超时未收到则回落，避免卡在高位
    if (lastLevelAt && now - lastLevelAt > LEVEL_TIMEOUT) target = 0;
    level += (target - level) * 0.22;
    if (level < 0.004) level = 0;

    if (!lastShift) lastShift = now;
    if (now - lastShift >= SHIFT_MS) {
      var steps = 0;
      while (now - lastShift >= SHIFT_MS && steps < 4) {
        history.unshift(captureHeight(level, tick++));
        history.pop();
        lastShift += SHIFT_MS;
        steps++;
      }
      if (steps === 4) lastShift = now;
      phase = 0;
    } else {
      phase = (now - lastShift) / SHIFT_MS;
    }

    drawWash();
    drawWave();
    raf = global.requestAnimationFrame(frame);
  }

  function resetHistory() {
    for (var i = 0; i < COLS; i++) history[i] = silentHeight(i);
    tick = 0;
    phase = 0;
    lastShift = 0;
    level = 0;
  }

  RC.navWave = {
    /** 由骨架在创建导航栏后调用一次 */
    mount: function (node) {
      canvas = node;
      ctx = canvas.getContext("2d");
      history = new Array(COLS);
      resetHistory();
      resize();
    },

    /** 原生 voice.onLevel 推送的 0..1 电平 */
    setLevel: function (value) {
      lastLevelAt = global.performance ? performance.now() : Date.now();
      target = clamp01(Number(value) || 0);
    },

    /** 只在会话页运行，切到其它 Tab 时停止绘制 */
    setActive: function (on) {
      if (active === on) return;
      active = on;
      if (!canvas) return;

      canvas.classList.toggle("is-on", on);
      if (on) {
        resetHistory();
        // 切回会话页时直接铺满一屏：有电平用当前电平，静音用最矮柱纹理
        for (var i = 0; i < COLS; i++) history[i] = captureHeight(target, i);
        raf = global.requestAnimationFrame(frame);
      } else {
        if (raf) global.cancelAnimationFrame(raf);
        raf = 0;
        target = 0;
        if (ctx) ctx.clearRect(0, 0, width, height);
      }
    }
  };
})(window);
