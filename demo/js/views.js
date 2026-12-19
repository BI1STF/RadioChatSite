/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * views.js —— 可复用的图形视图（纯内联 SVG，零网络依赖）
 *
 * 说明：卫星极坐标图为示意图形；地图由 js/map 的网格/概览模块渲染。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  /**
   * 卫星过境极坐标图：天顶为中心，外圈为 0° 仰角，弧线为过境轨迹
   * @param {Object} opts { progress: 0~1, azimuth, elevation }
   */
  function polarSvg(opts) {
    opts = opts || {};
    var c = 130;
    var rings = [90, 60, 30].map(function (el, i) {
      var r = (60 * (90 - el)) / 90 + 18;
      return (
        '<circle cx="' + c + '" cy="' + c + '" r="' + r.toFixed(1) +
        '" fill="none" stroke="currentColor" stroke-opacity="' + (i === 2 ? 0.22 : 0.14) + '" stroke-width="1"/>'
      );
    }).join("");

    var cross =
      '<line x1="' + (c - 116) + '" y1="' + c + '" x2="' + (c + 116) + '" y2="' + c +
      '" stroke="currentColor" stroke-opacity="0.14"/>' +
      '<line x1="' + c + '" y1="' + (c - 116) + '" x2="' + c + '" y2="' + (c + 116) +
      '" stroke="currentColor" stroke-opacity="0.14"/>';

    var labels =
      '<text class="m-label" x="' + (c - 3) + '" y="' + (c - 104) + '">N</text>' +
      '<text class="m-label" x="' + (c + 104) + '" y="' + (c + 3) + '">E</text>' +
      '<text class="m-label" x="' + (c - 3) + '" y="' + (c + 112) + '">S</text>' +
      '<text class="m-label" x="' + (c - 114) + '" y="' + (c + 3) + '">W</text>';

    // 过境弧线：自西南方向 AOS，经天顶附近，向东北 LOS
    var track =
      '<path d="M70 196 C86 130 150 52 214 40 C240 36 250 60 236 74 C204 106 128 152 96 206"' +
      ' fill="none" stroke="#2563eb" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="7 5"/>';

    var progress = Math.max(0, Math.min(1, opts.progress == null ? 0.45 : opts.progress));
    var trackLenDots = 14;
    var idx = Math.round(progress * (trackLenDots - 1));
    var dots = "";
    for (var i = 0; i < trackLenDots; i++) {
      var t = i / (trackLenDots - 1);
      // 与上面 path 近似的参数化轨迹
      var x = 70 + (236 - 70) * Math.sin(Math.PI * t * 0.5);
      var y = 196 - 156 * Math.sin(Math.PI * t);
      dots +=
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (i === idx ? 6 : 2.4) +
        '" fill="' + (i === idx ? "#10b981" : "#2563eb") + '" fill-opacity="' + (i === idx ? 1 : 0.4) + '"/>';
    }

    return (
      '<svg viewBox="0 0 260 260" class="map-svg" style="color:var(--rc-text-3)" aria-hidden="true">' +
        '<circle cx="' + c + '" cy="' + c + '" r="118" fill="none" stroke="currentColor" stroke-opacity="0.3"/>' +
        rings + cross + labels + track + dots +
        '<circle cx="' + c + '" cy="' + c + '" r="3" fill="var(--rc-text-3)"/>' +
      "</svg>"
    );
  }

  /** APRS 符号码 → 中文/图形提示（用于台站列表与图例） */
  var SYMBOL_HINT = {
    "-": "固定台站",
    ">": "车载移动",
    "/": "人员步行",
    "#": "数字中继",
    "&": "天气站",
    "_": "气象站"
  };

  RC.views = {
    polarSvg: polarSvg,
    symbolHint: function (code) {
      return SYMBOL_HINT[code] || code;
    }
  };
})(window);
