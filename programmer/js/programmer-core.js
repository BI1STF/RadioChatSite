/* ============================================================
 * RadioChat · 共用 Web 页面
 * programmer-core.js —— 对讲机写频 Demo 的共享数据与校验
 *
 * 仅演示页使用：包含 CSV 编解码、频道校验、布局能力表与模拟设备。
 * 生产实现复用同一套 CSV 列定义与配置模型，实际串口协议见规格。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var CSV_COLUMNS = [
    "channel", "name", "rx_freq_mhz", "tx_freq_mhz",
    "ctcss_tx", "ctcss_rx", "dcs_tx", "dcs_rx",
    "power", "bandwidth", "modulation", "scan", "notes"
  ];
  var CSV_HEADER = CSV_COLUMNS.join(",");
  var MAX_PROFILES = 20;
  var MAX_CSV_BYTES = 1024 * 1024;
  var MAX_NAME_CHARS = 40;
  var MAX_CHANNEL_NAME_BYTES = 16;
  var MAX_NOTES_CHARS = 60;

  var CTCSS_VALUES = [
    "", "67.0", "69.3", "71.9", "74.4", "77.0", "79.7", "82.5", "85.4", "88.5",
    "91.5", "94.8", "97.4", "100.0", "103.5", "107.2", "110.9", "114.8",
    "118.8", "123.0", "127.3", "131.8", "136.5", "141.3", "146.2", "151.4",
    "156.7", "162.2", "167.9", "173.8", "179.9", "186.2", "192.8", "203.5",
    "210.7", "218.1", "225.7", "233.6", "241.8", "250.3", "254.1"
  ];
  var DCS_VALUES = ["", "023", "025", "026", "031", "032", "036", "043", "047", "051", "053", "054", "065", "071", "072", "073", "074", "114", "115", "116", "122", "125", "131", "132", "134", "143", "145", "152", "155", "156", "162", "165", "172", "174", "205", "212", "223", "225", "226", "243", "244", "245", "246", "251", "252", "255", "261", "263", "265", "266", "271", "274", "306", "311", "315", "325", "331", "332", "343", "346", "351", "356", "364", "365", "371", "411", "412", "413", "423", "431", "432", "445", "446", "452", "454", "455", "462", "464", "465", "466", "503", "506", "516", "523", "526", "532", "546", "565", "606", "612", "624", "627", "631", "632", "654", "662", "664", "703", "712", "723", "731", "732", "734", "743", "754"];
  var POWERS = ["low", "mid", "high"];
  var BANDWIDTHS = ["narrow", "wide"];
  var MODULATIONS = ["FM", "AM", "USB"];

  /** 能力表：布局注册表在 programmer-layouts.js，layoutId 是写入逻辑唯一依据 */
  var LP = RC.programmerLayouts;
  var LAYOUTS = LP ? LP.LAYOUTS : {
    "uvk5-stock": { id: "uvk5-stock", label: "UV-K5/K6 原厂", modelFamily: "uv-k5", firmwareBrand: "stock", maxChannels: 200, channelCount: 200, stepKhz: 2.5, minMhz: 0.5, maxMhz: 1300, capacityBytes: 8192, charset: "official", protocol: "k5" }
  };
  // 与电台一致的亚音/数字亚音允许列表（由布局层统一维护）
  // 配置文件不绑定机型/固件：统一槽位与校验范围，读取/写入时按探测到的设备布局处理
  var PROFILE_MAX_CHANNELS = 1024;
  var COMMON_PROFILE_LAYOUT = {
    id: "common",
    label: "通用配置",
    modelFamily: "common",
    firmwareBrand: "",
    protocol: "common",
    maxChannels: PROFILE_MAX_CHANNELS,
    channelCount: PROFILE_MAX_CHANNELS,
    stepKhz: 2.5,
    minMhz: 0.5,
    maxMhz: 1300,
    capacityBytes: 0,
    charset: "official"
  };
  var CTCSS_VALUES = LP ? [""].concat(LP.CTCSS_RADIO.map(function (v) { return v.toFixed(1); })) : CTCSS_VALUES;
  var DCS_VALUES = LP ? [""].concat(LP.DCS_RADIO.map(function (v) { return LP.dcsCode(v); })) : DCS_VALUES;

  function layoutList() {
    var list = [];
    Object.keys(LAYOUTS).forEach(function (id) {
      if (LAYOUTS[id] && LAYOUTS[id].id !== "unknown") list.push(LAYOUTS[id]);
    });
    return list;
  }

  function utf8Length(text) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(String(text)).length;
    return unescape(encodeURIComponent(String(text))).length;
  }

  function trimName(name) {
    return String(name == null ? "" : name).replace(/^\s+|\s+$/g, "");
  }

  /** 读取 UTF-8 BOM 与 CRLF，按 RFC 4180 风格解析最简单 CSV（支持引号与转义） */
  function parseCsvRows(text) {
    var source = String(text == null ? "" : text);
    if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1);
    var rows = [];
    var row = [];
    var field = "";
    var inQuotes = false;
    var i = 0;
    while (i < source.length) {
      var ch = source.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (source.charAt(i + 1) === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        field += ch;
        i += 1;
        continue;
      }
      if (ch === '"') {
        inQuotes = true;
        i += 1;
        continue;
      }
      if (ch === ",") {
        row.push(field);
        field = "";
        i += 1;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && source.charAt(i + 1) === "\n") i += 1;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
    }
    if (field.length || row.length) {
      row.push(field);
      rows.push(row);
    }
    while (rows.length && rows[rows.length - 1].every(function (cell) { return cell === ""; })) {
      rows.pop();
    }
    return rows;
  }

  function csvEscape(value) {
    var text = String(value == null ? "" : value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function channelToRow(ch) {
    return [
      ch.slot != null ? String(ch.slot) : "", ch.name || "", ch.rx || "", ch.tx || "",
      ch.ctcssTx || "", ch.ctcssRx || "", ch.dcsTx || "", ch.dcsRx || "",
      ch.power || "high", ch.bandwidth || "wide", ch.modulation || "FM",
      ch.scan === false ? "off" : "on", ch.notes || ""
    ];
  }

  function serializeCsv(channels) {
    var lines = [CSV_HEADER];
    var list = (channels || []).filter(function (ch) {
      return ch && !ch.empty && (ch.name || ch.rx || ch.tx);
    }).slice().sort(function (a, b) {
      return (Number(a.slot) || 0) - (Number(b.slot) || 0);
    });
    list.forEach(function (ch) {
      lines.push(channelToRow(ch).map(csvEscape).join(","));
    });
    return lines.join("\n") + "\n";
  }

  function emptyChannel(slot) {
    return {
      slot: slot, empty: true, name: "", rx: "", tx: "",
      ctcssTx: "", ctcssRx: "", dcsTx: "", dcsRx: "",
      power: "high", bandwidth: "wide", modulation: "FM", scan: true, notes: ""
    };
  }

  /** 生成布局容量对应的固定槽位数组（空槽用 emptyChannel 填充） */
  function slotsForLayout(channels, layoutId) {
    var layout = resolveProfileLayout(layoutId);
    var total = layout.maxChannels || layout.channelCount || 200;
    var slots = [];
    var used = {};
    (channels || []).forEach(function (ch) {
      if (!ch || ch.empty) return;
      var slot = Number(ch.slot) || 0;
      if (slot < 1 || slot > total) return;
      used[slot] = ch;
    });
    for (var slot = 1; slot <= total; slot += 1) {
      if (used[slot]) {
        slots.push(Object.assign({}, used[slot], { slot: slot, empty: false }));
      } else {
        slots.push(emptyChannel(slot));
      }
    }
    return slots;
  }

  function usedChannelCount(channels) {
    return (channels || []).filter(function (ch) { return ch && !ch.empty; }).length;
  }

  function parseFreqMHz(value) {
    var text = String(value == null ? "" : value).trim();
    if (!/^\d+(\.\d+)?$/.test(text)) return null;
    var num = Number(text);
    if (!isFinite(num) || num <= 0) return null;
    return num;
  }

  function normalizeFreq(num) {
    // 以 10Hz 网格表示；至少保留 3 位小数（如 145.000），最多 5 位
    var units = Math.round(num * 100000);
    return (units / 100000).toFixed(5).replace(/(\.\d{3}\d*?)0+$/, "$1");
  }

  function validateFrequency(value, layout) {
    if (!String(value == null ? "" : value).trim()) return { ok: false, reason: "empty" };
    var num = parseFreqMHz(value);
    if (num == null) return { ok: false, reason: "invalid" };
    if (num < layout.minMhz || num > layout.maxMhz) return { ok: false, reason: "range" };
    // 常见信道栅格：1 kHz / 2.5 kHz / 6.25 kHz / 12.5 kHz 任一命中即可
    var grids = [0.001, layout.stepKhz / 1000, 0.00625, 0.0125];
    var onStep = grids.some(function (step) {
      var n = num / step;
      return Math.abs(n - Math.round(n)) < 1e-4;
    });
    if (!onStep) return { ok: false, reason: "step" };
    return { ok: true, value: normalizeFreq(num) };
  }

  function lookupLayout(layoutId) {
    return LAYOUTS[layoutId] || null;
  }

  /** 配置文件编辑/导入/校验统一使用通用布局；设备布局仅在读写电台时使用 */
  function profileLayout() {
    return COMMON_PROFILE_LAYOUT;
  }

  function resolveProfileLayout(layoutId) {
    if (!layoutId || layoutId === "common") return COMMON_PROFILE_LAYOUT;
    return lookupLayout(layoutId) || COMMON_PROFILE_LAYOUT;
  }

  /** 解析并校验一行 CSV；返回 { channel, errors[] } */
  function validateChannelRow(cells, headerIndex, layout, assignedSlot) {
    var errors = [];
    function get(key) {
      var index = headerIndex[key];
      if (index == null) return "";
      var value = cells[index];
      return value == null ? "" : String(value).trim();
    }
    var slot = assignedSlot;
    if (headerIndex.channel != null) {
      var slotRaw = get("channel");
      if (slotRaw) {
        if (!/^\d+$/.test(slotRaw)) errors.push({ field: "channel", reason: "invalid" });
        else {
          slot = parseInt(slotRaw, 10);
          if (slot < 1 || slot > layout.maxChannels) errors.push({ field: "channel", reason: "range" });
        }
      }
    }
    var name = get("name");
    if (!name) errors.push({ field: "name", reason: "empty" });
    else if (utf8Length(name) > MAX_CHANNEL_NAME_BYTES) errors.push({ field: "name", reason: "tooLong", max: MAX_CHANNEL_NAME_BYTES });

    var rxRaw = get("rx_freq_mhz");
    var txRaw = get("tx_freq_mhz") || rxRaw;
    var rxCheck = validateFrequency(rxRaw, layout);
    if (!rxCheck.ok) errors.push({ field: "rx_freq_mhz", reason: rxCheck.reason });
    var txCheck = rxRaw === txRaw && rxCheck.ok ? rxCheck : validateFrequency(txRaw, layout);
    if (!txCheck.ok) errors.push({ field: "tx_freq_mhz", reason: txCheck.reason });

    function checkEnum(value, list, field, allowEmpty) {
      if (!value && allowEmpty) return;
      if (list.indexOf(value) < 0) errors.push({ field: field, reason: "enum" });
    }
    var ctcssTx = get("ctcss_tx");
    var ctcssRx = get("ctcss_rx") || ctcssTx;
    var dcsTx = get("dcs_tx");
    var dcsRx = get("dcs_rx") || dcsTx;
    checkEnum(ctcssTx, CTCSS_VALUES, "ctcss_tx", true);
    checkEnum(ctcssRx, CTCSS_VALUES, "ctcss_rx", true);
    checkEnum(dcsTx, DCS_VALUES, "dcs_tx", true);
    checkEnum(dcsRx, DCS_VALUES, "dcs_rx", true);
    if (ctcssTx && dcsTx) errors.push({ field: "dcs_tx", reason: "conflict" });
    if (ctcssTx && dcsRx) errors.push({ field: "dcs_rx", reason: "conflict" });
    if (ctcssRx && dcsTx) errors.push({ field: "dcs_tx", reason: "conflict" });
    if (ctcssRx && dcsRx) errors.push({ field: "dcs_rx", reason: "conflict" });

    var power = get("power") || "high";
    var bandwidth = get("bandwidth") || "wide";
    var modulation = get("modulation") || "FM";
    var scanRaw = get("scan") || "on";
    checkEnum(power, POWERS, "power", false);
    checkEnum(bandwidth, BANDWIDTHS, "bandwidth", false);
    checkEnum(modulation, MODULATIONS, "modulation", false);
    if (["on", "off"].indexOf(scanRaw) < 0) errors.push({ field: "scan", reason: "enum" });

    var notes = get("notes");
    if (notes.length > MAX_NOTES_CHARS) errors.push({ field: "notes", reason: "notesTooLong", max: MAX_NOTES_CHARS });

    var channel = {
      slot: slot,
      name: name,
      rx: rxCheck.ok ? rxCheck.value : rxRaw,
      tx: txCheck.ok ? txCheck.value : txRaw,
      ctcssTx: ctcssTx,
      ctcssRx: ctcssRx,
      dcsTx: dcsTx,
      dcsRx: dcsRx,
      power: power,
      bandwidth: bandwidth,
      modulation: modulation,
      scan: scanRaw !== "off",
      notes: notes
    };
    return { channel: channel, errors: errors };
  }

  /** 解析整份 CSV：返回 { channels, errors, rowCount, headerOk } */
  function parseCsv(text, layoutId) {
    var layout = resolveProfileLayout(layoutId);
    if (utf8Length(text) > MAX_CSV_BYTES) {
      return { headerOk: false, error: "tooLarge", channels: [], errors: [], rowCount: 0 };
    }
    var rows = parseCsvRows(text);
    if (!rows.length) {
      return { headerOk: false, error: "empty", channels: [], errors: [], rowCount: 0 };
    }
    var header = rows[0].map(function (cell) { return String(cell || "").trim().toLowerCase(); });
    var headerIndex = {};
    header.forEach(function (cell, index) { headerIndex[cell] = index; });
    var missing = CSV_COLUMNS.filter(function (key) {
      return headerIndex[key] == null && key !== "notes" && key !== "channel";
    });
    if (missing.length) {
      return { headerOk: false, error: "header", missing: missing, channels: [], errors: [], rowCount: 0 };
    }
    var channels = [];
    var errors = [];
    var usedSlots = {};
    var nextSlot = 1;
    for (var i = 1; i < rows.length; i += 1) {
      var cells = rows[i];
      if (cells.every(function (cell) { return String(cell || "").trim() === ""; })) continue;
      // 未提供 channel 列时按顺序分配空闲槽位，兼容旧 CSV
      while (usedSlots[nextSlot]) nextSlot += 1;
      var checked = validateChannelRow(cells, headerIndex, layout, nextSlot);
      if (checked.channel && checked.channel.slot) {
        if (usedSlots[checked.channel.slot]) {
          checked.errors.push({ field: "channel", reason: "duplicate" });
        }
        usedSlots[checked.channel.slot] = true;
      }
      if (checked.errors.length) {
        errors.push({ row: i + 1, fields: checked.errors });
      } else {
        channels.push(checked.channel);
      }
      if (headerIndex.channel == null) nextSlot += 1;
    }
    if (channels.length > layout.maxChannels) {
      errors.push({ row: null, fields: [{ field: "_channels", reason: "tooMany", max: layout.maxChannels }] });
    }
    return {
      headerOk: true,
      channels: channels,
      errors: errors,
      rowCount: Math.max(0, rows.length - 1),
      tooMany: channels.length > layout.maxChannels
    };
  }

  function validateChannel(channel, layout) {
    var errors = [];
    function checkEnum(field, value, list, allowEmpty) {
      if (!value && allowEmpty) return;
      if (list.indexOf(value) < 0) errors.push({ field: field, reason: "enum" });
    }
    function text(value) { return String(value == null ? "" : value).trim(); }
    if (channel.slot != null && channel.slot !== "" && !isNaN(Number(channel.slot))) {
      var slotNum = Number(channel.slot);
      if (slotNum < 1 || slotNum > layout.maxChannels) errors.push({ field: "channel", reason: "range" });
    }
    var name = trimName(channel.name);
    if (!name) errors.push({ field: "name", reason: "empty" });
    else if (utf8Length(name) > MAX_CHANNEL_NAME_BYTES) errors.push({ field: "name", reason: "tooLong", max: MAX_CHANNEL_NAME_BYTES });
    var rxCheck = validateFrequency(channel.rx, layout);
    if (!rxCheck.ok) errors.push({ field: "rx_freq_mhz", reason: rxCheck.reason });
    var txValue = text(channel.tx) ? text(channel.tx) : text(channel.rx);
    var txCheck = validateFrequency(txValue, layout);
    if (!txCheck.ok) errors.push({ field: "tx_freq_mhz", reason: txCheck.reason });
    var ctcssTx = text(channel.ctcssTx);
    var ctcssRx = text(channel.ctcssRx);
    var dcsTx = text(channel.dcsTx);
    var dcsRx = text(channel.dcsRx);
    checkEnum("ctcss_tx", ctcssTx, CTCSS_VALUES, true);
    checkEnum("ctcss_rx", ctcssRx, CTCSS_VALUES, true);
    checkEnum("dcs_tx", dcsTx, DCS_VALUES, true);
    checkEnum("dcs_rx", dcsRx, DCS_VALUES, true);
    if (ctcssTx && dcsTx) errors.push({ field: "dcs_tx", reason: "conflict" });
    if (ctcssRx && dcsRx) errors.push({ field: "dcs_rx", reason: "conflict" });
    if (ctcssTx && dcsRx) errors.push({ field: "dcs_rx", reason: "conflict" });
    if (ctcssRx && dcsTx) errors.push({ field: "dcs_tx", reason: "conflict" });
    var power = channel.power || "high";
    var bandwidth = channel.bandwidth || "wide";
    var modulation = channel.modulation || "FM";
    checkEnum("power", power, POWERS, false);
    checkEnum("bandwidth", bandwidth, BANDWIDTHS, false);
    checkEnum("modulation", modulation, MODULATIONS, false);
    var notes = text(channel.notes);
    if (notes.length > MAX_NOTES_CHARS) errors.push({ field: "notes", reason: "notesTooLong", max: MAX_NOTES_CHARS });
    return {
      ok: errors.length === 0,
      errors: errors,
      channel: {
        slot: channel.slot != null ? Number(channel.slot) : null,
        name: name,
        rx: rxCheck.ok ? rxCheck.value : String(channel.rx || ""),
        tx: txCheck.ok ? txCheck.value : String(txValue || ""),
        ctcssTx: ctcssTx,
        ctcssRx: ctcssRx,
        dcsTx: dcsTx,
        dcsRx: dcsRx,
        power: POWERS.indexOf(power) >= 0 ? power : "high",
        bandwidth: BANDWIDTHS.indexOf(bandwidth) >= 0 ? bandwidth : "wide",
        modulation: MODULATIONS.indexOf(modulation) >= 0 ? modulation : "FM",
        scan: channel.scan !== false,
        notes: notes
      }
    };
  }

  function profileSourceSummary(source) {
    // 公共配置不绑定机型/固件/版本：仅兼容显示极早期非公共来源标签，绝不显示固件与版本
    if (!source) return "";
    if (source.modelFamily && source.modelFamily !== "common" && source.modelFamily !== "uv-k1" && source.modelFamily !== "uv-k5" && source.modelFamily !== "uv-k10") {
      return String(source.modelFamily);
    }
    return "";
  }

  /** 写入电台前按设备布局逐频道校验（通用配置本身不绑定布局） */
  function validateChannelsForLayout(channels, layout) {
    var errors = [];
    (channels || []).forEach(function (ch) {
      if (!ch || ch.empty) return;
      var checked = validateChannel(ch, layout || COMMON_PROFILE_LAYOUT);
      if (!checked.ok) {
        errors.push({ slot: ch.slot, fields: checked.errors });
      }
    });
    return { ok: errors.length === 0, errors: errors };
  }

  function snapshotDescriptor(descriptor) {
    if (!descriptor) return null;
    return {
      modelFamily: descriptor.modelFamily,
      firmwareBrand: descriptor.firmwareBrand,
      firmwareVersion: descriptor.firmwareVersion,
      layoutId: descriptor.layoutId,
      capacityBytes: descriptor.capacityBytes
    };
  }

  function makeChannel(slot, name, rx, tx, ctcssTx, ctcssRx, dcsTx, dcsRx, power, bandwidth, modulation, scan, notes) {
    return {
      slot: slot,
      name: name,
      rx: rx,
      tx: tx || rx,
      ctcssTx: ctcssTx || "",
      ctcssRx: ctcssRx || ctcssTx || "",
      dcsTx: dcsTx || "",
      dcsRx: dcsRx || dcsTx || "",
      power: power || "high",
      bandwidth: bandwidth || "wide",
      modulation: modulation || "FM",
      scan: scan !== false,
      notes: notes || ""
    };
  }

  /** 24 个常用频道 + 固定槽位（UV-K5/K6 共 200 槽）；空槽位由界面填充 */
  function sampleChannels() {
    return [
      makeChannel(1, "CALL", "145.000", "145.000", "", "", "", "", "high", "wide", "FM", true, "常用呼叫"),
      makeChannel(2, "SAT", "145.825", "145.825", "67.0", "67.0", "", "", "mid", "narrow", "FM", true, "APRS 卫星"),
      makeChannel(3, "ISS", "145.800", "145.800", "", "", "", "", "mid", "narrow", "FM", true, "ISS 下行"),
      makeChannel(4, "SO50", "436.795", "145.850", "", "", "", "", "mid", "narrow", "FM", true, "SO-50 卫星"),
      makeChannel(5, "AO27", "436.795", "145.850", "67.0", "67.0", "", "", "mid", "narrow", "FM", true, "AO-27"),
      makeChannel(6, "LOCAL", "438.800", "438.800", "", "", "", "", "low", "wide", "FM", false, "本地守听"),
      makeChannel(7, "RPT1", "439.460", "434.460", "88.5", "88.5", "", "", "high", "narrow", "FM", true, "本地中继"),
      makeChannel(8, "RPT2", "439.750", "430.750", "100.0", "100.0", "", "", "high", "narrow", "FM", true, "备用中继"),
      makeChannel(9, "DMR", "438.500", "438.500", "", "", "023", "023", "mid", "narrow", "FM", true, "数字模式"),
      makeChannel(10, "PMR1", "446.00625", "446.00625", "", "", "", "", "low", "narrow", "FM", true, "免执照"),
      makeChannel(11, "PMR2", "446.01875", "446.01875", "", "", "", "", "low", "narrow", "FM", true, "免执照"),
      makeChannel(12, "PMR3", "446.03125", "446.03125", "", "", "", "", "low", "narrow", "FM", true, "免执照"),
      makeChannel(13, "VHF1", "145.500", "145.500", "", "", "", "", "mid", "wide", "FM", true, "VHF 呼叫"),
      makeChannel(14, "VHF2", "144.390", "144.390", "", "", "", "", "mid", "wide", "FM", true, "APRS 北美"),
      makeChannel(15, "UHF1", "433.920", "433.920", "", "", "", "", "low", "wide", "FM", true, "UHF 常用"),
      makeChannel(16, "UHF2", "435.000", "435.000", "", "", "", "", "mid", "wide", "FM", true, "备用"),
      makeChannel(17, "AIR", "121.500", "121.500", "", "", "", "", "high", "wide", "AM", true, "航空应急"),
      makeChannel(18, "AIR2", "126.200", "126.200", "", "", "", "", "high", "wide", "AM", true, "航空"),
      makeChannel(19, "FM88", "88.000", "88.000", "", "", "", "", "low", "wide", "FM", false, "FM 广播"),
      makeChannel(20, "FM98", "98.000", "98.000", "", "", "", "", "low", "wide", "FM", false, "FM 广播"),
      makeChannel(21, "SSB14", "14.270", "14.270", "", "", "", "", "high", "wide", "USB", false, "短波 20m"),
      makeChannel(22, "SSB7", "7.074", "7.074", "", "", "", "", "high", "wide", "USB", false, "短波 40m"),
      makeChannel(23, "WX", "162.550", "162.550", "", "", "", "", "mid", "wide", "FM", false, "气象"),
      makeChannel(24, "SPARE", "437.000", "437.000", "", "", "", "", "low", "wide", "FM", true, "预留")
    ];
  }

  RC.programmerCore = {
    CSV_COLUMNS: CSV_COLUMNS,
    CSV_HEADER: CSV_HEADER,
    MAX_PROFILES: MAX_PROFILES,
    MAX_CSV_BYTES: MAX_CSV_BYTES,
    MAX_NAME_CHARS: MAX_NAME_CHARS,
    MAX_CHANNEL_NAME_BYTES: MAX_CHANNEL_NAME_BYTES,
    CTCSS_VALUES: CTCSS_VALUES,
    DCS_VALUES: DCS_VALUES,
    POWERS: POWERS,
    BANDWIDTHS: BANDWIDTHS,
    MODULATIONS: MODULATIONS,
    LAYOUTS: LAYOUTS,
    layoutList: layoutList,
    utf8Length: utf8Length,
    trimName: trimName,
    parseCsvRows: parseCsvRows,
    parseCsv: parseCsv,
    serializeCsv: serializeCsv,
    validateChannel: validateChannel,
    validateChannelsForLayout: validateChannelsForLayout,
    validateFrequency: validateFrequency,
    lookupLayout: lookupLayout,
    profileSourceSummary: profileSourceSummary,
    snapshotDescriptor: snapshotDescriptor,
    sampleChannels: sampleChannels,
    makeChannel: makeChannel,
    emptyChannel: emptyChannel,
    slotsForLayout: slotsForLayout,
    usedChannelCount: usedChannelCount,
    PROFILE_MAX_CHANNELS: PROFILE_MAX_CHANNELS,
    COMMON_PROFILE_LAYOUT: COMMON_PROFILE_LAYOUT,
    profileLayout: profileLayout,
    resolveProfileLayout: resolveProfileLayout,
    maxChannelsForLayout: function (layoutId) {
      var layout = resolveProfileLayout(layoutId);
      return layout.maxChannels || layout.channelCount || 200;
    },
    firstFreeSlot: function (channels, layoutId) {
      var max = resolveProfileLayout(layoutId).maxChannels;
      var used = {};
      (channels || []).forEach(function (ch) { if (ch && ch.slot) used[ch.slot] = true; });
      for (var slot = 1; slot <= max; slot += 1) if (!used[slot]) return slot;
      return null;
    },
    channelBySlot: function (channels, slot) {
      var found = null;
      (channels || []).forEach(function (ch) { if (ch && Number(ch.slot) === Number(slot)) found = ch; });
      return found;
    },
    sortChannels: function (channels) {
      return (channels || []).slice().sort(function (a, b) { return (Number(a.slot) || 0) - (Number(b.slot) || 0); });
    }
  };
})(window);
