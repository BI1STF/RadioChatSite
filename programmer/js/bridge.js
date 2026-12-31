/* ============================================================
 * RadioChat · 共用 Web 页面
 * bridge.js —— Web ↔ 原生 调用契约（对应 openspec 能力 `native-bridge`）
 *
 * 契约要点（与 spec 一致）：
 *   1. 会话开始先做版本协商，原生下发能力清单（capability manifest）；
 *      Web 必须按清单决定功能可用性，不得假设某能力一定存在。
 *   2. 所有调用带 requestId；原生在超时时限内返回
 *      { requestId, ok, data | error:{ code, message } }。
 *   3. 方法白名单：白名单外的方法直接拒绝，不执行任何原生逻辑。
 *   4. 原生 → Web 的事件推送统一走 `bridge.on(event, handler)`；
 *      未监听的事件不得导致页面异常。
 *   5. log.write 把 Web 日志汇入原生日志，缓解「JS ↔ 桥 ↔ 原生」三段调试链路。
 *
 * 真实接入方式（iOS）：window.webkit.messageHandlers.rc.postMessage(JSON.stringify(req))
 *                   （Android）：window.RCNative.postMessage(JSON.stringify(req))
 * 原生回包：       window.RC.__resolve(response)
 * 原生推事件：     window.RC.__event({ event, payload })
 * 发布包不加载 mock-native.js；本地演示页 doc/pages-demo 自带模拟原生。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var PROTOCOL_VERSION = "1.0";
  var TIMEOUT_MS = 3000;
  /** 个别方法需要更长时间（如分享大文件），未列出的方法沿用默认 3 秒 */
  var TIMEOUT_OVERRIDES = {
    "ui.shareFile": 30000,
    "satellite.refresh": 25000,
    "aprs.deviceId.refresh": 20000,
    // 系统选图/拍照需要用户操作，不能按普通 3 秒超时
    "media.pickImage": 120000,
    // 大图处理与预览可能超过 3 秒
    "sstv.preview": 30000,
    "chat.sendImage": 15000,
    // BLE 扫描与系统授权弹窗可能超过默认 3 秒
    "kiss.devices.list": 10000,
    "kiss.connect": 15000,
    "programmer.usb.open": 30000,
    "quansheng.devices.scan": 10000,
    "quansheng.connect": 15000,
    // 手动信标需要等待定位与一次完整发射
    "location.sendBeacon": 15000
  };

  /** 方法白名单：{ 方法名: { domain, permission } }，与 spec 的「Bridge 方法白名单」对应 */
  var WHITELIST = {
    "bridge.handshake": { domain: "system", permission: "public" },
    "app.version": { domain: "system", permission: "public" },
    "ui.toast": { domain: "system", permission: "public" },
    "ui.alert": { domain: "system", permission: "public" },
    "ui.openUrl": { domain: "system", permission: "user" },
    "ui.shareFile": { domain: "system", permission: "user" },
    "ui.setActiveTab": { domain: "system", permission: "public" },
    "ui.setTabBadge": { domain: "system", permission: "public" },
    "ui.setBlankScreen": { domain: "system", permission: "public" },
    "permissions.status": { domain: "system", permission: "public" },
    "permissions.request": { domain: "system", permission: "user" },
    "background.status": { domain: "system", permission: "public" },
    "background.enable": { domain: "system", permission: "user" },
    "background.disable": { domain: "system", permission: "user" },
    "config.get": { domain: "config", permission: "public" },
    "config.set": { domain: "config", permission: "public" },
    "aprs.settings.get": { domain: "aprs", permission: "public" },
    "aprs.settings.set": { domain: "aprs", permission: "write" },
    "aprs.passcode.verify": { domain: "aprs", permission: "public" },
    "aprs.passcode.compute": { domain: "aprs", permission: "public" },
    "aprs.license.declare": { domain: "aprs", permission: "write" },
    "aprs.license.revoke": { domain: "aprs", permission: "write" },
    "aprs.reconnect": { domain: "aprs", permission: "write" },
    "aprs.deviceId.get": { domain: "aprs", permission: "public" },
    "aprs.deviceId.refresh": { domain: "aprs", permission: "public" },
    "kiss.settings.get": { domain: "kiss", permission: "public" },
    "kiss.settings.set": { domain: "kiss", permission: "write" },
    "kiss.devices.list": { domain: "kiss", permission: "public" },
    "kiss.connect": { domain: "kiss", permission: "write" },
    "kiss.disconnect": { domain: "kiss", permission: "write" },
    "kiss.testBaud": { domain: "kiss", permission: "write" },
    "quansheng.settings.get": { domain: "quansheng", permission: "public" },
    "quansheng.settings.set": { domain: "quansheng", permission: "write" },
    "quansheng.devices.scan": { domain: "quansheng", permission: "public" },
    "quansheng.connect": { domain: "quansheng", permission: "write" },
    "quansheng.disconnect": { domain: "quansheng", permission: "write" },
    "storage.stats": { domain: "storage", permission: "public" },
    "storage.overview": { domain: "storage", permission: "public" },
    "storage.purge": { domain: "storage", permission: "destructive" },
    "device.listInputs": { domain: "device", permission: "public" },
    "device.route.get": { domain: "device", permission: "public" },
    "device.route.set": { domain: "device", permission: "write" },
    "device.testTone": { domain: "device", permission: "write" },
    "device.calibrationTone": { domain: "device", permission: "write" },
    "device.selfTest": { domain: "device", permission: "write" },
    "device.battery": { domain: "device", permission: "public" },
    "chat.listMessages": { domain: "chat", permission: "public" },
    "chat.unread.get": { domain: "chat", permission: "public" },
    "chat.unread.set": { domain: "chat", permission: "write" },
    "chat.sendText": { domain: "chat", permission: "write" },
    "chat.resend": { domain: "chat", permission: "write" },
    "chat.delete": { domain: "chat", permission: "write" },
    "chat.react": { domain: "chat", permission: "write" },
    "chat.sendCard": { domain: "chat", permission: "write" },
    "chat.sendImage": { domain: "chat", permission: "write" },
    "chat.cancelImage": { domain: "chat", permission: "write" },
    "station.list": { domain: "station", permission: "public" },
    "station.track": { domain: "station", permission: "public" },
    "station.purge": { domain: "station", permission: "destructive" },
    "signal.list": { domain: "signal", permission: "public" },
    "signal.clear": { domain: "signal", permission: "destructive" },
    "phrase.list": { domain: "phrase", permission: "public" },
    "phrase.save": { domain: "phrase", permission: "write" },
    "phrase.delete": { domain: "phrase", permission: "write" },
    "contact.list": { domain: "contact", permission: "public" },
    "contact.get": { domain: "contact", permission: "public" },
    "contact.save": { domain: "contact", permission: "write" },
    "contact.devices": { domain: "contact", permission: "public" },
    "contact.saveDeviceNote": { domain: "contact", permission: "write" },
    "contact.delete": { domain: "contact", permission: "write" },
    "contact.saveCard": { domain: "contact", permission: "write" },
    "scan.start": { domain: "scan", permission: "user" },
    "scan.stop": { domain: "scan", permission: "write" },
    "satellite.list": { domain: "satellite", permission: "public" },
    "satellite.refresh": { domain: "satellite", permission: "public" },
    "satellite.track.start": { domain: "satellite", permission: "public" },
    "satellite.track.stop": { domain: "satellite", permission: "public" },
    "voice.supportsVoice": { domain: "voice", permission: "public" },
    "voice.requestPermission": { domain: "voice", permission: "user" },
    "voice.start": { domain: "voice", permission: "write" },
    "voice.stop": { domain: "voice", permission: "write" },
    "voice.cancel": { domain: "voice", permission: "write" },
    "voice.onState": { domain: "voice", permission: "public" },
    "location.getLast": { domain: "location", permission: "public" },
    "location.setSmartBeaconing": { domain: "location", permission: "write" },
    "location.sendPositionReport": { domain: "location", permission: "write" },
    "location.sendBeacon": { domain: "location", permission: "write" },
    "map.settings.get": { domain: "map", permission: "public" },
    "map.settings.set": { domain: "map", permission: "write" },
    "map.provider.test": { domain: "map", permission: "write" },
    "map.approval.get": { domain: "map", permission: "public" },
    "map.cache.regions": { domain: "map", permission: "public" },
    "map.cache.estimate": { domain: "map", permission: "public" },
    "map.cache.download": { domain: "map", permission: "write" },
    "map.cache.resume": { domain: "map", permission: "write" },
    "map.cache.cancel": { domain: "map", permission: "write" },
    "map.cache.list": { domain: "map", permission: "public" },
    "map.cache.delete": { domain: "map", permission: "destructive" },
    "map.cache.clear": { domain: "map", permission: "destructive" },
    "map.cache.quota": { domain: "map", permission: "public" },
    "map.cache.setQuota": { domain: "map", permission: "write" },
    "media.pickImage": { domain: "media", permission: "user" },
    "media.stageImage": { domain: "media", permission: "write" },
    "desktop.status.get": { domain: "desktop", permission: "public" },
    "desktop.access.set": { domain: "desktop", permission: "write" },
    "desktop.port.set": { domain: "desktop", permission: "write" },
    "desktop.pairing.regenerate": { domain: "desktop", permission: "write" },
    "desktop.disconnect": { domain: "desktop", permission: "write" },
    "desktop.lock.password.set": { domain: "desktop", permission: "write" },
    "desktop.lock.reset": { domain: "desktop", permission: "write" },
    "desktop.devices.list": { domain: "desktop", permission: "public" },
    "desktop.devices.revoke": { domain: "desktop", permission: "write" },
    "programmer.profiles.list": { domain: "programmer", permission: "public" },
    "programmer.profiles.get": { domain: "programmer", permission: "public" },
    "programmer.profiles.save": { domain: "programmer", permission: "write" },
    "programmer.profiles.delete": { domain: "programmer", permission: "destructive" },
    "programmer.pickCsv": { domain: "programmer", permission: "public" },
    "programmer.usb.list": { domain: "programmer", permission: "public" },
    "programmer.usb.open": { domain: "programmer", permission: "user" },
    "programmer.usb.write": { domain: "programmer", permission: "write" },
    "programmer.usb.close": { domain: "programmer", permission: "write" },
    "sstv.modes": { domain: "sstv", permission: "public" },
    "sstv.preview": { domain: "sstv", permission: "public" },
    "sstv.settings.get": { domain: "sstv", permission: "public" },
    "sstv.settings.set": { domain: "sstv", permission: "write" },
    "sstv.history.list": { domain: "sstv", permission: "public" },
    "sstv.history.delete": { domain: "sstv", permission: "destructive" },
    "cw.listMessages": { domain: "cw", permission: "public" },
    "cw.unread": { domain: "cw", permission: "public" },
    "cw.markRead": { domain: "cw", permission: "public" },
    "cw.setVisible": { domain: "cw", permission: "public" },
    "cw.correctLive": { domain: "cw", permission: "write" },
    "cw.discardLive": { domain: "cw", permission: "write" },
    "cw.correctMessage": { domain: "cw", permission: "write" },
    "cw.mergeMessage": { domain: "cw", permission: "write" },
    "cw.send": { domain: "cw", permission: "write" },
    "cw.cancel": { domain: "cw", permission: "write" },
    "cw.listen.start": { domain: "cw", permission: "write" },
    "cw.listen.stop": { domain: "cw", permission: "write" },
    "cw.settings.get": { domain: "cw", permission: "public" },
    "cw.settings.set": { domain: "cw", permission: "write" },
    "cw.testWake": { domain: "cw", permission: "write" },
    "i18n.getLanguage": { domain: "i18n", permission: "public" },
    "i18n.setLanguage": { domain: "i18n", permission: "write" },
    "legal.getState": { domain: "legal", permission: "public" },
    "legal.accept": { domain: "legal", permission: "write" },
    "legal.withdraw": { domain: "legal", permission: "destructive" },
    "log.write": { domain: "diagnostics", permission: "public" },
    // 仅 Debug：注入原始帧，供 UI 测试构造分片/去重场景；真机联调禁止用它代替射频
    "debug.injectFrame": { domain: "diagnostics", permission: "write" }
  };

  /** 原生 → Web 的事件白名单 */
  var EVENTS = [
    "aprs.status",
    "kiss.onStatus",
    "quansheng.onStatus",
    "station.onChanged",
    "chat.onMessage",
    "chat.onStatus",
    "chat.onReaction",
    "signal.onRecord",
    "sstv.onProgress",
    "cw.onLive",
    "cw.onSpectrum",
    "cw.onMessage",
    "cw.onUnread",
    "cw.onProgress",
    "cw.onState",
    "contact.onChanged",
    "device.onRouteChanged",
    "voice.onState",
    "voice.onLevel",
    "voice.onPeer",
    "location.onUpdate",
    "satellite.onTrack",
    "sensor.onAttitude",
    "map.onSettingsChanged",
    "map.cache.onTileSource",
    "map.cache.onTileProgress",
    "map.cache.onProgress",
    "scan.onResult",
    "scan.onState",
    "i18n.onLanguageChanged",
    "permissions.onChanged",
    "desktop.onStatus",
    "desktop.onDevicesChanged",
    "programmer.onProfilesChanged",
    "programmer.onSharedCsv",
    "programmer.usb.onData",
    "programmer.usb.onState",
    "background.onChanged",
    "config.onChanged"
  ];

  var ERR = {
    METHOD_NOT_ALLOWED: "Bridge 白名单中不存在该方法",
    TIMEOUT: "原生层在约定时限内未返回",
    NATIVE_ERROR: "原生层执行失败",
    BAD_EVENT: "未声明的事件名"
  };

  var seq = 0;
  var pending = {}; // requestId -> { resolve, reject, timer, method }
  var handlers = {}; // event -> [handler]
  var logListeners = [];
  var capabilities = {}; // 原生下发的能力清单
  var negotiatedVersion = PROTOCOL_VERSION;
  var readyResolve;
  var ready = new Promise(function (res) {
    readyResolve = res;
  });

  /** iOS 传输通道：WKWebView 的 webkit.messageHandlers.rc（见文件头契约） */
  function iosHandler() {
    var handlers = global.webkit && global.webkit.messageHandlers;
    return handlers && handlers.rc && typeof handlers.rc.postMessage === "function" ? handlers.rc : null;
  }

  /** 原生传输通道：优先真实桥，其次 mock */
  function hasNativeTransport() {
    return !!iosHandler() || !!(global.RCNative && typeof global.RCNative.postMessage === "function");
  }

  /** 桌面远程通道：由手机端 HTTP 服务提供页面，经同源 WebSocket 承载 Bridge */
  var WS_TOKEN_KEY = "rc.desktop.token";
  /** 断线重连间隔逐次变高（退避）：1s → 2s → 4s → 8s，之后稳定在 8s；握手成功后重置 */
  var WS_RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000];
  var wsReconnectAttempt = 0;
  var wsSocket = null;
  var wsSessionReady = false;
  var wsManualClose = false;
  var wsReconnectTimer = null;
  var wsPairedWaiter = null;
  var wsStatusListeners = [];
  /** 锁屏状态：仅保存能力与剩余次数，不保存密码 */
  var wsLocked = false;
  var wsSecurity = {
    passwordConfigured: false,
    screenLocked: false,
    loginLocked: false,
    remainingAttempts: 3,
    biometricRegistered: false
  };

  function desktopMockLock() {
    return (RC.mockNative && RC.mockNative.desktopLock) || null;
  }

  function desktopMockDevice() {
    return (RC.mockNative && RC.mockNative.desktopDevice) || null;
  }

  // ---------------- 电脑设备公钥凭证 ----------------

  var DEVICE_DB_NAME = "rc.desktop.device";
  var DEVICE_STORE_NAME = "credentials";
  var DEVICE_RECORD_KEY = "device";
  var deviceMemoryRecord = null;
  var deviceStorageFailed = false;
  var DEVICE_JS_P256 = null;

  function canUseJsDeviceKey() {
    return typeof global.BigInt === "function";
  }

  function deviceSubtleSupported() {
    return !!(global.crypto && global.crypto.subtle &&
      typeof global.crypto.subtle.generateKey === "function" &&
      typeof global.crypto.subtle.sign === "function" &&
      typeof global.crypto.subtle.exportKey === "function");
  }

  function deviceCryptoSupported() {
    return deviceSubtleSupported() || canUseJsDeviceKey();
  }

  /** 非安全上下文（如 http://内网IP）没有 WebCrypto：使用内置 P-256 ECDSA 兜底 */
  function deviceP256() {
    if (DEVICE_JS_P256) return DEVICE_JS_P256;
    if (typeof global.BigInt !== "function") return null;
    var B = global.BigInt;
    var zero = B(0), one = B(1), two = B(2), three = B(3);
    var p = B("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
    var n = B("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
    var gx = B("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296");
    var gy = B("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5");
    DEVICE_JS_P256 = {
      B: B, zero: zero, one: one, two: two, three: three,
      p: p, a: p - three, n: n, gx: gx, gy: gy
    };
    return DEVICE_JS_P256;
  }

  function deviceMod(value, modulus, zero) {
    var r = value % modulus;
    return r < zero ? r + modulus : r;
  }

  function deviceInv(value, modulus, C) {
    var a = deviceMod(value, modulus, C.zero);
    if (a === C.zero) throw new Error("inverse of zero");
    var t = C.zero, newT = C.one;
    var r = modulus, newR = a;
    while (newR !== C.zero) {
      var q = r / newR;
      var tmpT = t - q * newT;
      t = newT;
      newT = tmpT;
      var tmpR = r - q * newR;
      r = newR;
      newR = tmpR;
    }
    if (r !== C.one) throw new Error("no inverse");
    return deviceMod(t, modulus, C.zero);
  }

  function devicePointDouble(point, C) {
    if (!point || point.y === C.zero) return null;
    var p = C.p, zero = C.zero, two = C.two, three = C.three;
    var x = point.x, y = point.y;
    var lambda = deviceMod((three * x * x + C.a) * deviceInv(two * y, p, C), p, zero);
    var rx = deviceMod(lambda * lambda - two * x, p, zero);
    var ry = deviceMod(lambda * (x - rx) - y, p, zero);
    return { x: rx, y: ry };
  }

  function devicePointAdd(p1, p2, C) {
    if (!p1) return p2;
    if (!p2) return p1;
    var p = C.p, zero = C.zero;
    if (p1.x === p2.x) {
      if (deviceMod(p1.y + p2.y, p, zero) === zero) return null;
      return devicePointDouble(p1, C);
    }
    var lambda = deviceMod((p2.y - p1.y) * deviceInv(p2.x - p1.x, p, C), p, zero);
    var rx = deviceMod(lambda * lambda - p1.x - p2.x, p, zero);
    var ry = deviceMod(lambda * (p1.x - rx) - p1.y, p, zero);
    return { x: rx, y: ry };
  }

  function deviceScalarMult(scalar, point, C) {
    var result = null;
    var addend = point;
    var k = scalar;
    while (k > C.zero) {
      if ((k & C.one) === C.one) result = devicePointAdd(result, addend, C);
      addend = devicePointDouble(addend, C);
      k >>= C.one;
    }
    return result;
  }

  function deviceBytesFromBigInt(value, length) {
    var hex = value.toString(16);
    while (hex.length < length * 2) hex = "0" + hex;
    if (hex.length > length * 2) hex = hex.slice(hex.length - length * 2);
    var out = new Uint8Array(length);
    for (var i = 0; i < length; i += 1) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  function deviceBigIntFromBytes(bytes) {
    var C = deviceP256();
    var hex = "";
    for (var i = 0; i < bytes.length; i += 1) {
      hex += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
    }
    return C.B("0x" + hex);
  }

  function deviceRandomBytes(length) {
    var bytes = new Uint8Array(length);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    return bytes;
  }

  function deviceRandomScalar(C) {
    for (var tries = 0; tries < 128; tries += 1) {
      var value = deviceBigIntFromBytes(deviceRandomBytes(32));
      if (value > C.zero && value < C.n) return value;
    }
    throw new Error("random scalar failed");
  }

  function deviceUtf8Bytes(text) {
    var str = String(text);
    if (global.TextEncoder) return new global.TextEncoder().encode(str);
    var escaped = unescape(encodeURIComponent(str));
    var out = new Uint8Array(escaped.length);
    for (var i = 0; i < escaped.length; i += 1) out[i] = escaped.charCodeAt(i);
    return out;
  }

  function deviceSha256(bytes) {
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
      0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
      0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
      0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
      0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
      0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
      0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
      0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
      0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var length = bytes.length;
    var bitLength = length * 8;
    var paddedLength = Math.ceil((length + 9) / 64) * 64;
    var padded = new Uint8Array(paddedLength);
    padded.set(bytes);
    padded[length] = 0x80;
    var view = new DataView(padded.buffer);
    view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
    view.setUint32(paddedLength - 4, bitLength >>> 0, false);
    var w = new Array(64);
    function rotr(value, bits) {
      return ((value >>> bits) | (value << (32 - bits))) >>> 0;
    }
    for (var offset = 0; offset < paddedLength; offset += 64) {
      for (var i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
      for (i = 16; i < 64; i += 1) {
        var s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
        var s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i += 1) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ ((~e) & g)) >>> 0;
        var temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    var outView = new DataView(out.buffer);
    for (i = 0; i < 8; i += 1) outView.setUint32(i * 4, H[i], false);
    return out;
  }

  function generateJsDeviceRecord() {
    var C = deviceP256();
    if (!C) throw { code: "DEVICE_UNSUPPORTED", message: "当前浏览器不支持保存设备凭证" };
    var d = deviceRandomScalar(C);
    var pub = deviceScalarMult(d, { x: C.gx, y: C.gy }, C);
    if (!pub) throw { code: "DEVICE_UNSUPPORTED", message: "当前浏览器不支持保存设备凭证" };
    return {
      deviceId: randomDeviceId(),
      privateKeyD: b64urlEncode(deviceBytesFromBigInt(d, 32)),
      publicKeyJwk: {
        kty: "EC", crv: "P-256",
        x: b64urlEncode(deviceBytesFromBigInt(pub.x, 32)),
        y: b64urlEncode(deviceBytesFromBigInt(pub.y, 32))
      },
      deviceName: defaultComputerName()
    };
  }

  function signJsDeviceNonce(privateKeyD, nonce) {
    var C = deviceP256();
    if (!C) {
      return Promise.reject({ code: "DEVICE_UNSUPPORTED", message: "当前浏览器不支持保存设备凭证" });
    }
    try {
      var d = deviceBigIntFromBytes(b64urlDecode(privateKeyD));
      var z = deviceBigIntFromBytes(deviceSha256(deviceUtf8Bytes(String(nonce))));
      var n = C.n, zero = C.zero, one = C.one;
      while (true) {
        var k = deviceRandomScalar(C);
        var point = deviceScalarMult(k, { x: C.gx, y: C.gy }, C);
        if (!point) continue;
        var r = deviceMod(point.x, n, zero);
        if (r === zero) continue;
        var s = deviceMod(deviceInv(k, n, C) * deviceMod(z + r * d, n, zero), n, zero);
        if (s === zero) continue;
        var half = n >> one;
        if (s > half) s = n - s;
        var raw = new Uint8Array(64);
        raw.set(deviceBytesFromBigInt(r, 32), 0);
        raw.set(deviceBytesFromBigInt(s, 32), 32);
        return Promise.resolve(b64urlEncode(raw));
      }
    } catch (error) {
      return Promise.reject({ code: "DEVICE_UNSUPPORTED", message: "当前浏览器不支持保存设备凭证" });
    }
  }

  function deviceRecordHasKey(record) {
    if (!record || !record.publicKeyJwk || !record.deviceId) return false;
    if (record.privateKeyD) return canUseJsDeviceKey();
    return !!(record.privateKey && deviceSubtleSupported());
  }

  function randomDeviceId() {
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      var bytes = new Uint8Array(16);
      global.crypto.getRandomValues(bytes);
      return Array.prototype.map.call(bytes, function (b) {
        return b.toString(16).padStart(2, "0");
      }).join("");
    }
    return "dev-" + Date.now().toString(16) + "-" + Math.random().toString(16).slice(2);
  }

  function defaultComputerName() {
    var nav = global.navigator || {};
    var raw = String((nav.userAgentData && nav.userAgentData.platform) || nav.platform || "");
    if (/mac/i.test(raw)) return "Mac";
    if (/win/i.test(raw)) return "Windows";
    if (/linux/i.test(raw)) return "Linux";
    if (/iphone|ipad|ipod/i.test(raw)) return "iPhone";
    if (/android/i.test(raw)) return "Android";
    return raw || "Computer";
  }

  function idbOpenDeviceDb() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      var request = global.indexedDB.open(DEVICE_DB_NAME, 1);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(DEVICE_STORE_NAME)) {
          db.createObjectStore(DEVICE_STORE_NAME);
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("IndexedDB error")); };
    });
  }

  function idbGetDeviceRecord() {
    return idbOpenDeviceDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DEVICE_STORE_NAME, "readonly");
        var req = tx.objectStore(DEVICE_STORE_NAME).get(DEVICE_RECORD_KEY);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error("IndexedDB read error")); };
      });
    });
  }

  function idbPutDeviceRecord(record) {
    return idbOpenDeviceDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DEVICE_STORE_NAME, "readwrite");
        tx.objectStore(DEVICE_STORE_NAME).put(record, DEVICE_RECORD_KEY);
        tx.oncomplete = function () { resolve(record); };
        tx.onerror = function () { reject(tx.error || new Error("IndexedDB write error")); };
      });
    });
  }

  function idbDeleteDeviceRecord() {
    return idbOpenDeviceDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(DEVICE_STORE_NAME, "readwrite");
        tx.objectStore(DEVICE_STORE_NAME).delete(DEVICE_RECORD_KEY);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
      });
    }).catch(function () {});
  }

  function loadDeviceRecord() {
    if (deviceMemoryRecord && deviceStorageFailed) {
      return Promise.resolve(deviceMemoryRecord);
    }
    return idbGetDeviceRecord().then(function (record) {
      if (deviceRecordHasKey(record)) {
        deviceMemoryRecord = record;
        deviceStorageFailed = false;
        return record;
      }
      return deviceMemoryRecord;
    }).catch(function () {
      return deviceMemoryRecord;
    });
  }

  function persistDeviceRecord(record) {
    deviceMemoryRecord = record;
    return idbPutDeviceRecord(record).then(function () {
      deviceStorageFailed = false;
      return record;
    }).catch(function () {
      deviceStorageFailed = true;
      return record;
    });
  }

  function ensureDeviceCredential() {
    if (!deviceCryptoSupported()) {
      return Promise.reject({ code: "DEVICE_UNSUPPORTED", message: "当前浏览器不支持保存设备凭证" });
    }
    return loadDeviceRecord().then(function (existing) {
      if (deviceRecordHasKey(existing)) return existing;
      if (!deviceSubtleSupported()) {
        return Promise.resolve().then(function () {
          return persistDeviceRecord(generateJsDeviceRecord());
        });
      }
      return global.crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign", "verify"]
      ).then(function (pair) {
        return global.crypto.subtle.exportKey("jwk", pair.publicKey).then(function (jwk) {
          var record = {
            deviceId: randomDeviceId(),
            privateKey: pair.privateKey,
            publicKeyJwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
            deviceName: defaultComputerName()
          };
          return persistDeviceRecord(record);
        });
      });
    });
  }

  function signDeviceNonce(record, nonce) {
    if (record && record.privateKeyD) {
      return signJsDeviceNonce(record.privateKeyD, nonce);
    }
    if (record && record.privateKey && deviceSubtleSupported()) {
      return global.crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        record.privateKey,
        deviceUtf8Bytes(String(nonce))
      ).then(function (buffer) {
        return b64urlEncode(buffer);
      });
    }
    return Promise.reject({ code: "DEVICE_UNSUPPORTED", message: "当前浏览器不支持保存设备凭证" });
  }

  function deviceCredentialInfo() {
    var mock = desktopMockDevice();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve().then(function () { return mock.info(); });
    }
    var supported = deviceCryptoSupported();
    return loadDeviceRecord().then(function (record) {
      return {
        supported: supported,
        exists: deviceRecordHasKey(record),
        deviceName: (record && record.deviceName) || defaultComputerName(),
        persistent: !deviceStorageFailed
      };
    });
  }

  function clearDeviceCredential() {
    deviceMemoryRecord = null;
    deviceStorageFailed = false;
    return idbDeleteDeviceRecord();
  }

  function resumeWSSession(token) {
    wsLocked = false;
    wsManualClose = false;
    wsReconnectAttempt = 0;
    if (wsSocket && wsSocket.readyState === 0) return;
    if (wsSocket && wsSocket.readyState === 1) {
      wsSocket.send(JSON.stringify({
        type: "hello",
        token: token,
        protocolVersion: PROTOCOL_VERSION
      }));
    } else {
      openWSSocket();
    }
  }

  function deviceRegister(auth, deviceName) {
    var name = String(deviceName || "").trim();
    if (!name) {
      return Promise.reject({ code: "INVALID_PARAM", message: "电脑名称需为 1~32 个字符" });
    }
    var mock = desktopMockDevice();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve().then(function () {
        return mock.register({ authorization: auth, deviceName: name });
      }).then(function (result) {
        saveWSToken((result && result.token) || "");
        wsLocked = false;
        wsManualClose = false;
        notifyWSState("connected", {});
        return result;
      });
    }
    return ensureDeviceCredential().then(function (record) {
      record.deviceName = name;
      return persistDeviceRecord(record).then(function () {
        return desktopHttp("/desktop/device/challenge", "POST", {});
      }).then(function (challenge) {
        return signDeviceNonce(record, challenge.nonce).then(function (signature) {
          return desktopHttp("/desktop/device/register", "POST", {
            challengeId: challenge.challengeId,
            signature: signature,
            deviceId: record.deviceId,
            deviceName: name,
            publicKey: record.publicKeyJwk,
            authorization: auth
          });
        });
      }).then(function (result) {
        if (result && result.token) saveWSToken(result.token);
        if (auth && auth.method === "token") return result;
        resetLockState();
        resumeWSSession(result && result.token);
        return result;
      });
    });
  }

  function deviceLogin() {
    var mock = desktopMockDevice();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve().then(function () { return mock.login(); }).then(function (result) {
        saveWSToken((result && result.token) || "");
        wsLocked = false;
        wsManualClose = false;
        notifyWSState("connected", {});
        return result;
      });
    }
    return loadDeviceRecord().then(function (record) {
      if (!deviceRecordHasKey(record)) {
        throw { code: "NO_DEVICE_KEY", message: "未找到设备凭证" };
      }
      return desktopHttp("/desktop/device/challenge", "POST", {}).then(function (challenge) {
        return signDeviceNonce(record, challenge.nonce).then(function (signature) {
          return desktopHttp("/desktop/device/login", "POST", {
            challengeId: challenge.challengeId,
            deviceId: record.deviceId,
            signature: signature
          });
        });
      }).then(function (result) {
        if (result && result.token) saveWSToken(result.token);
        resetLockState();
        resumeWSSession(result && result.token);
        return result;
      });
    });
  }

  function devicePasskeyAuthorization() {
    var mock = desktopMockDevice();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve({ method: "passkey" });
    }
    if (!hasWebSocketTransport() || !global.isSecureContext ||
        !global.navigator || !global.navigator.credentials || !global.PublicKeyCredential) {
      return Promise.reject({ code: "BIOMETRIC_FAILED", message: "当前环境不支持 Passkey" });
    }
    return desktopHttp("/desktop/device/passkey/options", "POST", {}).then(function (options) {
      var publicKey = {
        challenge: b64urlDecode(options.challenge),
        timeout: options.timeout || 60000,
        rpId: options.rpId,
        userVerification: options.userVerification || "required",
        allowCredentials: (options.allowCredentials || []).map(function (item) {
          return { type: item.type || "public-key", id: b64urlDecode(item.id), transports: item.transports };
        })
      };
      return global.navigator.credentials.get({ publicKey: publicKey }).catch(function (err) {
        throw normalizeBiometricError(err);
      });
    }).then(function (credential) {
      if (!credential) throw { code: "BIOMETRIC_FAILED", message: "生物验证未通过" };
      var response = credential.response;
      return {
        method: "passkey",
        id: credential.id,
        rawId: b64urlEncode(credential.rawId),
        type: credential.type,
        response: {
          clientDataJSON: b64urlEncode(response.clientDataJSON),
          authenticatorData: b64urlEncode(response.authenticatorData),
          signature: b64urlEncode(response.signature),
          userHandle: response.userHandle ? b64urlEncode(response.userHandle) : null
        }
      };
    });
  }

  function updateSecurity(payload) {
    if (!payload || typeof payload !== "object") return;
    ["passwordConfigured", "loginLocked", "biometricRegistered"].forEach(function (key) {
      if (typeof payload[key] === "boolean") wsSecurity[key] = payload[key];
    });
    if (typeof payload.screenLocked === "boolean") wsSecurity.screenLocked = payload.screenLocked;
    if (typeof payload.locked === "boolean") wsSecurity.screenLocked = payload.locked;
    if (typeof payload.remainingAttempts === "number") wsSecurity.remainingAttempts = payload.remainingAttempts;
  }

  function hasWebSocketTransport() {
    if (hasNativeTransport()) return false;
    if (RC.mockNative && typeof RC.mockNative.transport === "function") return false;
    return /^https?:$/.test(global.location && global.location.protocol || "");
  }

  function wsURL() {
    var scheme = global.location.protocol === "https:" ? "wss:" : "ws:";
    return scheme + "//" + global.location.host + "/ws";
  }

  function readWSToken() {
    try {
      return global.localStorage ? global.localStorage.getItem(WS_TOKEN_KEY) || "" : "";
    } catch (e) {
      return "";
    }
  }

  function saveWSToken(token) {
    try {
      if (global.localStorage) global.localStorage.setItem(WS_TOKEN_KEY, token || "");
    } catch (e) { /* 隐私模式或存储不可用时仅保留内存态 */ }
  }

  function clearWSToken() {
    try {
      if (global.localStorage) global.localStorage.removeItem(WS_TOKEN_KEY);
    } catch (e) { /* 忽略 */ }
  }

  function notifyWSState(state, detail) {
    wsStatusListeners.forEach(function (fn) {
      try {
        fn(state, detail || {});
      } catch (e) {
        log("system", "ws state handler error: " + e.message, "error");
      }
    });
  }

  function applyWSSession(payload) {
    negotiatedVersion = payload.protocolVersion || PROTOCOL_VERSION;
    capabilities = payload;
    wsSessionReady = true;
    wsLocked = false;
    updateSecurity(payload);
    wsReconnectAttempt = 0;
    log("system", "远程握手完成 · 协议 " + negotiatedVersion +
      " · 能力 " + Object.keys(payload.manifest || {}).length + " 项", "ok");
    readyResolve(payload);
    notifyWSState("connected", {});
  }

  function wsHandleFrame(raw) {
    var message;
    try {
      message = JSON.parse(raw);
    } catch (e) {
      return;
    }
    if (!message || typeof message !== "object") return;
    if (message.requestId != null) {
      resolveResponse(message);
      return;
    }
    if (message.event) {
      dispatch(message);
      return;
    }
    if (message.type === "paired") {
      saveWSToken(message.token);
      if (message.locked) {
        wsLocked = true;
        wsManualClose = true;
        wsSecurity.screenLocked = true;
        updateSecurity(message);
        if (wsPairedWaiter) {
          var lockedPairWaiter = wsPairedWaiter;
          wsPairedWaiter = null;
          lockedPairWaiter.resolve(message);
        }
        notifyWSState("locked", { code: "LOCKED" });
        closeSocketForLock();
        return;
      }
      if (wsPairedWaiter) {
        var waiter = wsPairedWaiter;
        wsPairedWaiter = null;
        waiter.resolve(message);
      }
      if (message.manifest) applyWSSession(message);
      return;
    }
    if (message.type === "welcome") {
      // 服务端在距上次换发 ≥ 7 天时会随 welcome 下发新 token，必须同步替换本地旧值
      if (message.token) saveWSToken(message.token);
      applyWSSession(message);
      return;
    }
    if (message.type === "locked") {
      // 服务端锁屏或修改密码后主动中断会话；本地立即进入锁屏态，等待验证后重建连接
      wsLocked = true;
      wsManualClose = true;
      wsSecurity.screenLocked = true;
      notifyWSState("locked", { code: "LOCKED" });
      closeSocketForLock();
      return;
    }
    if (message.type === "error") {
      var errCode = message.code || ERR.NATIVE_ERROR;
      var errMessage = message.message || ERR.NATIVE_ERROR;
      if (errCode === "LOCKED" || errCode === "LOGIN_LOCKED") {
        // 锁屏或连续输错锁定：保留本地 token 供验证通过后重连，不自动重试
        wsLocked = true;
        wsManualClose = true;
        wsSecurity.screenLocked = true;
        wsSecurity.loginLocked = errCode === "LOGIN_LOCKED";
        if (typeof message.remainingAttempts === "number") {
          wsSecurity.remainingAttempts = message.remainingAttempts;
        }
        if (wsPairedWaiter) {
          var lockedWaiter = wsPairedWaiter;
          wsPairedWaiter = null;
          lockedWaiter.reject({ code: errCode, message: errMessage });
        }
        notifyWSState("locked", { code: errCode, remainingAttempts: wsSecurity.remainingAttempts });
        closeSocketForLock();
        return;
      }
      if (errCode === "KICKED") {
        // 同一电脑的新窗口/浏览器已接管连接：停止自动重连，等待用户显式重新授权
        clearWSToken();
        wsManualClose = true;
        wsLocked = false;
        notifyWSState("unpaired", { code: errCode, message: errMessage });
        return;
      }
      if (errCode === "DEVICE_REVOKED") {
        clearWSToken();
        wsManualClose = true;
        notifyWSState("unpaired", { code: errCode, message: errMessage });
        return;
      }
      if (errCode === "TOKEN_INVALID" || errCode === "TOKEN_EXPIRED") {
        // token 已失效：清除本地 token，由桌面页用设备公钥重新登录或回到授权页
        clearWSToken();
        wsManualClose = true;
        notifyWSState("unpaired", { code: errCode });
        return;
      }
      if (wsPairedWaiter) {
        var failed = wsPairedWaiter;
        wsPairedWaiter = null;
        failed.reject({ code: errCode, message: errMessage });
      } else {
        log("system", "远程错误 " + errCode, "error");
        if (errCode !== "TOKEN_INVALID" && errCode !== "TOKEN_EXPIRED") {
          if (errCode === "BUSY") {
            // 已有设备连接：停止自动重连，等用户手动重试
            wsManualClose = true;
          }
          notifyWSState("rejected", { code: errCode, message: errMessage });
        }
      }
    }
  }

  function scheduleWSReconnect() {
    if (wsManualClose || wsLocked || wsReconnectTimer) return;
    // 未配对（无 token）不循环重连，用户提交配对码时会按需建立连接
    if (!readWSToken()) return;
    var index = Math.min(wsReconnectAttempt, WS_RECONNECT_DELAYS_MS.length - 1);
    wsReconnectAttempt += 1;
    var delay = WS_RECONNECT_DELAYS_MS[index];
    log("system", "将在 " + (delay / 1000) + " 秒后自动重连", "warn");
    wsReconnectTimer = setTimeout(function () {
      wsReconnectTimer = null;
      openWSSocket();
    }, delay);
  }

  function openWSSocket() {
    wsManualClose = false;
    var socket;
    try {
      socket = new global.WebSocket(wsURL());
    } catch (e) {
      scheduleWSReconnect();
      return;
    }
    wsSocket = socket;
    wsSessionReady = false;
    notifyWSState("connecting", {});

    socket.onopen = function () {
      var token = readWSToken();
      if (token) {
        socket.send(JSON.stringify({
          type: "hello",
          token: token,
          protocolVersion: PROTOCOL_VERSION
        }));
      }
    };
    socket.onmessage = function (event) {
      wsHandleFrame(event.data);
    };
    socket.onerror = function () {
      // onclose 会随后触发，这里只记录
    };
    socket.onclose = function () {
      if (wsSocket === socket) wsSocket = null;
      wsSessionReady = false;
      if (wsPairedWaiter) {
        var waiter = wsPairedWaiter;
        wsPairedWaiter = null;
        waiter.reject({ code: "DISCONNECTED", message: "手机连接已断开" });
      }
      if (wsLocked) {
        notifyWSState("locked", { code: wsSecurity.loginLocked ? "LOGIN_LOCKED" : "LOCKED" });
        return;
      }
      notifyWSState("disconnected", {});
      scheduleWSReconnect();
    };
  }

  /** 锁屏/锁定后主动中断 WebSocket，且不允许自动重连 */
  function closeSocketForLock() {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    var socket = wsSocket;
    wsSocket = null;
    wsSessionReady = false;
    if (socket) {
      try { socket.close(); } catch (e) { /* 已关闭 */ }
    }
  }

  function resetLockState() {
    wsLocked = false;
    wsSecurity.screenLocked = false;
    wsSecurity.loginLocked = false;
    wsSecurity.remainingAttempts = 3;
  }

  function b64urlEncode(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = "";
    for (var i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function b64urlDecode(value) {
    var text = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    while (text.length % 4) text += "=";
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function desktopHttp(path, method, body) {
    if (!hasWebSocketTransport()) {
      return Promise.reject({ code: "NATIVE_ERROR", message: "当前环境不支持远程请求" });
    }
    var headers = {
      "Accept": "application/json",
      "Content-Type": "application/json"
    };
    var token = readWSToken();
    if (token) headers["Authorization"] = "Bearer " + token;
    return global.fetch(path, {
      method: method || "GET",
      headers: headers,
      body: body == null ? undefined : JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
        if (!response.ok) {
          var error = {
            code: data.error || data.code || "REQUEST_FAILED",
            message: data.message || ("HTTP " + response.status)
          };
          if (typeof data.remainingAttempts === "number") error.remainingAttempts = data.remainingAttempts;
          throw error;
        }
        return data;
      });
    }, function () {
      throw { code: "DISCONNECTED", message: "手机连接已断开" };
    });
  }

  function refreshLockStatus() {
    var mock = desktopMockLock();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve().then(function () { return mock.status(); }).then(function (status) {
        updateSecurity(status);
        return status;
      });
    }
    if (!hasWebSocketTransport()) {
      return Promise.resolve(Object.assign({}, wsSecurity));
    }
    return desktopHttp("/desktop/auth/status", "GET").then(function (status) {
      updateSecurity(status);
      return status;
    });
  }

  function lockDesktop() {
    var mock = desktopMockLock();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve().then(function () { return mock.lock(); }).then(function (result) {
        wsSecurity.screenLocked = true;
        wsLocked = true;
        notifyWSState("locked", { code: "LOCKED" });
        return result;
      });
    }
    return desktopHttp("/desktop/auth/lock", "POST", {}).then(function (result) {
      wsSecurity.screenLocked = true;
      wsLocked = true;
      notifyWSState("locked", { code: "LOCKED" });
      closeSocketForLock();
      return result;
    });
  }

  function unlockDesktop(password) {
    var mock = desktopMockLock();
    if (mock && !hasWebSocketTransport()) {
      return Promise.resolve().then(function () { return mock.unlock(password); }).then(function (result) {
        resetLockState();
        wsManualClose = false;
        notifyWSState("connected", {});
        return result;
      });
    }
    return desktopHttp("/desktop/unlock", "POST", { password: String(password || "") }).then(function (result) {
      resetLockState();
      wsManualClose = false;
      wsReconnectAttempt = 0;
      openWSSocket();
      return result;
    });
  }

  function normalizeBiometricError(err) {
    if (err && !err.code && err.name) {
      return { code: err.name, message: err.message || "" };
    }
    return err || { code: "BIOMETRIC_FAILED", message: "生物验证未通过" };
  }

  function isBiometricSupported() {
    if (!hasWebSocketTransport() || !global.isSecureContext ||
        !global.navigator || !global.navigator.credentials || !global.PublicKeyCredential) {
      return Promise.resolve(false);
    }
    if (typeof global.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
      return global.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () {
        return false;
      });
    }
    return Promise.resolve(true);
  }

  function biometricRegister() {
    return desktopHttp("/desktop/auth/webauthn/register/options", "POST", {}).then(function (options) {
      var publicKey = {
        challenge: b64urlDecode(options.challenge),
        rp: options.rp,
        user: {
          id: b64urlDecode(options.user.id),
          name: options.user.name,
          displayName: options.user.displayName
        },
        pubKeyCredParams: options.pubKeyCredParams || [{ type: "public-key", alg: -7 }],
        timeout: options.timeout || 60000,
        attestation: options.attestation || "none",
        authenticatorSelection: options.authenticatorSelection || {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "required"
        },
        excludeCredentials: (options.excludeCredentials || []).map(function (item) {
          return { type: item.type || "public-key", id: b64urlDecode(item.id), transports: item.transports };
        })
      };
      return global.navigator.credentials.create({ publicKey: publicKey }).catch(function (err) {
        throw normalizeBiometricError(err);
      });
    }).then(function (credential) {
      if (!credential) throw { code: "BIOMETRIC_FAILED", message: "生物验证未通过" };
      var response = credential.response;
      var transports = typeof response.getTransports === "function" ? response.getTransports() : [];
      return desktopHttp("/desktop/auth/webauthn/register", "POST", {
        id: credential.id,
        rawId: b64urlEncode(credential.rawId),
        type: credential.type,
        response: {
          clientDataJSON: b64urlEncode(response.clientDataJSON),
          attestationObject: b64urlEncode(response.attestationObject),
          transports: transports
        }
      });
    }).then(function (result) {
      wsSecurity.biometricRegistered = true;
      return result;
    });
  }

  function biometricUnlock() {
    return desktopHttp("/desktop/auth/webauthn/options", "POST", {}).then(function (options) {
      var publicKey = {
        challenge: b64urlDecode(options.challenge),
        timeout: options.timeout || 60000,
        rpId: options.rpId,
        userVerification: options.userVerification || "required",
        allowCredentials: (options.allowCredentials || []).map(function (item) {
          return { type: item.type || "public-key", id: b64urlDecode(item.id), transports: item.transports };
        })
      };
      return global.navigator.credentials.get({ publicKey: publicKey }).catch(function (err) {
        throw normalizeBiometricError(err);
      });
    }).then(function (credential) {
      if (!credential) throw { code: "BIOMETRIC_FAILED", message: "生物验证未通过" };
      var response = credential.response;
      return desktopHttp("/desktop/auth/webauthn/unlock", "POST", {
        id: credential.id,
        rawId: b64urlEncode(credential.rawId),
        type: credential.type,
        response: {
          clientDataJSON: b64urlEncode(response.clientDataJSON),
          authenticatorData: b64urlEncode(response.authenticatorData),
          signature: b64urlEncode(response.signature),
          userHandle: response.userHandle ? b64urlEncode(response.userHandle) : null
        }
      });
    }).then(function (result) {
      resetLockState();
      wsManualClose = false;
      wsReconnectAttempt = 0;
      openWSSocket();
      return result;
    });
  }

  function sendPairFrame(socket, code) {
    return new Promise(function (resolve, reject) {
      if (wsPairedWaiter) {
        wsPairedWaiter.reject({ code: "CANCELLED", message: "已发起新的配对" });
      }
      wsPairedWaiter = { resolve: resolve, reject: reject };
      socket.send(JSON.stringify({
        type: "pair",
        code: String(code || ""),
        protocolVersion: PROTOCOL_VERSION
      }));
    });
  }

  function pair(code) {
    if (wsSocket && wsSocket.readyState === 1) {
      return sendPairFrame(wsSocket, code);
    }
    return new Promise(function (resolve, reject) {
      var timer = null;
      var settle = function () {
        if (timer) clearTimeout(timer);
        timer = null;
      };
      var waitOpen = function () {
        if (wsSocket && wsSocket.readyState === 1) {
          settle();
          sendPairFrame(wsSocket, code).then(resolve, reject);
          return;
        }
        if (!wsSocket) openWSSocket();
        var socket = wsSocket;
        if (!socket) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () {
          reject({ code: "DISCONNECTED", message: "手机连接已断开" });
        }, 8000);
        var prevOpen = socket.onopen;
        socket.onopen = function () {
          if (prevOpen) prevOpen();
          settle();
          sendPairFrame(socket, code).then(resolve, reject);
        };
        var prevClose = socket.onclose;
        socket.onclose = function () {
          if (prevClose) prevClose();
          settle();
          reject({ code: "DISCONNECTED", message: "手机连接已断开" });
        };
      };
      waitOpen();
    });
  }

  function wsInit() {
    openWSSocket();
    return ready;
  }

  function transport() {
    var ios = iosHandler();
    if (ios) {
      return {
        name: "ios",
        post: function (message) {
          ios.postMessage(JSON.stringify(message));
        }
      };
    }
    if (global.RCNative && typeof global.RCNative.postMessage === "function") {
      return {
        name: "android",
        post: function (message) {
          global.RCNative.postMessage(JSON.stringify(message));
        }
      };
    }
    if (RC.mockNative && typeof RC.mockNative.transport === "function") {
      return { name: "mock", post: RC.mockNative.transport };
    }
    if (hasWebSocketTransport()) {
      return {
        name: "ws",
        post: function (message) {
          if (!wsSocket || wsSocket.readyState !== 1) {
            throw new Error(ERR.NATIVE_ERROR);
          }
          wsSocket.send(JSON.stringify(message));
        }
      };
    }
    // 既无原生桥也无 mock（例如发布包在浏览器中直接打开）：调用一律失败，但不抛异常
    return {
      name: "none",
      post: function () {
        throw new Error(ERR.NATIVE_ERROR);
      }
    };
  }

  function log(direction, text, status) {
    var entry = { direction: direction, text: text, status: status || "", at: Date.now() };
    logListeners.forEach(function (fn) {
      fn(entry);
    });
  }

  /**
   * Web → 原生调用。
   * @param {string} method 白名单中的方法名
   * @param {Object} [params]
   * @returns {Promise<any>} 成功时 resolve 返回数据，失败 reject 一个 {code,message}
   */
  function call(method, params, options) {
    var timeoutMs = (options && options.timeout) || TIMEOUT_MS;
    return new Promise(function (resolve, reject) {
      if (!WHITELIST[method]) {
        log("call", method, "rejected: 不在白名单");
        reject({ code: "METHOD_NOT_ALLOWED", message: ERR.METHOD_NOT_ALLOWED + "：" + method });
        return;
      }
      // 白名单之外的能力未下发时，直接降级（规格：能力清单缺失即不可用）
      if (capabilities && capabilities.manifest && capabilities.manifest[method] === false) {
        reject({ code: "CAPABILITY_ABSENT", message: "原生未下发该能力" });
        return;
      }
      var requestId = ++seq;
      var timeoutMs = TIMEOUT_OVERRIDES[method] || (options && options.timeout) || TIMEOUT_MS;
      var timer = setTimeout(function () {
        delete pending[requestId];
        log("call", method, "timeout");
        reject({ code: "TIMEOUT", message: ERR.TIMEOUT });
      }, timeoutMs);
      pending[requestId] = { resolve: resolve, reject: reject, timer: timer, method: method };
      var message = {
        requestId: requestId,
        method: method,
        params: params || {},
        protocolVersion: PROTOCOL_VERSION,
        timeoutMs: timeoutMs
      };
      log("call", method + "  #" + requestId, "pending");
      transport().post(message);
    });
  }

  /** 原生回包入口：window.RC.__resolve(response) */
  function resolveResponse(response) {
    if (!response || response.requestId == null) return;
    var entry = pending[response.requestId];
    if (!entry) return;
    clearTimeout(entry.timer);
    delete pending[response.requestId];
    if (response.ok) {
      log("result", entry.method + "  #" + response.requestId, "ok");
      entry.resolve(response.data);
    } else {
      var err = response.error || { code: "NATIVE_ERROR", message: ERR.NATIVE_ERROR };
      log("result", entry.method + "  #" + response.requestId, "error:" + err.code);
      // 未同意协议：原生拒绝写操作，页面统一回到协议弹窗，业务代码无需逐处处理
      if (err.code === "EULA_REQUIRED" && RC.legal && RC.legal.onNativeRequired) {
        RC.legal.onNativeRequired();
      }
      entry.reject(err);
    }
  }

  /** 原生推事件入口：window.RC.__event({event, payload}) */
  function dispatch(event) {
    if (!event || !event.event) return;
    if (EVENTS.indexOf(event.event) < 0) {
      log("event", event.event, "ignored: 未声明事件");
      return;
    }
    log("event", event.event, "push");
    var list = handlers[event.event] || [];
    // 未监听的事件不得导致页面异常
    list.forEach(function (fn) {
      try {
        fn(event.payload);
      } catch (e) {
        log("event", event.event, "handler error: " + e.message);
      }
    });
  }

  function on(event, fn) {
    if (!handlers[event]) handlers[event] = [];
    handlers[event].push(fn);
    return function off() {
      handlers[event] = handlers[event].filter(function (h) {
        return h !== fn;
      });
    };
  }

  /** 能力清单查询：页面据此做功能降级 */
  function supports(method) {
    if (!capabilities.manifest) return !!WHITELIST[method];
    return capabilities.manifest[method] !== false;
  }

  function bootstrapTokenFromHash() {
    try {
      var hash = global.location && global.location.hash || "";
      var m = /(?:^#|[#&])token=([^&]+)/.exec(hash);
      if (m && m[1]) {
        saveWSToken(decodeURIComponent(m[1]));
        if (global.history && typeof global.history.replaceState === "function") {
          global.history.replaceState(null, "", global.location.pathname + global.location.search);
        }
      }
    } catch (e) { /* 忽略 */ }
  }

  function init() {
    bootstrapTokenFromHash();
    // 桌面远程页面：同源 WebSocket 承载 Bridge（pair / hello 握手帧见设计文档）
    if (hasWebSocketTransport()) {
      return wsInit();
    }
    // 原生环境优先：不能再 attach mock，否则 mock ticker 会向真实会话注入假消息
    if (!hasNativeTransport()) {
      if (!RC.mockNative) {
        readyResolve({ version: PROTOCOL_VERSION, capabilities: {} });
        return ready;
      }
      RC.mockNative.attach(resolveResponse, dispatch);
    }
    return call("bridge.handshake", { protocolVersion: PROTOCOL_VERSION })
      .then(function (res) {
        negotiatedVersion = res.protocolVersion || PROTOCOL_VERSION;
        capabilities = res;
        log("system", "握手完成 · 协议 " + negotiatedVersion + " · 能力 " + Object.keys(res.manifest).length + " 项", "ok");
        readyResolve(res);
        return res;
      })
      .catch(function (err) {
        // 版本不兼容时按原生支持的最高版本降级运行，不静默失败
        log("system", "握手降级：" + err.code, "error");
        capabilities = { protocolVersion: PROTOCOL_VERSION, manifest: {} };
        readyResolve(capabilities);
        return capabilities;
      });
  }

  RC.bridge = {
    protocolVersion: PROTOCOL_VERSION,
    whitelist: WHITELIST,
    events: EVENTS,
    errorCodes: ERR,
    call: call,
    on: on,
    supports: supports,
    /** 功能能力（如 sstv.image）：原生握手时下发，缺失按不支持处理 */
    supportsCapability: function (name) {
      var list = (capabilities && capabilities.capabilities) || [];
      return Array.isArray(list) && list.indexOf(name) >= 0;
    },
    init: init,
    ready: function () {
      return ready;
    },
    transportName: function () {
      return transport().name;
    },
    /** 当前原生平台：ios / android / web（未握手时返回 web） */
    platform: function () {
      return (capabilities && capabilities.platform) || "web";
    },
    /** 访问端上下文：desktop-browser / native-webview / unknown */
    access: function () {
      if (capabilities && capabilities.access) return capabilities.access;
      return { kind: "unknown", platform: "unknown", userAgentHint: "", deviceLabel: "", capabilities: [] };
    },
    /** 写频连接目标提示：当前访问端是否为可直连串口的 PC 浏览器 */
    localSerialSupport: function () {
      if (typeof navigator === "undefined") return false;
      return !!(global.isSecureContext && navigator.serial);
    },
    capabilityList: function () {
      var manifest = (capabilities && capabilities.manifest) || {};
      return Object.keys(manifest)
        .filter(function (k) {
          return manifest[k] !== false;
        })
        .sort();
    },
    negotiatedVersion: function () {
      return negotiatedVersion;
    },
    onLog: function (fn) {
      logListeners.push(fn);
    },
    /** 桌面远程：配对码换取 token */
    pair: function (code) {
      return pair(code);
    },
    /** 桌面远程：电脑设备公钥凭证 */
    deviceCredentialInfo: deviceCredentialInfo,
    deviceDefaultName: defaultComputerName,
    deviceCryptoSupported: deviceCryptoSupported,
    deviceRegister: deviceRegister,
    deviceLogin: deviceLogin,
    devicePasskeyAuthorization: devicePasskeyAuthorization,
    deviceClearCredential: clearDeviceCredential,
    /** 桌面远程：连接状态订阅（connecting / disconnected） */
    onConnectionChange: function (fn) {
      wsStatusListeners.push(fn);
      return function off() {
        wsStatusListeners = wsStatusListeners.filter(function (item) { return item !== fn; });
      };
    },
    hasToken: function () {
      return !!readWSToken();
    },
    currentToken: function () {
      return readWSToken();
    },
    clearToken: function () {
      clearWSToken();
    },
    reconnect: function () {
      if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }
      if (wsLocked) return;
      if (wsSocket && (wsSocket.readyState === 0 || wsSocket.readyState === 1)) return;
      wsReconnectAttempt = 0;
      openWSSocket();
    },
    /** 桌面远程：锁屏、登录验证与系统生物验证 */
    lockDesktop: lockDesktop,
    unlockDesktop: unlockDesktop,
    lockStatus: refreshLockStatus,
    lockInfo: function () { return Object.assign({}, wsSecurity); },
    isLocked: function () { return wsLocked; },
    isBiometricSupported: isBiometricSupported,
    biometricRegister: biometricRegister,
    biometricUnlock: biometricUnlock
  };

  // 原生回包 / 推事件入口
  RC.__resolve = resolveResponse;
  RC.__event = dispatch;
})(window);
