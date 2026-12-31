/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/coord.js —— 坐标基准与距离/方位
 *
 * 内部唯一基准：WGS-84。天地图等 GCJ-02 底图只在出图时转换。
 * 算法与验证见 doc/开发指南/地图底图技术验证.md（5 个已知点往返 < 5m）。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var A = 6378245.0;
  var EE = 0.00669342162296594323;
  var PI = Math.PI;

  function outOfChina(lat, lon) {
    return !(lon > 73.66 && lon < 135.05 && lat > 3.86 && lat < 53.55);
  }

  function transformLat(x, y) {
    var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(y * PI) + 40.0 * Math.sin(y / 3.0 * PI)) * 2.0 / 3.0;
    ret += (160.0 * Math.sin(y / 12.0 * PI) + 320 * Math.sin(y * PI / 30.0)) * 2.0 / 3.0;
    return ret;
  }

  function transformLon(x, y) {
    var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(x * PI) + 40.0 * Math.sin(x / 3.0 * PI)) * 2.0 / 3.0;
    ret += (150.0 * Math.sin(x / 12.0 * PI) + 300.0 * Math.sin(x / 30.0 * PI)) * 2.0 / 3.0;
    return ret;
  }

  /** WGS-84 → GCJ-02（大陆底图出图时对底图与标注施加同一偏移） */
  function wgs84ToGcj02(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var dLat = transformLat(lon - 105.0, lat - 35.0);
    var dLon = transformLon(lon - 105.0, lat - 35.0);
    var radLat = lat / 180.0 * PI;
    var magic = Math.sin(radLat);
    magic = 1 - EE * magic * magic;
    var sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * PI);
    dLon = (dLon * 180.0) / (A / sqrtMagic * Math.cos(radLat) * PI);
    return { lat: lat + dLat, lon: lon + dLon };
  }

  /** GCJ-02 → WGS-84：不动点迭代，0.1mm 量级，满足往返 < 5m */
  function gcj02ToWgs84(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var wgsLat = lat;
    var wgsLon = lon;
    for (var i = 0; i < 30; i++) {
      var forward = wgs84ToGcj02(wgsLat, wgsLon);
      var dLat = forward.lat - lat;
      var dLon = forward.lon - lon;
      if (Math.abs(dLat) < 1e-9 && Math.abs(dLon) < 1e-9) break;
      wgsLat -= dLat;
      wgsLon -= dLon;
    }
    return { lat: wgsLat, lon: wgsLon };
  }

  var X_PI = PI * 3000.0 / 180.0;

  /** GCJ-02 → BD-09（百度坐标偏移） */
  function gcj02ToBd09(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var z = Math.sqrt(lon * lon + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
    var theta = Math.atan2(lat, lon) + 0.000003 * Math.cos(lon * X_PI);
    return { lat: z * Math.sin(theta) + 0.006, lon: z * Math.cos(theta) + 0.0065 };
  }

  /** BD-09 → GCJ-02（标准近似反算） */
  function bd09ToGcj02(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var x = lon - 0.0065;
    var y = lat - 0.006;
    var z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
    var theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
    return { lat: z * Math.sin(theta), lon: z * Math.cos(theta) };
  }

  /** WGS-84 → BD-09：先转 GCJ-02 再叠加百度偏移 */
  function wgs84ToBd09(lat, lon) {
    var gcj = wgs84ToGcj02(lat, lon);
    return gcj02ToBd09(gcj.lat, gcj.lon);
  }

  /** BD-09 → WGS-84：近似反算后再做几次前向校准，保证中心/标记往返精度 */
  function bd09ToWgs84(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var gcj = bd09ToGcj02(lat, lon);
    var wgs = gcj02ToWgs84(gcj.lat, gcj.lon);
    for (var i = 0; i < 4; i += 1) {
      var forward = wgs84ToBd09(wgs.lat, wgs.lon);
      var dLat = forward.lat - lat;
      var dLon = forward.lon - lon;
      if (Math.abs(dLat) < 1e-9 && Math.abs(dLon) < 1e-9) break;
      wgs.lat -= dLat;
      wgs.lon -= dLon;
    }
    return wgs;
  }

  /** 出图基准转换：wgs84 原值；gcj02 / bd09 正算到对应底图坐标 */
  function toDisplay(lat, lon, datum) {
    if (datum === "gcj02") return wgs84ToGcj02(lat, lon);
    if (datum === "bd09") return wgs84ToBd09(lat, lon);
    return { lat: lat, lon: lon };
  }

  /** 出图坐标 → WGS-84（视图状态与持久化统一存 WGS-84） */
  function fromDisplay(lat, lon, datum) {
    if (datum === "gcj02") return gcj02ToWgs84(lat, lon);
    if (datum === "bd09") return bd09ToWgs84(lat, lon);
    return { lat: lat, lon: lon };
  }

  /** 球面距离（米） */
  function haversineMeters(a, b) {
    var R = 6371008.8;
    var dLat = (b.lat - a.lat) * PI / 180;
    var dLon = (b.lon - a.lon) * PI / 180;
    var lat1 = a.lat * PI / 180;
    var lat2 = b.lat * PI / 180;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /** 方位角：从 a 指向 b，0°=北，顺时针 */
  function bearingDegrees(a, b) {
    var lat1 = a.lat * PI / 180;
    var lat2 = b.lat * PI / 180;
    var dLon = (b.lon - a.lon) * PI / 180;
    var y = Math.sin(dLon) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return (Math.atan2(y, x) * 180 / PI + 360) % 360;
  }

  function formatDistance(meters) {
    if (!isFinite(meters) || meters < 0) return "—";
    if (meters < 1000) return Math.round(meters) + " m";
    if (meters < 10000) return (meters / 1000).toFixed(1) + " km";
    return Math.round(meters / 1000) + " km";
  }

  RC.coord = {
    outOfChina: outOfChina,
    wgs84ToGcj02: wgs84ToGcj02,
    gcj02ToWgs84: gcj02ToWgs84,
    gcj02ToBd09: gcj02ToBd09,
    bd09ToGcj02: bd09ToGcj02,
    wgs84ToBd09: wgs84ToBd09,
    bd09ToWgs84: bd09ToWgs84,
    toDisplay: toDisplay,
    fromDisplay: fromDisplay,
    haversineMeters: haversineMeters,
    bearingDegrees: bearingDegrees,
    formatDistance: formatDistance
  };
})(window);
