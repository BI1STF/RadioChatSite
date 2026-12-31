/* ============================================================
 * RadioChat · 共用 Web 页面
 * session.js —— 当前会话上下文（单一事实来源）
 *
 * 背景：发送目标曾在消息页、快捷短语、位置分享、名片分享之间各存一份，
 * 任何一条路径漏传 addressee 就会把私聊内容发到广播频道。
 * 这里统一保存「当前会话」：
 *   - 进入 ALL 会话 → 广播；
 *   - 进入私聊会话 → 记录基呼号与带 SSID 的发送目标；
 *   - 离开消息页不销毁，切到通讯录/设置后仍以最近会话为默认发送目标。
 * 所有需要收件人的功能都必须经 RC.session，禁止再各自透传 addressee。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  /** 每个联系人上次选择的台站（完整呼号）：打开会话时优先使用 */
  var STORAGE_PREFIX = "rc.session.target.";

  var current = { base: "", target: "" };

  function normalize(value) {
    return String(value == null ? "" : value).trim().toUpperCase();
  }

  function baseCallsign(value) {
    return normalize(value).split("-")[0];
  }

  /** 上次为该联系人选择的台站；没有或读取失败时返回空串 */
  function preferred(session) {
    var base = baseCallsign(session);
    if (!base) return "";
    try {
      var value = normalize(global.localStorage.getItem(STORAGE_PREFIX + base) || "");
      // 只认带 SSID 的完整呼号：基呼号不能保证发到某台设备
      return value.indexOf("-") > 0 ? value : "";
    } catch (ignored) {
      return "";
    }
  }

  /** 记住某个联系人选过的台站；传空串表示清除 */
  function remember(session, target) {
    var base = baseCallsign(session);
    if (!base) return;
    try {
      var value = normalize(target);
      if (value) global.localStorage.setItem(STORAGE_PREFIX + base, value);
      else global.localStorage.removeItem(STORAGE_PREFIX + base);
    } catch (ignored) { /* 隐私模式/配额不足：仅本次会话内生效 */ }
  }

  /** 会话呼号 → 带 SSID 的发送目标：优先上次选择，其次历史收信里最近一次的完整呼号 */
  function resolve(messages, session) {
    var base = baseCallsign(session);
    if (!base) return "";
    var raw = normalize(session);
    if (raw.indexOf("-") >= 0) return raw;

    var remembered = preferred(base);
    if (remembered) return remembered;

    var full = "";
    (messages || []).forEach(function (message) {
      if (message && message.direction === "rx" &&
          baseCallsign(message.callsign) === base) {
        full = normalize(message.callsign);
      }
    });
    return full || base;
  }

  /** 进入会话：session 为空表示广播频道 */
  function enter(session, resolvedTarget) {
    var base = baseCallsign(session);
    var target = base ? (normalize(resolvedTarget) || base) : "";
    current = { base: base, target: target };
    // 只有落到具体台站（带 SSID）才记住，避免把基呼号固化成默认目标
    if (base && target.indexOf("-") > 0) remember(base, target);
  }

  /** 会话内切换台站：立即更新发送目标并记住 */
  function setTarget(value) {
    if (!current.base) return;
    var next = normalize(value);
    if (!next) return;
    current.target = next;
    remember(current.base, next);
  }

  /** 当前发送目标；空串表示广播频道 */
  function target() {
    return current.base ? current.target : "";
  }

  function base() {
    return current.base;
  }

  function isPrivate() {
    return !!current.base;
  }

  function reset() {
    current = { base: "", target: "" };
  }

  RC.session = {
    resolve: resolve,
    enter: enter,
    setTarget: setTarget,
    preferred: preferred,
    remember: remember,
    target: target,
    base: base,
    isPrivate: isPrivate,
    reset: reset
  };
})(window);
