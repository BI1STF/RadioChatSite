/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * js/map/tianditu.js —— 高德在线底图 Provider（演示专用）
 *
 * 官网演示副本直接接入高德栅格瓦片；高德底图为 GCJ-02，
 * 出图时由 RC.coord 把 WGS-84 台站与定位转到 GCJ-02，保持位置对齐。
 * Provider id 保留 "tianditu" 以兼容演示页既有 Bridge / 设置字段。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var AMAP_TILES = [1, 2, 3, 4].map(function (sub) {
    return "https://wprd0" + sub + ".is.autonavi.com/appmaptile" +
      "?lang=zh_cn&size=1&scl=2&style=7&x={x}&y={y}&z={z}";
  });

  RC.mapProviders.register({
    id: "tianditu",
    label: "map.provider.amap",
    kind: "raster",
    datum: "gcj02",
    maxZoom: 18,
    requiresKey: false,
    attribution: "地图数据 © Amap",

    /**
     * @returns {Object} MapLibre style（演示副本默认走 Canvas 栅格后端）
     */
    buildStyle: function () {
      return {
        version: 8,
        sources: {
          amap: {
            type: "raster",
            tiles: AMAP_TILES.slice(),
            tileSize: 256,
            minzoom: 0,
            maxzoom: 18
          }
        },
        layers: [
          { id: "amap-tiles", type: "raster", source: "amap" }
        ]
      };
    }
  });
})(window);
