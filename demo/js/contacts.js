/* ============================================================
 * RadioChat · 共用 Web 页面
 * contacts.js —— 通讯录显示与默认头像公共逻辑
 *
 * 规则：
 *   1. 联系人主键为基呼号（去 SSID、大写）；
 *   2. 有 emoji 头像优先展示 emoji；
 *   3. 否则取昵称首字；再否则取呼号最后一个数字后的首字母；
 *   4. 仍取不到则展示人像图标；
 *   5. 底色由基呼号确定性生成。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var U = RC.util;

  /** 内置 emoji 头像面板（离线资源，不请求网络） */
  var AVATAR_EMOJIS = [
    "😀", "😎", "🤓", "🦊", "🐱", "🐶", "🐼", "🦁",
    "🐯", "🐸", "🐵", "🦉", "🐧", "🐨", "🐰", "🐻",
    "🦄", "🌸", "🌻", "🌈", "⚡", "🚀", "🎧", "📻",
    "🛰️", "⛺", "🧭", "🎯", "🔥", "🌊", "🍀", "🎸"
  ];

  var cache = {}; // baseCallsign -> Contact
  var emojiSupportCache = {}; // emoji -> 是否能在当前设备渲染

  /**
   * 老设备（如 OS105 / Android 7.1）缺少新版 emoji 字形时，
   * 浏览器会画成豆腐块或直接不画。这里用 canvas 与「必然缺失的字形」对比，
   * 判断当前设备能否真正渲染该 emoji；不支持时回退到默认字母头像。
   */
  function emojiChecksum(glyph) {
    var canvas = document.createElement("canvas");
    canvas.width = 24;
    canvas.height = 24;
    var context = canvas.getContext && canvas.getContext("2d");
    if (!context) return null;
    context.clearRect(0, 0, 24, 24);
    context.fillStyle = "#000";
    context.font = "20px sans-serif";
    context.textBaseline = "top";
    context.fillText(glyph, 0, 0);
    var data = context.getImageData(0, 0, 24, 24).data;
    var hash = 0;
    var ink = 0;
    for (var i = 3; i < data.length; i += 4) {
      if (!data[i]) continue;
      ink += 1;
      hash = ((hash * 31) + data[i]) | 0;
    }
    return ink ? ink + ":" + hash : "";
  }

  function supportsEmoji(glyph) {
    if (!glyph) return false;
    if (Object.prototype.hasOwnProperty.call(emojiSupportCache, glyph)) {
      return emojiSupportCache[glyph];
    }
    var supported = true;
    try {
      // U+10FFFD 是私有区未分配码位，任何字体都不会为它提供真实字形
      var missing = emojiChecksum("\uDBFF\uDFFD");
      var rendered = emojiChecksum(glyph);
      // 无法读取画布时保守认为支持，避免把全部头像降级成字母
      supported = missing === null || rendered === null
        ? true
        : (!!rendered && rendered !== missing);
    } catch (ignored) {
      supported = true;
    }
    emojiSupportCache[glyph] = supported;
    return supported;
  }

  function firstGrapheme(text) {
    if (!text) return "";
    if (global.Intl && Intl.Segmenter) {
      try {
        var iterator = new Intl.Segmenter(undefined, { granularity: "grapheme" })
          .segment(text)[Symbol.iterator]();
        var first = iterator.next();
        return first.done ? "" : first.value.segment;
      } catch (ignored) { /* 回退 Array.from */ }
    }
    return Array.from(text)[0] || "";
  }

  function baseCallsign(raw) {
    var text = String(raw == null ? "" : raw).trim().toUpperCase();
    return text.split("-")[0].trim();
  }

  /** 完整呼号的 SSID 后缀；没有后缀（SSID 0）时返回 "0" */
  function ssidOf(raw) {
    var text = String(raw == null ? "" : raw).trim().toUpperCase();
    var parts = text.split("-");
    return parts.length > 1 && parts[1] ? parts[1] : "0";
  }

  function isUsableEmoji(value) {
    if (!value || !String(value).trim()) return false;
    if (value.length > 16) return false;
    var lower = value.toLowerCase();
    if (lower === "null") return false;
    if (lower.indexOf("data:") === 0) return false;
    if (lower.indexOf("http://") === 0 || lower.indexOf("https://") === 0) return false;
    if (lower.indexOf("file:") === 0) return false;
    if (value.indexOf("/") >= 0 || value.indexOf("\\") >= 0) return false;
    return true;
  }

  /** 头像行文案：设备不支持该 emoji 时明确说明，避免显示豆腐块 */
  function avatarLabel(emoji) {
    if (!emoji) return RC.i18n.t("contacts.avatar.default");
    return supportsEmoji(emoji) ? emoji : RC.i18n.t("contacts.avatar.unsupported");
  }

  function displayName(contact, fallbackCallsign) {
    var nickname = contact && contact.nickname ? String(contact.nickname).trim() : "";
    return nickname || String(fallbackCallsign || (contact && contact.callsign) || "");
  }

  function avatarInitial(contact) {
    var nickname = contact && contact.nickname ? String(contact.nickname).trim() : "";
    if (nickname) {
      var first = firstGrapheme(nickname);
      return /^[a-z]$/i.test(first) ? first.toUpperCase() : first;
    }

    var callsign = baseCallsign(contact && contact.callsign);
    if (!callsign) return "";

    var lastDigit = -1;
    for (var i = 0; i < callsign.length; i += 1) {
      if (callsign.charAt(i) >= "0" && callsign.charAt(i) <= "9") lastDigit = i;
    }
    var tail = callsign.slice(lastDigit + 1);
    var tailMatch = /[A-Z]/.exec(tail);
    if (tailMatch) return tailMatch[0];

    var headMatch = /[A-Z]/.exec(callsign);
    return headMatch ? headMatch[0] : "";
  }

  function avatarTone(callsign) {
    var text = baseCallsign(callsign);
    var hash = 0;
    for (var i = 0; i < text.length; i += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % 8;
  }

  function sizeClass(size) {
    if (size === "sm" || size === "md" || size === "lg") return "rc-avatar-" + size;
    var value = Number(size) || 44;
    return value <= 32 ? "rc-avatar-sm" : value <= 48 ? "rc-avatar-md" : "rc-avatar-lg";
  }

  /** 联系人头像 HTML：emoji 优先，其次默认字母头像，最后人像图标 */
  function avatarHtml(contact, size, extraClass) {
    var data = contact || {};
    var sizeName = sizeClass(size);
    var base = "rc-avatar " + sizeName + (extraClass ? " " + extraClass : "");
    var name = displayName(data);
    var label = U.esc(name || (data.callsign || ""));

    // emoji 头像不铺底色，保留当前 emoji 尺寸；设备缺字形时回退默认字母头像
    if (isUsableEmoji(data.avatarEmoji) && supportsEmoji(data.avatarEmoji)) {
      return '<span class="' + base + ' rc-avatar-emoji" role="img" aria-label="' +
        label + '" title="' + label + '"><span class="rc-avatar-glyph">' +
        U.esc(data.avatarEmoji) + "</span></span>";
    }

    var tone = " rc-avatar-tone-" + avatarTone(data.callsign);
    var initial = avatarInitial(data);
    if (initial) {
      return '<span class="' + base + tone + ' rc-avatar-letter" role="img" aria-label="' +
        label + '" title="' + label + '">' + U.esc(initial) + "</span>";
    }

    return '<span class="' + base + tone + ' rc-avatar-icon" role="img" aria-label="' +
      label + '" title="' + label + '">' + U.icon("person", 18) + "</span>";
  }

  function setAll(contacts) {
    cache = {};
    (contacts || []).forEach(function (contact) {
      var key = baseCallsign(contact.callsign);
      if (key) cache[key] = contact;
    });
  }

  function get(callsign) {
    var key = baseCallsign(callsign);
    return cache[key] || { callsign: key, nickname: "", avatarEmoji: "" };
  }

  function load() {
    if (!RC.bridge || !RC.bridge.supports || !RC.bridge.supports("contact.list")) {
      return Promise.resolve([]);
    }
    return RC.bridge.call("contact.list").then(function (res) {
      var contacts = (res && res.contacts) || [];
      setAll(contacts);
      return contacts;
    });
  }

  /** 名片消息里的三个字段拼成联系人类对象，直接复用头像与显示名规则 */
  function cardContact(message) {
    var data = message || {};
    return {
      // 保留 SSID 用于展示；头像与保存仍按基呼号归一化
      callsign: String(data.cardCallsign || "").trim().toUpperCase(),
      nickname: data.cardNickname || "",
      avatarEmoji: data.cardAvatarEmoji || ""
    };
  }

  /** 名片可读文本：有昵称「昵称（呼号）」，否则呼号 */
  function cardText(contact) {
    var data = contact || {};
    var callsign = data.callsign || "";
    var nickname = data.nickname ? String(data.nickname).trim() : "";
    return nickname ? nickname + "（" + callsign + "）" : callsign;
  }

  /** 保存名片：只填空字段，本地已有资料由原生保留 */
  function saveCard(contact) {
    var data = contact || {};
    return RC.bridge.call("contact.saveCard", {
      callsign: data.callsign || "",
      nickname: data.nickname || "",
      avatarEmoji: data.avatarEmoji || ""
    });
  }

  /**
   * 无 67 字节裁剪的完整名片载荷，供二维码使用。
   * 与原生 `1|呼号|昵称|emoji` 格式一致，`%` 与 `|` 做百分号转义。
   */
  function encodeCard(contact) {
    var data = contact || {};
    function escapeField(value) {
      return String(value || "").replace(/%/g, "%25").replace(/\|/g, "%7C");
    }
    return "1|" + escapeField(data.callsign) + "|" +
      escapeField(data.nickname) + "|" + escapeField(data.avatarEmoji);
  }

  RC.contacts = {
    AVATAR_EMOJIS: AVATAR_EMOJIS,
    baseCallsign: baseCallsign,
    ssidOf: ssidOf,
    displayName: displayName,
    avatarInitial: avatarInitial,
    avatarTone: avatarTone,
    avatarHtml: avatarHtml,
    isUsableEmoji: isUsableEmoji,
    supportsEmoji: supportsEmoji,
    avatarLabel: avatarLabel,
    setAll: setAll,
    get: get,
    contactFor: get,
    load: load,
    cardContact: cardContact,
    cardText: cardText,
    saveCard: saveCard,
    encodeCard: encodeCard
  };
})(window);
