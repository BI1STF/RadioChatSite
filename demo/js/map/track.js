/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/track.js —— 轨迹分段与渐隐透明度
 *
 * 历史轨迹按时间排序；两次出行之间往往间隔数小时，
 * 直接在首尾之间连线会画出横跨地图的假路径，因此按时间断点分段。
 * 渐隐透明度按整条轨迹的点顺序（时间升序）计算，分段后不会从最淡重新开始。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  /** 相邻轨迹点时间差超过 60 分钟视为断档，不绘制连线（慢速信标 30 分钟间隔留抖动余量） */
  var DEFAULT_GAP_MS = 60 * 60 * 1000;

  function clampRatio(value) {
    return Math.max(0, Math.min(1, isFinite(value) ? value : 0));
  }

  function timestampOf(point) {
    if (!point) return NaN;
    var raw = point.ts != null ? point.ts : point.timestamp;
    if (raw instanceof Date) raw = raw.getTime();
    var value = Number(raw);
    return isFinite(value) ? value : NaN;
  }

  function validPoint(point) {
    return !!point && isFinite(point.lat) && isFinite(point.lon);
  }

  /** 全轨迹每个点的渐隐进度 0..1（按时间升序的点序，越旧越小） */
  function ratios(points) {
    var list = Array.isArray(points) ? points : [];
    var validTotal = 0;
    list.forEach(function (point) { if (validPoint(point)) validTotal += 1; });
    var seen = 0;
    return list.map(function (point) {
      if (!validPoint(point)) return 0;
      var ratio = validTotal > 1 ? seen / (validTotal - 1) : 1;
      seen += 1;
      return clampRatio(ratio);
    });
  }

  /**
   * 按时间断点把轨迹点拆成连续片段。
   * 返回的每个片段保留原轨迹中的全局下标与时间进度。
   * @param {Array<Object>} points 原始轨迹点（含 lat/lon/ts）
   * @param {number} [gapMs] 断档阈值（毫秒）
   * @returns {Array<{points:Array<Object>, indices:Array<number>, ratios:Array<number>, total:number}>}
   */
  function split(points, gapMs) {
    var list = Array.isArray(points) ? points : [];
    var limit = typeof gapMs === "number" && gapMs > 0 ? gapMs : DEFAULT_GAP_MS;
    var total = list.length;
    var allRatios = ratios(list);
    var segments = [];
    var current = null;
    var prevTs = NaN;

    list.forEach(function (point, index) {
      if (!validPoint(point)) return;
      var ts = timestampOf(point);
      if (current && current.points.length && isFinite(prevTs) && isFinite(ts) &&
          ts - prevTs > limit) {
        current = null;
        prevTs = NaN;
      }
      if (!current) {
        current = { points: [], indices: [], ratios: [] };
        segments.push(current);
      }
      current.points.push(point);
      current.indices.push(index);
      current.ratios.push(allRatios[index]);
      if (isFinite(ts)) prevTs = ts;
    });

    return segments.map(function (segment) {
      return {
        points: segment.points,
        indices: segment.indices,
        ratios: segment.ratios,
        total: total
      };
    });
  }

  /** 按时间比例计算透明度 */
  function fadeOpacity(ratio, min, max) {
    var lo = typeof min === "number" ? min : 0.12;
    var hi = typeof max === "number" ? max : 0.82;
    return lo + (hi - lo) * clampRatio(ratio);
  }

  /** 渐隐折线单段透明度（与既有 0.12~0.82 对齐） */
  function lineOpacity(ratio) {
    return fadeOpacity(ratio, 0.12, 0.82);
  }

  /** 渐隐点线圆点透明度（与既有 0.15~0.75 对齐） */
  function dotOpacity(ratio) {
    return fadeOpacity(ratio, 0.15, 0.75);
  }

  RC.trackSegments = {
    DEFAULT_GAP_MS: DEFAULT_GAP_MS,
    timestampOf: timestampOf,
    ratios: ratios,
    split: split,
    fadeOpacity: fadeOpacity,
    lineOpacity: lineOpacity,
    dotOpacity: dotOpacity
  };
})(window);
