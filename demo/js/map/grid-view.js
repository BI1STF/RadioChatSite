/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/grid-view.js —— 离线网格后端适配为 MapView
 * ============================================================ */

(function (global) {
  var RC = global.RC;

  RC.mapViews.register({
    id: "grid",
    kind: "offline",
    create: function (el, opts) {
      var grid = RC.mapGrid.create(el, opts);
      return {
        id: "grid",
        raw: grid,
        resize: function () { grid.resize(); },
        setData: function (state) {
          grid.setData(state.stations, state.me, state.heading, state.selfStatus);
        },
        setTracks: function (tracks) { grid.setTracks(tracks); },
        setSelected: function (callsign) { grid.setSelected(callsign); },
        setRotation: function (deg) { grid.setRotation(-deg); },
        getViewport: function () {
          var center = grid.getCenter();
          return { lat: center.lat, lon: center.lon, zoom: grid.getZoom() };
        },
        setViewport: function (view) {
          grid.centerOn(view.lat, view.lon, view.zoom);
        },
        hasUserMoved: function () { return grid.hasUserMoved(); },
        destroy: function () { grid.destroy(); }
      };
    }
  });
})(window);
