/* ============================================================
 * RadioChat · 共用 Web 页面
 * programmer-device.js —— 设备探测、心跳、读取/备份/差异/写入/回读
 *
 * 只在 PC 浏览器（Web Serial）运行，经编程串口直连电台；
 * 手机原生不代理串口。全部写入均先探测并记录身份，写入前重新探测、
 * 块间心跳，未知/跨平台/未验证布局只读。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var HEARTBEAT_MS = 2500;
  var BAUD_RATE = 38400;

  function protocol() { return RC.programmerProtocol; }
  function layouts() { return RC.programmerLayouts; }

  function err(code, message) {
    return { code: code, message: message };
  }

  function nowMs() { return Date.now(); }

  function normalizeVersion(raw) {
    return String(raw == null ? "" : raw).replace(/[\u0000\uFFFD]/g, "").trim();
  }

  /** 版本字符串 -> 固件品牌 / 候选布局 ID（布局仍按协议族与能力表校验） */
  function classifyK5Version(rawVersion, transport, portInfo) {
    var v = normalizeVersion(rawVersion);
    var brand = "unknown";
    var layoutId = "unknown";
    if (/^k5_/i.test(v) || /^\d+\.\d{1,2}(\.\d+)?$/.test(v)) {
      // 原厂 K5/K6 版本字符串存在带 "k5_" 前缀（k5_2.01.23）与纯数字（3.00.xx / 2.01.xx）两种格式
      brand = "stock";
      layoutId = "uvk5-stock";
    } else if (/^7\./.test(v) || /^k1_/i.test(v)) {
      brand = "stock";
      layoutId = "uvk1-stock";
    } else if (/^F4HWN/i.test(v)) {
      brand = "f4hwn";
      var m = /v\s*([0-9]+)/i.exec(v);
      var major = m ? parseInt(m[1], 10) : 0;
      // PUYA CDC（VID 36B7）与 f4hwn k1/v3 版本串指向 UV-K1 / K5 V3 平台；
      // 跨平台版本号（如 K1 链路读到 v4）必须保持只读。
      var isK1 = transport === "usb" ||
        (portInfo && Number(portInfo.vendorId) === 0x36B7) ||
        /^f4hwn.*(k1|v3)/i.test(v);
      if (isK1) {
        layoutId = major >= 5 ? "uvk1-f4hwn-v5" : "unknown";
      } else {
        layoutId = major >= 5 ? "unknown" : (major === 4 ? "uvk5-f4hwn-v4" : "unknown");
      }
    } else if (/^L_BL[0-9]{3}/i.test(v)) {
      brand = "losehu";
      layoutId = "losehubl";
    } else if (/^UVE/i.test(v)) {
      brand = "losehu";
      layoutId = "losehu124h";
    } else if (/^LOSEHU/i.test(v)) {
      brand = "losehu";
      layoutId = losehuLayout(v);
    }
    return { brand: brand, layoutId: layoutId };
  }

  function losehuLayout(rawVersion) {
    // 先剥离 - 后的自定义版本后缀（如 LOSEHU133-kiss-t 中的 "kiss" 含 K，不能误判成扩容 K 版）
    var v = String(rawVersion || "").split(/[-\s]/)[0];
    if (/L_BL/i.test(v)) return "losehubl";
    if (/P.*K/i.test(v)) return "ltsk";
    if (/P/i.test(v)) return "lts";
    if (/D/i.test(v)) return "losehud";
    if (/13[0-9].*HS/i.test(v)) return "losehu124h";
    if (/13[0-9].*H/i.test(v)) return "losehu124h";
    if (/13[0-9].*KS/i.test(v)) return "losehu120k";
    if (/13[0-9].*K/i.test(v)) return "losehu120k";
    if (/13[0-9]/i.test(v)) return "losehu118";
    if (/12[4-9].*HS/i.test(v)) return "losehu124h";
    if (/12[4-9].*H/i.test(v)) return "losehu124h";
    if (/12[0-3].*H/i.test(v)) return "losehu118h";
    if (/12[0-9].*KS/i.test(v)) return "losehu120k";
    if (/12[0-9].*K/i.test(v)) return "losehu120k";
    if (/12[0-9]/i.test(v)) return "losehu118";
    if (/11[8-9].*H/i.test(v)) return "losehu118h";
    if (/11[8-9].*K/i.test(v)) return "losehu118k";
    if (/11[8-9]/i.test(v)) return "losehu118";
    if (/11[2-7].*K/i.test(v)) return "losehu117k";
    if (/11[2-7]/i.test(v)) return "losehu117";
    return "uvk5-losehu";
  }

  function classifyK10Version(rawVersion) {
    var v = normalizeVersion(rawVersion);
    var brand = /F4HWN/i.test(v) ? "f4hwn" : "stock";
    var layoutId = "unknown";
    var verMatch = /8\.\d{2}\.\d{2,3}/.exec(v);
    if (/F4HWN/i.test(v)) layoutId = "uvk10-f4hwn-v8";
    else if (verMatch) layoutId = "uvk10-stock";
    else if (/^8\./.test(v)) layoutId = "uvk10-stock";
    return { brand: brand, layoutId: layoutId };
  }

  // ---------------- 会话：持久读循环 + 单等待者 ----------------

  function createSession(port, portInfo) {
    var P = protocol();
    var session = {
      port: port,
      portInfo: portInfo || {},
      open: true,
      protocol: "k5",
      layoutId: "unknown",
      descriptor: null,
      timestamp: 0xFFFFFFFF,
      sessionWord: 0,
      probedAt: 0,
      k5Parser: P.createK5Parser(),
      k10Parser: P.createK10Parser(),
      waiter: null,
      reader: null,
      reading: false,
      queue: Promise.resolve(),
      pendingTurns: 0
    };
    return session;
  }

  function ensureReader(s) {
    if (s.reader || !s.open || !s.port.readable) return;
    s.reader = s.port.readable.getReader();
    s.reading = true;
    (function pump() {
      var reader = s.reader;
      if (!reader) return;
      reader.read().then(function (res) {
        if (!s.reading) return;
        if (res.done) {
          s.open = false;
          failWaiter(s, err("DISCONNECTED", "串口已断开"));
          return;
        }
        dispatchChunk(s, res.value || new Uint8Array(0));
        pump();
      }).catch(function () {
        s.open = false;
        failWaiter(s, err("DISCONNECTED", "串口已断开"));
      });
    })();
  }

  function dispatchChunk(s, chunk) {
    if (!chunk || !chunk.length) return;
    s.rxByteCount = (s.rxByteCount || 0) + chunk.length;
    var frames = s.protocol === "k10" ? s.k10Parser.feed(chunk) : s.k5Parser.feed(chunk);
    for (var i = 0; i < frames.length; i++) {
      var frame = frames[i];
      var cmd = s.protocol === "k10" ? frame.cmd : frame.id;
      if (s.waiter && s.waiter.expect === cmd) {
        var waiter = s.waiter;
        s.waiter = null;
        clearTimeout(waiter.timer);
        waiter.resolve(frame);
        return;
      }
    }
  }

  function failWaiter(s, error) {
    if (!s.waiter) return;
    var waiter = s.waiter;
    s.waiter = null;
    clearTimeout(waiter.timer);
    waiter.reject(error);
  }

  function writeChunks(s, bytes) {
    if (!s.open || !s.port.writable) return Promise.reject(err("DISCONNECTED", "串口已断开"));
    var writer;
    try { writer = s.port.writable.getWriter(); } catch (e) {
      return Promise.reject(err("DISCONNECTED", "串口写入失败"));
    }
    return new Promise(function (resolve, reject) {
      (async function () {
        try {
          for (var i = 0; i < bytes.length; i += 64) {
            await writer.write(bytes.slice(i, i + 64));
            await new Promise(function (r) { setTimeout(r, 1); });
          }
          try { writer.releaseLock(); } catch (e2) { /* 忽略 */ }
          resolve();
        } catch (e3) {
          try { writer.releaseLock(); } catch (e4) { /* 忽略 */ }
          reject(err("DISCONNECTED", "串口写入失败"));
        }
      })();
    });
  }

  function expect(s, expectCmd, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (s.waiter) { reject(err("BUSY", "上一次操作尚未结束")); return; }
      if (!s.open) { reject(err("DISCONNECTED", "串口已断开")); return; }
      var startRx = s.rxByteCount || 0;
      var timer = setTimeout(function () {
        if (s.waiter && s.waiter.timer === timer) s.waiter = null;
        var parser = s.protocol === "k10" ? s.k10Parser : s.k5Parser;
        var pend = parser && parser.pendingBytes ? parser.pendingBytes() : -1;
        reject(err("TIMEOUT", "设备无响应超时（本轮收到 " + ((s.rxByteCount || 0) - startRx) + " B，缓冲残留 " + pend + " B）"));
      }, timeoutMs || 2500);
      s.waiter = { expect: expectCmd, resolve: resolve, reject: reject, timer: timer };
      ensureReader(s);
    });
  }

  function closeSession(s) {
    if (!s) return Promise.resolve();
    s.open = false;
    s.reading = false;
    s.pendingTurns = 0;
    failWaiter(s, err("DISCONNECTED", "串口已断开"));
    var reader = s.reader;
    s.reader = null;
    if (!reader) return Promise.resolve();
    return Promise.resolve()
      .then(function () { return reader.cancel(); })
      .catch(function () {})
      .then(function () {
        try { reader.releaseLock(); } catch (e2) { /* 忽略 */ }
      });
  }

  // ---------------- 协议回合（串行队列：同一时刻最多一个请求在串口上） ----------------

  function isSessionBusy(s) {
    return !s || !s.open || s.pendingTurns > 0 || !!s.waiter;
  }

  function enqueueTurn(s, runFn) {
    if (!s.queue) s.queue = Promise.resolve();
    s.pendingTurns = (s.pendingTurns || 0) + 1;
    var next = s.queue.then(function () {
      if (!s.open) throw err("DISCONNECTED", "串口已断开");
      return runFn().then(function (res) {
        s.pendingTurns -= 1;
        return res;
      }, function (error) {
        s.pendingTurns -= 1;
        throw error;
      });
    }, function (error) {
      s.pendingTurns -= 1;
      throw error;
    });
    // 队列尾承诺吞掉单次错误，保证后续回合继续按序执行
    s.queue = next.then(function () {}, function () {});
    return next;
  }

  function _raw_k5Hello(s, timestamp) {
    var P = protocol();
    var useTs = timestamp == null ? s.timestamp : timestamp;
    var wait = expect(s, P.K5_CMD.HELLO_REPLY, 1800);
    return writeChunks(s, P.buildK5Hello(useTs)).then(function () {
      return wait;
    }).then(function (frame) {
      s.timestamp = useTs;
      return P.parseK5HelloReply(frame.body);
    });
  }
  function k5Hello(s, timestamp) {
    return enqueueTurn(s, function () {
      return _raw_k5Hello(s, timestamp);
    });
  }

  function _raw_k5Read(s, offset, size) {
    var P = protocol();
    var sizeNow = Math.min(size, 0x80);
    var wait = expect(s, P.K5_CMD.READ_REPLY, 4500);
    return writeChunks(s, P.buildK5Read(offset, sizeNow, s.timestamp)).then(function () {
      return wait;
    }).then(function (frame) {
      var body = frame.body;
      if (!body || body.length < 8) throw err("PROTOCOL", "读取响应长度异常");
      var rOffset = body[0] | (body[1] << 8);
      var rSize = body[2];
      if (rOffset !== (offset & 0xFFFF)) throw err("PROTOCOL", "读取偏移不匹配");
      if (body.length < 4 + rSize) throw err("PROTOCOL", "读取响应长度异常");
      return body.slice(4, 4 + rSize);
    });
  }
  function k5Read(s, offset, size) {
    return enqueueTurn(s, function () {
      return _raw_k5Read(s, offset, size);
    });
  }

  function _raw_k5Write(s, offset, bytes) {
    var P = protocol();
    var wait = expect(s, P.K5_CMD.WRITE_REPLY, 5000);
    return writeChunks(s, P.buildK5Write(offset, bytes, s.timestamp)).then(function () {
      return wait;
    }).then(function (frame) {
      var body = frame.body || [];
      var rOffset = body.length >= 2 ? (body[0] | (body[1] << 8)) : offset;
      if (rOffset !== (offset & 0xFFFF)) throw err("PROTOCOL", "写入应答偏移不匹配");
      return true;
    });
  }
  function k5Write(s, offset, bytes) {
    return enqueueTurn(s, function () {
      return _raw_k5Write(s, offset, bytes);
    });
  }

  function readK5Range(s, start, length, step, onProgress) {
    var out = new Uint8Array(length);
    var chunk = step || 0x80;
    var offset = 0;
    function readBlock(retry) {
      if (offset >= length) {
        if (onProgress) onProgress(length, length);
        return Promise.resolve(out);
      }
      var want = Math.min(chunk, length - offset);
      var blockStart = start + offset;
      return k5Read(s, blockStart, want).then(function (data) {
        if (!data || data.length < want) {
          if (retry > 0) return retryAfterDelay();
          throw err("TIMEOUT", "读取地址 0x" + blockStart.toString(16).toUpperCase() + " 返回长度不足");
        }
        out.set(data.slice(0, want), offset);
        offset += want;
        if (onProgress) onProgress(offset, length);
        return readBlock(1);
      }, function (e) {
        if (retry > 0) return retryAfterDelay();
        throw e;
      });
    }
    function retryAfterDelay() {
      s.k5Parser.reset();
      return new Promise(function (resolve) { setTimeout(resolve, 150); }).then(function () {
        return readBlock(0);
      });
    }
    return readBlock(1);
  }

  function newSessionWord() {
    if (global.crypto && global.crypto.getRandomValues) {
      var arr = new Uint32Array(1);
      global.crypto.getRandomValues(arr);
      return arr[0] >>> 0;
    }
    return (Math.floor(Math.random() * 0x7FFFFFFF) ^ (Date.now() & 0x7FFFFFFF)) >>> 0;
  }

  function _raw_k10Hello(s) {
    var P = protocol();
    var sessionWord = s.sessionWord || newSessionWord();
    var utc = Math.floor(Date.now() / 1000) >>> 0;
    var wait = expect(s, P.K10_CMD.HELLO_REPLY, 1800);
    return writeChunks(s, P.buildK10Hello(sessionWord, utc)).then(function () {
      return wait;
    }).then(function (frame) {
      var info = P.parseK10HelloReply(frame.payload);
      if (!info) throw err("PROTOCOL", "握手响应格式异常");
      s.sessionWord = sessionWord;
      return info.firmware;
    });
  }
  function k10Hello(s) {
    return enqueueTurn(s, function () {
      return _raw_k10Hello(s);
    });
  }

  function _raw_k10Read(s, address, count) {
    var P = protocol();
    var want = Math.min(count, 128);
    var wait = expect(s, P.K10_CMD.READ_REPLY, 2200);
    return writeChunks(s, P.buildK10Read(address, want, s.sessionWord)).then(function () {
      return wait;
    }).then(function (frame) {
      var body = frame.payload;
      if (!body || body.length < 8) throw err("PROTOCOL", "K10 读取响应长度异常");
      var rAddr = (body[0] | (body[1] << 8) | (body[2] << 16) | (body[3] << 24)) >>> 0;
      if (rAddr !== (address >>> 0)) throw err("PROTOCOL", "K10 读取地址不匹配");
      var rCount = body[4] | (body[5] << 8);
      return body.slice(8, 8 + rCount);
    });
  }
  function k10Read(s, address, count) {
    return enqueueTurn(s, function () {
      return _raw_k10Read(s, address, count);
    });
  }

  function _raw_k10Write(s, address, bytes) {
    if (bytes.length % 8 !== 0) {
      var padded = new Uint8Array(Math.ceil(bytes.length / 8) * 8).fill(0xFF);
      padded.set(bytes);
      bytes = padded;
    }
    var P = protocol();
    if (address + bytes.length > P.K10_FLASH_LIMIT) {
      return Promise.reject(err("PROTECTED", "写入超出允许地址范围"));
    }
    var wait = expect(s, P.K10_CMD.WRITE_REPLY, 2200);
    return writeChunks(s, P.buildK10Write(address, bytes, s.sessionWord)).then(function () {
      return wait;
    }).then(function (frame) {
      var body = frame.payload;
      var rAddr = body.length >= 4 ? ((body[0] | (body[1] << 8) | (body[2] << 16) | (body[3] << 24)) >>> 0) : address;
      if (rAddr !== (address >>> 0)) throw err("PROTOCOL", "K10 写入应答地址不匹配");
      return true;
    });
  }
  function k10Write(s, address, bytes) {
    return enqueueTurn(s, function () {
      return _raw_k10Write(s, address, bytes);
    });
  }

  function k10ReadRange(s, start, length, onProgress) {
    var out = new Uint8Array(length);
    var offset = 0;
    function next() {
      if (offset >= length) {
        if (onProgress) onProgress(length, length);
        return Promise.resolve(out);
      }
      var want = Math.min(128, length - offset);
      return k10Read(s, start + offset, want).then(function (data) {
        out.set(data.slice(0, Math.min(want, data.length)), offset);
        offset += want;
        if (onProgress) onProgress(offset, length);
        return next();
      });
    }
    return next();
  }

  // ---------------- 探测 / 心跳 ----------------

  function applyDescriptor(s, rawVersion, transportHint) {
    var L = layouts();
    var v = normalizeVersion(rawVersion);
    var isK10 = s.protocol === "k10";
    var cls = isK10 ? classifyK10Version(v) : classifyK5Version(v, transportHint, s.portInfo);
    var layoutId = cls.layoutId;
    var layout = L.lookupLayout(layoutId);
    if (!layout) {
      layoutId = "unknown";
      layout = L.lookupLayout("unknown");
    }
    var writable = !!(layout && layout.writable && layout.id !== "unknown");
    s.layoutId = layoutId;
    s.descriptor = {
      transport: isK10 ? "usb" : "serial",
      protocolFamily: layout ? layout.protocolFamily : (isK10 ? "uvk10pro-k8" : "uvk5-dp32g030"),
      firmwareBrand: cls.brand,
      firmwareVersion: v,
      modelFamily: layout ? layout.modelFamily : "unknown",
      layoutId: layoutId,
      capacityBytes: layout ? layout.capacityBytes : 0,
      writable: writable,
      readonlyReason: layout && writable ? "" :
        (layoutId === "unknown"
          ? ("未识别的固件版本「" + (v || "空") + "」，暂不支持直接写入，请先备份或导出配置")
          : ((layout && layout.readonlyReason) || ("该固件版本（" + v + "）尚未开放直接写入"))),
      capabilities: writable ? ["read", "write", "backup", "restore"] : ["read", "backup"],
      rawVersion: v,
      portInfo: s.portInfo,
      protocol: s.protocol
    };
    return s.descriptor;
  }

  function cloneDescriptor(d) {
    if (!d) return null;
    return {
      transport: d.transport,
      protocolFamily: d.protocolFamily,
      firmwareBrand: d.firmwareBrand,
      firmwareVersion: d.firmwareVersion,
      modelFamily: d.modelFamily,
      layoutId: d.layoutId,
      capacityBytes: d.capacityBytes,
      writable: d.writable,
      readonlyReason: d.readonlyReason || "",
      capabilities: (d.capabilities || []).slice(),
      rawVersion: d.rawVersion,
      portInfo: d.portInfo ? Object.assign({}, d.portInfo) : {},
      protocol: d.protocol
    };
  }

  /** 只读探测：先尝试 K5 握手，无响应再尝试 K10 USB 握手 */
  function probeSession(s, hint) {
    s.k5Parser.reset();
    s.k10Parser.reset();
    s.protocol = "k5";
    s.timestamp = 0xFFFFFFFF;
    return k5Hello(s, 0xFFFFFFFF).then(function (version) {
      s.probedAt = nowMs();
      return applyDescriptor(s, version, (s.portInfo && s.portInfo.transport) || hint || "serial");
    }).catch(function (firstError) {
      if (firstError && firstError.code === "DISCONNECTED") throw firstError;
      s.k5Parser.reset();
      s.k10Parser.reset();
      s.protocol = "k10";
      s.sessionWord = 0;
      return k10Hello(s).then(function (version) {
        s.probedAt = nowMs();
        return applyDescriptor(s, version, "usb");
      }).catch(function () {
        throw err("NO_RESPONSE", "未检测到电台响应，请检查写频线与端口");
      });
    });
  }

  /** 心跳：重新握手并比对原始版本串 */
  function heartbeat(s) {
    if (!s || !s.descriptor || !s.open) return Promise.reject(err("DISCONNECTED", "串口已断开"));
    var want = s.descriptor.rawVersion;
    var run = s.protocol === "k10" ? k10Hello(s) : k5Hello(s, s.timestamp == null ? 0xFFFFFFFF : s.timestamp);
    return run.then(function (version) {
      var v = normalizeVersion(version);
      if (v !== want) throw err("MISMATCH", "设备已变化，请重新探测");
      return true;
    });
  }

  // ---------------- 读取/备份 ----------------

  function physicalBackupEnd(layout) {
    var end = layout.backupEnd || 0x2000;
    // 普通 0x051B 命令仅映射内部 8KB EEPROM；外部 SPI 扩容存储需专用扩展命令，走 0x051B 时严禁超 8KB
    if (layout.protocol === "k5" && layout.recordFormat !== "f4hwn") {
      end = Math.min(end, 0x2000);
    }
    return end;
  }

  function readLayout(s, layout, onProgress) {
    if (layout.protocol === "k10") return k10ReadRange(s, 0x00000, layout.backupEnd || 0x11400, onProgress);
    return readK5Range(s, 0, physicalBackupEnd(layout), 0x80, onProgress);
  }

  function parseChannelImage(layout, image) {
    var L = layouts();
    var channels = [];
    var recordSize = layout.channelRecordSize;
    for (var slot = 1; slot <= layout.maxChannels; slot += 1) {
      var recOff = layout.channelBase + (slot - 1) * recordSize;
      var record = image.subarray(recOff, recOff + recordSize);
      var attrOff = L.attrOffset(layout, slot);
      var attrSize = layout.attrSize || 1;
      var attr = attrSize === 2
        ? (image[attrOff] | (image[attrOff + 1] << 8))
        : image[attrOff];
      var nameBytes = null;
      if (layout.protocol !== "k10") {
        var nameOff = L.nameOffset(layout, slot);
        nameBytes = image.subarray(nameOff, nameOff + layout.nameSize);
      }
      var ch = L.decodeChannel(layout, slot, record, attr, nameBytes);
      if (ch) channels.push(ch);
    }
    return channels;
  }

  // ---------------- 差异与写入计划 ----------------

  function bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function buildWritePlan(layout, image, channels) {
    var L = layouts();
    var plan = [];
    var expected = new Uint8Array(image.length);
    expected.set(image);
    var bySlot = {};
    (channels || []).forEach(function (ch) {
      if (ch && ch.slot != null) bySlot[Number(ch.slot)] = ch;
    });
    var conflict = null;
    var attrSize = layout.attrSize || 1;
    for (var slot = 1; slot <= layout.maxChannels; slot += 1) {
      var ch = bySlot[slot];
      if (!ch) continue;
      var recOff = layout.channelBase + (slot - 1) * layout.channelRecordSize;
      var existingRecord = image.subarray(recOff, recOff + layout.channelRecordSize);
      var attrOff = L.attrOffset(layout, slot);
      var existingAttr = attrSize === 2
        ? (image[attrOff] | (image[attrOff + 1] << 8))
        : image[attrOff];
      var nameOff = layout.protocol === "k10" ? null : L.nameOffset(layout, slot);
      var existingName = nameOff == null ? null : image.subarray(nameOff, nameOff + layout.nameSize);
      var empty = ch.empty || (!ch.name && !ch.rx && !ch.tx);
      var encoded = L.encodeChannel(layout, empty ? { empty: true } : ch, existingRecord);
      var attr = L.encodeAttr(layout, empty ? { empty: true } : ch, parseFloat(ch.rx), existingAttr);
      if (attr < 0) {
        conflict = { slot: slot, reason: "band" };
        continue;
      }
      if (!bytesEqual(existingRecord, encoded.record)) {
        expected.set(encoded.record, recOff);
        plan.push({ kind: "record", address: recOff, length: layout.channelRecordSize, before: existingRecord.slice(), after: encoded.record.slice(), slot: slot });
      }
      if (existingAttr !== attr) {
        var afterAttr = attrSize === 2 ? [attr & 0xFF, (attr >> 8) & 0xFF] : [attr];
        var beforeAttr = attrSize === 2
          ? [existingAttr & 0xFF, (existingAttr >> 8) & 0xFF]
          : [existingAttr];
        expected.set(afterAttr, attrOff);
        plan.push({ kind: "attr", address: attrOff, length: attrSize, before: beforeAttr, after: afterAttr, slot: slot });
      }
      if (nameOff != null && !bytesEqual(existingName, encoded.name)) {
        expected.set(encoded.name, nameOff);
        plan.push({ kind: "name", address: nameOff, length: layout.nameSize, before: existingName.slice(), after: encoded.name.slice(), slot: slot });
      }
    }
    return { operations: plan, conflict: conflict, count: plan.length, expected: expected };
  }

  /** 过滤校准区：任何落在校准区的写入直接拒绝 */
  function filterProtected(layout, ops) {
    var L = layouts();
    var kept = [];
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (L.isProtected(layout, op.address, op.length)) continue;
      kept.push(op);
    }
    return kept;
  }

  /** 同一区域内重叠的操作按地址合并；K5 写入按 8 字节对齐单位合并为连续块，块内容取自预期镜像 */
  function mergeOperations(layout, ops, expected) {
    if (layout.protocol !== "k10" && expected) {
      var units = {};
      ops.forEach(function (op) {
        var start = Math.floor(op.address / 8) * 8;
        var end = op.address + op.length;
        for (var a = start; a < end; a += 8) units[a] = true;
      });
      var addresses = Object.keys(units).map(Number).sort(function (a, b) { return a - b; });
      var blocks = [];
      var cur = null;
      addresses.forEach(function (addr) {
        if (cur && addr === cur.address + cur.after.length && cur.after.length + 8 <= 64) {
          var bytes = expected.slice(addr, addr + 8);
          for (var i = 0; i < 8; i++) cur.after.push(bytes[i]);
          return;
        }
        cur = { address: addr, length: 8, before: [], after: Array.prototype.slice.call(expected.slice(addr, addr + 8)) };
        blocks.push(cur);
      });
      blocks.forEach(function (b) { b.length = b.after.length; });
      return blocks;
    }
    var list = ops.slice().sort(function (a, b) { return a.address - b.address; });
    var out = [];
    list.forEach(function (op) {
      var containing = null;
      for (var i = 0; i < out.length; i++) {
        if (op.address >= out[i].address && op.address + op.length <= out[i].address + out[i].length) {
          containing = out[i];
          break;
        }
      }
      if (containing) {
        var off = op.address - containing.address;
        for (var j = 0; j < op.length; j++) containing.after[off + j] = op.after[j];
        return;
      }
      out.push({ address: op.address, length: op.length, before: op.before.slice(), after: op.after.slice() });
    });
    return out;
  }

  /** 把块切成写入粒度：K5 以 8 字节对齐的 64 B 块，K10 以 64 B（写缓冲区上限）块 */
  function chunkBlocks(layout, blocks, maxChunk) {
    var out = [];
    var limit = maxChunk || 0x40;
    blocks.forEach(function (block) {
      if (layout.protocol !== "k10" && block.address % 8 === 0 && block.length % 8 === 0 && block.length <= limit) {
        out.push({ address: block.address, bytes: block.after.slice(0), before: block.before.slice(0) });
        return;
      }
      var off = 0;
      while (off < block.length) {
        var len = Math.min(limit, block.length - off);
        if (layout.protocol !== "k10" && len % 8 !== 0) {
          var aligned = Math.ceil(len / 8) * 8;
          if (aligned <= limit) len = aligned;
        }
        if (layout.protocol === "k10") len = Math.min(len, 64);
        out.push({
          address: block.address + off,
          bytes: block.after.slice(off, off + len),
          before: block.before.slice(off, off + len)
        });
        off += len;
      }
    });
    return out;
  }

  function writeLayoutChunk(s, layout, chunk) {
    if (layout.protocol === "k10") {
      if (chunk.address + chunk.bytes.length > protocol().K10_FLASH_LIMIT) {
        return Promise.reject(err("PROTECTED", "写入地址超出范围"));
      }
      return k10Write(s, chunk.address, chunk.bytes);
    }
    var alignedLen = chunk.bytes.length;
    if (alignedLen % 8 !== 0) {
      var padded = new Uint8Array(Math.ceil(alignedLen / 8) * 8);
      padded.set(chunk.bytes);
      for (var i = alignedLen; i < padded.length; i++) padded[i] = 0xFF;
      chunk.bytes = padded;
    }
    return k5Write(s, chunk.address, chunk.bytes);
  }

  function readLayoutChunk(s, layout, address, length) {
    if (layout.protocol === "k10") return k10Read(s, address, length);
    return k5Read(s, address, Math.min(length, 0x80));
  }

  /** 写入完成后重启手台，使 Flash 中的新频道/名称加载到 RAM 生效（对应 0x05DD） */
  function rebootSession(s) {
    var P = protocol();
    return enqueueTurn(s, function () {
      if (!s.open || !s.port.writable) return Promise.resolve(false);
      var frame = s.protocol === "k10" ? P.buildK10Reboot() : P.buildK5Reboot();
      return writeChunks(s, frame).then(function () { return true; }).catch(function () { return true; });
    });
  }

  /** 统计非空频道相对目标布局槽位上限的溢出情况（用于写入前强警告截断，绝不静默丢数据） */
  function analyzeChannelCapacity(channels, layout) {
    var maxSlots = (layout && layout.maxChannels) || 200;
    var overflow = [];
    var validInRange = 0;
    (channels || []).forEach(function (ch) {
      if (!ch || ch.empty) return;
      if (!ch.name && !ch.rx && !ch.tx) return;
      var slot = Number(ch.slot) || 0;
      if (slot < 1 || slot > maxSlots) {
        overflow.push({ slot: slot, name: ch.name || (String(ch.rx || "?") + " MHz") });
      } else {
        validInRange += 1;
      }
    });
    return {
      maxChannels: maxSlots,
      overflowCount: overflow.length,
      overflow: overflow,
      inRangeCount: validInRange,
      truncated: overflow.length > 0
    };
  }

  /** 写入块硬边界校验：绝不写入校准区/Logo 保护区、系统保留区或超出布局允许地址范围 */
  function assertSafeWriteChunks(layout, chunks) {
    var L = layouts();
    (chunks || []).forEach(function (chunk, idx) {
      var addr = chunk.address;
      var len = chunk.bytes ? chunk.bytes.length : 0;
      if (!(addr >= 0) || !(len > 0) || !Number.isFinite(addr) || addr % 8 !== 0) {
        throw err("PROTECTED", "第 " + (idx + 1) + " 写入块地址非法（非 8 字节对齐或负数），已阻止写入");
      }
      if (L.isProtected(layout, addr, len)) {
        throw err("PROTECTED", "第 " + (idx + 1) + " 写入块触及校准区/保留区（0x" + addr.toString(16).toUpperCase() + "），已阻止写入");
      }
      var maxAllowed = layout.flashLimit || layout.backupEnd || (layout.capacityBytes || 0x2000);
      if (addr + len > maxAllowed) {
        throw err("PROTECTED", "第 " + (idx + 1) + " 写入块超出布局最大安全地址范围，已阻止写入");
      }
      if (layout.protocol === "k5" && (len % 8 !== 0)) {
        throw err("PROTECTED", "第 " + (idx + 1) + " K5 写入块长度不是 8 的倍数，已阻止写入");
      }
    });
  }

  function executeWrite(s, layout, chunks, options) {
    options = options || {};
    // 下发任何串口字节之前先整体验证所有写入块的安全边界（以 Promise 拒绝形式返回）
    var safetyGate;
    try { assertSafeWriteChunks(layout, chunks); safetyGate = Promise.resolve(); }
    catch (se) { safetyGate = Promise.reject(se); }
    var onProgress = options.onProgress || function () {};
    var onHeartbeat = options.onHeartbeat || function () {};
    var index = 0;
    var lastKeepAlive = 0;
    function next() {
      if (options.isAborted && options.isAborted()) {
        return Promise.reject(err("MISMATCH", "设备已变化，写入已中止"));
      }
      if (index >= chunks.length) return Promise.resolve({ written: index });
      var chunk = chunks[index];
      // 固件写频模式倒计时为 6 秒，每 3 秒续期一次即可，避免每块发 0x0514 握手导致手台背光反复被关闭
      var needKeepAlive = nowMs() - lastKeepAlive >= 3000;
      var preStep = needKeepAlive ? heartbeat(s).then(function () {
        onHeartbeat("ok");
        return writeLayoutChunk(s, layout, chunk);
      }, function (e) {
        onHeartbeat("failed");
        if (e && e.code === "MISMATCH") throw err("MISMATCH", "设备已变化，写入已中止");
        throw err((e && e.code) || "HEARTBEAT_FAILED", (e && e.code === "DISCONNECTED") ? "串口已断开" : "心跳失败，写入已中止");
      }) : Promise.resolve().then(function () {
        return writeLayoutChunk(s, layout, chunk);
      });
      lastKeepAlive = nowMs();
      return preStep.then(function () {
        var settleMs = layout.protocol === "k10" ? 80 : 120;
        return new Promise(function (resolve) { setTimeout(resolve, settleMs); });
      }).then(function () {
        return readLayoutChunk(s, layout, chunk.address, chunk.bytes.length);
      }).then(function (readBack) {
        if (!bytesEqual(readBack, chunk.bytes)) {
          throw err("VERIFY_FAILED", "第 " + (index + 1) + " 块回读校验失败");
        }
        index += 1;
        onProgress(index, chunks.length, chunk);
        return next();
      });
    }
    return safetyGate.then(next);
  }

  function restoreBackup(s, layout, backup, options) {
    var chunks = [];
    for (var off = 0; off < backup.length; off += 64) {
      var addr = (layout.backupStart || 0) + off;
      var len = Math.min(64, backup.length - off);
      if (layouts().isProtected(layout, addr, len)) continue;
      chunks.push({ address: addr, bytes: backup.slice(off, off + len), before: [], isRestore: true });
    }
    return executeWrite(s, layout, chunks, options);
  }


  // ---------------- 备份容器与匹配校验 ----------------

  var BACKUP_MAGIC = [0x52, 0x43, 0x42, 0x4B]; // "RCBK"

  function crc32(bytes) {
    var table = crc32.table || (crc32.table = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
      }
      return t;
    })());
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function asciiBytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0x7F);
    return out;
  }

  function parseAscii(bytes, maxLen) {
    if (!maxLen) maxLen = bytes.length;
    var s = "";
    for (var i = 0; i < bytes.length && i < maxLen; i++) {
      if (bytes[i] === 0) break;
      s += String.fromCharCode(bytes[i]);
    }
    return s;
  }

  function packBackupImage(layout, image) {
    var brand = String(layout.firmwareBrand || "unknown").slice(0, 31);
    var layoutId = String(layout.id || "unknown").slice(0, 63);
    var header = new Uint8Array(144);
    header.set(BACKUP_MAGIC, 0);
    header[4] = 1;
    header[5] = layout.protocol === "k10" ? 2 : 1;
    header[6] = brand.length;
    header[7] = layoutId.length;
    new DataView(header.buffer).setUint32(8, image.length, true);
    header.set(asciiBytes(brand), 16);
    header.set(asciiBytes(layoutId), 48);
    var out = new Uint8Array(header.length + image.length + 4);
    out.set(header, 0);
    out.set(image, header.length);
    new DataView(out.buffer).setUint32(header.length + image.length, crc32(image), true);
    return out;
  }

  function expectedRawSizes(layout) {
    var calStart = layout.calibration && layout.calibration.length ? layout.calibration[0].start : 0;
    var sizes = [];
    if ((layout.backupStart || 0) === 0) {
      if (calStart > 0) sizes.push(calStart);
      sizes.push(layout.backupEnd || layout.capacityBytes || 0x10000);
    }
    return sizes.filter(function (n) { return n >= 64 && n % 8 === 0; });
  }

  function scoreImageForLayout(layout, image) {
    if (!image || image.length < 256) return { ok: false, reason: "too_small" };
    var L = layouts();
    var allZero = true, allFF = true;
    for (var z = 0; z < image.length; z++) {
      if (image[z] !== 0) allZero = false;
      if (image[z] !== 0xFF) allFF = false;
      if (!allZero && !allFF) break;
    }
    if (allZero || allFF) return { ok: false, reason: "blank_image" };
    if (layout.protocol === "k10") return { ok: true };
    var attrBase = layout.attrBase || 0x8000;
    var recSize = layout.channelRecordSize || 16;
    if (image.length <= attrBase) return { ok: false, reason: "layout_size_mismatch" };
    var bandEdges = layout.bandEdges || [50, 108, 137, 174, 350, 400, 470];
    var plausible = 0, checked = 0, mismatchBand = 0;
    for (var s = 1; s <= Math.min(200, layout.maxChannels || 200); s++) {
      var recOff = (layout.channelBase || 0) + (s - 1) * recSize;
      var attrOff = attrBase + (s - 1) * (layout.attrSize || 1);
      if (recOff + 16 > image.length || attrOff >= image.length) break;
      var rxUnits = ((image[recOff] | (image[recOff + 1] << 8) | (image[recOff + 2] << 16) | ((image[recOff + 3] << 24) >>> 0))) >>> 0;
      var aLow = image[attrOff];
      var band = aLow & 7;
      checked += 1;
      if (rxUnits === 0xFFFFFFFF || aLow === 0xFF) {
        if (band === 7 || aLow === 0xFF) plausible += 1;
        continue;
      }
      var mhz = rxUnits / 1e5;
      if (mhz < 18 || mhz > 1000) continue;
      var calcBand = L.k5FreqBandIndex(mhz, layout);
      if (layout.recordFormat === "f4hwn") {
        if (aLow > 0x1F) continue;
        var scanHi = attrOff + 1 < image.length ? image[attrOff + 1] : 0;
        if (scanHi > 0x1F) continue;
        if ((calcBand & 7) !== band) { mismatchBand += 1; continue; }
      } else if ((calcBand & 7) !== band) {
        mismatchBand += 1;
        continue;
      }
      plausible += 1;
    }
    if (checked === 0 || plausible / checked < 0.85 || mismatchBand > checked * 0.15) {
      return { ok: false, reason: "layout_mismatch" };
    }
    return { ok: true };
  }

  function inspectBackupFile(fileBytes, currentLayout, currentDescriptor) {
    var layout = currentLayout;
    if (!fileBytes || !fileBytes.length) return { ok: false, reason: "empty_file" };
    var wrapped = fileBytes.length > 148 &&
      fileBytes[0] === BACKUP_MAGIC[0] && fileBytes[1] === BACKUP_MAGIC[1] &&
      fileBytes[2] === BACKUP_MAGIC[2] && fileBytes[3] === BACKUP_MAGIC[3];
    var meta = { format: wrapped ? "rcbak" : "raw", layoutId: "", firmwareBrand: "", size: fileBytes.length };
    var image = fileBytes;

    if (wrapped) {
      var ver = fileBytes[4];
      if (ver !== 1) return { ok: false, reason: "unsupported_version", meta: meta };
      var brandLen = fileBytes[6], idLen = fileBytes[7];
      if (brandLen > 31 || idLen > 63) return { ok: false, reason: "corrupt_header", meta: meta };
      var payloadLen = ((fileBytes[8] | (fileBytes[9] << 8) | (fileBytes[10] << 16) | (fileBytes[11] << 24)) >>> 0);
      if (fileBytes.length !== 144 + payloadLen + 4) return { ok: false, reason: "corrupt_length", meta: meta };
      image = fileBytes.slice(144, 144 + payloadLen);
      var crcOff = 144 + payloadLen;
      var expectCrc = ((fileBytes[crcOff] | (fileBytes[crcOff + 1] << 8) | (fileBytes[crcOff + 2] << 16) | (fileBytes[crcOff + 3] << 24)) >>> 0);
      meta.size = payloadLen;
      meta.firmwareBrand = parseAscii(fileBytes.slice(16, 16 + brandLen));
      meta.layoutId = parseAscii(fileBytes.slice(48, 48 + idLen));
      if (expectCrc !== crc32(image)) return { ok: false, reason: "crc_mismatch", meta: meta };
      if (layout && meta.layoutId !== layout.id) return { ok: false, reason: "layout_id_mismatch", meta: meta };
      if (currentDescriptor && meta.firmwareBrand && meta.firmwareBrand !== "unknown" &&
          currentDescriptor.firmwareBrand && meta.firmwareBrand !== currentDescriptor.firmwareBrand) {
        return { ok: false, reason: "brand_mismatch", meta: meta };
      }
    } else {
      var sizes = expectedRawSizes(layout);
      if (sizes.indexOf(fileBytes.length) < 0) {
        return { ok: false, reason: "raw_size_mismatch", expectedSizes: sizes, meta: meta };
      }
    }

    if (!layout || (layout.backupStart || 0) !== 0) {
      return { ok: false, reason: "unsupported_layout_offset", meta: meta };
    }
    var score = scoreImageForLayout(layout, image);
    if (!score.ok) return { ok: false, reason: score.reason, meta: meta };

    var preview = [];
    for (var s = 1; s <= Math.min(8, layout.maxChannels || 200); s++) {
      var ro = (layout.channelBase || 0) + (s - 1) * (layout.channelRecordSize || 16);
      if (ro + 16 > image.length) break;
      var r0 = ((image[ro] | (image[ro + 1] << 8) | (image[ro + 2] << 16) | (image[ro + 3] << 24)) >>> 0);
      var attrO = (layout.attrBase || 0x8000) + (s - 1) * (layout.attrSize || 1);
      var a0 = image[attrO];
      if (r0 === 0xFFFFFFFF || r0 === 0) continue;
      if (layout.recordFormat === "f4hwn" && (a0 & 7) === 7) continue;
      var no = (layout.nameBase || 0) + (s - 1) * (layout.nameSize || 16);
      var name = no + (layout.nameSize || 16) <= image.length ? layouts().decodeName(image.slice(no, no + (layout.nameSize || 16)), layout.charset || "gb2312") : "";
      preview.push("#" + s + " " + (r0 / 1e5).toFixed(3) + " MHz" + (name ? " · " + name : ""));
    }
    return { ok: true, bytes: image, wrapped: wrapped, meta: meta, preview: preview };
  }


  // ---------------- Android 原生 USB 串口 -> Web Serial 兼容适配器 ----------------

  function base64ToU8(b64) {
    var bin = atob(b64 || "");
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function u8ToBase64(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }

  /**
   * 把 Android 原生 programmer.usb.* Bridge 包装成一个符合浏览器 Web Serial 接口的 port 对象，
   * 让 createSession / readLayout / executeWrite 等全部协议逻辑原样复用。
   */
  function createNativeUsbPort(options) {
    options = options || {};
    var queue = [];
    var readersWaiters = [];
    var listeners = { disconnect: [] };
    var offData = null;
    var offState = null;
    var isOpen = false;
    var readableObj = null;
    var writableObj = null;

    function flushData(chunk) {
      if (readersWaiters.length) {
        var w = readersWaiters.shift();
        w.resolve({ done: false, value: chunk });
      } else {
        queue.push(chunk);
      }
    }

    function stopSubscriptions() {
      if (offData) { offData(); offData = null; }
      if (offState) { offState(); offState = null; }
    }

    function failReaders(message) {
      while (readersWaiters.length) {
        readersWaiters.shift().reject({ code: "DISCONNECTED", message: message || "串口已断开" });
      }
    }

    var port = {
      _isNativeUsb: true,
      getInfo: function () { return { usbVendorId: options.vendorId || 0, usbProductId: options.productId || 0 }; },
      addEventListener: function (type, fn) { if (type === "disconnect") listeners.disconnect.push(fn); },
      removeEventListener: function (type, fn) {
        if (type === "disconnect") listeners.disconnect = listeners.disconnect.filter(function (x) { return x !== fn; });
      },
      open: function (opts) {
        return global.RC.bridge.call("programmer.usb.open", {
          deviceId: options.deviceId || "",
          baudRate: (opts && opts.baudRate) || 38400
        }).then(function (res) {
          isOpen = true;
          offData = global.RC.bridge.on("programmer.usb.onData", function (payload) {
            if (payload && payload.data) flushData(base64ToU8(payload.data));
          });
          offState = global.RC.bridge.on("programmer.usb.onState", function (payload) {
            if (payload && payload.connected === false) {
              isOpen = false;
              stopSubscriptions();
              failReaders("串口已断开");
              port.readable = null;
              port.writable = null;
              listeners.disconnect.forEach(function (fn) { try { fn(); } catch (e) {} });
            }
          });
          port._label = (res && res.label) || options.label || "USB";
          port.readable = readableObj;
          port.writable = writableObj;
          return res;
        });
      },
      close: function () {
        isOpen = false;
        stopSubscriptions();
        port.readable = null;
        port.writable = null;
        var resume = port._resumeKiss !== undefined ? port._resumeKiss : (options.resumeKiss !== false);
        port._resumeKiss = undefined;
        var p = global.RC.bridge.call("programmer.usb.close", { resumeKiss: resume }).catch(function () {});
        while (readersWaiters.length) readersWaiters.shift().resolve({ done: true, value: undefined });
        return p;
      }
    };

    readableObj = {
      _locked: false,
      getReader: function () {
        if (readableObj._locked) throw new Error("ReadableStream is locked");
        readableObj._locked = true;
        return {
          read: function () {
            if (queue.length) return Promise.resolve({ done: false, value: queue.shift() });
            if (!isOpen) return Promise.resolve({ done: true, value: undefined });
            return new Promise(function (resolve, reject) { readersWaiters.push({ resolve: resolve, reject: reject }); });
          },
          cancel: function () {
            while (readersWaiters.length) readersWaiters.shift().resolve({ done: true, value: undefined });
            return Promise.resolve();
          },
          releaseLock: function () { readableObj._locked = false; }
        };
      }
    };

    writableObj = {
      _locked: false,
      getWriter: function () {
        if (writableObj._locked) throw new Error("WritableStream is locked");
        writableObj._locked = true;
        return {
          write: function (u8) {
            var bytes = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
            return global.RC.bridge.call("programmer.usb.write", { data: u8ToBase64(bytes) }).catch(function (e) {
              throw err("DISCONNECTED", (e && e.message) || "串口写入失败");
            });
          },
          releaseLock: function () { writableObj._locked = false; }
        };
      }
    };

    return port;
  }

  function nativeUsbAvailable() {
    return !!(global.RC && global.RC.bridge && global.RC.bridge.supports && global.RC.bridge.supports("programmer.usb.list"));
  }

  function listNativeUsbDevices() {
    if (!nativeUsbAvailable()) return Promise.resolve([]);
    return global.RC.bridge.call("programmer.usb.list", {}).then(function (res) {
      return (res && res.devices) || [];
    });
  }

  RC.programmerDevice = {
    BAUD_RATE: BAUD_RATE,
    HEARTBEAT_MS: HEARTBEAT_MS,
    classifyK5Version: classifyK5Version,
    classifyK10Version: classifyK10Version,
    normalizeVersion: normalizeVersion,
    createSession: createSession,
    createNativeUsbPort: createNativeUsbPort,
    nativeUsbAvailable: nativeUsbAvailable,
    listNativeUsbDevices: listNativeUsbDevices,
    closeSession: closeSession,
    probeSession: probeSession,
    heartbeat: heartbeat,
    isSessionBusy: isSessionBusy,
    cloneDescriptor: cloneDescriptor,
    readLayout: readLayout,
    parseChannelImage: parseChannelImage,
    buildWritePlan: buildWritePlan,
    analyzeChannelCapacity: analyzeChannelCapacity,
    assertSafeWriteChunks: assertSafeWriteChunks,
    filterProtected: filterProtected,
    mergeOperations: mergeOperations,
    chunkBlocks: chunkBlocks,
    executeWrite: executeWrite,
    rebootSession: rebootSession,
    writeLayoutChunk: writeLayoutChunk,
    readLayoutChunk: readLayoutChunk,
    restoreBackup: restoreBackup,
    packBackupImage: packBackupImage,
    inspectBackupFile: inspectBackupFile,
    k5Hello: k5Hello,
    k5Read: k5Read,
    k5Write: k5Write,
    k10Hello: k10Hello,
    k10Read: k10Read,
    k10Write: k10Write
  };
})(window);
