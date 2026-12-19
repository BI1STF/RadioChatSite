/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/provider.js —— 底图 Provider 注册表
 *
 * 地图页只依赖 Provider 契约，不写 provider 分支；
 * grid / overview 离线可用，tianditu 为可选在线底图（需用户 Key），
 * openfreemap 保留扩展位，本期不注册实现。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var registry = {};

  /**
   * 注册 provider
   * @param {Object} provider
   *   id, label, kind: grid|raster, datum: wgs84|gcj02, maxZoom,
   *   requiresKey, attribution, buildStyle(settings)
   */
  function register(provider) {
    if (!provider || !provider.id) return;
    registry[provider.id] = provider;
  }

  function get(id) {
    return registry[id] || null;
  }

  function list() {
    return Object.keys(registry).map(function (id) { return registry[id]; });
  }

  RC.mapProviders = {
    register: register,
    get: get,
    list: list
  };
})(window);
