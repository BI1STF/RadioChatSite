/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/view.js —— 地图视图抽象
 *
 * 所有底图后端（网格 / 在线 / 栅格，后续卫星轨道图）实现同一套契约，
 * 地图页只依赖 MapView，不再写 backend 分支。
 *
 * MapView 契约：
 *   id                后端标识
 *   raw               后端实例（调试/特殊能力用，业务代码尽量不用）
 *   resize()
 *   setData({ stations, me, heading, selfStatus })
 *   setTracks(tracks)
 *   setSelected(callsign)
 *   setRotation(degrees)
 *   getViewport()     -> { lat, lon, zoom }
 *   setViewport({ lat, lon, zoom })
 *   hasUserMoved()    -> Boolean
 *   destroy()
 *
 * 新增后端：RC.mapViews.register({ id, label, kind, create(el, opts) })
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var registry = {};

  function register(view) {
    if (!view || !view.id || typeof view.create !== "function") return;
    registry[view.id] = view;
  }

  function get(id) {
    return registry[id] || null;
  }

  function list() {
    return Object.keys(registry).map(function (id) { return registry[id]; });
  }

  /** 统一入口：创建时校验契约，缺失方法直接报错，避免半成品后端上线 */
  function create(id, el, opts) {
    var definition = get(id);
    if (!definition) return null;
    var view = definition.create(el, opts || {});
    if (!view) return null;
    var required = [
      "resize", "setData", "setTracks", "setSelected",
      "setRotation", "getViewport", "setViewport", "destroy"
    ];
    required.forEach(function (method) {
      if (typeof view[method] !== "function") {
        throw new Error("MapView " + id + " 缺少 " + method + "()");
      }
    });
    return view;
  }

  RC.mapViews = {
    register: register,
    get: get,
    list: list,
    create: create
  };
})(window);
