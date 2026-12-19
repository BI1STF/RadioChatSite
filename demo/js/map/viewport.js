/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/viewport.js —— Web Mercator 视口与投影
 *
 * 口径与 MapLibre 一致：zoom 0 世界宽 512px（后续在线 provider 共用）。
 * 所有坐标输入均为 WGS-84。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var PI = Math.PI;
  var MAX_LAT = 85.05112878;

  function clampLat(lat) {
    return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  }

  function worldSize(zoom) {
    return 512 * Math.pow(2, zoom);
  }

  function lonToWorldX(lon, zoom) {
    return (lon + 180) / 360 * worldSize(zoom);
  }

  function latToWorldY(lat, zoom) {
    var sin = Math.sin(clampLat(lat) * PI / 180);
    return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * PI)) * worldSize(zoom);
  }

  function worldXToLon(x, zoom) {
    return x / worldSize(zoom) * 360 - 180;
  }

  function worldYToLat(y, zoom) {
    var n = PI - 2 * PI * y / worldSize(zoom);
    return 180 / PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  }

  /** 经纬度 → 屏幕坐标（相对视口中心） */
  function project(lat, lon, center, zoom, width, height) {
    return {
      x: width / 2 + (lonToWorldX(lon, zoom) - lonToWorldX(center.lon, zoom)),
      y: height / 2 + (latToWorldY(lat, zoom) - latToWorldY(center.lat, zoom))
    };
  }

  /** 屏幕坐标 → 经纬度 */
  function unproject(x, y, center, zoom, width, height) {
    return {
      lon: worldXToLon(lonToWorldX(center.lon, zoom) + (x - width / 2), zoom),
      lat: worldYToLat(latToWorldY(center.lat, zoom) + (y - height / 2), zoom)
    };
  }

  /** center 纬度处每像素米数（512px 世界口径） */
  function metersPerPixel(lat, zoom) {
    return 156543.03392 * Math.cos(clampLat(lat) * PI / 180) / Math.pow(2, zoom + 1);
  }

  /**
   * 按点集计算视口；单点给 defaultZoom，空集返回 null。
   * @param {Array<{lat:number,lon:number}>} points
   */
  function fitBounds(points, width, height, padding, minZoom, maxZoom, defaultZoom) {
    if (!points || !points.length || !width || !height) return null;
    var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    points.forEach(function (p) {
      if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return;
      minLat = Math.min(minLat, p.lat);
      maxLat = Math.max(maxLat, p.lat);
      minLon = Math.min(minLon, p.lon);
      maxLon = Math.max(maxLon, p.lon);
    });
    if (!isFinite(minLat)) return null;

    var center = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
    if (minLat === maxLat && minLon === maxLon) {
      return { center: center, zoom: defaultZoom || 12 };
    }

    var pad = padding == null ? 36 : padding;
    var dx = Math.abs(lonToWorldX(maxLon, 0) - lonToWorldX(minLon, 0));
    var dy = Math.abs(latToWorldY(maxLat, 0) - latToWorldY(minLat, 0));
    var scaleX = dx > 0 ? (width - pad * 2) / dx : Infinity;
    var scaleY = dy > 0 ? (height - pad * 2) / dy : Infinity;
    var scale = Math.min(scaleX, scaleY);
    var zoom = scale > 0 && isFinite(scale) ? Math.log(scale) / Math.LN2 : (defaultZoom || 12);
    zoom = Math.max(minZoom || 2, Math.min(maxZoom || 18, zoom));
    return { center: center, zoom: zoom };
  }

  RC.mapViewport = {
    MAX_LAT: MAX_LAT,
    clampLat: clampLat,
    worldSize: worldSize,
    lonToWorldX: lonToWorldX,
    latToWorldY: latToWorldY,
    worldXToLon: worldXToLon,
    worldYToLat: worldYToLat,
    project: project,
    unproject: unproject,
    metersPerPixel: metersPerPixel,
    fitBounds: fitBounds
  };
})(window);
