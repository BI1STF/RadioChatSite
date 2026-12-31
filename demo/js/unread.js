/* ============================================================
 * RadioChat · 共用 Web 页面
 * unread.js —— 定向会话未读状态
 *
 * 规则：
 *   - 会话标识 = 对方呼号；`ALL` 为群发会话，**不参与**未读统计；
 *   - 最后已读时间由原生持久化（Bridge `chat.unread.get` / `chat.unread.set`），
 *     localStorage 只作兜底与旧数据迁移；未读计数不写入消息数据库；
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
      /* 隐私模式/不透明源下写不进去，忽略即可 */
    }
  }

  function bridgeSupports(method) {
    return !!(RC.bridge && RC.bridge.supports && RC.bridge.supports(method));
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

  /** 规范化已读时间表：只保留基呼号与正数时间戳 */
  function normalizeLastRead(raw) {
    var obj = raw;
    if (typeof raw === "string") {
      var text = raw.trim();
      if (!text) return null;
      try { obj = JSON.parse(text); } catch (e) { return null; }
    }
    if (!obj || typeof obj !== "object" || Object.prototype.toString.call(obj) === "[object Array]") {
      return null;
    }
    var out = {};
    Object.keys(obj).forEach(function (key) {
      var session = baseOf(key);
      var at = Number(obj[key]);
      if (session && isFinite(at) && at > 0) {
        out[session] = Math.max(out[session] || 0, at);
      }
    });
    return out;
  }

  var lastRead = normalizeLastRead(readJson(LAST_READ_KEY, {})) || {};
  var counts = readJson(COUNT_KEY, {});
  var cwCount = 0;
  var initPromise = null;
  var initDone = false;
  var lastMessages = null;
  /** 原生已读状态回来前发生的已读动作，初始化完成后合并 */
  var pendingRead = {};
  /** 当前打开的会话页：null 表示未停留在会话页；空串表示 ALL 广播；其余为私聊基呼号 */
  var activeChatSession = null;

  function persist(syncRemote) {
    writeJson(LAST_READ_KEY, lastRead);
    writeJson(COUNT_KEY, counts);
    if (!syncRemote || !initDone || !bridgeSupports("chat.unread.set")) return;
    RC.bridge
      .call("chat.unread.set", { lastRead: JSON.stringify(lastRead) })
      .catch(function () {});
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

  /** 按 lastRead 重算未读（不等待原生初始化） */
  function recalc(messages) {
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
    persist(false);
    refreshBadge();
  }

  function hasNativeUnread() {
    return bridgeSupports("chat.unread.get");
  }

  function init() {
    if (initPromise) return initPromise;
    if (!hasNativeUnread()) {
      initDone = true;
      initPromise = Promise.resolve();
      if (lastMessages) recalc(lastMessages);
      return initPromise;
    }
    initPromise = RC.bridge.call("chat.unread.get").then(function (res) {
      var raw = res && typeof res.lastRead === "string" ? res.lastRead.trim() : "";
      var remote = raw ? normalizeLastRead(raw) : null;
      if (remote) {
        lastRead = remote;
        Object.keys(pendingRead).forEach(function (session) {
          lastRead[session] = Math.max(lastRead[session] || 0, pendingRead[session]);
        });
        pendingRead = {};
        writeJson(LAST_READ_KEY, lastRead);
      } else if (Object.keys(lastRead).length || Object.keys(pendingRead).length) {
        // 旧版 localStorage 已读记录迁移到原生存储
        Object.keys(pendingRead).forEach(function (session) {
          lastRead[session] = Math.max(lastRead[session] || 0, pendingRead[session]);
        });
        pendingRead = {};
      }
      initDone = true;
      if (raw || Object.keys(lastRead).length) persist(true);
      if (lastMessages) recalc(lastMessages);
      else refreshBadge();
    }).catch(function () {
      // 原生暂不可用：沿用本地兜底，不再阻塞重算
      Object.keys(pendingRead).forEach(function (session) {
        lastRead[session] = Math.max(lastRead[session] || 0, pendingRead[session]);
      });
      pendingRead = {};
      initDone = true;
      persist(false);
      if (lastMessages) recalc(lastMessages);
      else refreshBadge();
    });
    return initPromise;
  }

  RC.unread = {
    /** 启动时读取原生保存的最后已读时间；失败时退回本地缓存 */
    init: init,

    /** 记一条已读时间：原生初始化完成前先暂存，完成后合并写回 */
    _touchRead: function (session, at) {
      lastRead[session] = at;
      if (!initDone) pendingRead[session] = Math.max(pendingRead[session] || 0, at);
    },

    /** 启动/进入会话页时按最后已读时间重算（覆盖运行期可能漏掉的入站） */
    recompute: function (messages) {
      lastMessages = messages || [];
      if (!initDone) return;
      recalc(lastMessages);
    },

    /** 会话页挂载/离开时记录当前会话（null = 未停留在会话页），供全局未读与提示判断 */
    setActiveSession: function (session) {
      activeChatSession = session == null ? null : baseOf(session);
    },

    /** 收到一条入站消息：定向且不是当前打开的会话则累加 */
    onIncoming: function (message, explicitActiveSession) {
      var session = sessionOf(message);
      if (!session) return;
      var viewing = arguments.length > 1 ? explicitActiveSession : activeChatSession;
      var touchedRead = false;
      if (viewing !== null && session === baseOf(viewing)) {
        RC.unread._touchRead(session, Date.now());
        counts[session] = 0;
        touchedRead = true;
      } else {
        counts[session] = (counts[session] || 0) + 1;
      }
      persist(touchedRead);
      refreshBadge();
    },

    /** 打开某会话：清空其未读 */
    markRead: function (callsign) {
      var session = baseOf(callsign);
      if (!session) return;
      RC.unread._touchRead(session, Date.now());
      counts[session] = 0;
      persist(true);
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
