/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * js/map/station-style.js —— 台站图标与手机朝向的统一绘制契约
 *
 * 网格、在线底图与栅格降级共用同一套尺寸与标签规则，
 * 避免同一批台站在不同后端显示不一致。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var TAU = Math.PI * 2;

  var NORMAL_SIZE = 22;
  var SELECTED_SIZE = 26;
  var LABEL_DX = 15;    // 图标右缘外 4px（22px 图标半宽 11px）
  var LABEL_DY = 3;     // 10px 字体基线下移约 3px，使呼号在图标正右方垂直居中
  var DEFAULT_ACCENT = "#2563eb";

  function stationSize(selected) {
    return selected ? SELECTED_SIZE : NORMAL_SIZE;
  }

  /**
   * 绘制台站图标与呼号标签。
   * @returns {boolean} 是否使用 APRS 符号绘制；false 表示调用方应自行兜底
   */
  function drawStation(context, station, opts) {
    var options = opts || {};
    if (!station || !context) return false;
    var size = stationSize(!!options.selected);
    var drewSymbol = false;
    if (RC.aprsSymbols) {
      RC.aprsSymbols.draw(
        context,
        station.symbolTable,
        station.symbolCode,
        options.x,
        options.y,
        size,
        {
          selected: !!options.selected,
          accent: options.selectedAccent || "rgba(37,99,235,.20)"
        }
      );
      drewSymbol = true;
    }
    if (options.label !== false) {
      var label = station.callsign || "";
      if (label) {
        context.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
        context.lineWidth = 3;
        context.strokeStyle = options.halo || "#ffffff";
        context.strokeText(label, options.x + LABEL_DX, options.y + LABEL_DY);
        context.fillStyle = options.selected
          ? (options.accent || DEFAULT_ACCENT)
          : (options.text || "#0f172a");
        context.fillText(label, options.x + LABEL_DX, options.y + LABEL_DY);
        context.lineWidth = 1;
      }
    }
    return drewSymbol;
  }

  /** 本台朝向扇形：半径 52px、张角 2π/7，与网格保持一致 */
  function drawSelfSector(context, x, y, heading, opts) {
    if (!context || heading == null || !isFinite(heading)) return;
    var options = opts || {};
    var radius = options.radius || 52;
    var spread = Math.PI / 7;
    // canvas 0° 指向 +x，正北为 -y，故减去 90°
    var angle = (heading - 90) * Math.PI / 180;
    context.fillStyle = options.fill || "rgba(59,130,246,.22)";
    context.beginPath();
    context.moveTo(x, y);
    context.arc(x, y, radius, angle - spread, angle + spread);
    context.closePath();
    context.fill();

    context.strokeStyle = options.stroke || "#3b82f6";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
    context.stroke();
    context.lineWidth = 1;
  }

  RC.mapStationStyle = {
    stationSize: stationSize,
    drawStation: drawStation,
    drawSelfSector: drawSelfSector
  };
})(window);
