/* ============================================================
 * RadioChat · 共用 Web 页面
 * unread.js —— 定向会话未读状态
 *
 * 规则：
 *   - 会话标识 = 对方呼号；`ALL` 为群发会话，**不参与**未读统计；
 *   - 未读存 Web 本地（localStorage），不进消息库；
 *   - 启动/加载消息时按「最后已读时间」重算，运行期按 `chat.onMessage` 增量累加；
 *   - 底部 Tab 角标通过 Bridge `ui.setTabBadge` 交给原生绘制。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var LAST_READ_KEY = "rc.session.lastRead";
  var COUNT_KEY = "rc.session.unread";

  function readJson(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* 隐私模式等场景写不进去，忽略即可 */
    }
  }

  /** 呼号规范化：通讯录按基呼号合并，未读也按基呼号归属（同一台站换 SSID 仍算一个人） */
  function baseOf(callsign) {
    return String(callsign || "").trim().toUpperCase().split("-")[0];
  }

  /** 是否为定向消息（收件人不是 ALL） */
  function isDirect(message) {
    var target = String((message && message.addressee) || "").trim().toUpperCase();
    return !!target && target !== "ALL";
  }

  /** 该接收消息属于哪个定向会话（群发返回空串） */
  function sessionOf(message) {
    if (!message || message.direction !== "rx") return "";
    if (!isDirect(message)) return "";
    return baseOf(message.callsign);
  }

  var lastRead = readJson(LAST_READ_KEY, {});
  var counts = readJson(COUNT_KEY, {});
  var cwCount = 0;

  function persist() {
    writeJson(LAST_READ_KEY, lastRead);
    writeJson(COUNT_KEY, counts);
  }

  function total() {
    var sum = 0;
    Object.keys(counts).forEach(function (key) {
      sum += counts[key] || 0;
    });
    return sum;
  }

  /** 把总数同步到原生底部「通讯录」Tab 角标 */
  function refreshBadge() {
    if (!RC.bridge || !RC.bridge.supports || !RC.bridge.supports("ui.setTabBadge")) return;
    RC.bridge
      .call("ui.setTabBadge", { tab: "contacts", count: total() })
      .catch(function () {});
  }

  /** CW 未读独立累计到「会话」Tab，不混入通讯录角标 */
  function refreshCwBadge() {
    if (!RC.bridge || !RC.bridge.supports || !RC.bridge.supports("ui.setTabBadge")) return;
    RC.bridge
      .call("ui.setTabBadge", { tab: "chat", count: cwCount })
      .catch(function () {});
  }

  RC.unread = {
    /** 启动/进入会话页时按最后已读时间重算（覆盖运行期可能漏掉的入站） */
    recompute: function (messages) {
      var next = {};
      (messages || []).forEach(function (message) {
        var session = sessionOf(message);
        if (!session) return;
        var at = new Date(message.timestamp || 0).getTime();
        if (!(lastRead[session] >= at)) {
          next[session] = (next[session] || 0) + 1;
        }
      });
      counts = next;
      persist();
      refreshBadge();
    },

    /** 收到一条入站消息：定向且不是当前打开的会话则累加 */
    onIncoming: function (message, activeSession) {
      var session = sessionOf(message);
      if (!session) return;
      if (session === baseOf(activeSession)) {
        lastRead[session] = Date.now();
        counts[session] = 0;
      } else {
        counts[session] = (counts[session] || 0) + 1;
      }
      persist();
      refreshBadge();
    },

    /** 打开某会话：清空其未读 */
    markRead: function (callsign) {
      var session = baseOf(callsign);
      if (!session) return;
      lastRead[session] = Date.now();
      counts[session] = 0;
      persist();
      refreshBadge();
    },

    /** 某个定向会话的未读数 */
    countOf: function (callsign) {
      return counts[baseOf(callsign)] || 0;
    },

    /** 全部定向会话未读之和（底部 Tab 角标） */
    total: total,

    refreshBadge: refreshBadge,

    /** CW 未读：由 cw.onUnread / cw.unread 更新，入口与「会话」Tab 共用 */
    setCw: function (count) {
      cwCount = Math.max(0, Number(count) || 0);
      refreshCwBadge();
    },
    cwCount: function () { return cwCount; }
  };
})(window);
