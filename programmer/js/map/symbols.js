/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * js/map/symbols.js —— APRS 符号图标（标准符号集）
 *
 * 图标来自 hessu/aprs-symbols（aprs.fi 高分辨率符号集，32/64px 精灵图），
 * aprs.tv 使用的就是同一套图。按 APRS 规范把 symbol_table + symbol_code
 * 映射到精灵图单元格；备用表叠加字符（0-9 / A-Z）时再叠一层 overlay。
 *
 * 来源：https://github.com/hessu/aprs-symbols
 * 版权：见 vendor/aprs-symbols/COPYRIGHT.md
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var TAU = Math.PI * 2;

  var SHEETS = {
    primary: "vendor/aprs-symbols/aprs-symbols-64-0.png",
    alternate: "vendor/aprs-symbols/aprs-symbols-64-1.png",
    overlay: "vendor/aprs-symbols/aprs-symbols-64-2.png"
  };
  var CELL = 64;
  var COLUMNS = 16;

  var images = {};
  var pending = 0;
  var listeners = [];

  function loadSheet(key, src) {
    pending += 1;
    var image = new Image();
    image.onload = function () {
      images[key] = image;
      pending -= 1;
      if (!pending) {
        listeners.slice().forEach(function (listener) { listener(); });
      }
    };
    image.onerror = function () {
      pending -= 1;
    };
    image.src = src;
  }

  Object.keys(SHEETS).forEach(function (key) { loadSheet(key, SHEETS[key]); });

  function ready() {
    return !!images.primary && !!images.alternate;
  }

  /** 注册「图标加载完成」回调，返回取消函数 */
  function onReady(callback) {
    if (ready()) {
      callback();
      return function () {};
    }
    listeners.push(callback);
    return function () {
      var index = listeners.indexOf(callback);
      if (index >= 0) listeners.splice(index, 1);
    };
  }

  function baseTable(table) {
    var value = String(table == null || table === "" ? "/" : table);
    return value === "\\" ? "\\" : "/";
  }

  /** 备用表或叠加字符表（0-9 / A-Z）都画在备用表底图上 */
  function isAlternate(table) {
    return String(table) === "\\" || /^[0-9A-Z]$/.test(String(table));
  }

  function overlayOf(table) {
    var value = String(table);
    return /^[0-9A-Z]$/.test(value) ? value : null;
  }

  function namesForLanguage() {
    var lang = RC.i18n && RC.i18n.getLanguage ? String(RC.i18n.getLanguage()) : "zh-Hans";
    var zh = RC.aprsSymbolNamesZh || {};
    return lang.indexOf("zh") === 0 ? zh : (RC.aprsSymbolNames || {});
  }

  function nameOf(table, code) {
    var key = baseTable(table) + code;
    var primary = RC.aprsSymbolNames || {};
    var localized = namesForLanguage()[key];
    return localized || primary[key] || "";
  }

  function resolve(table, code) {
    var value = String(code == null ? "" : code);
    return {
      table: String(table == null ? "/" : table),
      code: value,
      sheet: isAlternate(table) ? "alternate" : "primary",
      overlay: overlayOf(table),
      name: nameOf(table, code)
    };
  }

  function validCell(code) {
    var index = code.charCodeAt(0) - 33;
    return index >= 0 && index <= 93;
  }

  function drawCell(context, image, code, x, y, size) {
    if (!image || !code || !validCell(code)) return;
    var index = code.charCodeAt(0) - 33;
    context.drawImage(
      image,
      (index % COLUMNS) * CELL,
      Math.floor(index / COLUMNS) * CELL,
      CELL, CELL,
      x, y, size, size
    );
  }

  /** 图标加载失败时的兜底：菱形 + 中心点 */
  function drawFallback(context, x, y, size, color) {
    var half = size / 2;
    context.beginPath();
    context.moveTo(x, y - half);
    context.lineTo(x + half, y);
    context.lineTo(x, y + half);
    context.lineTo(x - half, y);
    context.closePath();
    context.lineWidth = 1.4;
    context.strokeStyle = color || "#334155";
    context.stroke();
    context.beginPath();
    context.arc(x, y, size * 0.08, 0, TAU);
    context.fillStyle = color || "#334155";
    context.fill();
  }

  /**
   * 在 Canvas 上绘制图标。
   * @param {CanvasRenderingContext2D} context
   * @param {string} table 主表 / 或备用表 \，也可以是叠加字符 0-9 / A-Z
   * @param {string} code 符号码
   * @param {number} x 中心 x
   * @param {number} y 中心 y
   * @param {number} size 图标边长
   * @param {Object} [opts] { ring, ringWidth, selected, accent }
   */
  function draw(context, table, code, x, y, size, opts) {
    var options = opts || {};
    var s = size || 18;
    var symbol = resolve(table, code);
    var half = s / 2;

    if (options.ring || options.selected) {
      var radius = s * 0.56;
      context.beginPath();
      context.arc(x, y, radius, 0, TAU);
      context.lineWidth = options.ringWidth || 2.4;
      context.strokeStyle = options.ring || options.accent || "#22c55e";
      context.stroke();
    }

    var image = images[symbol.sheet];
    if (!image) {
      drawFallback(context, x, y, s * 0.8, "#334155");
      return;
    }

    drawCell(context, image, symbol.code, x - half, y - half, s);
    if (symbol.overlay) {
      drawCell(context, images.overlay, symbol.overlay, x - half, y - half, s);
    }

    if (options.selected) {
      context.beginPath();
      context.arc(x, y, s * 0.62, 0, TAU);
      context.lineWidth = 1.6;
      context.strokeStyle = options.accent || "#2563eb";
      context.stroke();
    }
  }

  function pixelRatio() {
    return Math.min(3, global.devicePixelRatio || 2);
  }

  /** 生成离屏图片，供 MapLibre addImage 使用 */
  function image(table, code, size, opts) {
    var dpr = pixelRatio();
    var s = size || 28;
    var canvas = document.createElement("canvas");
    canvas.width = Math.round(s * dpr);
    canvas.height = Math.round(s * dpr);
    var context = canvas.getContext("2d");
    context.scale(dpr, dpr);
    draw(context, table, code, s / 2, s / 2, s, opts);
    return canvas;
  }

  /** 选择器用：列出某张符号表中带名称的符号 */
  function list(table) {
    var prefix = baseTable(table);
    var primary = RC.aprsSymbolNames || {};
    var localized = namesForLanguage();
    var items = [];
    for (var code = 33; code <= 126; code += 1) {
      var char = String.fromCharCode(code);
      var key = prefix + char;
      if (!primary[key]) continue;
      items.push({ table: prefix, code: char, name: localized[key] || primary[key] });
    }
    return items;
  }

  function label(table, code) {
    return nameOf(table, code) || String(code || "");
  }

  RC.aprsSymbols = {
    ready: ready,
    onReady: onReady,
    pixelRatio: pixelRatio,
    resolve: resolve,
    draw: draw,
    image: image,
    list: list,
    label: label
  };
})(window);
