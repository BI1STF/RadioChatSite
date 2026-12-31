/* ============================================================
 * RadioChat · 共用 Web 页面
 * programmer-protocol.js —— 写频协议层（帧编解码 + 基础传输抽象）
 *
 * 只负责字节帧格式与收发，不关心信道/设置字段布局（见 programmer-layouts.js），
 * 也不关心探测/心跳/写入流程（见 programmer-device.js）。
 *
 *   1. K5 帧协议（UV-K5/K6、UV-K1/K5 V3，38400 8N1）：
 *      0xABCD | u16le len | payload(含 u16 id/u16 len + body + u16 crc) XOR + 0xDCBA
 *      命令：0x0514/0x0515 握手、0x051B/0x051C 读、0x051D/0x051E 写、
 *            0x052B/0x0538 扩展读/写（LOSEHU 扩容）、0x142B/0x1438 shared 区、
 *            0x05DD 重启。
 *   2. K10 Pro 帧协议（USB CDC，38400 8N1，VID/PID 36B7:0001）：
 *      0xABCD | u16le bodyLen | cmd u16 | declaredLen u16 | payload | u16 CRC16/X25 | 0xDCBA
 *      命令：0x02BC/0x02BD 握手、0x02C3/0x02C4 读、0x02C5/0x02C6 写、0x05DD 重启。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var OBFUSCATION = [0x16, 0x6c, 0x14, 0xe6, 0x2e, 0x91, 0x0d, 0x40,
    0x21, 0x35, 0xd5, 0x40, 0x13, 0x03, 0xe9, 0x80];

  var K5_CMD = {
    HELLO: 0x0514, HELLO_REPLY: 0x0515,
    READ: 0x051B, READ_REPLY: 0x051C,
    WRITE: 0x051D, WRITE_REPLY: 0x051E,
    EXT_READ: 0x052B, EXT_WRITE: 0x0538,
    SHARED_READ: 0x142B, SHARED_WRITE: 0x1438,
    REBOOT: 0x05DD,
    LOCK_MODE: 0x052F
  };

  var K10_CMD = {
    HELLO: 0x02BC, HELLO_REPLY: 0x02BD,
    READ: 0x02C3, READ_REPLY: 0x02C4,
    WRITE: 0x02C5, WRITE_REPLY: 0x02C6,
    REBOOT: 0x05DD
  };

  var K10_FLASH_LIMIT = 0x1FF000;

  function u16le(v) { return [v & 0xFF, (v >> 8) & 0xFF]; }
  function rd16(b, o) { return (b[o] | (b[o + 1] << 8)) & 0xFFFF; }
  function rd32(b, o) { return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0); }
  function wr16(b, o, v) { b[o] = v & 0xFF; b[o + 1] = (v >> 8) & 0xFF; }
  function wr32(b, o, v) { b[o] = v & 0xFF; b[o + 1] = (v >>> 8) & 0xFF; b[o + 2] = (v >>> 16) & 0xFF; b[o + 3] = (v >>> 24) & 0xFF; }

  function xorBytes(bytes) {
    var out = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ OBFUSCATION[i % 16];
    return out;
  }

  function crc16xmodem(bytes, seed) {
    var crc = seed || 0;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i] << 8;
      for (var j = 0; j < 8; j++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
        crc &= 0xFFFF;
      }
    }
    return crc;
  }

  function crc16x25(bytes) {
    var crc = 0xFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (var j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? 0x8408 : 0);
      }
    }
    return (crc ^ 0xFFFF) & 0xFFFF;
  }

  /** K5：把 msgId + body 封装为完整帧（XOR + CRC16/XMODEM）；declaredLen 为内层头部声明的长度 */
  function encodeK5Frame(msgId, body, declaredLen) {
    var payload = new Uint8Array(4 + body.length);
    wr16(payload, 0, msgId);
    wr16(payload, 2, declaredLen == null ? body.length : declaredLen);
    payload.set(body, 4);
    var crc = crc16xmodem(payload);
    // 外层长度字段为 payload 长度；XOR 作用于 payload + CRC16/XMODEM（小端）
    var withCrc = new Uint8Array(payload.length + 2);
    withCrc.set(payload);
    wr16(withCrc, payload.length, crc);
    var obf = xorBytes(withCrc);
    var frame = new Uint8Array(4 + withCrc.length + 2);
    frame[0] = 0xAB; frame[1] = 0xCD;
    wr16(frame, 2, payload.length);
    frame.set(obf, 4);
    frame[frame.length - 2] = 0xDC;
    frame[frame.length - 1] = 0xBA;
    return frame;
  }

  /** K5：解析一帧，返回 { id, body } 或 null */
  function decodeK5Frame(frame) {
    if (!frame || frame.length < 12) return null;
    if (frame[0] !== 0xAB || frame[1] !== 0xCD) return null;
    if (frame[frame.length - 2] !== 0xDC || frame[frame.length - 1] !== 0xBA) return null;
    var size = rd16(frame, 2);
    if (size + 8 !== frame.length || size > 0x200) return null;
    var plain = xorBytes(frame.subarray(4, 4 + size));
    var body = plain;
    if (body.length < 4) return null;
    var id = rd16(body, 0);
    var declared = rd16(body, 2);
    if (declared + 4 > body.length) return null;
    return { id: id, body: body.slice(4, 4 + declared), raw: body };
  }

  /** K5 流式解析器：容忍分包、粘包与错误重同步 */
  function createK5Parser() {
    var buffer = [];
    return {
      feed: function (chunk) {
        var out = [];
        for (var i = 0; i < chunk.length; i++) buffer.push(chunk[i]);
        while (buffer.length) {
          if (buffer[0] !== 0xAB || (buffer.length > 1 && buffer[1] !== 0xCD)) {
            buffer.shift();
            continue;
          }
          if (buffer.length < 4) break;
          var size = buffer[2] | (buffer[3] << 8);
          var total = size + 8;
          if (total < 12 || total > 0x208) { buffer.shift(); continue; }
          if (buffer.length < total) break;
          var candidate = new Uint8Array(buffer.slice(0, total));
          if (candidate[total - 2] !== 0xDC || candidate[total - 1] !== 0xBA) {
            buffer.shift();
            continue;
          }
          buffer.splice(0, total);
          var parsed = decodeK5Frame(candidate);
          if (parsed) out.push(parsed);
        }
        return out;
      },
      reset: function () { buffer = []; },
      pendingBytes: function () { return buffer.length; }
    };
  }

  /**
   * K10 帧（官方 CPS makefram）：与 K5 外层封装一致，但 CRC 用 CRC-16/X25，且 body+CRC 整体做 XOR 混淆。
   * 帧：AB CD | u16 bodyLen(不含CRC) | XOR(body + u16 crc) | DC BA，总长 = bodyLen + 8。
   * 注意：官方读取应答 declaredLen=12 但实际数据后跟最多 128B，因此解析 payload 不按 declaredLen 截断，而取到 CRC 前。
   */
  function encodeK10Frame(cmd, declaredLen, payload) {
    payload = payload || new Uint8Array(0);
    var body = new Uint8Array(4 + payload.length);
    wr16(body, 0, cmd);
    wr16(body, 2, declaredLen);
    body.set(payload, 4);
    var withCrc = new Uint8Array(body.length + 2);
    withCrc.set(body);
    wr16(withCrc, body.length, crc16x25(body));
    var obf = xorBytes(withCrc);
    var frame = new Uint8Array(4 + withCrc.length + 2);
    frame[0] = 0xAB; frame[1] = 0xCD;
    wr16(frame, 2, body.length);
    frame.set(obf, 4);
    frame[frame.length - 2] = 0xDC;
    frame[frame.length - 1] = 0xBA;
    return frame;
  }

  function decodeK10Frame(frame) {
    if (!frame || frame.length < 12) return null;
    if (frame[0] !== 0xAB || frame[1] !== 0xCD) return null;
    if (frame[frame.length - 2] !== 0xDC || frame[frame.length - 1] !== 0xBA) return null;
    var bodyLen = rd16(frame, 2);
    if (bodyLen + 8 !== frame.length || bodyLen < 4) return null;
    var plain = xorBytes(frame.subarray(4, 4 + bodyLen + 2));
    var body = plain.subarray(0, plain.length - 2);
    var crc = rd16(plain, body.length);
    if (crc !== 0xFFFF && crc !== crc16x25(body)) return null;
    return {
      cmd: rd16(body, 0),
      declaredLen: rd16(body, 2),
      payload: body.slice(4),
      crcVerified: crc !== 0xFFFF
    };
  }

  function createK10Parser() {
    var buffer = [];
    return {
      feed: function (chunk) {
        var out = [];
        for (var i = 0; i < chunk.length; i++) buffer.push(chunk[i]);
        while (buffer.length) {
          if (buffer[0] !== 0xAB || (buffer.length > 1 && buffer[1] !== 0xCD)) {
            buffer.shift();
            continue;
          }
          if (buffer.length < 4) break;
          var total = (buffer[2] | (buffer[3] << 8)) + 8;
          if (total < 12 || total > 0x400) { buffer.shift(); continue; }
          if (buffer.length < total) break;
          var candidate = new Uint8Array(buffer.slice(0, total));
          var parsed = decodeK10Frame(candidate);
          if (!parsed) { buffer.shift(); continue; }
          buffer.splice(0, total);
          out.push(parsed);
        }
        return out;
      },
      reset: function () { buffer = []; },
      pendingBytes: function () { return buffer.length; }
    };
  }

  // ---------------- 命令构造 ----------------

  function buildK5Hello(timestamp) {
    var body = new Uint8Array(4);
    wr32(body, 0, timestamp == null ? 0xFFFFFFFF : timestamp);
    return encodeK5Frame(K5_CMD.HELLO, body);
  }
  function buildK5Read(offset, size, timestamp) {
    var body = new Uint8Array(8);
    wr16(body, 0, offset & 0xFFFF);
    body[2] = size & 0xFF;
    body[3] = 0;
    wr32(body, 4, timestamp);
    return encodeK5Frame(K5_CMD.READ, body);
  }
  function buildK5Write(offset, bytes, timestamp) {
    var body = new Uint8Array(8 + bytes.length);
    wr16(body, 0, offset & 0xFFFF);
    body[2] = bytes.length & 0xFF;
    body[3] = 1;
    wr32(body, 4, timestamp);
    body.set(bytes, 8);
    return encodeK5Frame(K5_CMD.WRITE, body);
  }
  function buildK5ExtRead(address, size, timestamp) {
    // 内层声明 8 字节（Offset/Size/Pad/Timestamp），随后附带 ADD 低 16 位
    var body = new Uint8Array(10);
    wr16(body, 0, (address >>> 16) & 0xFFFF);
    body[2] = size & 0xFF;
    body[3] = 0;
    wr32(body, 4, timestamp);
    wr16(body, 8, address & 0xFFFF);
    return encodeK5Frame(K5_CMD.EXT_READ, body, 8);
  }
  function buildK5ExtWrite(address, bytes, timestamp) {
    // Data[0..1] 为 ADD 低 16 位，实际数据从 Data[2] 起
    var body = new Uint8Array(10 + bytes.length);
    wr16(body, 0, (address >>> 16) & 0xFFFF);
    body[2] = (bytes.length + 2) & 0xFF;
    body[3] = 0;
    wr32(body, 4, timestamp);
    wr16(body, 8, address & 0xFFFF);
    body.set(bytes, 10);
    return encodeK5Frame(K5_CMD.EXT_WRITE, body, 28);
  }
  function buildK5SharedRead(address, size, timestamp) {
    var body = new Uint8Array(10);
    wr16(body, 0, (address >>> 16) & 0xFFFF);
    body[2] = size & 0xFF;
    body[3] = 0;
    wr32(body, 4, timestamp);
    wr16(body, 8, address & 0xFFFF);
    return encodeK5Frame(K5_CMD.SHARED_READ, body, 8);
  }
  function buildK5SharedWrite(address, bytes, timestamp) {
    var body = new Uint8Array(10 + bytes.length);
    wr16(body, 0, (address >>> 16) & 0xFFFF);
    body[2] = (bytes.length + 2) & 0xFF;
    body[3] = 0;
    wr32(body, 4, timestamp);
    wr16(body, 8, address & 0xFFFF);
    body.set(bytes, 10);
    return encodeK5Frame(K5_CMD.SHARED_WRITE, body, 28);
  }
  function buildK5Reboot() {
    return encodeK5Frame(K5_CMD.REBOOT, new Uint8Array(0));
  }

  function buildK10Hello(session, utcSeconds) {
    var payload = new Uint8Array(24);
    wr32(payload, 0, session >>> 0);
    wr32(payload, 4, utcSeconds >>> 0);
    return encodeK10Frame(K10_CMD.HELLO, 4, payload);
  }
  function buildK10Read(address, count, session) {
    var payload = new Uint8Array(12);
    wr32(payload, 0, address);
    wr16(payload, 4, count);
    wr32(payload, 8, session >>> 0);
    return encodeK10Frame(K10_CMD.READ, 12, payload);
  }
  function buildK10Write(address, bytes, session) {
    // 官方 CPS：固定 128B 数据区（payload 共 140B），u16DataLen 表示本次有效字节数（≤128）
    if (bytes.length > 128) throw new Error("K10 单次写入不能超过 128 字节");
    var payload = new Uint8Array(140);
    wr32(payload, 0, address >>> 0);
    wr16(payload, 4, bytes.length);
    payload[6] = 0;
    payload[7] = 0;
    wr32(payload, 8, session >>> 0);
    payload.set(bytes, 12);
    return encodeK10Frame(K10_CMD.WRITE, 12, payload);
  }
  function buildK10Reboot() {
    return encodeK10Frame(K10_CMD.REBOOT, 0, new Uint8Array(0));
  }

  function parseK5HelloReply(body) {
    if (!body || body.length < 16) return "";
    var end = 0;
    while (end < 16 && body[end] !== 0) end += 1;
    var text = "";
    for (var i = 0; i < end; i++) text += String.fromCharCode(body[i]);
    return text;
  }

  function parseK10HelloReply(payload) {
    if (!payload || payload.length < 52) return null;
    var end = 0;
    while (end < 16 && payload[end] !== 0) end += 1;
    var firmware = "";
    for (var i = 0; i < end; i++) firmware += String.fromCharCode(payload[i]);
    return {
      firmware: firmware,
      passwordValid: payload[16],
      startLock: payload[17],
      paramsVersion: payload[18]
    };
  }

  /** 通用串口回合：写一帧，等待指定响应的解析结果（由调用方传入匹配函数） */
  function createPortLink(port, options) {
    options = options || {};
    var reader = null;
    var buffer = new Uint8Array(0);
    var closed = false;

    function ensureReader() {
      if (reader || !port.readable) return reader;
      reader = port.readable.getReader();
      return reader;
    }

    function releaseReader() {
      if (!reader) return;
      try { reader.releaseLock(); } catch (e) { /* 忽略 */ }
      reader = null;
    }

    function waitForReply(expect, timeoutMs) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timer = null;
        function finish(err, value) {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          if (err) reject(err); else resolve(value);
        }
        timer = setTimeout(function () { finish({ code: "TIMEOUT", message: "设备无响应超时" }); }, timeoutMs || 2500);
        (function readLoop() {
          var r = ensureReader();
          if (!r) { finish({ code: "DISCONNECTED", message: "串口已断开" }); return; }
          r.read().then(function (res) {
            if (settled) return;
            if (res.done) { finish({ code: "DISCONNECTED", message: "串口已断开" }); return; }
            var value = res.value || new Uint8Array(0);
            var merged = new Uint8Array(buffer.length + value.length);
            merged.set(buffer); merged.set(value, buffer.length);
            buffer = merged;
            var matched = expect(buffer);
            if (matched == null) { readLoop(); return; }
            buffer = matched.rest;
            finish(null, matched.value);
          }).catch(function (err) {
            finish({ code: "DISCONNECTED", message: (err && err.message) || "串口读取失败" });
          });
        })();
      });
    }

    return {
      writeChunks: function (bytes) {
        return new Promise(function (resolve, reject) {
          if (closed || !port.writable) { reject({ code: "DISCONNECTED", message: "串口已断开" }); return; }
          var writer;
          try { writer = port.writable.getWriter(); } catch (err) { reject(err); return; }
          (async function () {
            try {
              for (var i = 0; i < bytes.length; i += 64) {
                await writer.write(bytes.slice(i, i + 64));
                await new Promise(function (r) { setTimeout(r, 1); });
              }
              try { writer.releaseLock(); } catch (e) { /* 忽略 */ }
              resolve();
            } catch (err) {
              try { writer.releaseLock(); } catch (e) { /* 忽略 */ }
              reject({ code: "DISCONNECTED", message: "串口写入失败" });
            }
          })();
        });
      },
      waitForReply: waitForReply,
      close: function () {
        closed = true;
        releaseReader();
      },
      resetBuffer: function () { buffer = new Uint8Array(0); }
    };
  }

  RC.programmerProtocol = {
    OBFUSCATION: OBFUSCATION,
    K5_CMD: K5_CMD,
    K10_CMD: K10_CMD,
    K10_FLASH_LIMIT: K10_FLASH_LIMIT,
    xorBytes: xorBytes,
    crc16xmodem: crc16xmodem,
    crc16x25: crc16x25,
    encodeK5Frame: encodeK5Frame,
    decodeK5Frame: decodeK5Frame,
    createK5Parser: createK5Parser,
    encodeK10Frame: encodeK10Frame,
    decodeK10Frame: decodeK10Frame,
    createK10Parser: createK10Parser,
    buildK5Hello: buildK5Hello,
    buildK5Read: buildK5Read,
    buildK5Write: buildK5Write,
    buildK5ExtRead: buildK5ExtRead,
    buildK5ExtWrite: buildK5ExtWrite,
    buildK5SharedRead: buildK5SharedRead,
    buildK5SharedWrite: buildK5SharedWrite,
    buildK5Reboot: buildK5Reboot,
    buildK10Hello: buildK10Hello,
    buildK10Read: buildK10Read,
    buildK10Write: buildK10Write,
    buildK10Reboot: buildK10Reboot,
    parseK5HelloReply: parseK5HelloReply,
    parseK10HelloReply: parseK10HelloReply,
    createPortLink: createPortLink
  };
})(window);
