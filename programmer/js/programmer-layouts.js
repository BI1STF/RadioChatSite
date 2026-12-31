/* ============================================================
 * RadioChat · 共用 Web 页面
 * programmer-layouts.js —— 写频布局层（能力表 + 记录编解码）
 *
 * 分层约定：
 *   1. 协议层（programmer-protocol.js）：只负责串口帧、命令与地址读写；
 *   2. 布局层（本文件）：按 layoutId 声明容量、区域地址、字符集、校准区与
 *      频道记录的字段编码/解码，不包含任何串口交互；
 *   3. 设备层（programmer-device.js）：探测 -> 能力表查 layoutId -> 读取/
 *      备份/差异/写入/回读，写入逻辑只认 layoutId，不按版本字符串分支。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var CTCSS_RADIO = [
    67.0, 69.3, 71.9, 74.4, 77.0, 79.7, 82.5, 85.4, 88.5, 91.5, 94.8, 97.4,
    100.0, 103.5, 107.2, 110.9, 114.8, 118.8, 123.0, 127.3, 131.8, 136.5,
    141.3, 146.2, 151.4, 156.7, 159.8, 162.2, 165.5, 167.9, 171.3, 173.8,
    177.3, 179.9, 183.5, 186.2, 189.9, 192.8, 196.6, 199.5, 203.5, 206.5,
    210.7, 218.1, 225.7, 229.1, 233.6, 241.8, 250.3, 254.1
  ];
  var DCS_RADIO = [
    23, 25, 26, 31, 32, 36, 43, 47, 51, 53, 54, 65, 71, 72, 73, 74, 114, 115,
    116, 122, 125, 131, 132, 134, 143, 145, 152, 155, 156, 162, 165, 172, 174,
    205, 212, 223, 225, 226, 243, 244, 245, 246, 251, 252, 255, 261, 263, 265,
    266, 271, 274, 306, 311, 315, 325, 331, 332, 343, 346, 351, 356, 364, 365,
    371, 411, 412, 413, 423, 431, 432, 445, 446, 452, 454, 455, 462, 464, 465,
    466, 503, 506, 516, 523, 526, 532, 546, 565, 606, 612, 624, 627, 631, 632,
    654, 662, 664, 703, 712, 723, 731, 732, 734, 743, 754
  ];

  var K5_MODES = ["FM", "AM", "USB"];
  var K5_POWERS = ["low", "mid", "high"];
  var K5_FREQ_RANGE = [50, 108, 136, 174, 350, 400, 470];
  var K5_STEP_TABLE = [2.50, 5.00, 6.25, 10.00, 12.50, 25.00, 8.33, 0.01, 0.05, 0.10, 0.25, 0.50, 1.00, 1.25, 9.00, 15.00, 20.00, 30.00, 50.00, 100.00, 125.00, 200.00, 250.00, 500.00];

  var K10_MODES = ["FM", "AM", "USB", "CW"];
  var K10_POWERS = ["low", "high", "high"];
  var K10_STEP_HZ = [1000, 1500, 2000, 2500, 5000, 6250, 8330, 9000, 10000, 12500, 15000, 20000, 25000];
  // UV-K10 Pro 原厂 7 个频段包络（MHz，含边界）；写入时据此推导属性字节低四位
  var K10_BANDS = [
    [25, 76], [108, 136], [136, 174], [174, 350], [350, 400], [400, 470], [470, 580]
  ];
  var K10_PROTECTED = [
    { start: 0x020000, end: 0x021000, label: "校准区" },
    { start: 0x1FF000, end: 0x400000, label: "设备信息/保留区" }
  ];

  function k5Layout(extra) {
    return Object.assign({
      family: "uvk5",
      protocol: "k5",
      protocolFamily: "uvk5-dp32g030",
      transport: "serial",
      baudRate: 38400,
      maxChannels: 200,
      channelCount: 200,
      channelBase: 0x0000,
      channelRecordSize: 16,
      attrBase: 0x0D60,
      attrSize: 1,
      nameBase: 0x0F50,
      nameSize: 16,
      nameWriteBytes: 16,
      vfoBase: 0x0C80,
      calibration: [{ start: 0x1E00, end: 0x2000, label: "校准区" }],
      backupStart: 0x0000,
      backupEnd: 0x2000,
      capacityBytes: 0x2000,
      uart: "official",
      charset: "official",
      sharedPartition: false,
      writable: true,
      readable: true,
      stepKhz: 2.5,
      minMhz: 0.5,
      maxMhz: 1300
    }, extra || {});
  }

  function k10Layout(extra) {
    return Object.assign({
      family: "uvk10",
      protocol: "k10",
      protocolFamily: "uvk10pro-k8",
      transport: "usb",
      baudRate: 38400,
      maxChannels: 999,
      channelCount: 999,
      channelBase: 0x00000,
      channelRecordSize: 64,
      attrBase: 0x11000,
      attrSize: 1,
      nameOffset: 0x18,
      nameSize: 16,
      nameWriteBytes: 10,
      vfoBase: 0x10000,
      calibration: K10_PROTECTED,
      backupStart: 0x00000,
      backupEnd: 0x11400,
      flashLimit: 0x1FF000,
      capacityBytes: 4 * 1024 * 1024,
      uart: "k10",
      charset: "gb2312",
      sharedPartition: false,
      writable: true,
      readable: true,
      stepKhz: 2.5,
      minMhz: 0.5,
      maxMhz: 1300
    }, extra || {});
  }

  /** 能力表：layoutId 是写入逻辑的唯一依据 */
  var LAYOUTS = {
    "uvk5-stock": k5Layout({
      id: "uvk5-stock",
      label: "UV-K5/K6 原厂",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "stock",
      charset: "official",
      uart: "official"
    }),
    "uvk5-losehu": k5Layout({
      id: "uvk5-losehu",
      label: "LOSEHU（通用）",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "official",
      uart: "official"
    }),
    "losehu117": k5Layout({
      id: "losehu117",
      label: "LOSEHU 117",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "official",
      uart: "official"
    }),
    "losehu117k": k5Layout({
      id: "losehu117k",
      label: "LOSEHU 117 扩容版",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "losehu",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "losehu118": k5Layout({
      id: "losehu118",
      label: "LOSEHU 118+",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "official",
      uart: "official"
    }),
    "losehu118h": k5Layout({
      id: "losehu118h",
      label: "LOSEHU 118+ 2Mbit 扩容版",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "gb2312",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "losehu118k": k5Layout({
      id: "losehu118k",
      label: "LOSEHU 118+ 扩容版",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "gb2312",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "losehu120k": k5Layout({
      id: "losehu120k",
      label: "LOSEHU 120+ 扩容版",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "gb2312",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "losehu124h": k5Layout({
      id: "losehu124h",
      label: "LOSEHU 124+ 2Mbit 扩容版",
      modelFamily: "uv-k1",
      modelLabel: "UV-K1 / UV-K5 V3",
      firmwareBrand: "losehu",
      charset: "gb2312",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "losehubl": k5Layout({
      id: "losehubl",
      label: "LOSEHU 引导版",
      modelFamily: "uv-k1",
      modelLabel: "UV-K1 / UV-K5 V3",
      firmwareBrand: "losehu",
      charset: "gb2312",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "losehud": k5Layout({
      id: "losehud",
      label: "LOSEHU Doppler",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "gb2312",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "lts": k5Layout({
      id: "lts",
      label: "LOSEHU LTS（BD8DFN）",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "official",
      uart: "official"
    }),
    "ltsk": k5Layout({
      id: "ltsk",
      label: "LOSEHU LTS 扩容版（BD8DFN）",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "losehu",
      charset: "losehu",
      uart: "losehu",
      expanded: true,
      capacityBytes: 0x20000,
      backupEnd: 0x20000
    }),
    "uvk1-stock": k5Layout({
      id: "uvk1-stock",
      label: "UV-K1/K5 V3 原厂",
      modelFamily: "uv-k1",
      modelLabel: "UV-K1 / UV-K5 V3",
      firmwareBrand: "stock",
      charset: "gb2312",
      uart: "official",
      protocolFamily: "uvk1-py32f071"
    }),
    "uvk5-f4hwn-v4": k5Layout({
      id: "uvk5-f4hwn-v4",
      label: "F4HWN v4（K5/K6）",
      modelFamily: "uv-k5",
      modelLabel: "UV-K5 / UV-K6",
      firmwareBrand: "f4hwn",
      charset: "official",
      uart: "official",
      writable: false,
      readonlyReason: "F4HWN v4 布局尚未验证，仅允许只读与备份"
    }),
    "uvk1-f4hwn-v5": k5Layout({
      id: "uvk1-f4hwn-v5",
      label: "F4HWN v6/v8（K1/K5 V3）",
      modelFamily: "uv-k1",
      modelLabel: "UV-K1 / UV-K5 V3",
      firmwareBrand: "f4hwn",
      charset: "gb2312",
      uart: "official",
      protocolFamily: "uvk1-py32f071",
      recordFormat: "f4hwn",
      bandEdges: [50, 108, 137, 174, 350, 400, 470],
      maxChannels: 1024,
      channelCount: 1024,
      nameBase: 0x4000,
      nameSize: 16,
      nameWriteBytes: 10,
      attrBase: 0x8000,
      attrSize: 2,
      vfoBase: 0x9000,
      calibration: [
        { start: 0xB000, end: 0xB200, label: "校准区" },
        { start: 0xC000, end: 0xD000, label: "开机 Logo 区" }
      ],
      capacityBytes: 0x10000,
      backupEnd: 0x10000,
      writable: true,
      powerWrite: { low: 1, mid: 6, high: 7 },
      powerRead: { 6: "mid", 7: "high" }
    }),
    "uvk10-stock": k10Layout({
      id: "uvk10-stock",
      label: "UV-K10 Pro 原厂",
      modelFamily: "uv-k10-pro",
      modelLabel: "UV-K10 Pro",
      firmwareBrand: "stock",
      charset: "gb2312"
    }),
    "uvk10-stock-legacy": k10Layout({
      id: "uvk10-stock-legacy",
      label: "UV-K10 Pro 原厂",
      modelFamily: "uv-k10-pro",
      modelLabel: "UV-K10 Pro",
      firmwareBrand: "stock",
      charset: "gb2312",
      writable: true
    }),
    "uvk10-f4hwn-v8": k10Layout({
      id: "uvk10-f4hwn-v8",
      label: "F4HWN v8（K10 Pro）",
      modelFamily: "uv-k10-pro",
      modelLabel: "UV-K10 Pro",
      firmwareBrand: "f4hwn",
      charset: "gb2312",
      writable: false,
      readonlyReason: "F4HWN K10 Pro 布局与属性表不同，仅允许只读与备份"
    }),
    "unknown": {
      id: "unknown",
      label: "未知固件（只读降级）",
      family: "unknown",
      protocol: "unknown",
      protocolFamily: "unknown",
      transport: "serial",
      baudRate: 38400,
      modelFamily: "unknown",
      modelLabel: "未知机型",
      firmwareBrand: "unknown",
      charset: "official",
      uart: "official",
      maxChannels: 200,
      channelCount: 200,
      channelBase: 0,
      channelRecordSize: 16,
      attrBase: 0x0D60,
      attrSize: 1,
      nameBase: 0x0F50,
      nameSize: 16,
      nameWriteBytes: 16,
      calibration: [{ start: 0x1E00, end: 0x2000, label: "校准区" }],
      backupStart: 0,
      backupEnd: 0x2000,
      capacityBytes: 0x2000,
      writable: false,
      readable: false,
      readonlyReason: "未识别的固件版本，仅允许只读与备份",
      stepKhz: 2.5,
      minMhz: 0.5,
      maxMhz: 1300
    }
  };

  var CHAR_TO_GB = null;
  var FONT_TO_BYTES = null;

  function charsetTables() {
    var cs = RC.programmerCharset || { FONT117: {}, GB: "" };
    if (!CHAR_TO_GB) {
      CHAR_TO_GB = {};
      for (var i = 0; i < cs.GB.length; i++) {
        var ch = cs.GB[i];
        if (ch && ch !== "\u0000" && CHAR_TO_GB[ch] == null) {
          CHAR_TO_GB[ch] = [0xA1 + Math.floor(i / 94), 0xA1 + (i % 94)];
        }
      }
    }
    if (!FONT_TO_BYTES) {
      FONT_TO_BYTES = {};
      Object.keys(cs.FONT117).forEach(function (lead) {
        Object.keys(cs.FONT117[lead]).forEach(function (second) {
          var ch = cs.FONT117[lead][second];
          if (ch && FONT_TO_BYTES[ch] == null) FONT_TO_BYTES[ch] = [Number(lead), Number(second)];
        });
      });
    }
    return { cs: cs, gb: CHAR_TO_GB, font: FONT_TO_BYTES };
  }

  function asciiBytes(text) {
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      out.push(code < 128 && code > 0 ? code : 0x3F);
    }
    return out;
  }

  function utf8Bytes(text) {
    if (typeof TextEncoder !== "undefined") return Array.prototype.slice.call(new TextEncoder().encode(text));
    var encoded = unescape(encodeURIComponent(text));
    var out = [];
    for (var i = 0; i < encoded.length; i++) out.push(encoded.charCodeAt(i));
    return out;
  }

  /** 按布局字符集把频道名编码为定长字节（填充 0x00；空槽由调用方填 0xFF） */
  function encodeName(name, charset, size, maxBytes) {
    var text = String(name == null ? "" : name);
    var limit = Math.min(size, maxBytes || size);
    var out = new Array(size);
    for (var z = 0; z < size; z++) out[z] = 0x00;
    if (!text) return out;
    var tables = charsetTables();
    var bytes = [];
    if (charset === "gb2312") {
      var i;
      for (i = 0; i < text.length && bytes.length < limit; i++) {
        var code = text.charCodeAt(i);
        if (code < 128 && code > 0) {
          bytes.push(code);
          continue;
        }
        var pair = tables.gb[text[i]];
        if (pair && bytes.length + 2 <= limit) bytes.push(pair[0], pair[1]);
        else if (bytes.length + 1 <= limit) bytes.push(0x3F);
      }
    } else if (charset === "losehu") {
      for (var j = 0; j < text.length && bytes.length < limit; j++) {
        var c = text.charCodeAt(j);
        if (c < 128 && c > 0) {
          bytes.push(c);
          continue;
        }
        var mapped = tables.font[text[j]];
        if (mapped && bytes.length + 2 <= limit) bytes.push(mapped[0], mapped[1]);
        else if (bytes.length + 1 <= limit) bytes.push(0x3F);
      }
    } else {
      bytes = asciiBytes(text).slice(0, limit);
    }
    for (var k = 0; k < Math.min(bytes.length, size); k++) out[k] = bytes[k];
    return out;
  }

  /** 按布局字符集解码定长名称字节 */
  function decodeName(bytes, charset) {
    var tables = charsetTables();
    var text = "";
    var i = 0;
    while (i < bytes.length) {
      var a = bytes[i];
      if (a === 0x00 || a === 0xFF) break;
      if (a < 0x80) {
        text += String.fromCharCode(a);
        i += 1;
        continue;
      }
      if (i + 1 >= bytes.length) break;
      var b = bytes[i + 1];
      if (charset === "gb2312") {
        var idx = (a - 0xA1) * 94 + (b - 0xA1);
        var ch = (a >= 0xA1 && a <= 0xF7 && b >= 0xA1 && b <= 0xFE) ? tables.cs.GB[idx] : "";
        text += ch && ch !== "\u0000" ? ch : "?";
      } else if (charset === "losehu") {
        var inner = tables.cs.FONT117[String(a)];
        var mapped = inner ? inner[String(b)] : null;
        text += mapped || "?";
      } else {
        text += "?";
      }
      i += 2;
    }
    return text;
  }

  function freqToUnits(value) {
    var num = parseFloat(value);
    if (!isFinite(num)) return 0;
    return Math.round(num * 100000); // 10 Hz 单位
  }

  function unitsToFreq(units) {
    var mhz = units / 100000;
    return (Math.round(mhz * 100000) / 100000).toFixed(5).replace(/(\.\d{3}\d*?)0+$/, "$1");
  }

  function ctcssIndex(value) {
    var num = parseFloat(value);
    if (!isFinite(num)) return -1;
    for (var i = 0; i < CTCSS_RADIO.length; i++) {
      if (Math.abs(CTCSS_RADIO[i] - num) < 0.05) return i;
    }
    return -1;
  }

  function dcsValue(code) {
    var digits = String(code || "").replace(/^0+/, "");
    if (!digits) return -1;
    var num = parseInt(digits, 10);
    return DCS_RADIO.indexOf(num) >= 0 ? num : -1;
  }

  function dcsCode(num) {
    return String(num).padStart(3, "0");
  }

  function toneKindAndCode(ctcss, dcs) {
    if (ctcss) {
      var idx = ctcssIndex(ctcss);
      if (idx >= 0) return { kind: 1, code: idx };
    }
    if (dcs) {
      var val = dcsValue(dcs);
      if (val >= 0) return { kind: 2, code: DCS_RADIO.indexOf(val) };
    }
    return { kind: 0, code: 0 };
  }

  function toneStrings(kind, code) {
    if (kind === 1 && code < CTCSS_RADIO.length) {
      return { ctcss: CTCSS_RADIO[code].toFixed(1), dcs: "" };
    }
    if ((kind === 2 || kind === 3) && code < DCS_RADIO.length) {
      return { ctcss: "", dcs: dcsCode(DCS_RADIO[code]) };
    }
    return { ctcss: "", dcs: "" };
  }

  function normalizeChannelLite(ch) {
    return {
      slot: ch.slot,
      name: String(ch.name == null ? "" : ch.name).trim(),
      rx: String(ch.rx == null ? "" : ch.rx),
      tx: String(ch.tx == null ? ch.tx : ch.tx || ch.rx),
      ctcssTx: ch.ctcssTx || "",
      ctcssRx: ch.ctcssRx || ch.ctcssTx || "",
      dcsTx: ch.dcsTx || "",
      dcsRx: ch.dcsRx || ch.dcsTx || "",
      power: ch.power || "high",
      bandwidth: ch.bandwidth || "wide",
      modulation: ch.modulation || "FM",
      scan: ch.scan !== false,
      notes: ch.notes || ""
    };
  }

  // ---------------- K5 记录编解码 ----------------

  function k5EmptyRecord() {
    var out = new Uint8Array(16);
    for (var i = 0; i < 16; i++) out[i] = 0xFF;
    return out;
  }

  function k5FreqBandIndex(rxMhz, layout) {
    var edges = (layout && layout.bandEdges) || K5_FREQ_RANGE;
    var idx = 0;
    for (var i = 0; i < edges.length; i++) {
      if (edges[i] < rxMhz) idx = i;
    }
    return idx;
  }

  function encodeK5Record(ch, existing, layout, nameBytes) {
    if (!ch || ch.empty) return k5EmptyRecord();
    if (layout && layout.recordFormat === "f4hwn") return encodeF4HwnRecord(ch, existing, layout);
    var out = new Uint8Array(16);
    var hasExisting = existing && existing.length === 16 && !(existing[0] === 0xFF && existing[1] === 0xFF && existing[2] === 0xFF && existing[3] === 0xFF);
    for (var i = 0; i < 16; i++) out[i] = hasExisting ? existing[i] : 0x00;
    if (!hasExisting) out[14] = 0; // step 2.5k

    var chn = normalizeChannelLite(ch);
    var rx = freqToUnits(chn.rx) >>> 0;
    var tx = freqToUnits(chn.tx || chn.rx) >>> 0;
    var dir = tx > rx ? 1 : tx < rx ? 2 : 0;
    var offset = Math.abs(tx - rx) >>> 0;
    var dv = new DataView(out.buffer);
    dv.setUint32(0, rx, true);
    dv.setUint32(4, offset, true);

    var rxTone = toneKindAndCode(chn.ctcssRx, chn.dcsRx);
    var txTone = toneKindAndCode(chn.ctcssTx, chn.dcsTx);
    out[8] = rxTone.code & 0xFF;
    out[9] = txTone.code & 0xFF;
    out[10] = ((txTone.kind & 0x0F) << 4) | (rxTone.kind & 0x0F);
    var mode = K5_MODES.indexOf(chn.modulation);
    if (mode < 0) mode = 0;
    out[11] = ((mode & 0x0F) << 4) | (dir & 0x0F);

    var power = K5_POWERS.indexOf(chn.power);
    if (power < 0) power = 2;
    var bw = chn.bandwidth === "narrow" ? 1 : 0;
    out[12] = (out[12] & 0x11) | (bw << 1) | (power << 2);
    return out;
  }

  /** F4HWN v6/v8 记录：功率枚举、扫描列表在高字节属性、步进索引与 K5 原厂不同 */
  function encodeF4HwnRecord(ch, existing, layout) {
    var out = new Uint8Array(16);
    var hasExisting = existing && existing.length === 16 && !(existing[0] === 0xFF && existing[1] === 0xFF && existing[2] === 0xFF && existing[3] === 0xFF);
    if (hasExisting) for (var i = 0; i < 16; i++) out[i] = existing[i];
    var chn = normalizeChannelLite(ch);
    var rx = freqToUnits(chn.rx) >>> 0;
    var tx = freqToUnits(chn.tx || chn.rx) >>> 0;
    var dir = tx > rx ? 1 : tx < rx ? 2 : 0;
    var offset = Math.abs(tx - rx) >>> 0;
    var dv = new DataView(out.buffer);
    dv.setUint32(0, rx, true);
    dv.setUint32(4, offset, true);

    var rxTone = toneKindAndCode(chn.ctcssRx, chn.dcsRx);
    var txTone = toneKindAndCode(chn.ctcssTx, chn.dcsTx);
    out[8] = rxTone.code & 0xFF;
    out[9] = txTone.code & 0xFF;
    out[10] = ((txTone.kind & 0x0F) << 4) | (rxTone.kind & 0x0F);
    var mode = K5_MODES.indexOf(chn.modulation);
    if (mode < 0) mode = 0;
    out[11] = ((mode & 0x0F) << 4) | (dir & 0x0F);

    var powerTable = layout.powerWrite || { low: 1, mid: 6, high: 7 };
    var power = powerTable[chn.power] != null ? powerTable[chn.power] : powerTable.high;
    var bw = chn.bandwidth === "narrow" ? 1 : 0;
    out[12] = (out[12] & 0xC1) | (bw << 1) | ((power & 7) << 2);
    out[13] = 0;
    if (!hasExisting || out[14] >= 24) out[14] = 0;
    out[15] = 0;
    return out;
  }

  function decodeK5Record(rec, attr, nameBytes, layout) {
    var dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    var rxUnits = dv.getUint32(0, true);
    var attrVal = attr == null ? 0xFF : attr;
    var band = attrVal & 0x07;
    var empty = rxUnits === 0xFFFFFFFF || attrVal === 0xFF || band === 0x07 || rxUnits === 0;
    if (empty) return null;
    var offsetUnits = dv.getUint32(4, true);
    var txUnits = rxUnits;
    var dir = rec[11] & 0x0F;
    if (dir === 1) txUnits = rxUnits + offsetUnits;
    else if (dir === 2) txUnits = rxUnits - offsetUnits;
    var txKind = (rec[10] >> 4) & 0x0F;
    var rxKind = rec[10] & 0x0F;
    var txTone = toneStrings(txKind, rec[9]);
    var rxTone = toneStrings(rxKind, rec[8]);
    var modeIdx = (rec[11] >> 4) & 0x0F;
    var isF4 = layout && layout.recordFormat === "f4hwn";
    var powerIdx = (rec[12] >> 2) & (isF4 ? 0x07 : 0x03);
    var power = K5_POWERS[powerIdx] || "high";
    if (isF4 && layout.powerRead) {
      power = powerIdx === 7 ? "high" : (powerIdx === 6 ? "mid" : "low");
    }
    var scan;
    if (isF4) scan = ((attrVal >> 8) & 0xFF) !== 0;
    else scan = !!(attrVal & 0x80) || !!(attrVal & 0x40);
    return {
      slot: 0,
      empty: false,
      name: decodeName(nameBytes, layout.charset || "official"),
      rx: unitsToFreq(rxUnits),
      tx: unitsToFreq(txUnits >>> 0),
      ctcssTx: txTone.ctcss,
      ctcssRx: rxTone.ctcss,
      dcsTx: txTone.dcs,
      dcsRx: rxTone.dcs,
      power: power,
      bandwidth: (rec[12] & 0x02) ? "narrow" : "wide",
      modulation: K5_MODES[modeIdx] || "FM",
      scan: scan,
      notes: ""
    };
  }

  function encodeK5Attr(ch, rxMhz, existingAttr, layout) {
    var isF4 = layout && layout.recordFormat === "f4hwn";
    if (!ch || ch.empty) return isF4 ? 0x0007 : 0xFF;
    var band = k5FreqBandIndex(rxMhz, layout) & 0x07;
    if (isF4) {
      // 属性高字节为扫描列表（1=I、2=II、3=I+II）；空/不扫描为 0，band=7 表示未用槽位
      var existingList = existingAttr != null ? ((existingAttr >> 8) & 0xFF) : 0;
      var scanList = ch.scan === false ? 0 : (existingList >= 1 && existingList <= 27 ? existingList : 3);
      // 保留 compander（bit3..4），其余状态位按本次配置重写
      var compander = existingAttr != null ? (existingAttr & 0x0018) : 0;
      return compander | ((scanList & 0xFF) << 8) | band;
    }
    var scanBits = ch.scan !== false ? 8 : 0;
    return ((scanBits & 0x0F) << 4) | band;
  }

  // ---------------- K10 记录编解码 ----------------

  function k10BandIndex(rxMhz) {
    for (var i = 0; i < K10_BANDS.length; i++) {
      if (rxMhz >= K10_BANDS[i][0] && rxMhz <= K10_BANDS[i][1]) return i;
    }
    return -1;
  }

  function k10Tone(kind, value) {
    if (kind === 1) {
      var num = parseFloat(value);
      if (!isFinite(num)) return { kind: 0, value: 0 };
      var tenths = Math.round(num * 10);
      if (tenths < 600 || tenths > 2600) return { kind: 0, value: 0 };
      return { kind: 1, value: tenths };
    }
    if (kind === 2 || kind === 3) {
      var v = dcsValue(value);
      if (v < 0) return { kind: 0, value: 0 };
      return { kind: kind, value: v };
    }
    return { kind: 0, value: 0 };
  }

  function k10ToneStrings(kind, value) {
    if (kind === 1 && value >= 600 && value <= 2600) {
      return { ctcss: (value / 10).toFixed(1), dcs: "" };
    }
    if ((kind === 2 || kind === 3) && value <= 511) {
      return { ctcss: "", dcs: dcsCode(value) };
    }
    return { ctcss: "", dcs: "" };
  }

  function encodeK10Record(ch, existing, layout) {
    var out = new Uint8Array(64);
    var hasExisting = existing && existing.length === 64;
    for (var i = 0; i < 64; i++) out[i] = hasExisting ? existing[i] : 0xFF;
    if (!ch || ch.empty) return out.fill(0xFF);
    var chn = normalizeChannelLite(ch);
    var rxMhz = parseFloat(chn.rx);
    var txMhz = parseFloat(chn.tx || chn.rx);
    var rx = freqToUnits(chn.rx) >>> 0;
    var tx = freqToUnits(chn.tx || chn.rx) >>> 0;
    var dir = tx > rx ? 1 : tx < rx ? 2 : 0;
    var offset = Math.abs(tx - rx) >>> 0;
    var dv = new DataView(out.buffer);
    dv.setUint32(0, rx, true);
    dv.setUint32(4, offset, true);

    var rxTone = k10Tone(chn.ctcssRx ? 1 : chn.dcsRx ? 2 : 0, chn.ctcssRx || chn.dcsRx || "");
    var txTone = k10Tone(chn.ctcssTx ? 1 : chn.dcsTx ? 2 : 0, chn.ctcssTx || chn.dcsTx || "");
    out[0x0a] = rxTone.kind;
    out[0x0b] = txTone.kind;
    dv.setUint32(0x28, rxTone.value >>> 0, true);
    dv.setUint32(0x2c, txTone.value >>> 0, true);

    out[0x0c] = dir;
    out[0x0d] = chn.bandwidth === "narrow" ? 1 : 0;
    if (out[0x0e] > 12) out[0x0e] = 3; // 默认 2.5 kHz 步进
    var power = chn.power === "low" ? 0 : 1; // 1=高，2=TURBO 不在 CSV 枚举内
    out[0x10] = power;
    var mod = K10_MODES.indexOf(chn.modulation);
    if (mod < 0) mod = 0;
    out[0x15] = mod;
    out[0x16] = chn.scan !== false ? (out[0x16] <= 32 ? out[0x16] : 0) : 0xFF;
    var nameBytes = encodeName(chn.name, "gb2312", layout.nameWriteBytes || 10, layout.nameWriteBytes || 10);
    for (var n = 0; n < (layout.nameWriteBytes || 10); n++) out[0x18 + n] = nameBytes[n];
    return out;
  }

  function decodeK10Record(rec, attr) {
    var dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    var attrVal = attr == null ? 0xFF : attr;
    var rxUnits = dv.getUint32(0, true);
    var band = attrVal & 0x0F;
    var empty = attrVal === 0xFF || band >= 7 || rxUnits === 0 || rxUnits === 0xFFFFFFFF;
    if (empty) return null;
    var offsetUnits = dv.getUint32(4, true);
    var dir = rec[12];
    var txUnits = rxUnits;
    if (dir === 1) txUnits = rxUnits + offsetUnits;
    else if (dir === 2) txUnits = (rxUnits - offsetUnits) >>> 0;
    var rxTone = k10ToneStrings(rec[0x0a], dv.getUint32(0x28, true));
    var txTone = k10ToneStrings(rec[0x0b], dv.getUint32(0x2c, true));
    return {
      slot: 0,
      empty: false,
      name: decodeName(rec.subarray(0x18, 0x18 + 10), "gb2312"),
      rx: unitsToFreq(rxUnits),
      tx: unitsToFreq(txUnits),
      ctcssTx: txTone.ctcss,
      ctcssRx: rxTone.ctcss,
      dcsTx: txTone.dcs,
      dcsRx: rxTone.dcs,
      power: K10_POWERS[rec[0x10]] || "high",
      bandwidth: rec[0x0d] === 1 ? "narrow" : "wide",
      modulation: K10_MODES[rec[0x15]] || "FM",
      scan: rec[0x16] !== 0xFF,
      notes: ""
    };
  }

  function encodeK10Attr(ch, rxMhz, existingAttr) {
    if (!ch || ch.empty) return 0xFF;
    var band = k10BandIndex(rxMhz);
    if (band < 0) return -1;
    var high = existingAttr && existingAttr !== 0xFF ? (existingAttr & 0xF0) : 0;
    return high | band;
  }

  // ---------------- 统一布局接口 ----------------

  function isProtected(layout, address, length) {
    var list = (layout && layout.calibration) || [];
    for (var i = 0; i < list.length; i++) {
      var range = list[i];
      if (address < range.end && address + length > range.start) return range;
    }
    if (layout && layout.flashLimit && address + length > layout.flashLimit) {
      return { start: layout.flashLimit, end: Infinity, label: "保留区" };
    }
    return null;
  }

  function channelOffset(layout, slot) {
    return layout.channelBase + (slot - 1) * layout.channelRecordSize;
  }
  function attrOffset(layout, slot) {
    return layout.attrBase + (slot - 1) * (layout.attrSize || 1);
  }
  function nameOffset(layout, slot) {
    return layout.nameBase + (slot - 1) * layout.nameSize;
  }

  function encodeChannel(layout, ch, existingRecord, nameExisting) {
    if (layout.protocol === "k10") {
      return { record: encodeK10Record(ch, existingRecord, layout), name: null };
    }
    var nameBytes = encodeName(ch && !ch.empty ? ch.name : "", layout.charset || "official",
      layout.nameSize, layout.nameWriteBytes || layout.nameSize);
    if (!ch || ch.empty) {
      for (var i = 0; i < layout.nameSize; i++) nameBytes[i] = 0xFF;
    }
    return {
      record: encodeK5Record(ch, existingRecord, layout, nameBytes),
      name: nameBytes
    };
  }

  function decodeChannel(layout, slot, record, attr, nameBytes) {
    var ch = layout.protocol === "k10"
      ? decodeK10Record(record, attr)
      : decodeK5Record(record, attr, nameBytes, layout);
    if (ch) ch.slot = slot;
    return ch;
  }

  function encodeAttr(layout, ch, rxMhz, existingAttr) {
    if (layout.protocol === "k10") return encodeK10Attr(ch, rxMhz, existingAttr);
    return encodeK5Attr(ch, rxMhz, existingAttr, layout);
  }

  function lookupLayout(id) {
    return LAYOUTS[id] || null;
  }

  RC.programmerLayouts = {
    LAYOUTS: LAYOUTS,
    CTCSS_RADIO: CTCSS_RADIO,
    DCS_RADIO: DCS_RADIO,
    K5_MODES: K5_MODES,
    K5_STEP_TABLE: K5_STEP_TABLE,
    K10_BANDS: K10_BANDS,
    K10_STEP_HZ: K10_STEP_HZ,
    lookupLayout: lookupLayout,
    isProtected: isProtected,
    channelOffset: channelOffset,
    attrOffset: attrOffset,
    nameOffset: nameOffset,
    encodeName: encodeName,
    decodeName: decodeName,
    encodeChannel: encodeChannel,
    decodeChannel: decodeChannel,
    encodeAttr: encodeAttr,
    k10BandIndex: k10BandIndex,
    k5FreqBandIndex: k5FreqBandIndex,
    freqToUnits: freqToUnits,
    unitsToFreq: unitsToFreq,
    ctcssIndex: ctcssIndex,
    dcsValue: dcsValue,
    dcsCode: dcsCode,
    utf8Bytes: utf8Bytes
  };
})(window);
