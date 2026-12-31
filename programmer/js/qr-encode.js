/* ============================================================
 * RadioChat · 共用 Web 页面
 * qr-encode.js —— RCQR1 文本帧生成（实验功能与后续分享复用）
 *
 * 与扫码接收端保持一致：
 *   RCQR1|text|<index>|<total>|<crc32>|<chunk>
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var MAX_BYTES = 32768;
  var MAX_TOTAL = 400;
  var MAX_CHUNK_BYTES = 120;

  function utf8Bytes(text) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(String(text));
    }
    var encoded = unescape(encodeURIComponent(String(text)));
    var out = new Uint8Array(encoded.length);
    for (var i = 0; i < encoded.length; i++) out[i] = encoded.charCodeAt(i);
    return out;
  }

  var crcTable = null;

  function crc32(bytes) {
    if (!crcTable) {
      crcTable = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) {
          c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        }
        crcTable[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xFF];
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function base64url(bytes) {
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function clampChunk(value) {
    var number = Number(value);
    if (!isFinite(number)) return MAX_CHUNK_BYTES;
    return Math.max(40, Math.min(MAX_CHUNK_BYTES, Math.round(number)));
  }

  /**
   * @param {string} text
   * @param {number} chunkSize
   * @param {string} [type] RCQR1 类型，默认 text（名片用 card）
   * @returns {{frames: string[], total: number, bytes: number} | {error: string, total?: number, bytes?: number}}
   */
  function buildFrames(text, chunkSize, type) {
    var frameType = type || "text";
    var bytes = utf8Bytes(text);
    if (!bytes.length) return { error: "empty" };

    var size = clampChunk(chunkSize);
    var total = Math.ceil(bytes.length / size);
    if (total > MAX_TOTAL || bytes.length > MAX_BYTES) {
      return { error: "tooLong", total: total, bytes: bytes.length };
    }

    var crc = ("00000000" + crc32(bytes).toString(16)).slice(-8);
    var frames = [];
    for (var i = 0; i < total; i++) {
      var chunk = bytes.slice(i * size, (i + 1) * size);
      frames.push(
        "RCQR1|" + frameType + "|" + (i + 1) + "|" + total + "|" + crc + "|" + base64url(chunk)
      );
    }
    return { frames: frames, total: total, bytes: bytes.length };
  }

  /** 预渲染所有二维码帧为离屏 canvas（同一播放会话内只编码一次，切帧同步绘制不闪白） */
  function renderCanvases(frames, scale, margin) {
    var cell = scale || 8;
    var pad = margin != null ? margin : 4;
    // 1. 先算每个分帧所需的最小模块数，取最大值并反推统一 QR 版本号，保证每一帧矩阵外框尺寸完全一致
    var maxCount = 0;
    for (var i = 0; i < frames.length; i++) {
      var probe = global.qrcode(0, "M");
      probe.addData(frames[i]);
      probe.make();
      var cnt = probe.getModuleCount();
      if (cnt > maxCount) maxCount = cnt;
    }
    var typeNum = Math.max(1, Math.round((maxCount - 17) / 4));
    var canvasSize = (typeNum * 4 + 17 + pad * 2) * cell;
    var list = [];
    for (var k = 0; k < frames.length; k++) {
      var qr = global.qrcode(typeNum, "M");
      qr.addData(frames[k]);
      qr.make();
      var mCount = qr.getModuleCount();
      var offset = Math.floor((canvasSize - mCount * cell) / 2);
      var c = document.createElement("canvas");
      c.width = canvasSize;
      c.height = canvasSize;
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvasSize, canvasSize);
      ctx.fillStyle = "#000000";
      for (var r = 0; r < mCount; r++) {
        for (var col = 0; col < mCount; col++) {
          if (qr.isDark(r, col)) ctx.fillRect(offset + col * cell, offset + r * cell, cell, cell);
        }
      }
      list.push(c);
    }
    return list;
  }

  RC.qrEncode = {
    MAX_BYTES: MAX_BYTES,
    MAX_TOTAL: MAX_TOTAL,
    MAX_CHUNK_BYTES: MAX_CHUNK_BYTES,
    utf8Bytes: utf8Bytes,
    crc32: crc32,
    base64url: base64url,
    buildFrames: buildFrames,
    renderCanvases: renderCanvases
  };
})(window);
