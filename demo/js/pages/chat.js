/* ============================================================
 * RadioChat · 共用 Web 页面
 * pages/chat.js —— 会话页（Tab 首页）+ 位置确认 Sheet
 *
 * 页面只声明「我是谁、内容是什么」，状态栏 / 导航栏 / Tab 栏 / 浮层由骨架渲染。
 * 说明：PTT 长按手势与实时语音直通属原生职责（见 web-ui-shell 规格 D1），
 *       Web 侧仅演示交互外观并通过 voice.onState 镜像收发状态。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  // 本台位置：用于位置气泡的相对方位/距离；由 station.list 懒加载


  // 消息状态 → 图标（与 ChatViewModel 的 pending/encoding/transmitting/sent/acked/failed 对齐）
  var STATUS_META = {
    pending: { icon: "clock", cls: "" },
    encoding: { icon: "refresh", cls: "is-transmitting" },
    transmitting: { icon: "send", cls: "is-transmitting" },
    sent: { icon: "check", cls: "" },
    awaitingAck: { icon: "refresh", cls: "is-awaiting" },
    acked: { icon: "check", cls: "is-acked" },
    failed: { icon: "alert", cls: "is-failed" }
  };

  /** 定向消息重发等待（秒）：与原生 ackRetryWaits 一致（30/60/90/120） */
  var RETRY_WAITS = [30, 60, 90, 120];

  /** 重发截止时间（消息 id → 毫秒时间戳）；只在当前页面实例内有效 */
  var retryDeadlines = {};
  /** 图片进度（消息 id → 0...1）；接收中没有消息 id，单独展示 */
  var imageProgress = {};
  /** 正在接收的渐进预览（sstv.onProgress 的 mediaUrl 载荷） */
  var rxPreview = null;
  /** 接收预览浮层：updateLivePreview 在外层，必须是模块级变量 */
  var livePreview = null;
  /** 上一张图片完成的时间戳：用于过滤完成之后才到的行进度事件 */
  var rxDoneAt = 0;
  /** 静默计时器：收不到新的接收事件就收拾残留的提示条与预览 */
  var rxIdleTimer = null;

  function statusIcon(status) {
    // 等待确认不用图标：气泡下方单独显示「x 秒后重发」倒计时
    if (status === "awaitingAck") return "";
    var meta = STATUS_META[status] || STATUS_META.pending;
    return '<span class="status-icon ' + meta.cls + '">' + U.icon(meta.icon, 13) + "</span>";
  }

  /** 倒计时文案：已知下次重发时间显示秒数，未知（历史消息）只显示等待确认 */
  function retryText(deadline) {
    if (!deadline) return RC.i18n.t("chat.status.awaiting_ack");
    var seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    // 到点还没等到原生事件：先退回「等待确认」，避免一直停在 0 秒
    if (seconds <= 0) return RC.i18n.t("chat.status.awaiting_ack");
    return RC.i18n.t("chat.status.retry_in", { seconds: seconds });
  }

  /** 定向消息等待确认时，在气泡下方显示重发倒计时 */
  function retryHtml(message) {
    if (message.direction !== "tx" || message.status !== "awaitingAck") return "";
    var deadline = retryDeadlines[message.id];
    return '<div class="bubble-retry" data-retry-id="' + message.id + '"' +
      (deadline ? ' data-deadline="' + deadline + '"' : "") + ">" +
      '<span class="bubble-retry-dot"></span>' +
      '<span class="bubble-retry-text">' + U.esc(retryText(deadline)) + "</span></div>";
  }

  /** 收件人展示：ALL 视为群发 */
  function isBroadcast(message) {
    var target = (message && message.addressee ? message.addressee : "ALL").toUpperCase();
    return target === "ALL";
  }

  /** 位置内容：经纬度必展示；后半段（APRS comment / 地名）存在时作为名称展示 */
  function parsePositionContent(content) {
    var matched = /Position:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)(?:\s*[·|]\s*(.+))?/.exec(content || "");
    if (!matched) return { coord: null, name: "" };
    return {
      coord: { lat: parseFloat(matched[1]), lon: parseFloat(matched[2]) },
      name: (matched[3] || "").trim()
    };
  }

  function positionHtml(message) {
    var parsed = parsePositionContent(message.content);
    var coordText = parsed.coord
      ? parsed.coord.lat.toFixed(4) + ", " + parsed.coord.lon.toFixed(4)
      : RC.i18n.t("input.location.unavailable");
    return '<div class="bubble-position">' +
      '<span class="position-icon">' + U.icon("locationFill", 16) + "</span>" +
      '<div class="position-main">' +
        (parsed.name
          ? '<div class="position-name">' + U.esc(parsed.name) + "</div>"
          : "") +
        '<div class="position-coord">' + U.esc(coordText) + "</div>" +
      "</div></div>";
  }

  /** 反馈内容映射：1 收到 / 2 赞 / 3 踩 / 其它按未知展示 */
  function reactionText(code) {
    if (code === 1) return U.esc(RC.i18n.t("chat.react.received"));
    if (code === 2) return "👍";
    if (code === 3) return "👎";
    return U.esc(RC.i18n.t("chat.react.unknown"));
  }

  /** 气泡下方反馈：每位反馈者一行，按更新时间升序 */
  function reactionsHtml(message) {
    var list = message.reactions || [];
    if (!list.length) return "";
    return '<div class="bubble-reactions">' +
      list.slice().sort(function (a, b) {
        return String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
      }).map(function (item) {
        return '<div class="reaction-line">' +
          U.esc(item.reactor || "") + " " + reactionText(item.code) + "</div>";
      }).join("") + "</div>";
  }

  /** UTF-8 字节数（APRS 正文上限 67 字节） */
  function utf8Bytes(text) {
    var bytes = 0;
    for (var i = 0; i < text.length; i += 1) {
      var code = text.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; i += 1; }
      else bytes += 3;
    }
    return bytes;
  }

  /** 图片模式显示名（原生模式 id 无文案时原样展示） */
  function modeLabel(mode) {
    if (!mode) return RC.i18n.t("sstv.mode.auto");
    var key = "sstv.mode." + mode;
    var text = RC.i18n.t(key);
    return text === key ? mode : text;
  }

  /** 图片消息气泡：缩略图、模式、收发进度、不完整覆盖、已删除占位 */
  function imageBubbleHtml(message) {
    var deleted = message.imageDeleted || !message.mediaUrl;
    if (deleted) {
      return '<div class="bubble-image is-missing">' +
        '<div class="image-missing-icon">' + U.icon("image", 26) + "</div>" +
        '<div class="image-missing-text">' + U.esc(RC.i18n.t("sstv.image.deleted")) + "</div>" +
        "</div>";
    }
    var progress = imageProgress[message.id];
    var active = message.status === "encoding" || message.status === "transmitting";
    var percent = progress == null ? 0 : Math.round(progress * 100);
    return '<div class="bubble-image" data-image-id="' + message.id + '">' +
      '<img class="bubble-image-img" src="' + U.esc(message.mediaUrl) + '" alt="" ' +
        'onload="var s=this.closest(\'.chat-scroll\');if(s)s.scrollTop=s.scrollHeight;" ' +
        'onerror="this.style.display=\'none\';this.parentNode.classList.add(\'is-missing\');">' +
      (message.imageComplete === false
        ? '<div class="image-incomplete">' + U.esc(RC.i18n.t("sstv.image.incomplete")) + "</div>"
        : "") +
      (active
        ? '<div class="image-progress"><span style="width:' + percent + '%"></span>' +
          '<b>' + percent + "%</b></div>"
        : "") +
      '<div class="image-meta">' + U.esc(modeLabel(message.sstvMode)) + "</div>" +
      "</div>";
  }

  /** 接收中的渐进图片：从 VIS 头开始显示，按行刷新 */
  function rxPreviewHtml() {
    if (!rxPreview || !rxPreview.mediaUrl) return "";
    var percent = Math.round((rxPreview.progress || 0) * 100);
    var label = rxPreview.complete === false
      ? RC.i18n.t("sstv.image.incomplete")
      : RC.i18n.t("sstv.progress.receiving", { percent: percent });
    var key = "sstv.mode." + (rxPreview.mode || "");
    var modeText = RC.i18n.t(key);
    if (modeText === key) modeText = rxPreview.mode || "";
    return '<div class="bubble-row rx sstv-live" data-live="1">' +
      '<div class="bubble-stack">' +
        '<div class="bubble-callsign">' + U.esc(label) + "</div>" +
        '<div class="bubble-line"><div class="bubble bubble-rx bubble-image-wrap">' +
          '<div class="bubble-image">' +
            '<img src="' + U.esc(rxPreview.mediaUrl) + '" alt="" ' +
              'onload="var s=this.closest(\'.chat-scroll\');if(s)s.scrollTop=s.scrollHeight;">' +
            (rxPreview.complete === false
              ? '<div class="image-incomplete">' + U.esc(RC.i18n.t("sstv.image.incomplete")) + "</div>"
              : "") +
            '<div class="image-progress"><span style="width:' + percent + '%"></span>' +
              '<b>' + percent + "%</b></div>" +
            '<div class="image-meta">' + U.esc(modeText) + "</div>" +
          "</div>" +
        "</div></div>" +
      "</div></div>";
  }

  /**
   * 接收中预览就地刷新：只改图片、进度条和文案。
   * 之前每来一次预览事件就 render() 重绘整个消息流，会把所有气泡重建、
   * 图片重新解码，界面会持续闪烁。
   * 返回 false 表示当前没有可复用的预览节点，调用方需要重建。
   */
  function updateLivePreview() {
    if (!rxPreview || !rxPreview.mediaUrl) return false;
    livePreview.style.display = "";
    var img = livePreview.querySelector("img");
    if (img && img.getAttribute("src") !== rxPreview.mediaUrl) {
      img.setAttribute("src", rxPreview.mediaUrl);
    }
    var percent = Math.round((rxPreview.progress || 0) * 100);
    var bar = livePreview.querySelector(".chat-live-bar span");
    if (bar) bar.style.width = percent + "%";
    var meta = livePreview.querySelector(".chat-live-meta");
    if (meta) {
      meta.textContent = modeLabel(rxPreview.mode) + " · " + percent + "%";
    }
    return true;
  }

  /** 名片消息 → 名片卡片（头像、昵称、呼号、保存动作） */
  function cardHtml(message) {
    var contact = RC.contacts.cardContact(message);
    var name = RC.contacts.displayName(contact, contact.callsign);
    // 用完整台站（含 SSID）判断“是不是自己”：同基呼号、不同 SSID 的对端也要能保存；
    // 已保存过的联系人不再重复展示保存按钮。
    var cardStation = String(contact.callsign || "").trim().toUpperCase();
    var ownStationKey = String(ownStation || "").trim().toUpperCase();
    var alreadySaved = !!RC.contacts.get(cardStation).saved;
    var canSave = message.direction === "rx" &&
      cardStation &&
      cardStation !== ownStationKey &&
      !alreadySaved;
    return '<div class="card-bubble">' +
      '<div class="card-bubble-head">' +
        RC.contacts.avatarHtml(contact, "md", "card-bubble-avatar") +
        '<div class="card-bubble-main">' +
          '<div class="card-bubble-name">' + U.esc(name) + "</div>" +
          '<div class="card-bubble-callsign">' + U.esc(contact.callsign) + "</div>" +
          '<div class="card-bubble-label">' + U.esc(RC.i18n.t("cards.bubble.label")) + "</div>" +
        "</div>" +
      "</div>" +
      (canSave
        ? '<button class="rc-btn rc-btn-primary rc-btn-block card-save" data-callsign="' +
          U.esc(contact.callsign) + '">' + U.esc(RC.i18n.t("cards.bubble.save")) + "</button>"
        : "") +
    "</div>";
  }

  // 长文本分片：单片载荷 51 字节（67 字节文本上限 - 16 字节分片头），最多 5 片
  var FRAGMENT_PAYLOAD_BYTES = 51;
  var MAX_FRAGMENTS = 5;
  var MAX_TOTAL_BYTES = FRAGMENT_PAYLOAD_BYTES * MAX_FRAGMENTS;
  var FRAGMENT_RE = /^RC1 F (\d{5}) (\d+)\/(\d+) ([\s\S]*)$/;

  /** 解析发送侧的分片文本（接收侧由原生重组，不会出现分片气泡） */
  function parseFragment(content) {
    var matched = FRAGMENT_RE.exec(content || "");
    if (!matched) return null;
    return {
      groupId: matched[1],
      seq: Number(matched[2]),
      total: Number(matched[3]),
      payload: matched[4]
    };
  }

  /** 按字符边界估算需要几片（与原生分片规则一致） */
  function fragmentCount(text) {
    if (!text) return 0;
    var bytes = 0;
    var count = 1;
    for (var i = 0; i < text.length; i += 1) {
      var code = text.charCodeAt(i);
      var size = code < 0x80 ? 1 : code < 0x800 ? 2 : (code >= 0xd800 && code <= 0xdbff) ? 4 : 3;
      if (size === 4) i += 1;
      if (bytes + size > FRAGMENT_PAYLOAD_BYTES) {
        count += 1;
        bytes = 0;
      }
      bytes += size;
    }
    return count;
  }

  /** 发送侧分片组的键：同一会话 + 同一组 ID 合并成一条气泡 */
  function fragmentKeyOf(message) {
    if (message.direction !== "tx") return "";
    var fragment = parseFragment(message.content);
    return fragment ? (message.addressee || "ALL") + "|" + fragment.groupId : "";
  }

  /** 把消息流按分片组合并成渲染项 */
  function renderItems(list) {
    var items = [];
    var seen = {};
    list.forEach(function (message) {
      var key = fragmentKeyOf(message);
      if (!key) {
        items.push({ kind: "message", message: message });
        return;
      }
      if (seen[key]) return;
      seen[key] = true;
      var group = list.filter(function (m) { return fragmentKeyOf(m) === key; });
      group.sort(function (a, b) {
        var fa = parseFragment(a.content) || {};
        var fb = parseFragment(b.content) || {};
        return (fa.seq || 0) - (fb.seq || 0);
      });
      items.push({ kind: "fragments", key: key, messages: group });
    });
    return items;
  }

  /** 分片组气泡：正文合并成一条，状态按整组聚合，未收齐时显示逐片进度 */
  function fragmentGroupHtml(group) {
    var first = group[0];
    var fragments = group
      .map(function (m) { return parseFragment(m.content); })
      .filter(Boolean)
      .sort(function (a, b) { return a.seq - b.seq; });
    var text = fragments.map(function (f) { return f.payload; }).join("");
    var done = group.filter(function (m) {
      return m.status === "acked" || m.status === "sent";
    }).length;
    var failed = group.filter(function (m) { return m.status === "failed"; }).length;
    var allDone = done === group.length;

    // 整组聚合状态：全部送达显示对勾；有失败显示感叹号；否则气泡下方显示进度
    var status = allDone ? statusIcon("acked") : failed ? statusIcon("failed") : "";
    var side =
      '<div class="bubble-side">' +
      '<span class="bubble-side-line">' + U.fmtTimeWithDate(first.timestamp, false) + status + "</span>" +
      "</div>";

    var pill = "";
    if (!allDone) {
      var deadline = null;
      group.forEach(function (m) {
        var value = retryDeadlines[m.id];
        if (value && (deadline === null || value < deadline)) deadline = value;
      });
      var tail = failed
        ? RC.i18n.t("chat.fragment.failed", { count: failed })
        : retryText(deadline);
      pill =
        '<div class="bubble-retry bubble-fragment-status"' +
        (deadline ? ' data-deadline="' + deadline + '"' : "") + ">" +
        '<span class="bubble-retry-dot"></span>' +
        '<span class="bubble-fragment-progress">' +
        U.esc(RC.i18n.t("chat.fragment.progress", { done: done, total: group.length })) +
        "</span><span class=\"bubble-fragment-sep\"> · </span>" +
        '<span class="bubble-retry-text">' + U.esc(tail) + "</span></div>";
    }

    return (
      '<div class="bubble-row tx" data-id="' + first.id + '" data-fragment-group="' +
      U.esc(fragmentKeyOf(first)) + '">' +
      '<div class="bubble-stack">' +
      (showTxTarget && first.addressee && first.addressee !== "ALL"
        ? '<div class="bubble-target">' +
          U.esc(RC.i18n.t("chat.bubble.target", { callsign: txTargetText(first.addressee) })) + "</div>"
        : "") +
      '<div class="bubble-line">' +
      '<div class="bubble bubble-tx' + (first.via === "gateway" ? " bubble-gateway" : "") +
      '"><div class="bubble-text">' + U.esc(text) + "</div></div>" +
      side +
      "</div>" + pill +
      "</div></div>"
    );
  }

  /** 设备图标索引：完整呼号 -> { table, code }，来自 contact.devices */
  var deviceSymbols = {};

  /** 收信气泡头部：昵称与呼号之间的设备 APRS 图标（无底色、不撑高行） */
  function deviceIconHtml(message) {
    var full = normCallsign(message.callsign);
    if (full.indexOf("-") <= 0) return "";
    var symbol = deviceSymbols[full];
    if (!symbol || !symbol.code) return "";
    return '<span class="bubble-device-icon" role="img" aria-label="' +
      U.esc(RC.i18n.t("chat.device.badge", { callsign: full })) + '" ' +
      'data-symbol-table="' + U.esc(symbol.table || "/") + '" ' +
      'data-symbol-code="' + U.esc(symbol.code) + '"></span>';
  }

  /** 单条消息 → 气泡 HTML（文本 / 位置 / 名片各按内容展示）。
   *  昵称在气泡上方、时间在气泡侧面，气泡里只放内容本身。 */
  function bubbleHtml(message) {
    var tx = message.direction === "tx";
    var isPosition = message.messageType === "position";
    var isCard = message.messageType === "card";
    var isImage = message.messageType === "image";
    var cls = "bubble " + (tx ? "bubble-tx" : "bubble-rx") +
      (tx && message.via === "gateway" ? " bubble-gateway" : "") +
      (isCard ? " bubble-card" : "") + (isImage ? " bubble-image-wrap" : "");
    var contact = tx ? null : RC.contacts.get(message.callsign);
    var displayName = tx ? "" : RC.contacts.displayName(contact, message.callsign);
    var showSubCallsign = !tx && contact && !!contact.nickname;
    // 只有第三方 APRS 来源才显示徽标；RadioChat 自己的消息不带
    var isAprs = (message.origin || "aprs") === "aprs";

    // 发送侧的长文本分片：显示载荷本身，右上角标出「第几片/共几片」
    var fragment = tx ? parseFragment(message.content) : null;
    var inner = isImage
      ? imageBubbleHtml(message)
      : isCard
      ? cardHtml(message)
      : isPosition
        ? positionHtml(message)
        : '<div class="bubble-text">' + U.esc(fragment ? fragment.payload : message.content) + "</div>" +
          (fragment
            ? '<span class="bubble-fragment">' + fragment.seq + "/" + fragment.total + "</span>"
            : "");

    var deviceIcon = deviceIconHtml(message);
    var stack =
      '<div class="bubble-stack">' +
      (tx && showTxTarget && message.addressee && message.addressee !== "ALL"
        ? '<div class="bubble-target">' +
          U.esc(RC.i18n.t("chat.bubble.target", { callsign: txTargetText(message.addressee) })) + "</div>"
        : "") +
      (tx ? "" :
        '<div class="bubble-callsign">' + U.esc(displayName) + deviceIcon +
        (showSubCallsign
          ? (deviceIcon ? "" : " ") + '<span class="bubble-callsign-sub">' +
            U.esc(message.callsign) + "</span>"
          : "") +
        (isBroadcast(message)
          ? ""
          : ' <span class="bubble-private">' + U.esc(RC.i18n.t("chat.private_badge")) + "</span>") +
        "</div>") +
      '<div class="bubble-line">' +
        '<div class="' + cls + '">' + inner + "</div>" +
        sideHtml(message, tx, isAprs) +
      "</div>" +
      retryHtml(message) +
      reactionsHtml(message) +
      "</div>";
    var avatar = tx ? "" : RC.contacts.avatarHtml(contact, "sm", "bubble-avatar");

    return (
      '<div class="bubble-row ' + (tx ? "tx" : "rx") + '" data-id="' + message.id + '">' +
      avatar + stack + "</div>"
    );
  }

  /** 气泡右侧（发送方为左侧）的时间、通道徽标与反馈入口 */
  function sideHtml(message, tx, isAprs) {
    var canReact = !tx && !!message.remoteId;
    return (
      '<div class="bubble-side">' +
      '<span class="bubble-side-line">' +
      (isAprs ? '<span class="bubble-aprs">APRS</span>' : "") +
      U.fmtTimeWithDate(message.timestamp, false) +
      statusIcon(message.status) + "</span>" +
      (canReact
        ? '<button class="bubble-react" title="' + U.esc(RC.i18n.t("chat.react.open")) +
          '" aria-label="' + U.esc(RC.i18n.t("chat.react.open")) + '">' +
          U.icon("smile", 14) + "</button>"
        : "") +
      "</div>"
    );
  }

  /**
   * 当前会话的对方呼号（基呼号，不含 SSID）；空串表示 ALL 群发会话。
   * 通讯录按基呼号合并（同一台站换 SSID 仍是一个人），会话也按它归属。
   */
  var activeSession = "";
  /** 会话入口传进来的原始呼号：手动添加的联系人可能带 SSID，发送时优先用它 */
  var activeTarget = "";
  /** 同一会话里出现过多个发送目标时，在发送气泡上标出「发往哪台台站」 */
  var showTxTarget = false;
  /** 发送目标 → 台站备注：气泡目标行显示「呼号 · 备注」 */
  var txTargetNotes = {};

  /** 气泡目标行文案：呼号 + 该台站的备注 */
  function txTargetText(callsign) {
    var full = normCallsign(callsign);
    var note = txTargetNotes[full] || "";
    return note ? full + " · " + note : full;
  }
  /** 本机完整呼号（含 SSID），名片气泡用它判断「这是本机名片」 */
  var ownStation = "";

  function normCallsign(value) {
    return String(value || "").trim().toUpperCase();
  }

  /** 基呼号：去掉 `-SSID` */
  function baseCallsign(value) {
    return normCallsign(value).split("-")[0];
  }

  /** 两位补零（Android 7 的 WebView 没有 String.padStart） */
  function pad2(value) {
    return (value < 10 ? "0" : "") + value;
  }

  /** 自然日序号差：0 今天、1 昨天、其余为过去天数 */
  function dayDiff(date) {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return Math.round((today - day) / 86400000);
  }

  /** 同一天的分组键 */
  function dayKey(iso) {
    var date = new Date(iso);
    return date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
  }

  /**
   * 居中时间条，对齐微信：
   * 今天只显示时分；昨天、今年内、跨年分别带上日期。
   */
  function fmtStamp(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    var time = pad2(date.getHours()) + ":" + pad2(date.getMinutes());
    var diff = dayDiff(date);
    if (diff === 0) return time;
    if (diff === 1) return RC.i18n.t("chat.time.yesterday", { time: time });
    if (date.getFullYear() === new Date().getFullYear()) {
      return RC.i18n.t("chat.time.md", {
        month: date.getMonth() + 1,
        day: date.getDate(),
        time: time
      });
    }
    return RC.i18n.t("chat.time.ymd", {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      time: time
    });
  }

  /** 是否属于当前会话（收信看发信人，发信看收件人；都按基呼号比较） */
  function inSession(message) {
    if (!activeSession) {
      // ALL 会话：只展示群发消息（定向消息归到各自的私聊里，与微信一致）
      return (message.addressee || "ALL").toUpperCase() === "ALL";
    }
    if (message.direction === "rx") {
      // 群发消息只进广播会话（规格：定向会话不展示 ALL 消息）
      if ((message.addressee || "ALL").toUpperCase() === "ALL") return false;
      return baseCallsign(message.callsign) === activeSession;
    }
    return baseCallsign(message.addressee) === activeSession;
  }

  RC.shell.register({
    id: "chat",
    tab: "chat",
    icon: "chat",
    fixed: true, // 页面自行管理滚动：消息流滚动 + 底部输入栏固定

    title: function () {
      if (!activeSession) return RC.i18n.t("chat.session.all");
      var contact = RC.contacts.get(activeSession);
      return RC.contacts.displayName(contact, activeSession);
    },
    subtitle: function () {
      // 广播频道用「所有台站可见」区分，私聊显示对方完整呼号（频率对聊天没有信息量）
      if (!activeSession) return RC.i18n.t("chat.session.all_hint");
      return RC.i18n.t("chat.session.private_hint", {
        callsign: activeTarget || activeSession
      });
    },

    /** 点顶栏状态灯：数字链路显示链路状态；音频模式未守听时提示麦克风不可用 */
    onLedClick: function (ctx) {
      if (RC.shell.isLinkMode()) {
        var state = RC.shell.station().linkState || "disconnected";
        ctx.alert({
          title: RC.i18n.t("device.connection"),
          message: RC.i18n.t("chat.link.message", {
            status: RC.i18n.t("settings.link.status." + state)
          }),
          actions: [
            { text: RC.i18n.t("chat.mic.unavailable.ok") },
            {
              text: RC.i18n.t("device.title"),
              primary: true,
              onClick: function () { ctx.navigate("device"); }
            }
          ]
        });
        return;
      }
      if (RC.shell.station().listening) return;
      ctx.alert({
        title: RC.i18n.t("chat.mic.unavailable.title"),
        message: RC.i18n.t("chat.mic.unavailable.message"),
        actions: [
          { text: RC.i18n.t("chat.mic.unavailable.ok") },
          {
            text: RC.i18n.t("chat.mic.unavailable.grant"),
            primary: true,
            onClick: function () {
              ctx.bridge.call("voice.requestPermission").catch(function () {});
              // 权限结果由系统异步返回：在用户操作后的一段时间内多次重新拉取守听状态
              [300, 1000, 2200, 4000, 6000].forEach(function (delay) {
                setTimeout(function () {
                  if (RC.shell.refreshStatus) RC.shell.refreshStatus();
                }, delay);
              });
            }
          }
        ]
      });
    },

    actions: function (ctx) {
      return [
        {
          icon: "image",
          title: RC.i18n.t("sstv.history.title"),
          onClick: function () { ctx.navigate("image-history"); }
        },
        {
          icon: "doc",
          title: RC.i18n.t("phrases.title"),
          // 快捷短语在私聊会话里也要发给对方，收件人随页面参数传下去
          onClick: function () { ctx.navigate("phrases"); }
        },
        {
          icon: "refresh",
          title: RC.i18n.t("web.action.foreground"),
          onClick: function () {
            ctx.refresh();
            ctx.toast(RC.i18n.t("web.toast.refreshed"));
          }
        }
      ];
    },

    mount: function (ctx) {
      var messages = [];
      var activeLinkMode = "audio";
      // 本实例的会话呼号：发送时只认它，避免全局状态被其它实例/页面切走
      var session = normCallsign(ctx.params && ctx.params.callsign);
      // 页面卸载后异步回调仍可能到达：用 alive 挡住过期页面改写全局会话
      var alive = true;
      activeTarget = session;
      activeSession = baseCallsign(session);
      // 当前会话是发送目标的唯一来源：广播会 enter("")，私聊记录带 SSID 的目标
      RC.session.enter(session, RC.session.resolve(messages, session));
      if (activeSession) RC.unread.markRead(activeSession);

      // 同一联系人的台站列表：只有多台台站时才显示切换条
      var sessionDevices = [];
      // 台站切换条：避免发送目标藏在导航栏副标题里被截断
      var targetBar = U.el("button", { class: "chat-targetbar", type: "button" });
      targetBar.style.display = "none";

      function pickTarget(value) {
        if (!value) return;
        activeTarget = value;
        RC.session.setTarget(value);
        RC.shell.updateNav();
        renderTargetBar();
      }

      function renderTargetBar() {
        if (!alive || !activeSession || sessionDevices.length < 2) {
          targetBar.style.display = "none";
          return;
        }
        var current = RC.session.target() || activeTarget || activeSession;
        var note = "";
        sessionDevices.forEach(function (device) {
          if (device.callsign === current) note = device.note || "";
        });
        var target = note ? current + " · " + note : current;
        targetBar.innerHTML =
          '<span class="chat-targetbar-icon">' + U.icon("antenna", 15) + "</span>" +
          '<span class="chat-targetbar-text">' +
            U.esc(RC.i18n.t("chat.target.sending_to", { target: target })) + "</span>" +
          '<span class="chat-targetbar-action">' +
            U.esc(RC.i18n.t("chat.target.change")) + "</span>";
        targetBar.style.display = "";
      }

      targetBar.addEventListener("click", function () {
        ctx.openSheet("chat-target", {
          base: activeSession,
          current: RC.session.target(),
          onPick: pickTarget
        });
      });

      function loadTargets() {
        if (!activeSession) return;
        ctx.bridge.call("contact.devices", { callsign: activeSession }).then(function (res) {
          if (!alive) return;
          sessionDevices = (res && res.devices) || [];
          // 记录台站备注与图标：气泡目标行显示「呼号 · 备注」，头像右下角显示设备图标
          txTargetNotes = {};
          deviceSymbols = {};
          sessionDevices.forEach(function (device) {
            var full = normCallsign(device.callsign);
            if (device.note) txTargetNotes[full] = device.note;
            if (device.symbolCode) {
              deviceSymbols[full] = {
                table: device.symbolTable || "/",
                code: device.symbolCode
              };
            }
          });
          renderTargetBar();
          render();
        }).catch(function () {});
      }

      var voiceTimer = null;

      var page = U.el("div", { class: "chat-page" });
      var scroll = U.el("div", { class: "chat-scroll" });
      var voicebar = U.el("div", { class: "chat-voicebar" });
      var toolbar = U.el("div", { class: "chat-toolbar" });
      var hud = U.el("div", { class: "voice-hud" });
      hud.style.display = "none";
      // 字数 / 分片提示：贴在输入栏上方，随输入实时更新
      var inputHint = U.el("div", { class: "chat-input-hint" });
      inputHint.style.display = "none";
      // 对端语音提示条：收到 voice.onPeer(speaking) 时显示
      var peerHint = U.el("div", { class: "voice-peer-hint" });
      peerHint.style.display = "none";
      // 接收图片时的进度提示条
      var imageHint = U.el("div", { class: "chat-image-hint" });
      imageHint.style.display = "none";
      // 桌面端发送占线提示条
      var desktopBusyHint = U.el("div", { class: "chat-desktop-busy-hint" });
      desktopBusyHint.style.display = "none";
      desktopBusyHint.textContent = RC.i18n.t("desktop.busy.fromDesktop");
      var remoteSending = false;

      // 接收中预览浮层：固定在输入框上方，不随消息列表滚动，
      // 保证「一边收一边逐行长出来」始终可见
      livePreview = U.el("div", { class: "chat-live-preview" });
      livePreview.style.display = "none";
      livePreview.innerHTML =
        '<div class="chat-live-card">' +
          '<img alt="">' +
          '<div class="chat-live-bar"><span></span></div>' +
          '<div class="chat-live-meta"></div>' +
        '</div>';

      voicebar.style.display = "none";
      U.append(page, [targetBar, scroll, voicebar, peerHint, imageHint, desktopBusyHint, inputHint, toolbar, hud, livePreview]);

      // ---------------------- 输入工具栏 ----------------------

      var input = U.el("input", {
        class: "rc-input",
        type: "text",
        placeholder: RC.i18n.t("input.placeholder")
      });
      var imageBtn = U.el("button", {
        class: "chat-toolbtn",
        title: RC.i18n.t("sstv.input.image"),
        html: U.icon("image", 20)
      });
      var locationBtn = U.el("button", {
        class: "chat-toolbtn chat-location",
        title: RC.i18n.t("input.send_position"),
        html: U.icon("location", 20)
      });
      var micBtn = U.el("button", {
        class: "chat-toolbtn",
        title: RC.i18n.t("ptt.hold"),
        html: U.icon("mic", 20)
      });
      var sendBtn = U.el("button", {
        class: "chat-send",
        html: U.icon("send", 18),
        disabled: "disabled"
      });
      var imageAvailable = RC.bridge.supportsCapability
        ? RC.bridge.supportsCapability("sstv.image")
        : (RC.bridge.supports("chat.sendImage") && RC.bridge.supports("media.pickImage"));
      function audioLinkAvailable() {
        return (activeLinkMode || "audio") === "audio";
      }
      /** SSTV 图片与语音 PTT 只在音频线链路可用；APRS 网关 / KISS / 泉盛等无音频回路链路直接隐藏入口 */
      function syncImageEntry() {
        if (!audioLinkAvailable()) {
          imageBtn.style.display = "none";
          micBtn.style.display = "none";
          voicebar.style.display = "none";
          return;
        }
        micBtn.style.display = "";
        if (!imageAvailable) {
          imageBtn.style.display = "none";
          return;
        }
        imageBtn.style.display = "";
        if (!remoteSending) imageBtn.removeAttribute("disabled");
        imageBtn.title = RC.i18n.t("sstv.input.image");
      }
      syncImageEntry();
      U.append(toolbar, [input, imageBtn, locationBtn, micBtn, sendBtn]);

      // 超长提示只在「刚变为超长」时弹一次，避免每敲一个字刷一堆 toast
      var tooLongShown = false;

      /** 输入框下方状态：单条 67 字节；超过后按 51 字节一片、最多 5 片 */
      function syncSendState() {
        var text = input.value.trim();
        var bytes = utf8Bytes(text);
        var fragments = fragmentCount(text);
        var tooLong = bytes > MAX_TOTAL_BYTES || fragments > MAX_FRAGMENTS;

        if (text && !tooLong && !remoteSending) sendBtn.removeAttribute("disabled");
        else sendBtn.setAttribute("disabled", "disabled");

        if (!text) {
          inputHint.style.display = "none";
        } else {
          inputHint.style.display = "";
          inputHint.className = "chat-input-hint" +
            (tooLong ? " is-over" : bytes > 67 ? " is-fragments" : "");
          inputHint.textContent = tooLong
            ? RC.i18n.t("chat.input.over_limit", { count: MAX_FRAGMENTS })
            : bytes > 67
              ? RC.i18n.t("chat.input.fragments", { count: fragments })
              : RC.i18n.t("chat.input.counter", { used: bytes, limit: 67 });
        }

        if (tooLong && !tooLongShown) {
          ctx.toast(RC.i18n.t("chat.input.over_limit", { count: MAX_FRAGMENTS }));
        }
        tooLongShown = tooLong;
      }
      input.addEventListener("input", syncSendState);
      /** 桌面端占用链路时禁用手机端发送类入口并展示提示 */
      function setRemoteSending(active) {
        if (remoteSending === active) return;
        remoteSending = active;
        desktopBusyHint.style.display = active ? "" : "none";
        [locationBtn, micBtn].forEach(function (btn) {
          if (!btn) return;
          if (active) btn.setAttribute("disabled", "disabled");
          else btn.removeAttribute("disabled");
        });
        syncImageEntry();
        var pttBtn = page.querySelector(".ptt");
        if (pttBtn) {
          if (active) pttBtn.setAttribute("disabled", "disabled");
          else pttBtn.removeAttribute("disabled");
        }
        syncSendState();
      }


      // ---------------------- 语音条（PTT 演示） ----------------------

      var ptt = U.el("button", {
        class: "ptt",
        html: U.icon("mic", 18) + "<span>" + U.esc(RC.i18n.t("ptt.hold")) + "</span>"
      });
      U.append(voicebar, [ptt]);
      voicebar.style.flexDirection = "column";
      voicebar.style.alignItems = "stretch";
      voicebar.style.gap = "8px";

      var pttState = "idle";
      var pttStart = 0;
      var voiceState = "idle"; // idle | starting | active

      function pttLabel(state) {
        return state === "cancelling" ? RC.i18n.t("ptt.cancel")
          : state === "pressed" ? RC.i18n.t("ptt.release")
          : RC.i18n.t("ptt.hold");
      }

      function paintPtt(state) {
        pttState = state;
        ptt.className = "ptt" + (state === "pressed" ? " is-pressed" : "") +
          (state === "cancelling" ? " is-cancelling" : "");
        ptt.innerHTML = U.icon("mic", 18) + "<span>" + U.esc(pttLabel(state)) + "</span>";
      }

      /** 开始语音直通；失败时回滚视觉状态并提示原因 */
      function startVoice() {
        if (voiceState !== "idle") return;
        voiceState = "starting";
        ctx.bridge.call("voice.start").then(function () {
          if (voiceState === "starting") voiceState = "active";
        }).catch(function (err) {
          if (voiceState !== "starting") return;
          voiceState = "idle";
          paintPtt("idle");
          hideHud();
          RC.shell.updateStation({ led: "idle" });
          ctx.toast(err.message || err.code);
        });
      }

      /** 结束语音直通：cancel=true 时丢弃本次录音 */
      function stopVoice(cancel) {
        if (voiceState === "idle") return;
        voiceState = "idle";
        ctx.bridge.call(cancel ? "voice.cancel" : "voice.stop").catch(function () {});
      }

      function showHud() {
        hud.style.display = "block";
        hud.innerHTML =
          '<div class="hud-timer">00:00</div>' +
          '<div class="waveform">' +
          Array.apply(null, { length: 20 }).map(function () {
            return "<i style='height:6px'></i>";
          }).join("") +
          "</div>" +
          '<div class="hud-hint">' + U.esc(RC.i18n.t("ptt.slideup")) + "</div>";
        pttStart = Date.now();
        var bars = hud.querySelectorAll(".waveform i");
        voiceTimer = setInterval(function () {
          hud.querySelector(".hud-timer").textContent = U.fmtDuration((Date.now() - pttStart) / 1000);
          Array.prototype.forEach.call(bars, function (bar) {
            bar.style.height = (6 + Math.random() * 26).toFixed(0) + "px";
          });
        }, 120);
      }

      function hideHud() {
        hud.style.display = "none";
        if (voiceTimer) clearInterval(voiceTimer);
        voiceTimer = null;
      }

      /** 收尾：恢复按钮/状态灯，并按需取消或结束语音直通 */
      function endPress(cancelVoice) {
        if (pttState === "idle" && voiceState === "idle") return;
        paintPtt("idle");
        hideHud();
        RC.shell.updateStation({ led: "idle" });
        stopVoice(cancelVoice);
      }

      ptt.addEventListener("pointerdown", function (e) {
        if (remoteSending) return;
        paintPtt("pressed");
        showHud();
        RC.shell.updateStation({ led: "tx" });
        // 捕获指针，保证手指滑出按钮后仍能收到 pointerup
        if (e.pointerId != null && ptt.setPointerCapture) {
          try { ptt.setPointerCapture(e.pointerId); } catch (ignored) {}
        }
        startVoice();
      });
      ptt.addEventListener("pointermove", function (e) {
        if (pttState === "idle") return;
        var rect = ptt.getBoundingClientRect();
        paintPtt(e.clientY < rect.top - 50 ? "cancelling" : "pressed");
      });
      ptt.addEventListener("pointerup", function () {
        endPress(pttState === "cancelling");
      });
      ptt.addEventListener("pointerleave", function () {
        // 指针离开按钮区域视为取消，避免语音一直占用麦克风
        endPress(true);
      });
      ptt.addEventListener("pointercancel", function () {
        endPress(true);
      });

      // 外放模式不支持语音对讲 → 麦克风按钮降级
      ctx.bridge.call("voice.supportsVoice").then(function (res) {
        if (res && res.supported) return;
        micBtn.setAttribute("disabled", "disabled");
        micBtn.title = RC.i18n.t("device.speaker_mode_hint");
      }).catch(function () {});

      // 图片入口：先选来源，再进入预览页确认模式与叠加
      imageBtn.addEventListener("click", function (event) {
        if (imageBtn.hasAttribute("disabled")) return;
        RC.shell.openMenu([
          {
            icon: "image",
            text: RC.i18n.t("sstv.pick.library"),
            onClick: function () { pickImage("library"); }
          },
          {
            icon: "scan",
            text: RC.i18n.t("sstv.pick.camera"),
            onClick: function () { pickImage("camera"); }
          }
        ], { x: event.clientX, y: event.clientY });
      });

      function pickImage(source) {
        if (!audioLinkAvailable()) {
          ctx.toast(RC.i18n.t("sstv.link_required"));
          return;
        }
        imageBtn.setAttribute("disabled", "disabled");
        ctx.bridge.call("media.pickImage", { source: source }).then(function (res) {
          if (audioLinkAvailable() && !remoteSending) imageBtn.removeAttribute("disabled");
          else syncImageEntry();
          ctx.navigate("image-preview", {
            token: res.token,
            mediaUrl: res.mediaUrl,
            width: res.width,
            height: res.height,
            callsign: RC.session.target() || ""
          });
        }).catch(function (err) {
          syncImageEntry();
          ctx.toast(err.message || err.code);
        });
      }

      micBtn.addEventListener("click", function () {
        if (micBtn.hasAttribute("disabled")) return;
        var showing = voicebar.style.display !== "none";
        voicebar.style.display = showing ? "none" : "flex";
        micBtn.className = "chat-toolbtn" + (showing ? "" : " is-on");
      });

      // ---------------------- 消息渲染 ----------------------

      var stream = U.el("div", { class: "chat-stream" });

      /** 把 APRS 符号绘制到气泡头部的设备图标位；精灵图异步加载，加载完成后再补画 */
      function mountDeviceIcons() {
        if (!RC.aprsSymbols || !RC.aprsSymbols.ready()) return;
        var nodes = stream.querySelectorAll(".bubble-device-icon[data-symbol-code]");
        Array.prototype.forEach.call(nodes, function (node) {
          if (node.getAttribute("data-rendered") === "1") return;
          var code = node.getAttribute("data-symbol-code") || "";
          if (!code) return;
          var canvas = RC.aprsSymbols.image(
            node.getAttribute("data-symbol-table") || "/", code, 16, {});
          canvas.className = "bubble-device-icon-img";
          node.innerHTML = "";
          node.appendChild(canvas);
          node.setAttribute("data-rendered", "1");
        });
      }

      function render() {
        if (!alive) return;
        var html = "";
        var visible = messages.filter(inSession);

        // 同一会话发往多个台站时，气泡上标出目标，避免混在一屏里分不清
        showTxTarget = false;
        if (activeSession) {
          var targets = {};
          visible.forEach(function (message) {
            if (message.direction !== "tx") return;
            var addressee = normCallsign(message.addressee);
            if (addressee && addressee !== "ALL") targets[addressee] = true;
          });
          showTxTarget = Object.keys(targets).length > 1;
        }

        if (visible.length) {
          // 微信规则：跨天，或距上一条超过 5 分钟，插一条居中的时间条
          var lastDay = "";
          var lastTs = 0;
          renderItems(visible).forEach(function (item) {
            var first = item.kind === "fragments" ? item.messages[0] : item.message;
            var stamp = new Date(first.timestamp);
            if (dayKey(first.timestamp) !== lastDay || stamp.getTime() - lastTs > 5 * 60 * 1000) {
              html += '<div class="chat-daysep">' + U.esc(fmtStamp(first.timestamp)) + "</div>";
              lastDay = dayKey(first.timestamp);
            }
            html += item.kind === "fragments"
              ? fragmentGroupHtml(item.messages)
              : bubbleHtml(item.message);
            lastTs = stamp.getTime();
          });
        } else if (!rxPreview) {
          html +=
            '<div class="rc-empty"><div class="rc-empty-icon">' + U.icon("chat", 30) + "</div>" +
            '<div class="rc-empty-title">' + U.esc(RC.i18n.t("tab.chat")) + "</div></div>";
        }
        stream.innerHTML = html;
        mountDeviceIcons();
        RC.mapMini.mountAll(stream);
        scroll.scrollTop = scroll.scrollHeight; // 会话始终贴底
        RC.session.enter(session, RC.session.resolve(messages, session));
        startRetryTicker();
      }

      /**
       * 重发倒计时：每秒只改倒计时文案，不重绘消息流（重绘会把滚动位置拉回底部）。
       * 没有待重发的消息时自动停表。
       */
      var retryTicker = null;
      function startRetryTicker() {
        if (retryTicker) return;
        retryTicker = setInterval(function () {
          var pending = 0;
          // 老 WebView（Android 5 / Chromium 39）没有 NodeList.forEach，用数组遍历
          Array.prototype.forEach.call(
            stream.querySelectorAll(".bubble-retry[data-deadline]"),
            function (el) {
              pending += 1;
              var deadline = Number(el.getAttribute("data-deadline"));
              var text = el.querySelector(".bubble-retry-text");
              if (text) text.textContent = retryText(deadline);
              el.classList.toggle("is-soon", deadline - Date.now() <= 10000);
            }
          );
          if (!pending) {
            clearInterval(retryTicker);
            retryTicker = null;
          }
        }, 1000);
      }
      scroll.appendChild(stream);

      function findById(id) {
        for (var i = 0; i < messages.length; i++) if (messages[i].id === id) return messages[i];
        return null;
      }

      function upsert(message) {
        var existing = findById(message.id);
        if (existing) Object.assign(existing, message);
        else messages.push(message);
        render();
      }

      // ---------------------- 消息操作 ----------------------

      function sendText() {
        var text = input.value.trim();
        if (!text) return;
        if (utf8Bytes(text) > MAX_TOTAL_BYTES || fragmentCount(text) > MAX_FRAGMENTS) {
          ctx.toast(RC.i18n.t("chat.input.over_limit", { count: MAX_FRAGMENTS }));
          return;
        }
        if (activeLinkMode === "quanshengBle" && utf8Bytes(text) > 67) {
          ctx.toast(RC.i18n.t("chat.input.quansheng_text_too_long"));
          return;
        }
        RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
          if (!allowed) return;
          input.value = "";
          syncSendState();
          RC.shell.updateStation({ led: "tx" });
          var payload = { text: text };
          var addressee = RC.session.target();
          if (addressee) payload.addressee = addressee;
          ctx.bridge.call("chat.sendText", payload).then(function (res) {
            // 长文本会返回多条分片消息，逐条上屏
            (res.messages || [res.message]).forEach(upsert);
          }).catch(function (err) {
            ctx.toast(err.message || err.code);
            RC.shell.updateStation({ led: "idle" });
          });
        });
      }
      sendBtn.addEventListener("click", sendText);
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") sendText();
      });

      locationBtn.addEventListener("click", function () {
        // 私聊会话的收件人随弹层参数传下去：弹层是独立页面，读不到本页的会话变量
        ctx.openSheet("location-confirm");
      });

      /** 分片组菜单：重发只补未送达的片，复制/删除作用于整组 */
      function openFragmentMenu(key, point) {
        var group = messages.filter(function (m) { return fragmentKeyOf(m) === key; });
        if (!group.length) return;
        var pending = group.filter(function (m) {
          return m.status !== "acked" && m.status !== "sent";
        });
        var text = group
          .map(function (m) { return parseFragment(m.content); })
          .filter(Boolean)
          .sort(function (a, b) { return a.seq - b.seq; })
          .map(function (f) { return f.payload; })
          .join("");

        /** 逐条重发（按传入顺序串行入队） */
        function resendAll(list) {
          RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
            if (!allowed) return;
            list.reduce(function (chain, message) {
              return chain.then(function () {
                return ctx.bridge.call("chat.resend", { id: message.id }).then(function (res) {
                  upsert(res.message);
                });
              });
            }, Promise.resolve()).then(function () {
              ctx.toast(RC.i18n.t("web.toast.resent"));
            }).catch(function (err) { ctx.toast(err.message || err.code); });
          });
        }

        var items = [{
          icon: "doc",
          text: ctx.t("chat.action.source"),
          onClick: function () {
            var first = group[0];
            openSourceSheet(Object.assign({}, first, {
              content: text,
              rawText: "",
              messageType: "text"
            }));
          }
        }];
        if (pending.length) {
          items.push({
            icon: "refresh",
            text: ctx.t("chat.action.resend"),
            onClick: function () { resendAll(pending); }
          });
        } else {
          // 全部确认后仍保留一个「重新发送全部」：对方若因重启/清数据丢了半成品，可以整组补发
          items.push({
            icon: "refresh",
            text: ctx.t("chat.action.resend_all"),
            onClick: function () { resendAll(group); }
          });
        }
        items.push({
          icon: "copy",
          text: ctx.t("chat.action.copy"),
          onClick: function () {
            try {
              if (navigator.clipboard) navigator.clipboard.writeText(text);
            } catch (e) { /* file:// 下剪贴板可能不可用，忽略 */ }
            ctx.toast(RC.i18n.t("web.toast.copied"));
          }
        });
        items.push({
          icon: "trash",
          text: ctx.t("chat.action.delete"),
          danger: true,
          onClick: function () {
            var ids = group.map(function (m) { return m.id; });
            ids.reduce(function (chain, id) {
              return chain.then(function () {
                return ctx.bridge.call("chat.delete", { id: id });
              });
            }, Promise.resolve()).then(function () {
              messages = messages.filter(function (m) { return ids.indexOf(m.id) < 0; });
              render();
              ctx.toast(RC.i18n.t("web.toast.deleted"));
            }).catch(function (err) { ctx.toast(err.message || err.code); });
          }
        });
        ctx.openMenu(items, point);
      }

      /** 查看消息原文：只读弹层，接收消息展示 TNC2，发送消息回退正文 */
      function openSourceSheet(message) {
        if (!message) return;
        ctx.openSheet("message-source", { message: message });
      }

      function openBubbleMenu(row, point) {
        var message = findById(row.getAttribute("data-id"));
        if (!message) return;
        var groupKey = row.getAttribute("data-fragment-group");
        if (groupKey) {
          openFragmentMenu(groupKey, point);
          return;
        }
        var items = [];
        items.push({
          icon: "doc",
          text: ctx.t("chat.action.source"),
          onClick: function () { openSourceSheet(message); }
        });
        if (message.messageType === "image") {
          if (!message.imageDeleted && message.mediaUrl) {
            items.push({
              icon: "image",
              text: ctx.t("sstv.image.view"),
              onClick: function () {
                ctx.navigate("image-viewer", {
                  id: message.id,
                  imageAssetId: message.imageAssetId,
                  mediaUrl: message.mediaUrl,
                  mode: message.sstvMode,
                  direction: message.direction
                });
              }
            });
          }
        }
        if (message.direction === "rx" && message.remoteId) {
          items.push({
            icon: "chat",
            text: ctx.t("chat.action.react"),
            onClick: function () { openReactionMenu(message, point); }
          });
        }
        if (message.messageType === "image" &&
            (message.status === "encoding" || message.status === "transmitting")) {
          items.push({
            icon: "x",
            text: ctx.t("sstv.image.cancel"),
            danger: true,
            onClick: function () {
              ctx.bridge.call("chat.cancelImage", { id: message.id }).then(function () {
                ctx.toast(RC.i18n.t("sstv.image.cancelled"));
              }).catch(function (err) { ctx.toast(err.message || err.code); });
            }
          });
        }
        if (message.direction === "tx") {
          items.push({
            icon: "refresh",
            text: ctx.t("chat.action.resend"),
            onClick: function () {
              RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
                if (!allowed) return;
                ctx.bridge.call("chat.resend", { id: message.id }).then(function (res) {
                  upsert(res.message);
                  ctx.toast(RC.i18n.t("web.toast.resent"));
                }).catch(function (err) { ctx.toast(err.message || err.code); });
              });
            }
          });
        } else if (RC.bridge.supports("contact.get")) {
          items.push({
            icon: "person",
            text: ctx.t("chat.action.contact"),
            onClick: function () {
              ctx.navigate("contact-detail", {
                callsign: RC.contacts.baseCallsign(message.callsign)
              });
            }
          });
        }
        if (message.messageType !== "image") {
          items.push({
            icon: "copy",
            text: ctx.t("chat.action.copy"),
            onClick: function () {
              try {
                var fragment = parseFragment(message.content);
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(fragment ? fragment.payload : message.content);
                }
              } catch (e) { /* file:// 下剪贴板可能不可用，忽略 */ }
              ctx.toast(RC.i18n.t("web.toast.copied"));
            }
          });
        }
        items.push({
          icon: "trash",
          text: ctx.t("chat.action.delete"),
          danger: true,
          onClick: function () {
            ctx.bridge.call("chat.delete", { id: message.id }).then(function () {
              messages = messages.filter(function (m) { return m.id !== message.id; });
              render();
              ctx.toast(RC.i18n.t("web.toast.deleted"));
            }).catch(function (err) { ctx.toast(err.message || err.code); });
          }
        });
        ctx.openMenu(items, point);
      }

      /** 反馈面板：收到 / 赞 / 踩 */
      function openReactionMenu(message, point) {
        var options = [
          { code: 1, text: ctx.t("chat.react.received") },
          { code: 2, text: "👍 " + ctx.t("chat.react.like") },
          { code: 3, text: "👎 " + ctx.t("chat.react.dislike") }
        ];
        ctx.openMenu(options.map(function (option) {
          return {
            icon: "check",
            text: option.text,
            onClick: function () {
              ctx.bridge.call("chat.react", {
                station: message.callsign,
                remoteId: message.remoteId,
                code: option.code
              }).then(function () {
                ctx.toast(RC.i18n.t("chat.react.sent"));
              }).catch(function (err) {
                ctx.toast(err.message || RC.i18n.t("chat.react.failed"));
              });
            }
          };
        }), point);
      }

      /** 保存名片：只补空字段，本地已有昵称/头像由原生保留 */
      function saveCardMessage(message, button) {
        if (!message) return;
        var contact = RC.contacts.cardContact(message);
        if (!contact.callsign) return;
        if (button) button.setAttribute("disabled", "disabled");
        RC.contacts.saveCard(contact).then(function (res) {
          var preserved = res && res.preserved;
          var kept = preserved && (preserved.nickname || preserved.avatarEmoji);
          ctx.toast(RC.i18n.t(kept ? "cards.bubble.preserved" : "cards.bubble.saved"));
          RC.contacts.load().then(function () { render(); }).catch(function () {});
        }).catch(function (err) {
          if (button) button.removeAttribute("disabled");
          ctx.toast(err.message || err.code);
        });
      }

      // 反馈入口：点击气泡侧边的小表情按钮
      scroll.addEventListener("click", function (e) {
        var imageEl = e.target.closest ? e.target.closest(".bubble-image[data-image-id]") : null;
        if (imageEl) {
          var imageMessage = findById(imageEl.getAttribute("data-image-id"));
          if (imageMessage && !imageMessage.imageDeleted && imageMessage.mediaUrl) {
            ctx.navigate("image-viewer", {
              id: imageMessage.id,
              imageAssetId: imageMessage.imageAssetId,
              mediaUrl: imageMessage.mediaUrl,
              mode: imageMessage.sstvMode,
              direction: imageMessage.direction
            });
          }
          return;
        }
        var saveBtn = e.target.closest ? e.target.closest(".card-save") : null;
        if (saveBtn) {
          var saveRow = saveBtn.closest(".bubble-row");
          var saveMessage = saveRow ? findById(saveRow.getAttribute("data-id")) : null;
          saveCardMessage(saveMessage, saveBtn);
          return;
        }
        var btn = e.target.closest ? e.target.closest(".bubble-react") : null;
        if (!btn) return;
        var row = btn.closest(".bubble-row");
        var message = row ? findById(row.getAttribute("data-id")) : null;
        if (!message) return;
        openReactionMenu(message, { x: e.clientX, y: e.clientY });
      });

      // 长按消息 → 上下文菜单（事件委托，避免重复绑定）
      var press = { timer: null, row: null, x: 0, y: 0 };

      /** 取消长按：必须清空计时器，否则连续按下会叠加多个计时器并弹出多个菜单 */
      function cancelPress() {
        if (press.timer) clearTimeout(press.timer);
        press.timer = null;
        press.row = null;
      }

      scroll.addEventListener("pointerdown", function (e) {
        var row = e.target.closest ? e.target.closest(".bubble-row") : null;
        if (!row) return;
        cancelPress();
        press.row = row;
        press.x = e.clientX;
        press.y = e.clientY;
        press.timer = setTimeout(function () {
          var target = press.row;
          var point = { x: press.x, y: press.y };
          cancelPress();
          if (target) openBubbleMenu(target, point);
        }, 480);
      });
      scroll.addEventListener("pointermove", function (e) {
        if (!press.row) return;
        if (Math.abs(e.clientX - press.x) > 8 || Math.abs(e.clientY - press.y) > 8) cancelPress();
      });
      // 滚动 / 松手 / 指针取消都视为放弃长按
      ["pointerup", "pointerleave", "pointercancel", "scroll"].forEach(function (type) {
        scroll.addEventListener(type, cancelPress);
      });
      // Android / iOS 长按还会触发 contextmenu：统一转成菜单，避免系统默认行为
      scroll.addEventListener("contextmenu", function (e) {
        var row = e.target.closest ? e.target.closest(".bubble-row") : null;
        if (!row) return;
        e.preventDefault();
        cancelPress();
        openBubbleMenu(row, { x: e.clientX, y: e.clientY });
      });

      // ---------------------- 原生事件订阅 ----------------------

      ctx.onNative("contact.onChanged", function () {
        RC.contacts.load().then(function () {
          render();
        }).catch(function () {});
      });

      ctx.onNative("chat.onMessage", function (payload) {
        if (!payload || !payload.message) return;
        // 远程桌面发起的发送回声：直接合并到会话列表，不按收到消息处理
        if (payload.message.direction === "tx") {
          upsert(payload.message);
          return;
        }
        RC.unread.onIncoming(payload.message, activeSession);
        if (!inSession(payload.message)) return;
        // 图片消息的事件载荷不带 mediaUrl（原生侧要查资源表），直接插入会显示成
        // 「图片已删除」；重拉一次列表才能拿到正确的图片地址
        if (payload.message.messageType === "image") {
          reloadMessages();
          return;
        }
        upsert(payload.message);
        ctx.toast(RC.i18n.t("web.msg.received"));
        RC.shell.updateStation({ led: "rx" });
        setTimeout(function () { RC.shell.updateStation({ led: "idle" }); }, 1500);
      });

      ctx.onNative("voice.onPeer", function (payload) {
        if (!payload) return;
        if (payload.state === "speaking") {
          var contact = RC.contacts.get(payload.callsign);
          peerHint.textContent = RC.i18n.t("voice.peer.speaking", {
            callsign: RC.contacts.displayName(contact, payload.callsign)
          });
          peerHint.style.display = "";
          RC.shell.updateStation({ led: "rx" });
        } else {
          peerHint.style.display = "none";
          // 本机正在发射时不覆盖顶栏状态
          if (pttState === "idle") RC.shell.updateStation({ led: "idle" });
        }
      });

      // 图片收发进度：tx 按消息 id 更新气泡；rx 没有消息 id，用顶部提示条
      ctx.onNative("sstv.onProgress", function (payload) {
        if (!payload) return;
        if (payload.direction === "rx") {
          // 兜底：不管原生按什么顺序收尾，只要 4s 没有新的接收事件，
          // 就收掉「正在接收图片」提示条和残留的预览，避免永久停在 100%
          if (rxIdleTimer) clearTimeout(rxIdleTimer);
          rxIdleTimer = setTimeout(function () {
            imageHint.style.display = "none";
            if (rxPreview) {
              rxPreview = null;
              livePreview.style.display = "none";
              reloadMessages();
            }
          }, 4000);
          var rxFinished = payload.state === "received" || payload.state === "incomplete";
          if (rxFinished) {
            rxDoneAt = Date.now();
          } else if (payload.state === "receiving" && rxDoneAt &&
                     Date.now() - rxDoneAt < 5000) {
            // 解码器把「完成」和「最后一行」放在同一批回传，行进度会晚于完成事件到达；
            // 若照单全收，会把提示条重新点亮在 100% 并且一直不消失
            return;
          }
          if (payload.mediaUrl) {
            rxPreview = payload;
            imageHint.style.display = "none";
            if (!updateLivePreview()) render();
            if (payload.state === "received" || payload.state === "incomplete") {
              ctx.toast(RC.i18n.t(payload.state === "received"
                ? "sstv.progress.received" : "sstv.progress.incomplete"));
              // 立刻收掉预览节点并重拉：否则预览和正式消息会同时存在 3 秒，
              // 表现为"短暂出现两张图，随后变回一张"
              rxPreview = null;
              livePreview.style.display = "none";
              reloadMessages();
            }
            return;
          }
          if (payload.state === "receiving") {
            imageHint.style.display = "";
            imageHint.textContent = RC.i18n.t("sstv.progress.receiving", {
              percent: Math.round((payload.progress || 0) * 100)
            });
          } else {
            imageHint.style.display = "none";
            if (payload.state === "idle") livePreview.style.display = "none";
            if (payload.state === "received" || payload.state === "incomplete") {
              ctx.toast(RC.i18n.t(payload.state === "received"
                ? "sstv.progress.received" : "sstv.progress.incomplete"));
            }
          }
          return;
        }
        if (!payload.id) return;
        if (payload.state === "sent" || payload.state === "failed" || payload.state === "idle") {
          delete imageProgress[payload.id];
        } else {
          imageProgress[payload.id] = payload.progress || 0;
        }
        var row = stream.querySelector('.bubble-row[data-id="' + payload.id + '"]');
        if (!row) { render(); return; }
        var bar = row.querySelector(".image-progress");
        if (!bar) {
          // 气泡里还没有进度条（本地状态还没切到 transmitting）：就地补一个，
          // 不能 render() —— 每次进度都整列重绘会让发送过程一直闪
          var wrap = row.querySelector(".bubble-image");
          if (!wrap) { render(); return; }
          bar = document.createElement("div");
          bar.className = "image-progress";
          var fill = document.createElement("span");
          fill.style.width = "0%";
          var text0 = document.createElement("b");
          text0.textContent = "0%";
          bar.appendChild(fill);
          bar.appendChild(text0);
          var meta = wrap.querySelector(".image-meta");
          if (meta) wrap.insertBefore(bar, meta); else wrap.appendChild(bar);
        }
        var percent = Math.round((payload.progress || 0) * 100);
        bar.firstChild.style.width = percent + "%";
        var text = bar.querySelector("b");
        if (text) text.textContent = percent + "%";
      });

      ctx.onNative("chat.onStatus", function (payload) {
        if (!payload) return;
        if (payload.busy !== undefined) {
          setRemoteSending(payload.busy === "desktop");
          return;
        }
        var message = findById(payload.id);
        if (!message) return;
        message.status = payload.status;
        message.retryCount = payload.retryCount || 0;
        if (payload.status === "awaitingAck") {
          // retryCount 是已重发次数：下一次等待时长按等待表取第 retryCount 项
          var wait = RETRY_WAITS[Math.min(message.retryCount, RETRY_WAITS.length - 1)];
          retryDeadlines[message.id] = Date.now() + wait * 1000;
        } else {
          delete retryDeadlines[message.id];
        }
        render();
        if (payload.status === "acked" || payload.status === "failed") {
          RC.shell.updateStation({ led: "idle" });
        }
      });

      ctx.onNative("voice.onState", function (payload) {
        if (!payload) return;
        var state = payload.state;
        // 半双工：preparing / tx / draining 均视为发射态，rx 恢复接收
        var led = state === "tx" || state === "preparing" ? "tx" : "idle";
        RC.shell.updateStation({ led: led });

        var hint = hud.querySelector(".hud-hint");
        if (hint && hud.style.display !== "none") {
          hint.textContent = state === "preparing" ? RC.i18n.t("device.ptt.preparing")
            : state === "tx" ? RC.i18n.t("device.ptt.tx") + " · " + RC.i18n.t("device.rx.paused")
            : state === "draining" ? RC.i18n.t("device.ptt.draining")
            : RC.i18n.t("ptt.slideup");
        }

        // 路由校验失败 / 语音来源冲突：原生已回滚接收，这里同步收起 PTT 并提示原因
        if (payload.reason) {
          if (pttState !== "idle" || voiceState !== "idle") endPress(true);
          ctx.toast(RC.i18n.t(
            payload.reason === "ptt_conflict"
              ? "device.ptt.conflict"
              : "device.route.unsupported"
          ));
        }
      });

      // ---------------------- 首次加载 ----------------------

      render();
      renderTargetBar();
      loadTargets();

      // APRS 精灵图可能晚于消息渲染：加载完成后再补画头像角标
      var offSymbols = null;
      if (RC.aprsSymbols && RC.aprsSymbols.onReady) {
        offSymbols = RC.aprsSymbols.onReady(function () {
          if (alive) mountDeviceIcons();
        });
      }

      // 联系人只用于显示名与头像；失败时保持原始呼号，不阻塞消息流
      RC.contacts.load().then(function () {
        render();
      }).catch(function () {});

      ctx.bridge.call("config.get").then(function (cfg) {
        activeLinkMode = cfg.aprsLinkMode || "audio";
        ownStation = cfg.ssid > 0 ? cfg.myCallsign + "-" + cfg.ssid : cfg.myCallsign;
        RC.shell.updateStation({
          callsign: cfg.myCallsign + "-" + cfg.ssid,
          frequency: cfg.frequency
        });
        syncImageEntry();
        render();
      }).catch(function () {});

      function syncLinkAudioMode() {
        syncImageEntry();
        if (!audioLinkAvailable() && (pttState !== "idle" || voiceState !== "idle")) {
          endPress(true);
        }
      }

      ctx.onNative("config.onChanged", function (payload) {
        if (payload && typeof payload.aprsLinkMode === "string") {
          activeLinkMode = payload.aprsLinkMode || "audio";
          syncLinkAudioMode();
          return;
        }
        ctx.bridge.call("config.get").then(function (cfg) {
          activeLinkMode = (cfg && cfg.aprsLinkMode) || "audio";
          syncLinkAudioMode();
        }).catch(function () {});
      });

      /** 重新拉取消息并渲染（反馈变化、重试状态等场景复用） */
      function reloadMessages() {
        if (!ctx.bridge.supports("chat.listMessages")) return;
        ctx.bridge.call("chat.listMessages", { limit: 50 }).then(function (res) {
          messages = res.messages || [];
          RC.unread.recompute(messages);
          render();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }
      reloadMessages();

      // 反馈变化：重新拉取消息（携带 reactions）并刷新气泡
      ctx.onNative("chat.onReaction", reloadMessages);

      return {
        el: page,
        onResume: function () { reloadMessages(); },
        onLeave: function () {
          alive = false;
          if (offSymbols) { offSymbols(); offSymbols = null; }
          // 离开会话页后不再"正在看某个会话"，否则入站会被误判为已读
          activeSession = "";
          activeTarget = "";
          retryDeadlines = {};
          if (retryTicker) {
            clearInterval(retryTicker);
            retryTicker = null;
          }
          hideHud();
          peerHint.style.display = "none";
          imageHint.style.display = "none";
          imageProgress = {};
          rxPreview = null;
          // 页面离开时确保不残留麦克风占用
          stopVoice(true);
        }
      };
    }
  });

  // ============================================================
  // 选择台站 Sheet：同一联系人的多台台站之间切换发送目标
  // ============================================================

  RC.shell.register({
    id: "chat-target",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var base = normCallsign(params.base || "");
      var current = normCallsign(params.current || "");
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(RC.i18n.t("chat.target.title"), function () {
        ctx.closeOverlay();
      }));

      var section = U.el("section", { class: "rc-section" });
      var card = U.el("div", { class: "rc-card" });
      section.appendChild(card);
      wrap.appendChild(section);

      function pick(value) {
        if (params.onPick) params.onPick(value);
        ctx.closeOverlay();
      }

      ctx.bridge.call("contact.devices", { callsign: base }).then(function (res) {
        var devices = (res && res.devices) || [];
        if (!devices.length) {
          card.appendChild(U.el("div", {
            class: "rc-section-sub",
            text: RC.i18n.t("chat.target.empty")
          }));
          return;
        }
        devices.forEach(function (device) {
          var heard = device.lastHeard
            ? U.fmtRelative(device.lastHeard)
            : RC.i18n.t("contacts.station.never");
          var row = U.el("button", { class: "rc-row station-row" });
          row.innerHTML =
            '<span class="station-avatar">' + U.icon("antenna", 17) + "</span>" +
            '<div class="rc-row-grow">' +
              '<div class="contact-name">' + U.esc(device.callsign) + "</div>" +
              '<div class="rc-row-sub">' +
                U.esc(device.note ? device.note + " · " + heard : heard) + "</div>" +
            "</div>" +
            (device.callsign === current
              ? '<span class="station-check">' + U.icon("check", 16) + "</span>"
              : "");
          row.addEventListener("click", function () { pick(device.callsign); });
          card.appendChild(row);
        });
      }).catch(function (err) {
        card.appendChild(U.el("div", {
          class: "rc-section-sub",
          text: err.message || err.code
        }));
      });

      return { el: wrap };
    }
  });

  // ============================================================
  // 消息原文 Sheet：只读展示接收 TNC2 / 发送正文
  // ============================================================

  RC.shell.register({
    id: "message-source",
    kind: "sheet",
    mount: function (ctx) {
      var message = ctx.params && ctx.params.message;
      var tx = message && message.direction === "tx";
      var wrap = U.el("div", { class: "rc-scrollpad" });
      wrap.appendChild(ctx.sheetHead(
        RC.i18n.t(tx ? "chat.source.title_tx" : "chat.source.title_rx"),
        function () { ctx.closeOverlay(); }
      ));

      var body = U.el("div", { class: "source-body" });
      wrap.appendChild(body);

      if (!message) {
        body.appendChild(U.el("div", {
          class: "rc-note",
          text: RC.i18n.t("chat.source.empty")
        }));
        return { el: wrap };
      }

      function typeLabel(value) {
        var key = "signalLog.kind." + (value || "text");
        var label = RC.i18n.t(key);
        return label === key ? (value || "text") : label;
      }

      function metaRow(label, value) {
        var row = U.el("div", { class: "source-meta-row" });
        row.innerHTML =
          '<span class="source-meta-label">' + U.esc(label) + "</span>" +
          '<span class="source-meta-value">' + U.esc(value || "—") + "</span>";
        return row;
      }

      var target = message.addressee && String(message.addressee).toUpperCase() !== "ALL"
        ? message.addressee
        : RC.i18n.t("chat.session.all");
      var meta = U.el("div", { class: "rc-card source-meta" });
      meta.appendChild(metaRow(RC.i18n.t("chat.source.from"), message.callsign));
      meta.appendChild(metaRow(RC.i18n.t("chat.source.to"), target));
      meta.appendChild(metaRow(RC.i18n.t("chat.source.msgId"), message.remoteId));
      meta.appendChild(metaRow(RC.i18n.t("chat.source.type"), typeLabel(message.messageType)));
      meta.appendChild(metaRow(RC.i18n.t("chat.source.time"), U.fmtDateTime(message.timestamp)));
      body.appendChild(meta);

      var raw = message.rawText || message.content || "";
      if (!raw && message.messageType === "image") {
        raw = RC.i18n.t("chat.source.image") +
          (message.sstvMode ? " · " + message.sstvMode : "");
      }
      if (!raw) raw = RC.i18n.t("chat.source.empty");

      var rawCard = U.el("div", { class: "rc-card source-raw-card" });
      rawCard.appendChild(U.el("div", {
        class: "source-raw-label",
        text: RC.i18n.t("chat.source.raw")
      }));
      var pre = U.el("pre", { class: "source-raw-text" });
      pre.textContent = raw;
      rawCard.appendChild(pre);
      body.appendChild(rawCard);

      var copy = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block source-copy",
        text: RC.i18n.t("chat.source.copy")
      });
      copy.addEventListener("click", function () {
        try {
          if (navigator.clipboard) navigator.clipboard.writeText(raw);
        } catch (e) { /* file:// 下剪贴板可能不可用，忽略 */ }
        ctx.toast(RC.i18n.t("chat.source.copied"));
      });
      body.appendChild(copy);

      return { el: wrap };
    }
  });

  // ============================================================
  // 位置确认 Sheet：确认后将按 APRS 格式发送位置报告
  // ============================================================

  RC.shell.register({
    id: "location-confirm",
    kind: "sheet",
    mount: function (ctx) {
      // 收件人统一取当前会话；广播频道为空（群发）
      var addressee = RC.session.target();
      var manualLat = Number(ctx.params && ctx.params.manualLat);
      var manualLon = Number(ctx.params && ctx.params.manualLon);
      var manual = isFinite(manualLat) && isFinite(manualLon) &&
        manualLat >= -90 && manualLat <= 90 &&
        manualLon >= -180 && manualLon <= 180 &&
        !(manualLat === 0 && manualLon === 0);
      var positionLabel = manual
        ? ctx.t("input.location.manual")
        : ctx.t("map.legend.self");
      var currentFix = null;
      var compat = false;
      var rememberWifi = manual && RC.bridge.platform() === "android";
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [U.sheetHead(ctx.t("input.send_position.title"), function () { ctx.closeOverlay(); })]);

      var body = U.el("div", { class: "loc-confirm" });
      body.style.paddingTop = "12px";
      body.innerHTML =
        '<div class="map-stage loc-preview"><canvas class="mini-map" id="locPreviewMap"></canvas></div>' +
        '<div class="rc-card" style="margin-top:14px"><div class="rc-row">' +
        '<div class="rc-row-label">' + U.icon("location", 18) + "</div>" +
        '<div class="rc-row-grow"><div class="rc-row-sub">' + U.esc(positionLabel) + "</div>" +
        '<div class="loc-coord rc-row-value" style="text-align:left;font-family:var(--rc-mono)">--</div></div>' +
        "</div></div>" +
        '<div class="rc-card" style="margin-top:10px"><div class="rc-row">' +
        '<div class="rc-row-label">' + U.icon("paperplane", 18) + "</div>" +
        '<div class="rc-row-grow"><div class="rc-row-sub">' + U.esc(ctx.t("input.send_position.to")) + "</div>" +
        '<div class="rc-row-value">' + U.esc(addressee || ctx.t("input.send_position.broadcast")) + "</div></div>" +
        "</div></div>";

      var footer = U.el("div", { class: "rc-btnrow" });
      footer.style.cssText = "display:flex;gap:10px;margin-top:16px";
      var cancel = U.el("button", { class: "rc-btn rc-btn-block", text: ctx.t("input.cancel") });
      var send = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        html: U.icon("paperplane", 16) + "<span>" + U.esc(ctx.t("input.send_position")) + "</span>"
      });
      cancel.addEventListener("click", function () { ctx.closeOverlay(); });
      send.addEventListener("click", function () {
        RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
          if (!allowed) return;
          // 先备好参数再禁用按钮：中途异常时不会把按钮永久锁死
          var payload = {};
          if (addressee) payload.addressee = addressee;
          if (manual) {
            payload.latitude = manualLat;
            payload.longitude = manualLon;
            if (rememberWifi) payload.rememberWifi = true;
          }
          send.setAttribute("disabled", "disabled");
          // 兼容第三方 APRS 收件箱：标准 APRS 文本，收件箱可见但不画地图
          if (compat && currentFix && addressee) {
            var text = "Position: " + currentFix.latitude.toFixed(5) + ", " +
              currentFix.longitude.toFixed(5);
            ctx.bridge.call("chat.sendText", { text: text, addressee: addressee }).then(function () {
              ctx.closeOverlay();
              ctx.toast(RC.i18n.t("web.toast.position"));
              RC.shell.refresh();
            }).catch(function (err) {
              send.removeAttribute("disabled");
              ctx.toast(err.message || err.code);
            });
            return;
          }
          ctx.bridge.call("location.sendPositionReport", payload).then(function (res) {
            ctx.closeOverlay();
            ctx.toast(RC.i18n.t(manual && rememberWifi
              ? (res && res.remembered
                ? "input.send_position.wifi_remembered"
                : "input.send_position.wifi_not_connected")
              : "web.toast.position"));
            RC.shell.refresh();
          }).catch(function (err) {
            send.removeAttribute("disabled");
            ctx.toast(err.message || err.code);
          });
        });
      });
      U.append(footer, [cancel, send]);
      U.append(body, [footer]);
      U.append(wrap, [body]);
      if (manual) {
        body.insertBefore(U.el("div", {
          class: "rc-note",
          text: ctx.t("input.location.manual_hint")
        }), footer);
      }
      if (!addressee) {
        body.insertBefore(U.el("div", {
          class: "rc-note",
          text: ctx.t("input.send_position.broadcast_hint")
        }), footer);
      }
      body.insertBefore(U.el("div", {
        class: "rc-note",
        text: ctx.t("input.send_position.beacon_hint")
      }), footer);
      if (addressee) {
        var compatCard = U.el("div", { class: "rc-card" });
        compatCard.style.marginTop = "10px";
        var compatRow = U.el("div", { class: "rc-row" });
        compatRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("chat", 18) + "</div>" +
          '<div class="rc-row-grow"><div>' +
          U.esc(ctx.t("input.send_position.compat_text")) + "</div>" +
          '<div class="rc-row-sub">' +
          U.esc(ctx.t("input.send_position.compat_text_hint")) + "</div></div>";
        var compatSwitch = U.el("button", { class: "rc-switch", "aria-checked": "false" });
        compatSwitch.addEventListener("click", function () {
          compat = !compat;
          compatSwitch.setAttribute("aria-checked", String(compat));
          syncRememberVisibility();
        });
        compatRow.appendChild(compatSwitch);
        compatCard.appendChild(compatRow);
        body.insertBefore(compatCard, footer);
      }
      var rememberCard = null;
      var rememberSwitch = null;
      if (manual && RC.bridge.platform() === "android") {
        rememberCard = U.el("div", { class: "rc-card" });
        rememberCard.style.marginTop = "10px";
        var rememberRow = U.el("div", { class: "rc-row" });
        rememberRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("location", 18) + "</div>" +
          '<div class="rc-row-grow"><div>' +
          U.esc(ctx.t("input.send_position.remember_wifi")) + "</div>" +
          '<div class="rc-row-sub">' +
          U.esc(ctx.t("input.send_position.remember_wifi_hint")) + "</div></div>";
        rememberSwitch = U.el("button", {
          class: "rc-switch",
          "aria-checked": String(rememberWifi)
        });
        rememberSwitch.addEventListener("click", function () {
          rememberWifi = !rememberWifi;
          rememberSwitch.setAttribute("aria-checked", String(rememberWifi));
        });
        rememberRow.appendChild(rememberSwitch);
        rememberCard.appendChild(rememberRow);
        body.insertBefore(rememberCard, footer);
      }

      /** 兼容第三方文本时不写本地 WiFi 记忆，避免两个发送路径混淆 */
      function syncRememberVisibility() {
        if (!rememberCard) return;
        if (compat) {
          rememberWifi = false;
          if (rememberSwitch) rememberSwitch.setAttribute("aria-checked", "false");
        }
        rememberCard.classList.toggle("is-hidden", compat);
      }

      var preview = body.querySelector(".loc-preview");
      preview.style.cssText =
        "position:relative;height:170px;min-height:0;border-radius:var(--rc-radius-lg);overflow:hidden";

      var coord = body.querySelector(".loc-coord");
      var closed = false;
      var lastMiniKey = "";
      var fixTimeout = null;

      /** 无可用定位时按状态给出可执行提示，避免只显示“无法获取位置” */
      function unavailableText(loc) {
        if (!loc) return ctx.t("input.location.unavailable");
        if (loc.status === "disabled") return ctx.t("input.location.disabled");
        if (loc.status === "denied" || loc.status === "notDetermined" ||
            loc.status === "undetermined") {
          return ctx.t("input.location.permission");
        }
        if (loc.status === "stale") return ctx.t("input.location.stale");
        return ctx.t("input.location.locating");
      }

      function applyFix(loc) {
        if (closed) return;
        if (!loc || loc.granted === false) {
          // 权限/系统开关/过期是终态，不必再等 10 秒超时覆盖提示
          if (!loc || ["disabled", "denied", "notDetermined", "undetermined", "stale"]
            .indexOf(loc.status) >= 0) {
            clearTimeout(fixTimeout);
          }
          coord.textContent = unavailableText(loc);
          send.setAttribute("disabled", "disabled");
          return;
        }
        clearTimeout(fixTimeout);
        currentFix = loc;
        var source = loc.source === "wifiMemory"
          ? " · " + ctx.t("input.location.wifi_memory")
          : loc.source === "public"
          ? " · " + ctx.t("input.location.public")
          : loc.source === "lastKnown"
          ? " · " + ctx.t("input.location.last_known") +
            (loc.ageSec ? " · " + ctx.t("input.location.age", {
              min: Math.max(1, Math.round(loc.ageSec / 60))
            }) : "")
          : loc.source === "gps"
          ? " · " + ctx.t("satellite.location.gps")
          : loc.source === "network"
          ? " · " + ctx.t("satellite.location.network")
          : loc.source === "fused"
          ? " · " + ctx.t("satellite.location.fused")
          : loc.source === "passive"
          ? " · " + ctx.t("satellite.location.passive")
          : loc.source === "system"
          ? " · " + ctx.t("satellite.location.system")
          : "";
        coord.textContent = loc.latitude.toFixed(4) + ", " + loc.longitude.toFixed(4) +
          (loc.accuracy ? "  ±" + loc.accuracy + "m" : "") + source;
        send.removeAttribute("disabled");
        var mapCanvas = body.querySelector("#locPreviewMap");
        if (!mapCanvas) return;
        var key = loc.latitude + "," + loc.longitude;
        if (key === lastMiniKey) return;
        lastMiniKey = key;
        mapCanvas.setAttribute("data-mini-lat", loc.latitude);
        mapCanvas.setAttribute("data-mini-lon", loc.longitude);
        mapCanvas.setAttribute("data-mini-self-lat", loc.latitude);
        mapCanvas.setAttribute("data-mini-self-lon", loc.longitude);
        RC.mapMini.mountAll(body);
      }

      if (manual) {
        applyFix({
          latitude: manualLat,
          longitude: manualLon,
          granted: true,
          accuracy: 0,
          status: "authorized",
          source: "manual",
          ageSec: 0
        });
      } else {
        // 先回当前快照，再由 location.onUpdate 补齐后续点；
        // 室内网络定位往往超过 2 秒，不能像旧实现那样一次拿不到就永久禁用发送。
        fixTimeout = setTimeout(function () {
          if (closed || !send.hasAttribute("disabled")) return;
          coord.textContent = ctx.t("input.location.unavailable");
        }, 10000);
        ctx.bridge.call("location.getLast", RC.shell.locationLookupParams()).then(applyFix).catch(function () {
          if (!closed) {
            coord.textContent = ctx.t("input.location.unavailable");
            send.setAttribute("disabled", "disabled");
          }
        });
        ctx.onNative("location.onUpdate", applyFix);
      }

      return {
        el: wrap,
        onLeave: function () {
          closed = true;
          clearTimeout(fixTimeout);
        }
      };
    }
  });
})(window);
