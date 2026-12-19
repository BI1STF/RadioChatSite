/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/raster-view.js —— 无 WebGL 时的栅格后端适配为 MapView
 * ============================================================ */

(function (global) {
  var RC = global.RC;

  RC.mapViews.register({
    id: "raster",
    kind: "online",
    create: function (el, opts) {
      var raster = RC.mapRaster.create(el, opts);
      return {
        id: "raster",
        raw: raster,
        resize: function () { raster.resize(); },
        setData: function (state) { raster.setData(state.stations, state.me); },
        setTracks: function (tracks) { raster.setTracks(tracks); },
        setSelected: function (callsign) { raster.setSelected(callsign); },
        setRotation: function () {},
        getViewport: function () {
          var center = raster.getCenter();
          return { lat: center.lat, lon: center.lon, zoom: raster.getZoom() };
        },
        setViewport: function (view) {
          raster.centerOn(view.lat, view.lon, view.zoom);
        },
        hasUserMoved: function () { return true; },
        destroy: function () { raster.destroy(); }
      };
    }
  });
})(window);
