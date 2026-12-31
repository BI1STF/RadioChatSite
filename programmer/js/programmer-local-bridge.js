/* 独立写频模式的本地存储 Bridge 适配层
 * 让 App 内置写频（shared-web/desktop/desktop.js）原封不动调用 RC.bridge 的
 * programmer.profiles.* / config / i18n 接口，而数据落盘到当前浏览器 localStorage。
 * 不修改 App 内置写频逻辑，保证功能与样式随 desktop.js 同步迭代。
 */
(function (global) {
  var RC = global.RC || (global.RC = {});
  var bridge = RC.bridge || {};
  var origCall = bridge.call ? bridge.call.bind(bridge) : function () { return Promise.resolve({}); };
  var origOn = bridge.on ? bridge.on.bind(bridge) : function () { return function () {}; };
  var origSupports = bridge.supports ? bridge.supports.bind(bridge) : function () { return false; };

  var STORAGE_KEY = "rc.standalone.profiles.v1";
  var LANG_KEY = "rc.standalone.language";
  var listeners = {};

  function readList() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }

  function writeList(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (e) { /* 忽略配额错误 */ }
  }

  function emitLocal(name, payload) {
    (listeners[name] || []).slice().forEach(function (fn) {
      try { fn(payload); } catch (e) { /* 忽略 */ }
    });
  }

  function summaries(list) {
    var core = RC.programmerCore;
    return list.map(function (p) {
      var count = p.channelCount;
      if (typeof count !== "number" && core) count = core.parseCsv(p.csv || "", "common").channels.length;
      return { id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt, source: p.source || {}, csvBytes: (p.csv || "").length, channelCount: count || 0 };
    });
  }

  function profilesPayload() {
    return { profiles: summaries(readList()), maxCount: 20 };
  }

  function localProfilesCall(method, params) {
    var core = RC.programmerCore;
    var list = readList();
    if (method === "programmer.profiles.list") {
      return Promise.resolve(profilesPayload());
    }
    if (method === "programmer.profiles.get") {
      var item = list.find(function (x) { return x.id === params.id; });
      return item ? Promise.resolve({ profile: item }) : Promise.reject({ code: "NOT_FOUND", message: "not found" });
    }
    if (method === "programmer.profiles.save") {
      var name = core.trimName(params.name || "");
      if (!name) return Promise.reject({ code: "INVALID_PARAM", message: "empty name" });
      if (params.csv && core) {
        var parsed = core.parseCsv(params.csv, "common");
        if (parsed && parsed.headerOk === false) return Promise.reject({ code: "INVALID_PARAM", message: "invalid csv header" });
      }
      var now = Date.now();
      var target = params.id ? list.find(function (x) { return x.id === params.id; }) : null;
      if (list.some(function (x) { return x.name === name && (!target || x.id !== target.id); })) {
        return Promise.reject({ code: "DUPLICATE_NAME", message: "duplicate profile name" });
      }
      if (!target && list.length >= 20) return Promise.reject({ code: "LIMIT_REACHED", message: "limit 20" });
      if (target) {
        target.name = name;
        target.csv = params.csv != null ? params.csv : target.csv;
        target.source = params.source || target.source || { modelFamily: "common", layoutId: "common" };
        target.updatedAt = now;
      } else {
        target = { id: "local-" + now.toString(36) + "-" + Math.random().toString(36).slice(2, 7), name: name, csv: params.csv || (core ? core.CSV_HEADER + "\n" : ""), source: params.source || { modelFamily: "common", layoutId: "common" }, createdAt: now, updatedAt: now };
        list.unshift(target);
      }
      writeList(list);
      emitLocal("programmer.onProfilesChanged", profilesPayload());
      return Promise.resolve({ profile: target, count: list.length, maxCount: 20 });
    }
    if (method === "programmer.profiles.delete") {
      list = list.filter(function (x) { return x.id !== params.id; });
      writeList(list);
      emitLocal("programmer.onProfilesChanged", profilesPayload());
      return Promise.resolve({ profiles: summaries(list), maxCount: 20 });
    }
    return null;
  }

  bridge.call = function (method, params) {
    params = params || {};
    if (method && method.indexOf("programmer.profiles.") === 0) {
      return localProfilesCall(method, params);
    }
    if (method === "config.get") {
      var lang = "zh-Hans";
      try { lang = localStorage.getItem(LANG_KEY) || document.documentElement.getAttribute("lang") || "zh-Hans"; } catch (e) {}
      return Promise.resolve({ experimentalEnabled: true, language: lang, myCallsign: "LOCAL", ssid: 0 });
    }
    if (method === "config.set" || method === "i18n.setLanguage") {
      if (params.language) { try { localStorage.setItem(LANG_KEY, params.language); } catch (e) {} }
      return Promise.resolve({});
    }
    if (method === "legal.getState") return Promise.resolve({ version: 1, accepted: true });
    if (method === "i18n.getLanguage") {
      try { return Promise.resolve({ language: localStorage.getItem(LANG_KEY) || "zh-Hans" }); } catch (e) { return Promise.resolve({ language: "zh-Hans" }); }
    }
    if (method === "ui.toast") return Promise.resolve({});
    // 独立写频模式下其它非写频业务 Bridge 不连手机，统一返回空对象避免 UI 报错
    return Promise.resolve({});
  };

  bridge.supports = function (method) {
    if (method && method.indexOf("programmer.profiles.") === 0) return true;
    if (["config.get", "config.set", "legal.getState", "i18n.getLanguage", "i18n.setLanguage"].indexOf(method) >= 0) return true;
    return false;
  };

  bridge.on = function (name, handler) {
    if (!listeners[name]) listeners[name] = [];
    listeners[name].push(handler);
    if (name.indexOf("programmer.") === 0) {
      return function () {
        listeners[name] = (listeners[name] || []).filter(function (fn) { return fn !== handler; });
      };
    }
    return origOn(name, handler);
  };

  bridge.hasToken = function () { return true; };
  bridge.init = function () { return Promise.resolve({ ok: true }); };
  bridge.ready = function () { return Promise.resolve(); };
  bridge.reconnect = function () {};
  bridge.access = function () { return { kind: "desktop-browser", platform: "desktop", userAgentHint: "Browser", deviceLabel: "PC Browser", capabilities: [] }; };
  bridge.localSerialSupport = function () {
    return !!(global.isSecureContext && global.navigator && global.navigator.serial);
  };

  RC.bridge = bridge;
})(window);
