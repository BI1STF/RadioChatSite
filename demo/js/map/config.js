/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/config.js —— 地图静态配置
 *
 * 标准地图图幅：自然资源部标准地图服务，中国地图 1:1000万 对开，
 * 审图号 GS(2023)2763号，5826×7249，约 6.5MB。
 * 约束：不得缩放/裁切/重采样；概览只做固定比例展示。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  RC.mapConfig = {
    // 概览暂时隐藏（图幅坐标系与真机定位匹配度未达要求），仅保留网格
    overview: {
      enabled: false,
      image: "vendor/standard-map/cn-overview.jpg?v=20261026",
      source: "地图数据 © 自然资源部标准地图服务",
      approvalNumber: "GS(2023)2763号",
      scale: "1:1000万",
      // 打包副本按显示尺寸等比缩小；原始图幅 5826×7249（300dpi）
      pixels: { width: 2048, height: 2549 },
      // 主图幅大致经纬范围；概览网格按此线性内插，标注「非精确比例」
      extent: { lonMin: 73.5, lonMax: 135.1, latMin: 3.8, latMax: 53.6 },
      // 图幅中主地图区域（不含标题/图例/南海诸岛插图），用于限制网格范围
      gridRect: { x: 0.015, y: 0.045, w: 0.97, h: 0.70 },
      // 概览中心读数与台站方位/距离的参考点（中国地理中心附近）
      center: { lat: 35.0, lon: 105.0 }
    },
    grid: {
      defaultCenter: { lat: 35.0, lon: 105.0 },
      defaultZoom: 4,
      minZoom: 2,
      maxZoom: 18,
      worldTileSize: 512,
      // 本台朝向刷新间隔（毫秒）；朝向来自手机罗盘
      headingInterval: 1000
    }
  };
})(window);
