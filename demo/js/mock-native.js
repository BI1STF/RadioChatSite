/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * mock-native.js —— 模拟「原生层」（本 Demo 无真机时替身）
 *
 * 作用：扮演 iOS/Android 原生侧的角色，
 *   1. 持有唯一数据源（对应 SwiftData / Room / AVAudioSession / CoreLocation）；
 *   2. 实现 bridge 白名单中的方法；
 *   3. 主动向 Web 推送事件（chat.onMessage / device.onRouteChanged / voice.onState / voice.onLevel）。
 * 接入真机时本文件整体删除，由 WKWebView / WebView 的适配层取代。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  var LATENCY = [60, 200];
  var callbackResolve = null;
  var callbackEvent = null;
  var pushedTimer = null;

  // ---------------------------------------------------------------
  // 唯一数据源（模拟原生持久化）
  // ---------------------------------------------------------------

  var now = Date.now();
  function minutesAgo(m) {
    return new Date(now - m * 60000);
  }

  var config = {
    myCallsign: "BI1STF",
    ssid: 7,
    symbolTable: "/",
    symbolCode: ">",
    digiPath: "WIDE1-1,WIDE2-1",
    // 数字中继（默认关闭；最大转发跳数 1~7）
    digipeaterEnabled: false,
    digipeaterMaxHops: 2,
    // 智能信标（标准默认：5 km/h / 30 min，100 km/h / 90 s）
    beaconMode: "smart",
    beaconPreset: "drive",
    beaconSlowSpeed: 5,
    beaconSlowInterval: 1800,
    beaconFastSpeed: 100,
    beaconFastInterval: 90,
    beaconTurnAngle: 30,
    beaconTurnMinInterval: 15,
    beaconMinDistance: 50,
    beaconFixedInterval: 1800,
    smartBeaconing: false,
    txGain: 0.8,
    rxGain: 0.8,
    voxPreambleDuration: 300,
    txTailDuration: 50,
    language: "zh-Hans",
    experimentalEnabled: false,
    // 后台运行开关（默认为关；真机由原生持久化，Web 不直接改）
    backgroundRun: false,
    // APRS-IS 在线设置（默认关闭；校验码只记「已设置」不存明文）
    aprsIsEnabled: false,
    aprsIsHost: "china.aprs2.net",
    aprsIsPort: 14580,
    aprsIsTls: false,
    onlineRangeHours: 3,
    signalRawAlways: false,
    sendPositionOnline: true,
    receiveOnline: true,
    igateEnabled: false,
    igateTwoWay: false,
    // iGate 分组：私聊消息是否自动加入最近联系人
    privateMessageRecordsContact: true,
    // 标准信标附带文案（APRS comment）
    beaconComment: "",
    // 数字中继可转发路径：默认只做 WIDE1-1 本地补盲
    digipeaterWide1: true,
    digipeaterWide2: false,
    digipeaterMaxPerMinute: 30,
    digipeaterFilterRegex: "",
    // 公共网络定位（系统权限页开关）
    networkAssistEnabled: true,
    // 卫星页筛选：all / amateur / aprs（satelliteAmateurOnly 保留兼容旧页面）
    satelliteFilter: "amateur",
    satelliteAmateurOnly: true,
    // APRS 射频链路：默认音频线；KISS TNC 的传输方式与设备按平台能力展示
    aprsLinkMode: "audio",
    kissTransport: "usb",
    kissUsbDeviceId: null,
    kissBtDeviceId: null,
    kissBleDeviceId: null,
    kissBaudRate: 115200,
    kissInitString: "",
    quanshengDeviceId: null,
    // 演示台预置持证声明，便于直接预览在线网关与信标发送
    licenseDeclaredAt: "2026-01-01T00:00:00.000Z",
    myNickname: "阿杰",
    myAvatarEmoji: "🐧",
    connectionMode: "wired",
    listening: true,
    // 音频路由三槽位：接收来源 / 发射去向（null = 跟随接收）/ PTT 语音来源
    rxPortUID: "usb-headset:1",
    txPortUID: null,
    pttPortUID: "builtin:0",
    // 兼容旧字段（原生弹窗与旧页面仍可能读取）
    radioPortUID: "usb-headset:1",
    voicePortUID: "builtin:0"
  };

  // 官网通过 ?lang= 传入当前界面语言；演示数据据此初始化对应语言
  (function () {
    try {
      var lang = new URLSearchParams(global.location.search || "").get("lang");
      if (lang === "en" || lang === "zh-Hans") config.language = lang;
    } catch (err) { /* 忽略 */ }
  })();

  // 演示夹具文案的中英映射：仅用于官网 / 演示页模拟数据，不进入真机界面
  var FIXTURE_EN_EXACT = {
    "QRZ? 这里是 BI1STF，信号 59": "QRZ? This is BI1STF, signal 59",
    "Roger, 59。QTH 朝阳大悦城，73": "Roger, 59. QTH Chaoyang Joy City, 73",
    "73 结束，期待下次通联": "73, hope to catch you next time",
    "正在徒步，位置已上报": "Hiking, position reported",
    "APRS 文本：TEST DE BI1STF": "APRS text: TEST DE BI1STF",
    "私聊测试：收到请回 73": "Direct test: reply 73 if received",
    "定向测试：等待确认": "Directed test: awaiting ack",
    "手台收到，QSL": "Handheld received, QSL",
    "车载台测试，73": "Mobile test, 73",
    "另一台设备收到，73": "Other device received, 73",
    "位置 39.9220, 116.5100 · 本台信标": "Position 39.9220, 116.5100 · This station beacon",
    "位置 39.9227, 116.5118 · QTH 朝阳大悦城": "Position 39.9227, 116.5118 · QTH Chaoyang Joy City",
    "位置 39.9227, 116.5118 · Mic-E 位置": "Position 39.9227, 116.5118 · Mic-E position",
    "位置 39.9410, 116.5060 · Hiking": "Position 39.9410, 116.5060 · Hiking",
    "状态：中继台链路正常": "Status: repeater link OK",
    "控制：RC1 R 反馈": "Control: RC1 R reaction",
    "名片：阿杰（BI1STF）": "Card: Ajie (BI1STF)",
    "在线位置 39.9580, 116.4720 · Hiking": "Online position 39.9580, 116.4720 · Hiking",
    "RC 分片 1/3": "RC fragment 1/3",
    "未识别的 APRS 包": "Unrecognized APRS packet",
    "QTH 朝阳大悦城": "QTH Chaoyang Joy City",
    "Handheld 手台": "Handheld",
    "Mobile 车载台": "Mobile",
    "我的另一台设备": "My other device",
    "Mobile 东四环": "Mobile East 4th Ring Rd",
    "Hiking 朝阳公园": "Hiking Chaoyang Park",
    "Digipeater 青年路": "Digipeater Qingnian Rd",
    "Mobile 青年路": "Mobile Qingnian Rd",
    "Home QTH 望京": "Home QTH Wangjing",
    "Digipeater 通州": "Digipeater Tongzhou",
    "请求支援，已到达集合点": "Request support, arrived at rally point",
    "已收到，正在前往": "Received, on my way",
    "信号 59，保持守听": "Signal 59, standing by",
    "已到达口岸，准备过关": "Arrived at checkpoint, clearing customs",
    "山顶视野良好，位置已更新": "Clear view from summit, position updated",
    "新台站加入，守听中": "New station joined, standing by",
    "应答：信号 59，QTH 已在 APRS 上报": "Reply: signal 59, QTH reported on APRS",
    "私聊：收到请回 73": "Direct: reply 73 if received",
    "数字中继，无需多普勒校正": "Digital repeater, no Doppler correction needed",
    "1.2k AFSK APRS 中继": "1.2k AFSK APRS repeater",
    "145.825 MHz 9k6 FSK APRS 中继": "145.825 MHz 9k6 FSK APRS repeater",
    "70cm 9k6 GFSK/G3RUH 分包中继": "70cm 9k6 GFSK/G3RUH packet repeater",
    "UHF 下行需 5 频道引导": "UHF downlink requires 5-channel guidance",
    "暂无星历，无法预报": "No ephemeris — pass unavailable",
    "频率待核对": "Frequency TBC",
    "线性转发器": "Linear transponder",
    "USB-C 音频适配器": "USB-C audio adapter",
    "TH-D75 蓝牙音频": "TH-D75 Bluetooth audio",
    "内置麦克风": "Built-in microphone",
    "内置扬声器": "Built-in speaker",
    "阿杰": "Ajie",
    "小周": "Xiao Zhou",
    "中继台": "Repeater",
    "手台": "Handheld",
    "车载台": "Mobile",
    "中继台链路正常": "Repeater link OK",
    "链路正常": "Link OK",
    "这是演示页模拟的 RCQR1 闪烁二维码内容，用于验证协议标签、帧数与结果页。": "Simulated RCQR1 flashing QR content for verifying protocol tags, frame count and result page.",
    "这是演示页模拟扫码得到的普通文本。": "Simulated plain text from the demo scanner.",
    "北京朝阳 · 12–16 级": "Beijing Chaoyang · z12–16"
  };
  var FIXTURE_EN_FRAGMENTS = {
    "状态：": "Status: ",
    "控制：": "Control: ",
    "名片：": "Card: ",
    "在线位置 ": "Online position ",
    "RC 分片 ": "RC fragment ",
    "位置 ": "Position ",
    "朝阳大悦城": "Chaoyang Joy City",
    "朝阳北路": "Chaoyang North Rd",
    "东四环": "East 4th Ring Rd",
    "朝阳公园": "Chaoyang Park",
    "青年路": "Qingnian Rd",
    "通州": "Tongzhou",
    "望京": "Wangjing",
    "深圳南山": "Nanshan, Shenzhen",
    "北京朝阳": "Beijing Chaoyang",
    "本台信标": "This station beacon",
    "Mic-E 位置": "Mic-E position"
  };

  function translateFixtureText(value) {
    if (config.language !== "en" || typeof value !== "string") return value;
    if (Object.prototype.hasOwnProperty.call(FIXTURE_EN_EXACT, value)) {
      return FIXTURE_EN_EXACT[value];
    }
    var out = value;
    Object.keys(FIXTURE_EN_FRAGMENTS).sort(function (a, b) {
      return b.length - a.length;
    }).forEach(function (zh) {
      out = out.split(zh).join(FIXTURE_EN_FRAGMENTS[zh]);
    });
    return out;
  }

  function translateFixtureDeep(value) {
    if (typeof value === "string") return translateFixtureText(value);
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i += 1) value[i] = translateFixtureDeep(value[i]);
      return value;
    }
    if (value && typeof value === "object") {
      Object.keys(value).forEach(function (key) {
        value[key] = translateFixtureDeep(value[key]);
      });
    }
    return value;
  }

  // 权限中心演示状态：真机由系统权限与原生授权回调提供，
  // 这里用内存状态模拟「未询问 → 拒绝 → 去设置开启」的完整交互。
  var permissionStates = {
    microphone: "granted",
    camera: "undetermined",
    location: "denied",
    bluetooth: "granted",
    // 演示台按「网络可用」展示；iOS 由 permissionSnapshot 改写为 builtin
    network: "granted",
    notification: "granted",
    backgroundLocation: "denied"
  };

  // 后台运行演示状态：enable 后模拟前台服务/音频保活就绪，权限结果异步回推
  var backgroundState = { enabled: false, active: false, reason: null };
  var backgroundTimers = [];

  // APRS-IS 演示状态：校验码只记「已设置 + 对应呼号」，不保存明文
  var aprsState = {
    passcodeCall: "BI1STF",
    passcodeSet: true,
    status: "disconnected",
    lastError: ""
  };

  // iGate 演示状态：五项计数与链路签名，用于模拟断开回落、切换链路清零
  var igateCounts = {
    rfReceived: 0,
    injected: 0,
    loopDropped: 0,
    dedupeDropped: 0,
    injectFailed: 0
  };
  var igateTickCount = 0;
  var igateTicker = null;
  var igateLinkSig = null;

  // KISS TNC 演示状态：连接、错误与收发计数
  var kissState = {
    state: "disconnected",
    lastError: "",
    framesTx: 0,
    framesRx: 0,
    transport: "",
    deviceId: ""
  };
  var kissConnectTimer = null;

  // 泉盛 K8 BLE 演示状态：识别后展示固件与收发计数
  var quanshengState = {
    state: "disconnected",
    lastError: "",
    framesTx: 0,
    framesRx: 0,
    deviceId: "",
    firmware: "",
    paramsVersion: -1,
    identified: false
  };
  var quanshengConnectTimer = null;
  var quanshengDevices = [
    { id: "ble-uv-k10pro-4073", name: "UV-K10Pro-4073", detail: "-66 dBm" },
    { id: "ble-uv-k10pro-5121", name: "UV-K10Pro-5121", detail: "-74 dBm" }
  ];

  function quanshengSupported() {
    return true;
  }

  function quanshengDeviceOf() {
    var id = config.quanshengDeviceId;
    if (!id) return null;
    for (var i = 0; i < quanshengDevices.length; i++) {
      if (quanshengDevices[i].id === id) return quanshengDevices[i];
    }
    return { id: id, name: id, detail: "" };
  }

  function quanshengSnapshot() {
    var device = quanshengDeviceOf();
    var state = quanshengState.state;
    if ((state === "connected" || state === "identifying" || state === "connecting") &&
        (!device || quanshengState.deviceId !== device.id)) {
      state = "disconnected";
    }
    return {
      supported: quanshengSupported(),
      transport: "bluetoothLE",
      brand: "quansheng",
      driver: "quanshengK8",
      config: {
        aprsLinkMode: config.aprsLinkMode,
        quanshengDeviceId: config.quanshengDeviceId || ""
      },
      device: device,
      status: {
        state: state,
        identified: quanshengState.identified,
        firmware: quanshengState.firmware,
        paramsVersion: quanshengState.paramsVersion,
        framesTx: quanshengState.framesTx,
        framesRx: quanshengState.framesRx,
        lastError: quanshengState.lastError
      }
    };
  }

  function pushQuanshengStatus() {
    var snapshot = quanshengSnapshot();
    push("quansheng.onStatus", Object.assign({}, snapshot.status, {
      deviceId: snapshot.device ? snapshot.device.id : "",
      deviceName: snapshot.device ? snapshot.device.name : ""
    }));
    syncIgateLinkChange();
  }

  function cancelQuanshengConnect() {
    if (quanshengConnectTimer) {
      clearTimeout(quanshengConnectTimer);
      quanshengConnectTimer = null;
    }
  }

  function connectQuansheng() {
    var device = quanshengDeviceOf();
    if (!device) {
      quanshengState.state = "error";
      quanshengState.lastError = "QBL_NO_DEVICE";
      pushQuanshengStatus();
      throw { code: "QBL_NO_DEVICE", message: "未选择泉盛设备" };
    }
    cancelQuanshengConnect();
    disconnectKiss();
    config.aprsLinkMode = "quanshengBle";
    quanshengState.state = "connecting";
    quanshengState.lastError = "";
    quanshengState.deviceId = device.id;
    quanshengState.identified = false;
    pushQuanshengStatus();
    quanshengConnectTimer = setTimeout(function () {
      quanshengState.state = "identifying";
      pushQuanshengStatus();
      quanshengConnectTimer = setTimeout(function () {
        quanshengConnectTimer = null;
        quanshengState.state = "connected";
        quanshengState.identified = true;
        quanshengState.firmware = "8.01.49";
        quanshengState.paramsVersion = 0;
        quanshengState.framesTx = 3;
        quanshengState.framesRx = 2;
        pushQuanshengStatus();
      }, 600);
    }, 700);
    return quanshengSnapshot();
  }

  function disconnectQuansheng() {
    cancelQuanshengConnect();
    quanshengState.state = "disconnected";
    quanshengState.lastError = "";
    quanshengState.framesTx = 0;
    quanshengState.framesRx = 0;
    quanshengState.deviceId = "";
    quanshengState.identified = false;
    quanshengState.firmware = "";
    quanshengState.paramsVersion = -1;
    pushQuanshengStatus();
    return quanshengSnapshot();
  }

  // 演示设备：Android 展示 USB/SPP，iOS 展示 BLE
  var kissDevices = {
    usb: [
      { id: "1a86:7523:/dev/bus/usb/001/002", name: "USB 串口 (UV-K1)", detail: "1A86:7523" },
      { id: "10c4:ea60:/dev/bus/usb/001/003", name: "USB 串口 (CP2102)", detail: "10C4:EA60" }
    ],
    bluetoothClassic: [
      { id: "00:11:22:33:44:55", name: "Mobilinkd TNC3", detail: "00:11:22:33:44:55" },
      { id: "AA:BB:CC:DD:EE:FF", name: "HC-05", detail: "AA:BB:CC:DD:EE:FF" }
    ],
    bluetoothLE: [
      { id: "ble-mobilinkd-tnc4", name: "Mobilinkd TNC4", detail: "-52 dBm" },
      { id: "ble-uv-pro", name: "UV-PRO", detail: "-67 dBm" }
    ]
  };

  function kissSupportedTransports() {
    return (RC.shell && RC.shell.getPlatform() === "android")
      ? ["usb", "bluetoothClassic"]
      : ["bluetoothLE"];
  }

  function kissDeviceKey(transport) {
    return transport === "usb" ? "kissUsbDeviceId"
      : transport === "bluetoothClassic" ? "kissBtDeviceId"
      : transport === "bluetoothLE" ? "kissBleDeviceId"
      : "";
  }

  function kissDeviceOf(transport) {
    var id = config[kissDeviceKey(transport)];
    if (!id) return null;
    var list = kissDevices[transport] || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return { id: id, name: id, detail: "" };
  }

  function kissSnapshot() {
    var transports = kissSupportedTransports();
    var transport = config.kissTransport;
    if (transports.indexOf(transport) < 0) transport = transports[0];
    var device = kissDeviceOf(transport);
    var state = kissState.state;
    var lastError = kissState.lastError;
    // 切换平台/传输方式后，旧连接不再属于当前设备，按未连接展示
    if ((state === "connected" || state === "connecting") &&
        (!device || kissState.transport !== transport || kissState.deviceId !== device.id)) {
      state = "disconnected";
      lastError = "";
    }
    return {
      supported: transports.length > 0,
      supportedTransports: transports,
      config: {
        aprsLinkMode: config.aprsLinkMode === "kiss" ? "kiss"
          : config.aprsLinkMode === "gateway" ? "gateway" : "audio",
        kissTransport: transport,
        kissBaudRate: config.kissBaudRate || 115200,
        kissInitString: config.kissInitString || ""
      },
      device: device,
      status: {
        transport: transport,
        deviceId: device ? device.id : "",
        deviceName: device ? device.name : "",
        state: state,
        lastError: lastError,
        framesTx: kissState.framesTx,
        framesRx: kissState.framesRx
      }
    };
  }

  function pushKissStatus() {
    push("kiss.onStatus", kissSnapshot().status);
    syncIgateLinkChange();
  }

  function cancelKissConnect() {
    if (kissConnectTimer) {
      clearTimeout(kissConnectTimer);
      kissConnectTimer = null;
    }
  }

  function connectKiss() {
    var snapshot = kissSnapshot();
    var transport = snapshot.config.kissTransport;
    var device = snapshot.device;
    if (!device) {
      kissState.state = "error";
      kissState.lastError = "KISS_NO_DEVICE";
      pushKissStatus();
      throw { code: "KISS_NO_DEVICE", message: "未选择 TNC 设备" };
    }
    cancelKissConnect();
    kissState.state = "connecting";
    kissState.lastError = "";
    kissState.transport = transport;
    kissState.deviceId = device.id;
    pushKissStatus();
    kissConnectTimer = setTimeout(function () {
      kissConnectTimer = null;
      kissState.state = "connected";
      kissState.lastError = "";
      kissState.framesTx = 3;
      kissState.framesRx = 2;
      pushKissStatus();
    }, 700);
    return kissSnapshot();
  }

  function disconnectKiss() {
    cancelKissConnect();
    kissState.state = "disconnected";
    kissState.lastError = "";
    kissState.framesTx = 0;
    kissState.framesRx = 0;
    kissState.transport = "";
    kissState.deviceId = "";
    pushKissStatus();
    return kissSnapshot();
  }

  function aprsPasscodeOf(callsign) {
    var cs = String(callsign || "").toUpperCase();
    var code = 0x73E2;
    for (var i = 0; i < cs.length; i += 2) {
      code ^= cs.charCodeAt(i) << 8;
      if (i + 1 < cs.length) code ^= cs.charCodeAt(i + 1);
    }
    return code & 0x7fff;
  }

  function hasValidPasscode() {
    return aprsState.passcodeSet && aprsState.passcodeCall === String(config.myCallsign || "").toUpperCase();
  }

  function igateRfLinkOnline() {
    var mode = config.aprsLinkMode || "audio";
    if (mode === "kiss") return kissSnapshot().status.state === "connected";
    if (mode === "quanshengBle") return quanshengSnapshot().status.state === "connected";
    return config.connectionMode !== "off";
  }

  function igateLinkSignature() {
    var mode = config.aprsLinkMode || "audio";
    return mode + ":" + (igateRfLinkOnline() ? "online" : "offline");
  }

  function resetIgateCounts() {
    igateCounts = {
      rfReceived: 0,
      injected: 0,
      loopDropped: 0,
      dedupeDropped: 0,
      injectFailed: 0
    };
  }

  /** 链路切换或在线状态变化：双向回落 false 并清空五项计数 */
  function syncIgateLinkChange() {
    var sig = igateLinkSignature();
    if (igateLinkSig === null) {
      igateLinkSig = sig;
      return;
    }
    if (sig === igateLinkSig) return;
    igateLinkSig = sig;
    config.igateTwoWay = false;
    resetIgateCounts();
    push("aprs.status", aprsSettingsSnapshot());
  }

  function igateMissingConditions() {
    var missing = [];
    if (!config.aprsIsEnabled || aprsState.status !== "connected") missing.push("aprsIs");
    if (config.receiveOnline === false) missing.push("receiveOnline");
    if (!igateRfLinkOnline()) missing.push("rfLink");
    if (!config.licenseDeclaredAt) missing.push("license");
    return missing;
  }

  function igateMode() {
    if (config.igateTwoWay) return "twoway";
    if (config.igateEnabled) return "upload";
    return "off";
  }

  function igateState() {
    if (!config.igateEnabled && !config.igateTwoWay) return "off";
    if (!config.aprsIsEnabled || aprsState.status !== "connected") return "disconnected";
    if (!igateRfLinkOnline()) return "waitingRf";
    if (igateCounts.rfReceived === 0) return "idle";
    if (igateCounts.injected === 0) return "filtered";
    return "active";
  }

  function ensureIgateTicker() {
    if (igateTicker) return;
    igateTicker = setInterval(function () {
      if ((!config.igateEnabled && !config.igateTwoWay) || !config.aprsIsEnabled ||
          aprsState.status !== "connected" || !igateRfLinkOnline()) return;
      igateTickCount += 1;
      igateCounts.rfReceived += 1;
      if (igateTickCount % 7 === 0) igateCounts.loopDropped += 1;
      else if (igateTickCount % 5 === 0) igateCounts.dedupeDropped += 1;
      else igateCounts.injected += 1;
      push("aprs.status", aprsSettingsSnapshot());
    }, 5000);
  }

  function aprsSettingsSnapshot() {
    var enabled = !!config.aprsIsEnabled;
    var sendPositionOnline = config.sendPositionOnline !== false;
    var receiveOnline = config.receiveOnline !== false;
    return {
      enabled: enabled,
      host: config.aprsIsHost || "china.aprs2.net",
      port: config.aprsIsPort || 14580,
      tls: !!config.aprsIsTls,
      onlineRangeHours: config.onlineRangeHours == null ? 3 : config.onlineRangeHours,
      sendPositionOnline: sendPositionOnline,
      receiveOnline: receiveOnline,
      igateEnabled: !!config.igateEnabled && sendPositionOnline,
      igateTwoWay: !!config.igateTwoWay && receiveOnline,
      igateMode: igateMode(),
      igateState: igateState(),
      igateCounts: Object.assign({}, igateCounts),
      igateMissing: igateMissingConditions(),
      hasPasscode: hasValidPasscode(),
      licenseDeclared: !!config.licenseDeclaredAt,
      status: enabled ? aprsState.status : "disconnected",
      lastError: aprsState.lastError || ""
    };
  }

  function permissionSnapshot() {
    var ids = ["microphone", "camera", "location", "backgroundLocation"];
    // 网络是公共网络定位的前置能力：iOS 由系统自带，按 builtin 下发
    ids.push("network");
    // 蓝牙与通知权限只在 Android 申请，演示台按当前设备外壳决定是否下发
    if (RC.shell && RC.shell.getPlatform() === "android") {
      ids.push("bluetooth");
      ids.push("notification");
    }
    return ids.map(function (id) {
      var status = id === "network" && RC.shell && RC.shell.getPlatform() === "ios"
        ? "builtin"
        : permissionStates[id];
      return { id: id, status: status };
    });
  }

  // ---------------------------------------------------------------
  // 后台运行：权限收集、状态快照与异步权限结果
  // ---------------------------------------------------------------

  function backgroundPlatform() {
    return RC.shell && RC.shell.getPlatform ? RC.shell.getPlatform() : "ios";
  }

  function backgroundPermissionList() {
    var ids = ["microphone"];
    if (config.smartBeaconing) ids.push("backgroundLocation");
    if (backgroundPlatform() === "android") ids.push("notification");
    return ids.map(function (id) {
      return {
        id: id,
        required: id === "microphone",
        status: permissionStates[id] || "unavailable"
      };
    });
  }

  function backgroundSnapshot() {
    var list = backgroundPermissionList();
    var missing = list.filter(function (item) {
      return item.status !== "granted" && item.status !== "unavailable";
    }).map(function (item) { return item.id; });
    var audioReady = backgroundState.enabled && backgroundState.active;
    return {
      enabled: !!backgroundState.enabled,
      active: !!audioReady,
      permissions: list,
      capabilities: {
        audio: !!audioReady,
        message: !!audioReady,
        beacon: !!audioReady &&
          !!config.smartBeaconing &&
          permissionStates.backgroundLocation === "granted"
      },
      missing: backgroundState.enabled ? missing : [],
      reason: backgroundState.reason || null
    };
  }

  function clearBackgroundTimers() {
    backgroundTimers.forEach(clearTimeout);
    backgroundTimers = [];
  }

  // ---------------------------------------------------------------
  // 桌面界面（远程访问）：演示「手机端持有配对码与连接状态」
  // 真实实现里这些状态由原生服务端持有，Web 只读快照 + 发起操作。
  // ---------------------------------------------------------------
  var DESKTOP_PORT_DEFAULT = 41234;
  var DESKTOP_OCCUPIED_PORTS = [80, 443, 14580];
  var DESKTOP_PAIRING_TTL = 5 * 60 * 1000;

  var desktopAccess = {
    enabled: false,
    port: DESKTOP_PORT_DEFAULT,
    pairingCode: "",
    pairingExpiresAt: 0,
    pairingVoided: false,
    connected: false,
    peerAddress: null,
    activeDeviceId: null
  };

  // 设备公钥记录（演示用 localStorage 模拟；真机由原生持久化并校验签名）
  var DESKTOP_DEVICES_STORAGE_KEY = "rc.desktop.devices.mock";
  var DESKTOP_DEVICE_ID_KEY = "rc.desktop.deviceId.mock";
  var desktopDevices = (function () {
    try {
      var raw = window.localStorage.getItem(DESKTOP_DEVICES_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  })();

  function persistDesktopDevices() {
    try {
      window.localStorage.setItem(DESKTOP_DEVICES_STORAGE_KEY, JSON.stringify(desktopDevices));
    } catch (e) { /* 忽略 */ }
  }

  function desktopDeviceId() {
    try {
      var existing = window.localStorage.getItem(DESKTOP_DEVICE_ID_KEY);
      if (existing) return existing;
    } catch (e) { /* 忽略 */ }
    return "";
  }

  function ensureDesktopDeviceId() {
    var existing = desktopDeviceId();
    if (existing) return existing;
    var id = "mock-" + Date.now().toString(16) + "-" + Math.random().toString(16).slice(2, 10);
    try { window.localStorage.setItem(DESKTOP_DEVICE_ID_KEY, id); } catch (e) { /* 忽略 */ }
    return id;
  }

  function desktopDevicesPayload() {
    return desktopDevices
      .slice()
      .sort(function (a, b) { return (b.lastUsedAt || 0) - (a.lastUsedAt || 0); })
      .map(function (device) {
        return {
          id: device.id,
          name: device.name,
          createdAt: device.createdAt || 0,
          lastUsedAt: device.lastUsedAt || 0,
          connected: !!desktopAccess.connected && desktopAccess.activeDeviceId === device.id
        };
      });
  }

  function pushDesktopDevices() {
    push("desktop.onDevicesChanged", { devices: desktopDevicesPayload() });
  }

  // 锁屏密码与失败次数（仅演示用模拟存储；生产由原生安全存储持有哈希）
  var DESKTOP_LOCK_STORAGE_KEY = "rc.desktop.lock.mock";
  var DESKTOP_LOCK_MAX_FAILURES = 3;
  var desktopLockState = (function () {
    try {
      var raw = window.localStorage.getItem(DESKTOP_LOCK_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object") {
        return {
          password: String(parsed.password || ""),
          locked: !!parsed.locked,
          loginLocked: !!parsed.loginLocked,
          failures: Number(parsed.failures) || 0
        };
      }
    } catch (e) { /* file:// 或隐私模式 */ }
    return { password: "", locked: false, loginLocked: false, failures: 0 };
  })();

  function persistDesktopLock() {
    try {
      window.localStorage.setItem(DESKTOP_LOCK_STORAGE_KEY, JSON.stringify(desktopLockState));
    } catch (e) { /* 忽略 */ }
  }

  function desktopLockStatus() {
    return {
      passwordConfigured: desktopLockState.password.length > 0,
      screenLocked: desktopLockState.locked,
      loginLocked: desktopLockState.loginLocked,
      remainingAttempts: desktopLockState.loginLocked
        ? 0
        : Math.max(0, DESKTOP_LOCK_MAX_FAILURES - desktopLockState.failures),
      biometricRegistered: false
    };
  }

  var desktopLockMock = {
    status: function () { return desktopLockStatus(); },
    lock: function () {
      if (!desktopLockState.password) {
        throw { code: "PASSWORD_NOT_CONFIGURED", message: "请先在手机端设置登录密码" };
      }
      desktopLockState.locked = true;
      persistDesktopLock();
      desktopAccess.connected = false;
      desktopAccess.peerAddress = null;
      pushDesktopStatus();
      return { locked: true };
    },
    unlock: function (password) {
      if (desktopLockState.loginLocked) {
        throw { code: "LOGIN_LOCKED", message: "已连续输错 3 次，请在手机端重置" };
      }
      if (String(password || "") !== desktopLockState.password) {
        desktopLockState.failures += 1;
        if (desktopLockState.failures >= DESKTOP_LOCK_MAX_FAILURES) {
          desktopLockState.loginLocked = true;
          persistDesktopLock();
          pushDesktopStatus();
          throw { code: "LOGIN_LOCKED", message: "已连续输错 3 次，请在手机端重置" };
        }
        persistDesktopLock();
        pushDesktopStatus();
        throw { code: "INVALID_PASSWORD", message: "密码不正确" };
      }
      desktopLockState.failures = 0;
      desktopLockState.loginLocked = false;
      desktopLockState.locked = false;
      persistDesktopLock();
      desktopAccess.connected = true;
      desktopAccess.peerAddress = "192.168.1.88";
      pushDesktopStatus();
      return { ok: true };
    },
    setPassword: function (password) {
      var value = String(password || "");
      if (value.length < 6 || value.length > 64 || !value.trim()) {
        throw { code: "INVALID_PARAM", message: "密码需为 6~64 位字符" };
      }
      desktopLockState.password = value;
      desktopLockState.failures = 0;
      desktopLockState.loginLocked = false;
      if (desktopAccess.connected) {
        desktopLockState.locked = true;
        desktopAccess.connected = false;
        desktopAccess.peerAddress = null;
      }
      persistDesktopLock();
      pushDesktopStatus();
      return desktopSnapshot();
    },
    reset: function () {
      desktopLockState.failures = 0;
      desktopLockState.loginLocked = false;
      persistDesktopLock();
      pushDesktopStatus();
      return desktopSnapshot();
    }
  };

  function desktopDeviceConnect(device, now) {
    device.lastUsedAt = now;
    desktopAccess.connected = true;
    desktopAccess.activeDeviceId = device.id;
    desktopAccess.peerAddress = "192.168.1.88";
    persistDesktopDevices();
    pushDesktopStatus();
    pushDesktopDevices();
    return {
      token: "mock-device-token",
      device: { id: device.id, name: device.name },
      passwordConfigured: desktopLockStatus().passwordConfigured,
      screenLocked: desktopLockStatus().screenLocked,
      loginLocked: desktopLockStatus().loginLocked,
      remainingAttempts: desktopLockStatus().remainingAttempts,
      biometricRegistered: desktopLockStatus().biometricRegistered
    };
  }

  var desktopDeviceMock = {
    info: function () {
      var id = desktopDeviceId();
      var device = id ? desktopDevices.find(function (item) { return item.id === id; }) : null;
      return Promise.resolve({
        supported: true,
        exists: !!device,
        deviceName: device ? device.name : "",
        persistent: true
      });
    },
    register: function (params) {
      var auth = (params && params.authorization) || {};
      var name = String((params && params.deviceName) || "").trim();
      if (!name || name.length > 32) {
        throw { code: "INVALID_PARAM", message: "电脑名称需为 1~32 个字符" };
      }
      var lock = desktopLockStatus();
      if (lock.loginLocked) {
        throw { code: "LOGIN_LOCKED", message: "已连续输错 3 次，请在手机端重置" };
      }
      var method = auth.method || "";
      if (method === "pairing") {
        if (!desktopAccess.enabled || !desktopAccess.pairingCode) {
          throw { code: "INVALID_CODE", message: "配对码不正确" };
        }
        if (desktopAccess.pairingExpiresAt <= Date.now()) {
          throw { code: "EXPIRED_CODE", message: "配对码已过期，请在手机上重新生成" };
        }
        if (String(auth.code || "").trim() !== desktopAccess.pairingCode) {
          throw { code: "INVALID_CODE", message: "配对码不正确" };
        }
        desktopAccess.pairingCode = "";
        desktopAccess.pairingExpiresAt = 0;
      } else if (method === "password") {
        if (!desktopLockState.password) {
          throw { code: "PASSWORD_NOT_CONFIGURED", message: "请先在手机端设置登录密码" };
        }
        if (String(auth.password || "") !== desktopLockState.password) {
          desktopLockState.failures += 1;
          if (desktopLockState.failures >= DESKTOP_LOCK_MAX_FAILURES) {
            desktopLockState.loginLocked = true;
            persistDesktopLock();
            throw { code: "LOGIN_LOCKED", message: "已连续输错 3 次，请在手机端重置" };
          }
          persistDesktopLock();
          throw { code: "INVALID_PASSWORD", message: "密码不正确" };
        }
        desktopLockState.failures = 0;
        desktopLockState.loginLocked = false;
        persistDesktopLock();
      } else if (method === "passkey" || method === "token") {
        // 演示环境无平台认证器/旧 token，直接允许授权
      } else {
        throw { code: "INVALID_PARAM", message: "授权方式不合法" };
      }
      var id = ensureDesktopDeviceId();
      var now = Date.now();
      var device = desktopDevices.find(function (item) { return item.id === id; });
      if (!device) {
        device = { id: id, name: name, publicKey: "mock-public-key", createdAt: now, lastUsedAt: now };
        desktopDevices.push(device);
      } else {
        device.name = name;
      }
      return desktopDeviceConnect(device, now);
    },
    login: function () {
      var lock = desktopLockStatus();
      if (lock.loginLocked) {
        throw { code: "LOGIN_LOCKED", message: "已连续输错 3 次，请在手机端重置" };
      }
      var id = desktopDeviceId();
      var device = id ? desktopDevices.find(function (item) { return item.id === id; }) : null;
      if (!device) {
        throw { code: "DEVICE_REVOKED", message: "设备已被撤销，请重新授权" };
      }
      return desktopDeviceConnect(device, Date.now());
    },
    passkeyAuthorization: function () {
      return Promise.resolve({ method: "passkey" });
    }
  };

  function generatePairingCode() {
    var code = "";
    for (var i = 0; i < 6; i++) code += String(Math.floor(Math.random() * 10));
    desktopAccess.pairingCode = code;
    desktopAccess.pairingExpiresAt = Date.now() + DESKTOP_PAIRING_TTL;
    desktopAccess.pairingVoided = false;
    return code;
  }

  function desktopSnapshot() {
    var lock = desktopLockStatus();
    return {
      enabled: desktopAccess.enabled,
      port: desktopAccess.port,
      address: "http://192.168.1.23:" + desktopAccess.port + "/",
      pairingCode: desktopAccess.pairingCode,
      pairingExpiresAt: desktopAccess.pairingExpiresAt,
      pairingExpired: desktopAccess.pairingExpiresAt > 0 && desktopAccess.pairingExpiresAt <= Date.now(),
      pairingVoided: !!desktopAccess.pairingVoided,
      connected: desktopAccess.connected,
      peerAddress: desktopAccess.peerAddress,
      passwordConfigured: lock.passwordConfigured,
      screenLocked: lock.screenLocked,
      loginLocked: lock.loginLocked,
      remainingAttempts: lock.remainingAttempts,
      biometricRegistered: lock.biometricRegistered
    };
  }

  function pushDesktopStatus() {
    var lock = desktopLockStatus();
    push("desktop.onStatus", {
      enabled: desktopAccess.enabled,
      connected: desktopAccess.connected,
      peerAddress: desktopAccess.peerAddress,
      passwordConfigured: lock.passwordConfigured,
      screenLocked: lock.screenLocked,
      loginLocked: lock.loginLocked,
      remainingAttempts: lock.remainingAttempts,
      biometricRegistered: lock.biometricRegistered
    });
  }

  // ---------------------------------------------------------------
  // 用户协议：演示台用 localStorage 模拟原生持久化（生产由 UserDefaults /
  // SharedPreferences 持有，Web 不直接读写）
  // ---------------------------------------------------------------
  var EULA_STORAGE_KEY = "rc.legal.mock";
  var EULA_VERSION = "2026-11-04";
  var eulaRecord = (function () {
    try {
      var raw = window.localStorage.getItem(EULA_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  })();

  function saveEulaRecord() {
    try {
      if (eulaRecord) window.localStorage.setItem(EULA_STORAGE_KEY, JSON.stringify(eulaRecord));
      else window.localStorage.removeItem(EULA_STORAGE_KEY);
    } catch (e) {
      // 隐私模式等场景下 localStorage 不可用：本次会话内仍然生效
    }
  }

  function eulaSnapshot() {
    var accepted = !!(eulaRecord && eulaRecord.version === EULA_VERSION && eulaRecord.acceptedAt);
    return {
      version: EULA_VERSION,
      accepted: accepted,
      acceptedAt: accepted ? eulaRecord.acceptedAt : null
    };
  }

  /** 未同意时原生拒绝的写方法，与三端门禁集合一致 */
  var EULA_GATED_METHODS = [
    "chat.sendText", "chat.sendCard", "chat.sendImage", "chat.cancelImage",
    "chat.resend", "chat.delete", "media.pickImage", "sstv.settings.set", "sstv.history.delete",
    "cw.send", "cw.cancel", "cw.listen.start", "cw.listen.stop", "cw.settings.set",
    "cw.testWake", "cw.correctLive", "cw.discardLive", "cw.correctMessage", "cw.mergeMessage",
    "voice.start", "voice.stop", "voice.cancel", "voice.requestPermission",
    "permissions.request",
    "background.enable",
    "location.setSmartBeaconing", "location.sendPositionReport", "location.sendBeacon",
    "signal.clear",
    "aprs.settings.set", "aprs.license.declare", "aprs.license.revoke", "aprs.reconnect",
    "kiss.settings.set", "kiss.connect",
    "quansheng.settings.set", "quansheng.connect",
    "map.cache.download", "map.cache.resume", "map.cache.cancel",
    "map.cache.delete", "map.cache.clear", "map.cache.setQuota",
    "map.settings.set", "map.provider.test",
    "device.route.set", "device.testTone", "device.calibrationTone", "device.selfTest",
    "config.set", "storage.purge", "station.purge",
    "phrase.save", "phrase.delete", "contact.save", "contact.saveCard", "contact.saveDeviceNote", "contact.delete"
  ];

  function isEulaGated(method) {
    return EULA_GATED_METHODS.indexOf(method) >= 0;
  }

  function resetEula() {
    EULA_VERSION = "2026-11-04";
    eulaRecord = null;
    saveEulaRecord();
  }

  function bumpEulaVersion() {
    EULA_VERSION = "2027-01-01";
  }

  var messages = [
    msg("rx", "QRZ? 这里是 BI1STF，信号 59", "BI1STF", "sent", minutesAgo(26)),
    msg("tx", "Roger, 59。QTH 朝阳大悦城，73", "BI1STF", "acked", minutesAgo(25)),
    msg("tx", "CQ CQ CQ DE BI1STF-7", "BI1STF", "sent", minutesAgo(21)),
    (function () {
      var m = msg("rx", "Position: 39.9227, 116.5118 · 朝阳大悦城", "BI1STF", "sent", minutesAgo(14), "position");
      m.rawText = "BI1STF>APRS: :BI1STF-7 :RC1 P " + m.remoteId + " !3955.36N/11630.71E>朝阳大悦城";
      return m;
    })(),
    msg("tx", "Position: 39.9236, 116.5142 · 朝阳北路", "BI1STF", "acked", minutesAgo(13), "position"),
    msg("tx", "73 结束，期待下次通联", "BI1STF", "failed", minutesAgo(6)),
    msg("rx", "QSL 73 DE BI1STF", "BI1STF", "sent", minutesAgo(3)),
    msg("rx", "正在徒步，位置已上报", "BI1STF", "sent", minutesAgo(1)),
    // 第三方 APRS 文本：演示 APRS 徽标（dest 不是 RCCHAT）
    msg("rx", "APRS 文本：TEST DE BI1STF", "BI1STF", "sent", minutesAgo(4), "text", "ALL", "aprs"),
    // 定向入站：演示「私聊」徽标（收件人是本机，不是 ALL）
    msg("rx", "私聊测试：收到请回 73", "BI1STF", "acked", minutesAgo(1), "text", "BI1STF-7"),
    // 定向出站等待确认：演示旋转圆圈 + 重试次数
    (function () {
      var m = msg("tx", "定向测试：等待确认", "BI1STF-7", "awaitingAck", minutesAgo(2), "text", "BI1STF");
      m.retryCount = 2;
      return m;
    })(),
    // 多台站演示：同一呼号下的不同 SSID（-5 手台 / -9 车载台）
    msg("rx", "手台收到，QSL", "BI1STF-5", "sent", minutesAgo(9), "text", "BI1STF-7"),
    msg("tx", "车载台测试，73", "BI1STF-7", "acked", minutesAgo(8), "text", "BI1STF-9"),
    // 自己的另一台台站回信：演示「我的台站」私聊
    msg("rx", "另一台设备收到，73", "BI1STF-9", "sent", minutesAgo(5), "text", "BI1STF-7")
  ];

  // ---- APRS 设备登记数据（模拟原生缓存；初始无缓存时 Web 使用内置快照） ----
  var aprsDeviceIdCached = false;
  var aprsDeviceIdUpdatedAt = "";

  // ---- 接收信号记录（模拟 signal_records 表；真实实现由原生持久化） ----
  var signalRecords = [
    {
      id: "sig-tx-1",
      timestamp: minutesAgo(0.5).toISOString(),
      source: "tx",
      kind: "position",
      from: "BI1STF-7",
      to: "APRS",
      path: "WIDE1-1,WIDE2-1",
      summary: "位置 39.9220, 116.5100 · 本台信标",
      raw: "BI1STF-7>APRS,WIDE1-1,WIDE2-1:!3955.32N/11630.60E>本台信标",
      relayed: false
    },
    {
      id: "sig-1",
      timestamp: minutesAgo(1).toISOString(),
      source: "rf",
      kind: "position",
      from: "BI1STF-9",
      to: "APFMO1",
      path: "WIDE1-1*,WIDE2-1",
      summary: "位置 39.9227, 116.5118 · QTH 朝阳大悦城",
      raw: "BI1STF-9>APFMO1,WIDE1-1*,WIDE2-1:!3955.36N/11630.71E>QTH 朝阳大悦城",
      relayed: false
    },
    {
      id: "sig-mice",
      timestamp: minutesAgo(3.2).toISOString(),
      source: "rf",
      kind: "position",
      from: "BI1STF-9",
      to: "APDRMO",
      path: "WIDE1-1*,WIDE2-1",
      summary: "位置 39.9227, 116.5118 · Mic-E 位置",
      raw: "BI1STF-9>APDRMO,WIDE1-1*,WIDE2-1:`3955.36N/11630.71E>Mic-E 位置",
      relayed: false
    },
    {
      id: "sig-2",
      timestamp: minutesAgo(2).toISOString(),
      source: "rf",
      kind: "text",
      from: "BI1STF-7",
      to: "BI1STF-7",
      path: "WIDE1-1*",
      summary: "QSL 73 DE BI1STF",
      raw: "BI1STF-7>APRS,WIDE1-1*::BI1STF-7 :QSL 73 DE BI1STF{04521",
      relayed: false
    },
    {
      id: "sig-3",
      timestamp: minutesAgo(4).toISOString(),
      source: "rf",
      kind: "position",
      from: "BI1STF-5",
      to: "APRS",
      path: "WIDE1-1,WIDE2-1",
      summary: "位置 39.9410, 116.5060 · Hiking",
      raw: "BI1STF-5>APRS,WIDE1-1,WIDE2-1:!3956.46N/11630.36E>Hiking",
      relayed: true
    },
    {
      id: "sig-3f",
      timestamp: minutesAgo(3.8).toISOString(),
      source: "tx",
      kind: "position",
      from: "BI1STF-5",
      to: "APRS",
      path: "BI1STF-7*,WIDE2-1",
      summary: "位置 39.9410, 116.5060 · Hiking",
      raw: "BI1STF-5>APRS,BI1STF-7*,WIDE2-1:!3956.46N/11630.36E>Hiking",
      relayed: true
    },
    {
      id: "sig-4",
      timestamp: minutesAgo(6).toISOString(),
      source: "rf",
      kind: "status",
      from: "BI1STF-1",
      to: "APRS",
      path: "WIDE2-1",
      summary: "状态：中继台链路正常",
      raw: "BI1STF-1>APRS,WIDE2-1:>中继台链路正常",
      relayed: false
    },
    {
      id: "sig-5",
      timestamp: minutesAgo(8).toISOString(),
      source: "rf",
      kind: "control",
      from: "BI1STF-5",
      to: "RCCTL",
      path: "",
      summary: "控制：RC1 R 反馈",
      raw: "BI1STF-5>RCCTL::RCALL   :RC1 R BI1STF 00123 2 00124",
      relayed: false
    },
    {
      id: "sig-6",
      timestamp: minutesAgo(10).toISOString(),
      source: "rf",
      kind: "card",
      from: "BI1STF-5",
      to: "BI1STF-7",
      path: "WIDE1-1*",
      summary: "名片：阿杰（BI1STF）",
      raw: "BI1STF-5>APRS,WIDE1-1*::BI1STF-7 :RC1 C 00122 BI1STF/AJ/🦊",
      relayed: false
    },
    {
      id: "sig-7",
      timestamp: minutesAgo(12).toISOString(),
      source: "aprsIs",
      kind: "position",
      from: "BI1STF-9",
      to: "APRS",
      path: "",
      summary: "在线位置 39.9580, 116.4720 · Hiking",
      raw: "BI1STF-9>APRS:!3957.48N/11628.32E>Hiking",
      relayed: false
    },
    {
      id: "sig-8",
      timestamp: minutesAgo(14).toISOString(),
      source: "rf",
      kind: "rcframe",
      from: "",
      to: "",
      path: "",
      summary: "RC 分片 1/3",
      raw: "7e 52 43 31 00 03 01 2f 7e",
      relayed: false
    },
    {
      id: "sig-9",
      timestamp: minutesAgo(17).toISOString(),
      source: "rf",
      kind: "unknown",
      from: "BI1STF-14",
      to: "APRS",
      path: "WIDE1-1*",
      summary: "未识别的 APRS 包",
      raw: "BI1STF-14>APRS,WIDE1-1*:<IGATE,MSG_CNT=12,LOC_CNT=3",
      relayed: false
    }
  ];

  /** 追加一条信号记录并推送给 Web（模拟原生 signal.onRecord） */
  function appendSignalRecord(record) {
    signalRecords.unshift(record);
    if (signalRecords.length > 1000) signalRecords.length = 1000;
    push("signal.onRecord", { record: record });
    return record;
  }

  function nextSignalId() {
    return "sig-" + Math.random().toString(36).slice(2, 9);
  }

  // ---- CW 频道演示数据 ----
  var cwSettings = {
    autoTone: true,
    toneHz: 600,
    txWpm: 20,
    rxToneMinHz: 500,
    rxToneMaxHz: 900,
    rxWpmMin: 5,
    rxWpmMax: 50,
    appendCallsign: true,
    voxWakeMs: 1000,
    voxWakeHz: 1500,
    listening: true
  };
  var cwMessages = [
    {
      id: "cw-" + Math.random().toString(36).slice(2, 9),
      content: "CQ CQ DE BI1STF",
      direction: "rx",
      status: "received",
      timestamp: minutesAgo(12).toISOString(),
      lowConfidence: [6]
    },
    {
      id: "cw-" + Math.random().toString(36).slice(2, 9),
      content: "QSL 73 DE BI1STF-7",
      direction: "tx",
      status: "sent",
      timestamp: minutesAgo(10).toISOString(),
      lowConfidence: []
    },
    {
      id: "cw-" + Math.random().toString(36).slice(2, 9),
      content: "WX QTH SHENZHEN TEMP 24C",
      direction: "rx",
      status: "received",
      timestamp: minutesAgo(5).toISOString(),
      lowConfidence: [8, 9]
    }
  ];
  var cwLive = { text: "", lowConfidence: [], wpm: 0, toneHz: 0, confidence: 1 };
  var cwVisible = false;
  var cwVisibleRequest = -1;
  var cwUnreadCount = 0;

  // 顶部声音瀑布演示数据：按当前音调模拟 CW 键控与底噪
  var CW_SPECTRUM_MIN_HZ = 300;
  var CW_SPECTRUM_MAX_HZ = 1200;
  var CW_SPECTRUM_BINS = 48;
  var cwSpectrumTimer = null;
  var cwKeyOn = false;
  var cwKeyUntil = 0;

  function pushCwSpectrum() {
    var now = Date.now();
    if (now >= cwKeyUntil) {
      var unit = 1200 / Math.max(5, cwSettings.txWpm);
      cwKeyOn = !cwKeyOn;
      cwKeyUntil = now + (cwKeyOn
        ? unit * (Math.random() < 0.3 ? 3 : 1)
        : unit * (1 + Math.random() * 2));
    }
    var center = cwSettings.toneHz + Math.sin(now / 1700) * 8;
    var bins = [];
    for (var i = 0; i < CW_SPECTRUM_BINS; i++) {
      var hz = CW_SPECTRUM_MIN_HZ +
        (CW_SPECTRUM_MAX_HZ - CW_SPECTRUM_MIN_HZ) * i / (CW_SPECTRUM_BINS - 1);
      // 明显颗粒感：底噪逐帧随机，并偶尔出现短促噪点
      var value = 0.05 + Math.random() * 0.16;
      if (Math.random() < 0.02) value += 0.18;
      var distance = Math.abs(hz - center);
      if (cwKeyOn && distance < 36) {
        value = Math.max(value, 0.2 + 0.8 * (1 - distance / 36));
      }
      bins.push(Math.min(1, value));
    }
    push("cw.onSpectrum", {
      bins: bins,
      minHz: CW_SPECTRUM_MIN_HZ,
      maxHz: CW_SPECTRUM_MAX_HZ,
      toneHz: Math.round(center),
      at: new Date().toISOString()
    });
  }

  function syncCwSpectrumTimer() {
    var shouldRun = cwVisible && cwSettings.listening;
    if (shouldRun && !cwSpectrumTimer) {
      cwKeyUntil = 0;
      cwSpectrumTimer = setInterval(pushCwSpectrum, 50);
      pushCwSpectrum();
    } else if (!shouldRun && cwSpectrumTimer) {
      clearInterval(cwSpectrumTimer);
      cwSpectrumTimer = null;
    }
  }

  // 名片消息：演示接收方气泡与保存到通讯录
  (function () {
    var card = msg("rx", "小周（BI1STF）", "BI1STF", "sent", minutesAgo(8), "card");
    card.cardCallsign = "BI1STF";
    card.cardNickname = "小周";
    card.cardAvatarEmoji = "🐧";
    messages.push(card);
  })();

  // ---- SSTV 图片演示 ----
  var DEMO_SSTV_IMAGE = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#1d4ed8"/><stop offset="1" stop-color="#0ea5e9"/>' +
    '</linearGradient></defs><rect width="320" height="240" fill="url(#g)"/>' +
    '<circle cx="252" cy="62" r="30" fill="#fde68a"/>' +
    '<path d="M0 180 Q80 120 160 175 T320 165 V240 H0Z" fill="#0f172a" opacity="0.75"/>' +
    '<text x="14" y="224" fill="#fff" font-family="monospace" font-size="14">BI1STF-7  2026-11-13 09:30</text>' +
    '</svg>'
  );
  var imageTokens = {};
  var imagePreviews = {};
  var imageAssets = [
    {
      id: "img-demo-1",
      mediaUrl: DEMO_SSTV_IMAGE,
      mode: "robot36",
      direction: "rx",
      complete: true,
      callsign: "BI1STF",
      timestamp: minutesAgo(18).toISOString(),
      messageId: "",
      deleted: false,
      width: 320,
      height: 240,
      durationMs: 36000,
      bytes: 24000
    },
    {
      id: "img-demo-2",
      mediaUrl: DEMO_SSTV_IMAGE,
      mode: "pd120",
      direction: "rx",
      complete: false,
      callsign: "BI1STF",
      timestamp: minutesAgo(48).toISOString(),
      messageId: "",
      deleted: false,
      width: 640,
      height: 496,
      durationMs: 126000,
      bytes: 48000
    }
  ];
  var receiveMode = "auto";

  function demoToken() {
    var token = "tok-" + Math.random().toString(36).slice(2, 10);
    imageTokens[token] = { mediaUrl: DEMO_SSTV_IMAGE, width: 320, height: 240 };
    return token;
  }

  // 图片消息：演示发送进度、完整状态与仅进历史的第三方图片
  (function () {
    var image = msg("rx", "", "BI1STF", "sent", minutesAgo(18), "image", "ALL", "sstv");
    image.imageAssetId = "img-demo-1";
    image.sstvMode = "robot36";
    image.imageComplete = true;
    image.mediaUrl = DEMO_SSTV_IMAGE;
    image.imageDeleted = false;
    messages.push(image);
  })();

  /** 演示用的 2 字节循环消息号（与原生一致的 5 位十进制） */
  var messageIdCounter = 0;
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


  /** 与原生一致：名片正文 67 字节，名片载荷预算 55 字节；昵称按字素截断 */
  function fitCardNickname(card) {
    function escapeField(value) {
      return String(value || "").replace(/%/g, "%25").replace(/\|/g, "%7C");
    }
    var budget = 55;
    var callsign = escapeField(card.callsign);
    var emoji = escapeField(card.avatarEmoji);
    var fixed = "1".length + 1 + callsign.length + 1 + 1 + emoji.length;
    var room = budget - fixed;
    var chars = Array.from(String(card.nickname || ""));
    var nickname = "";
    for (var i = 0; i < chars.length; i += 1) {
      var next = nickname + chars[i];
      if (escapeField(next).length > room) break;
      nickname = next;
    }
    return nickname;
  }

  /** 长文本分片：与原生一致（单片载荷 51 字节、最多 5 片） */
  var FRAGMENT_PAYLOAD_BYTES = 51;
  var MAX_FRAGMENTS = 5;

  function splitFragments(text, groupId) {
    var payloads = [];
    var current = "";
    var bytes = 0;
    for (var i = 0; i < text.length; i += 1) {
      var code = text.charCodeAt(i);
      var size = code < 0x80 ? 1 : code < 0x800 ? 2 : (code >= 0xd800 && code <= 0xdbff) ? 4 : 3;
      var piece = text.substr(i, size === 4 ? 2 : 1);
      if (size === 4) i += 1;
      if (bytes + size > FRAGMENT_PAYLOAD_BYTES) {
        payloads.push(current);
        current = "";
        bytes = 0;
      }
      current += piece;
      bytes += size;
    }
    if (current) payloads.push(current);
    if (!payloads.length || payloads.length > MAX_FRAGMENTS) return null;
    var total = payloads.length;
    return payloads.map(function (payload, index) {
      return "RC1 F " + groupId + " " + (index + 1) + "/" + total + " " + payload;
    });
  }

  function nextMessageId() {
    // 种子数据在计数器赋值前就会调用 msg()，这里兜底 0，避免算出 NaN
    messageIdCounter = messageIdCounter >= 65535 ? 1 : (messageIdCounter || 0) + 1;
    return String(messageIdCounter).padStart(5, "0");
  }

  function msg(direction, content, callsign, status, date, type, addressee, origin, via) {
    var target = addressee || "ALL";
    var remoteId = nextMessageId();
    return {
      id: "m-" + Math.random().toString(36).slice(2, 9),
      direction: direction,
      content: content,
      callsign: callsign,
      status: status,
      timestamp: date.toISOString(),
      messageType: type || "text",
      protocolType: "aprs",
      addressee: target,
      retryCount: 0,
      remoteId: remoteId,
      // 演示：接收消息带一份可展开的 TNC2 原文；发送消息回退到正文
      rawText: direction === "rx"
        ? callsign + ">APRS: :" + target + " :" + content + "{" + remoteId
        : "",
      // 默认视为 RadioChat 来源；第三方 APRS 消息显式传 "aprs"
      origin: origin || "radiochat",
      // 发送通道：rf（射频，蓝色气泡）/ gateway（APRS 网关仅网络，绿色气泡）
      via: via || "rf",
      reactions: []
    };
  }

  /** 当前链路对应的发送通道标记 */
  function currentVia() {
    return config.aprsLinkMode === "gateway" ? "gateway" : "rf";
  }

  /** APRS 网关模式下的发送门禁：网关总开关与在线发送均开启才允许发送 */
  function requireGatewaySend() {
    if (config.aprsLinkMode !== "gateway") return;
    if (config.aprsIsEnabled && config.sendPositionOnline !== false) return;
    throw { code: "GATEWAY_REQUIRED", message: "需要设置网关" };
  }

  // 通讯录：已保存（有昵称/emoji）与最近联系人（只听到过）各放几条
  var contacts = [
    // 本机呼号：用户主动保存后即可作为联系人，台站备注写在 ssidNotes
    {
      callsign: "BI1STF",
      nickname: "",
      avatarEmoji: "",
      saved: true,
      lastHeard: minutesAgo(5).toISOString(),
      ssidNotes: { "9": "车载台", "14": "手台" }
    },
    {
      callsign: "BI1STF",
      nickname: "阿杰",
      avatarEmoji: "🦊",
      saved: true,
      lastHeard: minutesAgo(2).toISOString(),
      ssidNotes: { "5": "手台", "9": "车载台" }
    },
    {
      callsign: "BI1STF",
      nickname: "中继台",
      avatarEmoji: "📻",
      saved: true,
      lastHeard: minutesAgo(30).toISOString()
    },
    {
      callsign: "BI1STF",
      nickname: "",
      avatarEmoji: "",
      saved: false,
      lastHeard: minutesAgo(3).toISOString()
    },
    {
      callsign: "BI1STF",
      nickname: "",
      avatarEmoji: "",
      saved: false,
      lastHeard: minutesAgo(1).toISOString()
    }
  ];

  function baseCallsign(raw) {
    return String(raw || "").trim().toUpperCase().split("-")[0];
  }

  function findContact(callsign) {
    var base = baseCallsign(callsign);
    return contacts.filter(function (contact) { return contact.callsign === base; })[0] || null;
  }

  function ensureContact(callsign) {
    var base = baseCallsign(callsign);
    if (!base) return null;
    var existing = findContact(base);
    if (existing) return existing;
    var created = {
      callsign: base,
      nickname: "",
      avatarEmoji: "",
      saved: false,
      lastHeard: new Date().toISOString()
    };
    contacts.push(created);
    return created;
  }

  function touchContact(callsign) {
    var base = baseCallsign(callsign);
    if (!base || base === "APRS" || base === "RC") return;
    if (base === baseCallsign(config.myCallsign)) return;
    var existing = findContact(base);
    var isNew = !existing;
    var contact = existing || ensureContact(base);
    contact.lastHeard = new Date().toISOString();
    if (isNew) push("contact.onChanged", { callsign: base });
  }

  /** 完整呼号的 SSID 后缀；没有后缀时返回 "0" */
  function ssidOf(raw) {
    var parts = String(raw || "").trim().toUpperCase().split("-");
    return parts.length > 1 && parts[1] ? parts[1] : "0";
  }

  /** 某个基呼号下出现过的台站：收/发消息里的完整呼号 + 用户登记的 SSID 备注 */
  function contactDevices(callsign) {
    var base = baseCallsign(callsign);
    if (!base) return [];
    var found = {};

    function add(full, at) {
      var value = String(full || "").trim().toUpperCase();
      if (!value || value === "ALL") return;
      if (baseCallsign(value) !== base) return;
      var time = at ? new Date(at).getTime() : 0;
      var device = found[value];
      if (!device) {
        found[value] = { callsign: value, ssid: ssidOf(value), note: "", lastAt: time };
      } else if (time > device.lastAt) {
        device.lastAt = time;
      }
    }

    messages.forEach(function (message) {
      if (!message) return;
      if (message.direction === "rx") add(message.callsign, message.timestamp);
      else add(message.addressee, message.timestamp);
    });

    var contact = findContact(base);
    var notes = (contact && contact.ssidNotes) || {};
    Object.keys(notes).forEach(function (ssid) {
      var full = ssid === "0" ? base : base + "-" + ssid;
      add(full, null);
      if (found[full]) found[full].note = String(notes[ssid] || "");
    });

    return Object.keys(found).map(function (key) {
      var device = found[key];
      var station = null;
      (stations || []).forEach(function (item) {
        if (String(item.callsign || "").toUpperCase() === device.callsign) station = item;
      });
      return {
        callsign: device.callsign,
        ssid: device.ssid,
        note: device.note,
        lastHeard: device.lastAt ? new Date(device.lastAt).toISOString() : null,
        // 台站最近一次上报的 APRS 符号：聊天头像右下角的设备图标
        symbolTable: station ? station.symbolTable : "",
        symbolCode: station ? station.symbolCode : ""
      };
    }).sort(function (a, b) {
      return (b.lastHeard ? new Date(b.lastHeard).getTime() : 0) -
        (a.lastHeard ? new Date(a.lastHeard).getTime() : 0);
    });
  }

  var stations = [
    {
      callsign: "BI1STF",
      source: "local",
      latitude: 39.9227,
      longitude: 116.5118,
      speed: 0,
      course: 0,
      statusText: "QTH 朝阳大悦城",
      symbolTable: "/",
      symbolCode: "-",
      // 演示台用 4 个不同时效覆盖绿/黄/橘/灰四种描边
      lastHeard: minutesAgo(40).toISOString()
    },
    // 同一联系人的多台台站：聊天头像右下角显示各自最近一次的 APRS 符号
    {
      callsign: "BI1STF-5",
      source: "local",
      latitude: 39.9242,
      longitude: 116.5148,
      speed: 1.2,
      course: 0,
      statusText: "Handheld 手台",
      symbolTable: "/",
      symbolCode: "[",
      lastHeard: minutesAgo(9).toISOString()
    },
    {
      callsign: "BI1STF-9",
      source: "local",
      latitude: 39.9212,
      longitude: 116.5170,
      speed: 24,
      course: 90,
      statusText: "Mobile 车载台",
      symbolTable: "/",
      symbolCode: ">",
      lastHeard: minutesAgo(8).toISOString()
    },
    {
      callsign: "BI1STF-9",
      source: "local",
      latitude: 39.9203,
      longitude: 116.5152,
      speed: 0,
      course: 0,
      statusText: "我的另一台设备",
      symbolTable: "/",
      symbolCode: ">",
      lastHeard: minutesAgo(5).toISOString()
    },
    {
      callsign: "BI1STF",
      source: "local",
      latitude: 39.9345,
      longitude: 116.5230,
      speed: 42.5,
      course: 118,
      statusText: "Mobile 东四环",
      symbolTable: "/",
      symbolCode: ">",
      lastHeard: minutesAgo(120).toISOString()
    },
    {
      callsign: "BI1STF",
      source: "local",
      latitude: 39.9410,
      longitude: 116.5060,
      speed: 4.8,
      course: 75,
      statusText: "Hiking 朝阳公园",
      symbolTable: "/",
      symbolCode: "/",
      lastHeard: minutesAgo(360).toISOString()
    },
    {
      callsign: "BI1STF-1",
      source: "local",
      latitude: 39.9105,
      longitude: 116.5080,
      speed: 0,
      course: 0,
      statusText: "Digipeater 青年路",
      symbolTable: "/",
      symbolCode: "#",
      lastHeard: minutesAgo(1800).toISOString()
    },
    // 在线台站：由 APRS-IS 提供，仅用于范围开关演示
    {
      callsign: "BI1STF-9",
      source: "aprsIs",
      latitude: 39.9195,
      longitude: 116.5205,
      speed: 31.2,
      course: 205,
      statusText: "Mobile 青年路",
      symbolTable: "/",
      symbolCode: ">",
      lastHeard: minutesAgo(18).toISOString()
    },
    {
      callsign: "BI1STF-7",
      source: "aprsIs",
      latitude: 39.9262,
      longitude: 116.5038,
      speed: 0,
      course: 0,
      statusText: "Phone APRS",
      symbolTable: "/",
      symbolCode: "$",
      lastHeard: minutesAgo(150).toISOString()
    },
    {
      callsign: "BI1STF-3",
      source: "aprsIs",
      latitude: 39.9580,
      longitude: 116.4720,
      speed: 0,
      course: 0,
      statusText: "Home QTH 望京",
      symbolTable: "/",
      symbolCode: "-",
      lastHeard: minutesAgo(420).toISOString()
    },
    {
      callsign: "BI1STF-1",
      source: "aprsIs",
      latitude: 39.9080,
      longitude: 116.5550,
      speed: 0,
      course: 0,
      statusText: "Digipeater 通州",
      symbolTable: "/",
      symbolCode: "#",
      lastHeard: minutesAgo(1560).toISOString()
    }
  ];

  var phrases = [
    { id: "p1", text: "CQ CQ CQ", group: "ham", sortOrder: 0, isBuiltIn: true },
    { id: "p2", text: "73", group: "ham", sortOrder: 1, isBuiltIn: true },
    { id: "p3", text: "QSL", group: "ham", sortOrder: 2, isBuiltIn: true },
    { id: "p4", text: "Roger", group: "ham", sortOrder: 3, isBuiltIn: true },
    { id: "p5", text: "QRZ?", group: "ham", sortOrder: 4, isBuiltIn: true },
    { id: "p6", text: "QTH?", group: "ham", sortOrder: 5, isBuiltIn: true },
    { id: "p7", text: "Emergency", group: "emergency", sortOrder: 0, isBuiltIn: true },
    { id: "p8", text: "SOS", group: "emergency", sortOrder: 1, isBuiltIn: true },
    { id: "p9", text: "Request Assistance", group: "emergency", sortOrder: 2, isBuiltIn: true },
    { id: "p10", text: "All Clear", group: "emergency", sortOrder: 3, isBuiltIn: true },
    { id: "p11", text: "请求支援，已到达集合点", group: "custom", sortOrder: 0, isBuiltIn: false },
    { id: "p12", text: "已收到，正在前往", group: "custom", sortOrder: 1, isBuiltIn: false }
  ];

  var deviceInputs = [
    { uid: "usb-headset:1", name: "USB-C 音频适配器", portName: "USB-C 音频适配器", portType: "wired", category: "wired", kind: "any" },
    { uid: "bt:airpods", name: "AirPods Pro", portName: "AirPods Pro", portType: "bluetooth", category: "bluetooth", kind: "any" },
    { uid: "builtin:0", name: "", portName: "内置麦克风", portType: "builtin", category: "builtin", kind: "voice" },
    { uid: "bt:thd75", name: "TH-D75 蓝牙音频", portName: "TH-D75 蓝牙音频", portType: "bluetooth", category: "bluetooth", kind: "any" }
  ];

  // 独立输出设备仅 Android 提供；iOS 的发射去向固定跟随接收
  var deviceOutputs = [
    { uid: "builtin:speaker", name: "", portName: "内置扬声器", portType: "builtin", category: "builtin", kind: "tx" },
    { uid: "usb-headset:1", name: "USB-C 音频适配器", portName: "USB-C 音频适配器", portType: "wired", category: "wired", kind: "any" },
    { uid: "bt:airpods", name: "AirPods Pro", portName: "AirPods Pro", portType: "bluetooth", category: "bluetooth", kind: "any" }
  ];

  /** 在输入/输出两侧按 UID 查找设备 */
  function findDevice(uid) {
    if (!uid) return null;
    var all = deviceInputs.concat(deviceOutputs);
    for (var i = 0; i < all.length; i += 1) {
      if (all[i].uid === uid) return all[i];
    }
    return null;
  }

  function deviceName(device) {
    return device ? device.name || device.portName : "";
  }

  /** 连接模式由接收来源的设备类型派生（对应原生侧规则） */
  function modeOf(uid) {
    var device = findDevice(uid);
    if (!device) return "off";
    return device.category === "bluetooth" ? "bluetooth"
      : device.category === "builtin" ? "speaker"
      : "wired";
  }

  /** 路由快照：新字段为主，旧字段同步下发 */
  function routeSnapshot() {
    return {
      connectionMode: config.connectionMode,
      rxPortUID: config.rxPortUID,
      txPortUID: config.txPortUID,
      pttPortUID: config.pttPortUID,
      radioPortUID: config.rxPortUID,
      voicePortUID: config.pttPortUID,
      connected: config.connectionMode !== "off",
      supportsVoice: config.connectionMode !== "speaker",
      // 演示台：模拟系统音量，便于校验向导里的提示与配色
      outputVolume: 0.6
    };
  }

  /** 保存路由并同步连接模式 / 旧字段，返回最新快照 */
  function applyRoute(patch) {
    config.rxPortUID = "rxPortUID" in patch ? (patch.rxPortUID || null) : config.rxPortUID;
    config.txPortUID = "txPortUID" in patch ? (patch.txPortUID || null) : config.txPortUID;
    config.pttPortUID = "pttPortUID" in patch ? (patch.pttPortUID || null) : config.pttPortUID;
    config.connectionMode = patch.connectionMode || modeOf(config.rxPortUID);
    config.radioPortUID = config.rxPortUID;
    config.voicePortUID = config.pttPortUID;
    return routeSnapshot();
  }

  var satellites = [
    {
      noradId: "25544", name: "ISS (ZARYA)", displayName: "ISS (APRS)",
      uplink: 145.825, downlink: 145.825, mode: "APRS",
      modulation: "AFSK", baud: 1200, digiPath: "RS0ISS", hasGp: true,
      aos: -3, duration: 9.5, maxElev: 74,
      note: "数字中继，无需多普勒校正"
    },
    {
      noradId: "26931", name: "PCSAT (NO-44)", displayName: "NO-44 (PCSAT)",
      uplink: 145.825, downlink: 145.825, mode: "APRS",
      modulation: "AFSK", baud: 1200, digiPath: "W3ADO-1", hasGp: true,
      aos: 54, duration: 10, maxElev: 38,
      note: "1.2k AFSK APRS 中继"
    },
    {
      noradId: "40931", name: "LAPAN-A2 (IO-86)", displayName: "IO-86 (LAPAN-A2)",
      uplink: 145.825, downlink: 145.825, mode: "APRS",
      modulation: "AFSK", baud: 1200, digiPath: "YB0X", hasGp: true,
      aos: 132, duration: 12, maxElev: 31,
      note: "1.2k AFSK APRS 中继"
    },
    {
      noradId: "59112", name: "SONATE-2", displayName: "SONATE-2",
      uplink: 145.825, downlink: 145.825, mode: "APRS",
      modulation: "AFSK", baud: 1200, digiPath: "DP0SNX", hasGp: true,
      aos: 164, duration: 9, maxElev: 28,
      note: "1.2k AFSK APRS 中继"
    },
    {
      noradId: "62656", name: "PARUS-T1", displayName: "PARUS-T1 (BN0TIT)",
      uplink: 145.825, downlink: 145.825, mode: "APRS",
      modulation: "AFSK", baud: 1200, digiPath: "BN0TIT", hasGp: true,
      aos: 190, duration: 10, maxElev: 24,
      note: "1.2k AFSK APRS 中继"
    },
    {
      noradId: "67683", name: "KNACKSAT-2", displayName: "KNACKSAT-2",
      uplink: 145.825, downlink: 145.825, mode: "APRS",
      modulation: "FSK", baud: 9600, digiPath: null, hasGp: true,
      aos: 178, duration: 8, maxElev: 26,
      note: "145.825 MHz 9k6 FSK APRS 中继"
    },
    {
      noradId: "60237", name: "GRBBETA", displayName: "GRBBeta",
      uplink: 436.785, downlink: 436.785, mode: "APRS",
      modulation: "GFSK/G3RUH", baud: 9600, digiPath: "HA2GRB", hasGp: true,
      aos: 215, duration: 9, maxElev: 22,
      note: "70cm 9k6 GFSK/G3RUH 分包中继"
    },
    {
      noradId: "27607", name: "SAUDISAT 1C (SO-50)", displayName: "SO-50",
      uplink: 145.85, downlink: 436.795, mode: "FM",
      modulation: null, baud: null, digiPath: null, hasGp: true,
      aos: 27, duration: 11, maxElev: 42,
      note: "UHF 下行需 5 频道引导"
    },
    {
      noradId: "44879", name: "TIANQIN 1 (CAS-6)", displayName: "CAS-6",
      uplink: 435.28, downlink: 145.925, mode: "线性转发器",
      modulation: null, baud: null, digiPath: null, hasGp: false,
      aos: null, duration: 0, maxElev: null,
      note: "暂无星历，无法预报"
    },
    {
      noradId: "50466", name: "XW-3 (CAS-9)", displayName: "CAS-9",
      uplink: null, downlink: null, mode: "线性转发器",
      modulation: null, baud: null, digiPath: null, hasGp: true,
      aos: 96, duration: 13, maxElev: 21,
      note: "频率待核对"
    }
  ];

  // 演示过境：东南升起 → 掠过南天 → 西南落下，形成清晰的过境弧线
  var DEMO_PASS_START_AZ = 120;
  var DEMO_PASS_END_AZ = 240;
  var DEMO_PASS_PEAK_EL = 74;
  var DEMO_PASS_MS = 9.5 * 60 * 1000;
  var DEMO_PASS_ELAPSED = 3 * 60 * 1000;
  var demoPassStartedAt = 0;

  function demoPassPoint(t) {
    var clamped = Math.max(0, Math.min(1, t));
    return {
      az: (DEMO_PASS_START_AZ + (DEMO_PASS_END_AZ - DEMO_PASS_START_AZ) * clamped) % 360,
      el: Math.sin(Math.PI * clamped) * DEMO_PASS_PEAK_EL
    };
  }

  function demoPassRange(t) {
    return 400 + 3200 * Math.abs(t - 0.5);
  }

  var catalogUpdatedAt = Date.now() - 2 * 60 * 60 * 1000;
  var directoryUpdatedAt = Date.now() - 35 * 60 * 1000;
  var satelliteDirectoryScenario = (function () {
    var match = /(?:^|[?&])satDir=(bundled|cache|stale|fail)/.exec(
      (global.location && global.location.search) || ""
    );
    return match ? match[1] : "online";
  })();
  var directoryState = (function () {
    if (satelliteDirectoryScenario === "bundled") {
      return { source: "bundled", updatedAt: directoryUpdatedAt, stale: false, hardStale: false, warning: null };
    }
    if (satelliteDirectoryScenario === "cache") {
      return { source: "cache", updatedAt: directoryUpdatedAt - 2 * 24 * 60 * 60 * 1000, stale: true, hardStale: false, warning: "network" };
    }
    if (satelliteDirectoryScenario === "stale") {
      return { source: "cache", updatedAt: directoryUpdatedAt - 40 * 24 * 60 * 60 * 1000, stale: true, hardStale: true, warning: null };
    }
    return { source: "cache", updatedAt: directoryUpdatedAt, stale: false, hardStale: false, warning: null };
  })();

  function directorySnapshot() {
    return {
      source: directoryState.source,
      updatedAt: new Date(directoryState.updatedAt).toISOString(),
      count: satellites.length,
      stale: directoryState.stale,
      hardStale: directoryState.hardStale,
      warning: directoryState.warning
    };
  }

  /** 星历未加载 / 计算失败时的固定兜底：按卫星清单预设的 aos/duration/maxElev 生成可展示数据 */
  function fallbackSatellitePass(sat, nowMs) {
    var aosMin = sat && sat.aos != null && isFinite(Number(sat.aos)) ? Number(sat.aos) : 5;
    var durationMin = Math.max(1, sat && sat.duration != null && isFinite(Number(sat.duration))
      ? Number(sat.duration) : 10);
    var maxElev = Math.max(5, sat && sat.maxElev != null && isFinite(Number(sat.maxElev))
      ? Number(sat.maxElev) : 35);
    var aosMs = nowMs + aosMin * 60000;
    var losMs = aosMs + durationMin * 60000;
    var tcaMs = (aosMs + losMs) / 2;
    var inPass = nowMs >= aosMs && nowMs <= losMs;
    var progress = Math.max(0, Math.min(1, (nowMs - aosMs) / Math.max(1, losMs - aosMs)));
    var sin = Math.sin(Math.PI * progress);
    return {
      aosMs: Math.round(aosMs),
      tcaMs: Math.round(tcaMs),
      losMs: Math.round(losMs),
      maxElev: Math.round(maxElev * 10) / 10,
      inPass: inPass,
      progress: progress,
      azimuth: Math.round((120 + 120 * progress) * 10) / 10,
      elevation: Math.round((inPass ? Math.max(1, maxElev * sin) : 0) * 10) / 10,
      rangeKm: Math.round((inPass ? 700 + 600 * Math.abs(progress - 0.5) * 2 : 1900) * 10) / 10,
      dopplerHz: inPass ? Math.round((progress < 0.5 ? 1 : -1) * 1200 * maxElev / 45) : 0
    };
  }

  function fallbackSatelliteLook(sat, nowMs) {
    var pass = fallbackSatellitePass(sat, nowMs);
    return {
      azimuth: pass.azimuth,
      elevation: pass.elevation,
      rangeKm: pass.rangeKm,
      rangeRateMps: 0,
      dopplerHz: pass.dopplerHz,
      visible: pass.inPass && pass.elevation > 0,
      inPass: pass.inPass
    };
  }

  function fallbackSatelliteTrack(sat, nowMs) {
    var pass = fallbackSatellitePass(sat, nowMs);
    var path = [];
    var steps = 48;
    for (var i = 0; i <= steps; i += 1) {
      var u = i / steps;
      path.push({
        t: Math.round(pass.aosMs + (pass.losMs - pass.aosMs) * u),
        az: Math.round((120 + 120 * u) * 10) / 10,
        el: Math.round(Math.max(0, pass.maxElev * Math.sin(Math.PI * u)) * 10) / 10
      });
    }
    return {
      noradId: String(sat.noradId),
      aosMs: pass.aosMs,
      tcaMs: pass.tcaMs,
      losMs: pass.losMs,
      maxElev: pass.maxElev,
      path: path,
      nowMs: nowMs
    };
  }

  function fallbackSatelliteSnapshot(observer, nowMs) {
    var now = nowMs || Date.now();
    var items = satellites.map(function (sat) {
      var pass = fallbackSatellitePass(sat, now);
      return {
        noradId: String(sat.noradId),
        name: sat.name,
        displayName: sat.displayName,
        uplink: sat.uplink,
        downlink: sat.downlink,
        mode: sat.mode,
        modulation: sat.modulation == null ? null : sat.modulation,
        baud: sat.baud == null ? null : sat.baud,
        digiPath: sat.digiPath == null ? null : sat.digiPath,
        ctcssHz: 0,
        invert: false,
        status: "active",
        notes: sat.note,
        hasGp: true,
        inPass: pass.inPass,
        aos: new Date(pass.aosMs).toISOString(),
        tca: new Date(pass.tcaMs).toISOString(),
        los: new Date(pass.losMs).toISOString(),
        maxElev: pass.maxElev,
        aosAzimuth: 120,
        tcaAzimuth: 180,
        losAzimuth: 240,
        azimuth: pass.azimuth,
        elevation: pass.elevation,
        rangeKm: pass.rangeKm,
        doppler: pass.dopplerHz
      };
    }).sort(function (a, b) {
      if (a.inPass !== b.inPass) return a.inPass ? -1 : 1;
      return new Date(a.aos).getTime() - new Date(b.aos).getTime();
    });
    return {
      observer: observer || {
        latitude: location.latitude, longitude: location.longitude, altitude: 42,
        granted: true, source: "gps", accuracy: location.accuracy,
        status: "authorized", fixAt: new Date(now - 12000).toISOString(), ageSec: 12
      },
      catalog: {
        updatedAt: null,
        source: "bundled",
        stale: false,
        count: items.length,
        warning: null,
        directory: directorySnapshot()
      },
      satellites: items
    };
  }

  var demoTrackingTimer = null;
  var demoAttitudeTimer = null;
  var demoTrackTick = 0;
  var demoTrackedNorad = null;

  function stopDemoTracking() {
    if (demoTrackingTimer) clearInterval(demoTrackingTimer);
    if (demoAttitudeTimer) clearInterval(demoAttitudeTimer);
    demoTrackingTimer = null;
    demoAttitudeTimer = null;
    demoTrackedNorad = null;
    demoTrackTick = 0;
  }

  function satelliteObserver() {
    return {
      latitude: location.latitude,
      longitude: location.longitude,
      altitude: (location.altitude || 0)
    };
  }

  function satelliteIds() {
    return satellites.map(function (sat) { return String(sat.noradId); });
  }

  function startAttitudeTicker() {
    if (demoAttitudeTimer) clearInterval(demoAttitudeTimer);
    demoAttitudeTimer = setInterval(function () {
      demoTrackTick += 0.5;
      push("sensor.onAttitude", {
        t: Date.now(),
        heading: (42 + 25 * Math.sin(demoTrackTick / 10) + 360) % 360,
        pitch: 30 + 8 * Math.sin(demoTrackTick / 7),
        roll: 0,
        accuracy: "good",
        source: "true"
      });
    }, 100);
  }

  /** 官网演示副本：使用真实 TLE + SGP4 计算追踪状态与过境 */
  function startDemoTracking(noradId, passInfo) {
    stopDemoTracking();
    demoTrackedNorad = String(noradId);
    demoTrackTick = 0;
    var sat = satellites.filter(function (item) { return String(item.noradId) === String(noradId); })[0];
    var eph = global.RC && global.RC.satelliteEphemeris;
    if (!sat) return;
    startAttitudeTicker();
    function emit() {
      if (demoTrackedNorad !== String(noradId)) return;
      var look = eph && typeof eph.lookNow === "function"
        ? eph.lookNow(sat, satelliteObserver(), Date.now())
        : null;
      if (!look) look = fallbackSatelliteLook(sat, Date.now());
      if (!look) return;
      var info = passInfo || {};
      push("satellite.onTrack", {
        noradId: String(noradId),
        t: Date.now(),
        azimuth: look.azimuth,
        elevation: look.visible ? look.elevation : look.elevation,
        rangeKm: look.rangeKm,
        rangeRateMps: look.rangeRateMps,
        dopplerHz: look.dopplerHz,
        visible: look.visible,
        inPass: look.inPass,
        aos: info.aosMs ? new Date(info.aosMs).toISOString() : null,
        tca: info.tcaMs ? new Date(info.tcaMs).toISOString() : null,
        los: info.losMs ? new Date(info.losMs).toISOString() : null,
        maxElev: info.maxElev
      });
    }
    emit();
    demoTrackingTimer = setInterval(emit, 1000);
  }

  // heading 为手机朝向（正北 0°，顺时针），演示台固定 42° 便于观察
  // 演示用地图 provider 状态（开关展开、审图号展示）
  var mapSettings = {
    // 演示台默认启用在线底图，便于验证离线区域下载流程；
    // 用户选择的模式持久化到 localStorage 模拟原生 MapSettingsStore
    activeProvider: (function () {
      try {
        var saved = window.localStorage.getItem("rc.map.activeProvider.mock") || "";
        if (saved === "grid" || saved === "overview" || saved === "online" ||
            saved.indexOf("custom:") === 0) {
          return saved;
        }
      } catch (e) { /* 演示台忽略 */ }
      return "online";
    })(),
    tiandituEnabled: true,
    hasKey: true,
    validatedAt: Date.now(),
    offlineEnabled: true,
    // 默认只显示底图；选择状态持久化到 localStorage 模拟原生 MapSettingsStore
    customLabelsVisible: (function () {
      try {
        return window.localStorage.getItem("rc.map.labelsVisible.mock") === "1";
      } catch (e) {
        return false;
      }
    })(),
    // 演示台把视野记录存 localStorage，模拟原生设置持久化
    mapViewport: (function () {
      try {
        return window.localStorage.getItem("rc.map.viewport.mock") || "";
      } catch (e) {
        return "";
      }
    })()
  };

  // 自定义图源（演示台同样持久化到 localStorage，模拟原生 MapSettingsStore）
  var customMapSources = (function () {
    try {
      var raw = window.localStorage.getItem("rc.map.customSources.mock");
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return [];
      list.forEach(function (source) {
        source.labelUrlTemplate = source.labelUrlTemplate || "";
        source.validatedLabelUrl = source.validatedLabelUrl || "";
      });
      return list;
    } catch (e) {
      return [];
    }
  })();

  function saveCustomMapSources() {
    try {
      window.localStorage.setItem("rc.map.customSources.mock", JSON.stringify(customMapSources));
    } catch (e) { /* 演示台忽略 */ }
  }

  function customMapSourceById(id) {
    for (var i = 0; i < customMapSources.length; i += 1) {
      if (customMapSources[i].id === id) return customMapSources[i];
    }
    return null;
  }

  function customNameWeight(name) {
    var text = String(name || "").trim();
    var chars = Array.from ? Array.from(text) : text.split("");
    var weight = 0;
    chars.forEach(function (ch) {
      weight += (ch.codePointAt(0) < 128) ? 1 : 2;
    });
    return weight;
  }

  function normalizeCustomDatum(datum) {
    return datum === "gcj02" || datum === "bd09" ? datum : "wgs84";
  }

  function validateCustomDatum(datum) {
    if (datum !== "wgs84" && datum !== "gcj02" && datum !== "bd09") {
      throw { code: "INVALID_PARAM", message: "坐标系无效" };
    }
    return datum;
  }

  function validateCustomName(name, selfId) {
    var text = String(name || "").trim();
    if (!text || customNameWeight(text) > 10) {
      throw { code: "INVALID_PARAM", message: "名称最长 5 个汉字，2 个英文字符算 1 个汉字" };
    }
    if (text === "网格" || text === "天地图") {
      throw { code: "INVALID_PARAM", message: "名称不能与内置底图重复" };
    }
    if (customMapSources.some(function (item) { return item.id !== selfId && item.name === text; })) {
      throw { code: "INVALID_PARAM", message: "名称不能与已有图源重复" };
    }
    return text;
  }

  function validateCustomUrl(url) {
    var text = String(url || "").trim();
    if (text.indexOf("{z}") < 0 || text.indexOf("{x}") < 0 || text.indexOf("{y}") < 0) {
      throw { code: "INVALID_PARAM", message: "URL 必须包含 {z}、{x}、{y}" };
    }
    var parsed;
    try { parsed = new URL(text); } catch (e) {
      throw { code: "INVALID_PARAM", message: "URL 格式无效" };
    }
    if (parsed.protocol !== "https:") {
      throw { code: "INVALID_PARAM", message: "URL 必须使用 HTTPS" };
    }
    return text;
  }

  function validateOptionalCustomUrl(url) {
    var text = String(url || "").trim();
    return text ? validateCustomUrl(text) : "";
  }

  function providerOfflineEnabled(provider) {
    if (provider === "tianditu") return !!mapSettings.offlineEnabled;
    var source = customMapSourceById(provider);
    return !!(source && source.offlineEnabled);
  }

  function providerLayers(provider, requested) {
    var allowed = ["tile"];
    if (provider === "tianditu") {
      allowed = ["vec", "cva"];
    } else {
      var source = customMapSourceById(provider);
      if (source && source.labelUrlTemplate) allowed = ["tile", "label"];
    }
    var requestedList = Array.isArray(requested) ? requested.slice() : [];
    var filtered = requestedList.filter(function (layer) {
      return allowed.indexOf(layer) >= 0;
    });
    return filtered.length ? filtered : allowed;
  }

  function offlineQuotaFor(provider) {
    provider = provider || "tianditu";
    if (!offlineQuota.byProvider[provider]) {
      offlineQuota.byProvider[provider] = provider === "tianditu" ? { vec: 0, cva: 0 } : { tile: 0 };
    }
    return offlineQuota.byProvider[provider];
  }

  // ---------------------------------------------------------------
  // 离线区域（演示台模拟：估算 + 假下载进度 + 区域管理）
  // ---------------------------------------------------------------
  var offlineAdminTree = {
    "": [
      { code: "110000", name: "北京市", hasChildren: true },
      { code: "310000", name: "上海市", hasChildren: true },
      { code: "440000", name: "广东省", hasChildren: true }
    ],
    "110000": [
      { code: "110100", name: "北京市", hasChildren: true }
    ],
    "110100": [
      { code: "110105", name: "朝阳区", hasChildren: false },
      { code: "110108", name: "海淀区", hasChildren: false }
    ],
    "310000": [
      { code: "310100", name: "上海市", hasChildren: true }
    ],
    "310100": [
      { code: "310104", name: "徐汇区", hasChildren: false },
      { code: "310115", name: "浦东新区", hasChildren: false }
    ],
    "440000": [
      { code: "440100", name: "广州市", hasChildren: true },
      { code: "440300", name: "深圳市", hasChildren: true }
    ],
    "440100": [
      { code: "440106", name: "天河区", hasChildren: false }
    ],
    "440300": [
      { code: "440304", name: "福田区", hasChildren: false }
    ]
  };

  /** 由行政区代码生成一个稳定的演示 bbox */
  function offlineRegionBBox(code) {
    var digits = String(code || "").split("").map(Number);
    var lon = 100 + (digits[2] || 0) * 1.5 + (digits[4] || 0) * 0.05;
    var lat = 25 + (digits[3] || 0) * 1.2 + (digits[5] || 0) * 0.04;
    var span = 0.35;
    return { west: lon - span, south: lat - span * 0.8, east: lon + span, north: lat + span * 0.8 };
  }

  var offlineRegions = [];
  var offlineTimers = {};
  var offlineActiveId = null;
  var offlineQuota = {
    budget: 5000,
    byProvider: { tianditu: { vec: 820, cva: 610 } }
  };

  function offlineDay() {
    var d = new Date();
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  /** 与原生一致的 Web 墨卡托逐级张数 */
  function offlineTilesPerLayer(bbox, minZoom, maxZoom) {
    var total = 0;
    var n0 = Math.pow(2, minZoom);
    for (var z = minZoom; z <= maxZoom; z++) {
      var n = Math.pow(2, z);
      var x0 = Math.floor((bbox.west + 180) / 360 * n);
      var x1 = Math.floor((bbox.east + 180) / 360 * n);
      var y0 = Math.floor((1 - Math.log(Math.tan(bbox.north * Math.PI / 180) +
        1 / Math.cos(bbox.north * Math.PI / 180)) / Math.PI) / 2 * n);
      var y1 = Math.floor((1 - Math.log(Math.tan(bbox.south * Math.PI / 180) +
        1 / Math.cos(bbox.south * Math.PI / 180)) / Math.PI) / 2 * n);
      total += (x1 - x0 + 1) * (y1 - y0 + 1);
    }
    return total || Math.round(n0);
  }

  function offlineRemainingToday(provider, layers) {
    var used = offlineQuotaFor(provider);
    var remaining = Infinity;
    layers.forEach(function (layer) {
      var max = offlineQuota.budget - (used[layer] || 0);
      if (max < remaining) remaining = max;
    });
    return Math.max(0, remaining === Infinity ? offlineQuota.budget : remaining);
  }

  function offlineEstimate(params) {
    var provider = params.provider || "tianditu";
    var layers = providerLayers(provider, params.layers);
    var bbox = params.bbox || offlineRegionBBox(params.regionCode);
    var perLayer = offlineTilesPerLayer(bbox, params.minZoom, params.maxZoom);
    var tiles = perLayer * layers.length;
    var customBytesPerTile = (layers.indexOf("tile") >= 0 ? 16 * 1024 : 0) +
      (layers.indexOf("label") >= 0 ? 5 * 1024 : 0);
    var bytes = provider === "tianditu"
      ? Math.round((perLayer * 16 * 1024 + perLayer * 5 * 1024) * 1.1) /
        (layers.indexOf("cva") >= 0 ? 1 : 2)
      : Math.round(perLayer * customBytesPerTile * 1.1);
    var reusable = Math.min(tiles, Math.round(tiles * 0.12));
    var billable = tiles - reusable;
    var remaining = provider === "tianditu" ? offlineRemainingToday(provider, layers) : null;
    return {
      provider: provider,
      tiles: tiles,
      bytes: Math.round(bytes),
      reusable: reusable,
      billable: billable,
      remainingToday: remaining,
      days: provider === "tianditu" ? Math.max(1, Math.ceil(billable / offlineQuota.budget)) : 0,
      availableBytes: 120 * 1024 * 1024 * 1024,
      safetyLineBytes: 12 * 1024 * 1024 * 1024,
      capacityBytes: 50 * 1024 * 1024 * 1024,
      freeBytes: 108 * 1024 * 1024 * 1024,
      dailyBudget: offlineQuota.budget,
      blocked: tiles > 24000,
      reason: tiles > 24000 ? "limit" : null,
      warn: false
    };
  }

  function offlineRegionPayload(region) {
    return {
      id: region.id,
      provider: region.provider,
      name: region.name || "",
      bbox: region.bbox,
      minZoom: region.minZoom,
      maxZoom: region.maxZoom,
      layers: region.layers,
      tiles: region.tiles,
      bytes: region.bytes,
      done: region.done,
      status: region.status,
      createdAt: region.createdAt,
      authorizedAt: region.authorizedAt,
      levels: region.levels
    };
  }

  function offlineSameLayers(a, b) {
    var left = (a || []).slice().sort();
    var right = (b || []).slice().sort();
    return left.length === right.length && left.every(function (item, index) {
      return item === right[index];
    });
  }

  function offlineSameBBox(a, b) {
    return !!a && !!b &&
      Math.abs(a.west - b.west) < 1e-9 && Math.abs(a.south - b.south) < 1e-9 &&
      Math.abs(a.east - b.east) < 1e-9 && Math.abs(a.north - b.north) < 1e-9;
  }

  /** 同一范围重新下载时复用已有区域，避免重复记录；优先运行/排队，其次进度最多 */
  function offlineFindReusable(provider, regionCode, bbox, minZoom, maxZoom, layers) {
    var matches = offlineRegions.filter(function (region) {
      if (region.provider !== provider || region.minZoom !== minZoom || region.maxZoom !== maxZoom) return false;
      if (!offlineSameLayers(region.layers, layers)) return false;
      if (regionCode) return region.regionCode === regionCode;
      return !region.regionCode && offlineSameBBox(region.bbox, bbox);
    });
    matches.sort(function (a, b) {
      var aActive = a.status === "running" || a.status === "queued";
      var bActive = b.status === "running" || b.status === "queued";
      if (aActive !== bActive) return aActive ? -1 : 1;
      if ((b.done || 0) !== (a.done || 0)) return (b.done || 0) - (a.done || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    return matches[0] || null;
  }

  function offlineQuotaPayload(provider) {
    provider = provider || "tianditu";
    var used = offlineQuotaFor(provider);
    var layers = {};
    providerLayers(provider).forEach(function (layer) {
      var count = used[layer] || 0;
      layers[layer] = {
        used: count,
        budget: offlineQuota.budget,
        remaining: Math.max(0, offlineQuota.budget - count)
      };
    });
    return {
      day: offlineDay(),
      dailyBudget: offlineQuota.budget,
      keyId: provider,
      provider: provider,
      layers: layers
    };
  }

  function offlineStopTimer(id) {
    if (offlineTimers[id]) {
      clearInterval(offlineTimers[id]);
      delete offlineTimers[id];
    }
  }

  /** 串行调度：没有运行中的任务时，取队首排队任务开始 */
  function offlinePump() {
    if (offlineActiveId) return;
    var next = offlineRegions.find(function (item) { return item.status === "queued"; });
    if (!next) return;
    offlineActiveId = next.id;
    next.status = "running";
    offlineStartTimer(next);
    push("map.cache.onProgress", {
      regionId: next.id, provider: next.provider,
      done: next.done, total: next.tiles, bytes: next.bytes,
      status: "running", rate: 4,
      remainingToday: offlineRemainingToday(next.provider, next.layers),
      levels: next.levels
    });
  }

  /** 模拟拖动式下载：每 700ms 推进一批，按层从低到高 */
  function offlineStartTimer(region) {
    offlineStopTimer(region.id);
    offlineTimers[region.id] = setInterval(function () {
      var level = region.levels.find(function (item) { return item.done < item.total; });
      if (!level) {
        region.status = "completed";
        offlineStopTimer(region.id);
        offlineActiveId = null;
        push("map.cache.onProgress", {
          regionId: region.id,
          provider: region.provider,
          done: region.done,
          total: region.tiles,
          bytes: region.bytes,
          status: "completed",
          rate: 0,
          remainingToday: offlineRemainingToday(region.provider, region.layers),
          levels: region.levels
        });
        offlinePump();
        return;
      }
      var step = Math.min(level.total - level.done, 6);
      level.done += step;
      region.done += step;
      region.bytes += step * 12 * 1024;
      region.status = "running";
      if (region.provider === "tianditu") {
        var used = offlineQuotaFor(region.provider);
        region.layers.forEach(function (layer) {
          used[layer] = (used[layer] || 0) + step;
        });
      }
      push("map.cache.onProgress", {
        regionId: region.id,
        provider: region.provider,
        done: region.done,
        total: region.tiles,
        bytes: region.bytes,
        status: "running",
        rate: 4,
        remainingToday: region.provider === "tianditu"
          ? offlineRemainingToday(region.provider, region.layers) : null,
        levels: region.levels
      });
    }, 700);
  }

  // 演示台没有真实瓦片代理，模拟一次「在线/离线」处理进度用于确认 UI
  var demoTileProgressTimer = null;
  function startDemoTileProgress() {
    if (demoTileProgressTimer) return;
    var online = 0;
    var offline = 0;
    demoTileProgressTimer = setInterval(function () {
      online += 3;
      offline += 2;
      push("map.cache.onTileProgress", {
        onlineDone: Math.min(online, 16), onlineTotal: 16,
        offlineDone: Math.min(offline, 16), offlineTotal: 16,
        pending: 1, throttled: false
      });
      if (online >= 16) {
        clearInterval(demoTileProgressTimer);
        demoTileProgressTimer = null;
        setTimeout(function () {
          push("map.cache.onTileProgress", {
            onlineDone: 0, onlineTotal: 0, offlineDone: 0, offlineTotal: 0,
            pending: 0, throttled: false
          });
        }, 1200);
      }
    }, 300);
  }

  function mapSettingsSnapshot() {
    return {
      activeProvider: mapSettings.activeProvider,
      mapViewport: mapSettings.mapViewport || "",
      customLabelsVisible: !!mapSettings.customLabelsVisible,
      tileBase: "https://wprd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scl=2&style=7&x={x}&y={y}&z={z}",
      providers: {
        grid: { enabled: true, hasKey: false },
        overview: { enabled: false, hasKey: false },
        tianditu: {
          enabled: mapSettings.tiandituEnabled,
          hasKey: mapSettings.hasKey,
          validatedAt: mapSettings.validatedAt,
          offlineEnabled: mapSettings.offlineEnabled
        },
        openfreemap: { enabled: false, available: false }
      },
      customSources: customMapSources.map(function (source) {
        return {
          id: source.id,
          name: source.name,
          urlTemplate: source.urlTemplate,
          labelUrlTemplate: source.labelUrlTemplate || "",
          enabled: !!source.enabled,
          offlineEnabled: !!source.offlineEnabled,
          validatedAt: source.validatedAt || 0,
          datum: normalizeCustomDatum(source.datum),
          // 演示台直接用用户填写的模板出图；真机由原生 TileProxy 提供本地 tileBase
          tileBase: source.urlTemplate
        };
      }),
      approval: {
        approvalNumber: "GS（2026）4921号",
        approvalDescription: "甲测资字 11110974",
        fetchedAt: Date.now(),
        stale: false
      }
    };
  }

  var location = {
    latitude: 39.9226, longitude: 116.5117, altitude: 42,
    granted: true, accuracy: 8, heading: 42,
    source: "gps", status: "authorized",
    fixAt: new Date(Date.now() - 12000).toISOString(), ageSec: 12
  };

  var dbSizeMB = 2.3;
  var selfTestServed = false;

  // ---------------------------------------------------------------
  // 存储 provider（模拟各模块上报的占用与清理能力）
  //
  // 真实实现里每个模块自己统计占用并提供清理入口；演示台用「单条字节 × 条数」
  // 近似，清理后条数变化，占用随之联动。`mapTiles` 是第一个自定义模块：
  // 清理维度是区域/图层，所以只声明自定义清理页，不走 storage.purge。
  // ---------------------------------------------------------------

  /** 演示用计数：没有独立数据结构的数据类型只记条数 */
  var demoCounts = {
    positions: 30,
    voiceMemos: 18,
    waveforms: 40,
    debugLogs: 64,
    mapTiles: 120
  };

  // ---------------------------------------------------------------
  // 桌面远程瓦片：真实实现由原生 TileProxy 处理（先查磁盘缓存，未命中再取
  // 上游并写回缓存）。演示台用 SVG 生成同形制的磁贴，并记录命中/新取次数，
  // 用来验证「已缓存的磁贴不会在 PC 上重新请求」。
  // ---------------------------------------------------------------
  var tileCache = {};
  var tileStats = { hits: 0, misses: 0 };

  function tileHash(z, x, y) {
    var h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
    return Math.abs(h) % 360;
  }

  function tileSVG(z, x, y) {
    var hue = tileHash(z, x, y);
    var bg = "hsl(" + hue + " 28% 92%)";
    var line = "hsl(" + hue + " 30% 82%)";
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">' +
      '<rect width="256" height="256" fill="' + bg + '"/>' +
      '<path d="M0 64H256M0 128H256M0 192H256M64 0V256M128 0V256M192 0V256" stroke="' + line + '" stroke-width="1"/>' +
      '<text x="12" y="24" font-family="monospace" font-size="13" fill="hsl(' + hue + ' 25% 45%)">' + z + '/' + x + '/' + y + '</text>' +
      "</svg>";
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  var RANGES = ["1m", "3m", "6m", "all"];

  /** 演示副本：高德栅格瓦片地址（[s] 按 x+y 轮换 1~4 子域） */
  function amapTileUrl(z, x, y) {
    var sub = ((x + y) % 4) + 1;
    return "https://wprd0" + sub + ".is.autonavi.com/appmaptile" +
      "?lang=zh_cn&size=1&scl=2&style=7&x=" + x + "&y=" + y + "&z=" + z;
  }

  var storageProviders = [
    {
      id: "messages", kind: "database", approximate: true, perItem: 6144,
      count: function () { return messages.length; },
      purge: { style: "ranges", ranges: RANGES }
    },
    {
      id: "stations", kind: "database", approximate: true, perItem: 5120,
      count: function () { return stations.length; },
      purge: { style: "ranges", ranges: RANGES }
    },
    {
      id: "positions", kind: "database", approximate: true, perItem: 4096,
      count: function () { return demoCounts.positions; },
      purge: { style: "all" }
    },
    {
      id: "phrases", kind: "database", approximate: true, perItem: 1536,
      count: function () { return phrases.length; }
    },
    {
      id: "contacts", kind: "database", approximate: true, perItem: 768,
      count: function () { return contacts.length; }
    },
    {
      // 自定义模块：自带清理页（真实实现在 map-offline 变更内）
      id: "mapTiles", kind: "files", approximate: false, perItem: 20480,
      count: function () { return demoCounts.mapTiles; },
      purge: { style: "custom", page: "map-offline", params: { tab: "cache" } }
    },
    {
      id: "voiceMemos", kind: "files", approximate: false, perItem: 65536,
      count: function () { return demoCounts.voiceMemos; },
      purge: { style: "ranges", ranges: RANGES }
    },
    {
      id: "waveforms", kind: "files", approximate: false, perItem: 4096,
      count: function () { return demoCounts.waveforms; }
    },
    {
      id: "debugLogs", kind: "files", approximate: false, perItem: 2048,
      count: function () { return demoCounts.debugLogs; },
      purge: { style: "all" }
    }
  ];

  function storageOverview() {
    var providers = storageProviders.map(function (p) {
      var itemCount = p.count();
      var item = {
        id: p.id,
        titleKey: "storage.provider." + p.id,
        kind: p.kind,
        bytes: itemCount * p.perItem,
        itemCount: itemCount,
        approximate: !!p.approximate
      };
      if (p.purge) item.purge = p.purge;
      return item;
    }).sort(function (a, b) { return b.bytes - a.bytes; });

    return {
      generatedAt: new Date().toISOString(),
      totalBytes: providers.reduce(function (sum, p) { return sum + p.bytes; }, 0),
      providers: providers
    };
  }

  // ---------------------------------------------------------------
  // 文件大小估算（旧口径，仍供 storage.stats 兼容返回）
  // ---------------------------------------------------------------

  function recomputeSize() {
    var records = messages.length + stations.length + phrases.length;
    dbSizeMB = Math.max(0.1, Math.round((0.2 + records * 0.11) * 10) / 10);
  }

  // ---------------------------------------------------------------
  // 事件推送
  // ---------------------------------------------------------------

  function push(event, payload) {
    if (callbackEvent) callbackEvent({ event: event, payload: payload });
  }

  // ---------------------------------------------------------------
  // 语音直通状态（PTT 按下 / 松开时模拟原生的半双工状态机）
  // ---------------------------------------------------------------

  var voiceTimers = [];

  function clearVoiceTimers() {
    voiceTimers.forEach(clearTimeout);
    voiceTimers = [];
  }

  function pushVoiceState(state) {
    push("voice.onState", { state: state });
  }

  /** 主对话轮询式推送：模拟对讲机随机收到新消息 */
  function startInboundTicker() {
    if (pushedTimer) return;
    pushedTimer = setInterval(function () {
      if (document.hidden) return;
      if (Math.random() > 0.5) return;
      var inbound = [
        ["BI1STF", "信号 59，保持守听"],
        ["BI1STF", "已到达口岸，准备过关"],
        ["BI1STF", "山顶视野良好，位置已更新"],
        ["BI1STF-1", "中继台链路正常"],
        ["BI1STF", "新台站加入，守听中"]
      ];
      var pick = inbound[Math.floor(Math.random() * inbound.length)];
      touchContact(pick[0]);
      var message = msg("rx", translateFixtureText(pick[1]), pick[0], "sent", new Date());
      messages.push(message);
      push("chat.onMessage", { message: message });
    }, 12000);
  }

  // ---------------------------------------------------------------
  // 扫码模拟：演示页没有相机，用按钮模拟原生扫码结果
  // ---------------------------------------------------------------

  var scanOverlay = null;

  function byteLength(text) {
    if (global.TextEncoder) return new global.TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }

  function hideScanOverlay() {
    if (scanOverlay && scanOverlay.parentNode) scanOverlay.parentNode.removeChild(scanOverlay);
    scanOverlay = null;
  }

  function emitScanScenario(scenario) {
    hideScanOverlay();
    if (scenario === "cancel") {
      push("scan.onState", { state: "cancelled", reason: "user" });
      return;
    }
    if (scenario === "permission") {
      push("scan.onState", { state: "failed", reason: "permissionDenied" });
      return;
    }
    if (scenario === "unsupported") {
      push("scan.onState", { state: "failed", reason: "unsupportedProtocol", protocol: "ur" });
      return;
    }
    if (scenario === "card") {
      push("scan.onResult", {
        protocol: "rcqr1",
        payloadType: "card",
        kind: "single",
        bytes: 18,
        frames: 1,
        card: { version: 1, callsign: "BI1STF", nickname: "小周", avatarEmoji: "🐧" }
      });
      return;
    }
    if (scenario === "rcqr1") {
      var multi = "这是演示页模拟的 RCQR1 闪烁二维码内容，用于验证协议标签、帧数与结果页。";
      push("scan.onResult", {
        protocol: "rcqr1",
        payloadType: "text",
        kind: "multi",
        text: multi,
        bytes: byteLength(multi),
        frames: 4
      });
      return;
    }

    var text = scenario === "url"
      ? "https://example.com/path"
      : "这是演示页模拟扫码得到的普通文本。";
    push("scan.onResult", {
      protocol: "plain",
      payloadType: "text",
      kind: "single",
      text: text,
      bytes: byteLength(text),
      frames: 1
    });
  }

  function showScanOverlay() {
    hideScanOverlay();
    var backdrop = document.createElement("div");
    backdrop.style.cssText =
      "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.72);" +
      "display:flex;align-items:center;justify-content:center;padding:24px;";

    var card = document.createElement("div");
    card.style.cssText =
      "background:#1c1c1e;color:#fff;border-radius:16px;padding:18px;width:100%;" +
      "max-width:320px;font:14px -apple-system,BlinkMacSystemFont,sans-serif;";
    card.innerHTML =
      '<div style="font-size:16px;font-weight:600;margin-bottom:12px">模拟扫码</div>' +
      '<div id="rcScanButtons" style="display:grid;gap:8px"></div>' +
      '<div style="opacity:.65;font-size:12px;margin-top:12px">演示页没有相机，选择一种模拟结果。</div>';

    var buttons = card.querySelector("#rcScanButtons");
    [
      ["text", "普通文本"],
      ["url", "链接"],
      ["rcqr1", "RCQR1 闪烁二维码"],
      ["card", "名片二维码"],
      ["unsupported", "不支持的 UR 协议"],
      ["cancel", "取消"],
      ["permission", "权限被拒"]
    ].forEach(function (item) {
      var button = document.createElement("button");
      button.textContent = item[1];
      button.style.cssText =
        "padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.2);" +
        "background:rgba(255,255,255,.08);color:#fff;font-size:14px;";
      button.addEventListener("click", function () { emitScanScenario(item[0]); });
      buttons.appendChild(button);
    });

    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    scanOverlay = backdrop;
  }

  // ---------------------------------------------------------------
  // 方法实现
  // ---------------------------------------------------------------

  // 演示：原生会话已读状态（真机由 UserDefaults / SharedPreferences 持久化，Web 不依赖 localStorage）
  var chatUnreadMockRaw = (function () {
    try { return window.localStorage.getItem("rc.chat.unread.mock") || ""; } catch (e) { return ""; }
  })();

  var IMPL = {
    "bridge.handshake": function (params) {
      var manifest = {};
      Object.keys(RC.bridge.whitelist).forEach(function (method) {
        // 外放模式能力降级示例已由 voice.supportsVoice 表达，这里全部下发
        manifest[method] = true;
      });
      return {
        protocolVersion: params.protocolVersion || "1.0",
        appVersion: "0.1.0",
        platform: global.__RC_PLATFORM || "ios",
        capabilities: ["sstv.image"],
        manifest: manifest
      };
    },

    "app.version": function () {
      return { appVersion: "0.1.0", bridgeVersion: "1.0", build: 1 };
    },

    "device.battery": function () {
      return { level: 0.86, charging: false };
    },

    "ui.toast": function (params) {
      if (RC.shell) RC.shell.toast(params.message);
      return {};
    },

    "ui.alert": function (params) {
      if (RC.shell) {
        RC.shell.alert({
          title: params.title,
          message: params.message,
          confirmText: params.confirmText
        });
      }
      return {};
    },

    "ui.shareFile": function (params) {
      var mime = params.mimeType || "";
      if (params.mediaUrl) {
        if (RC.shell) RC.shell.toast("已调用系统分享：" + (params.filename || "sstv.jpg"));
        return { shared: true };
      }
      if (mime !== "image/gif" && mime !== "image/png") {
        var typeError = new Error("不支持的分享类型");
        typeError.code = "INVALID_PARAM";
        throw typeError;
      }
      var size = Math.floor((params.dataBase64 || "").length * 3 / 4);
      if (!size || size > 16 * 1024 * 1024) {
        var sizeError = new Error("分享文件为空或过大");
        sizeError.code = "INVALID_PARAM";
        throw sizeError;
      }
      if (RC.shell) RC.shell.toast("已调用系统分享：" + (params.filename || mime));
      return { shared: true };
    },

    "config.get": function () {
      var copy = JSON.parse(JSON.stringify(config));
      if (copy.aprsLinkMode !== "audio") copy.listening = false;
      return copy;
    },

    "config.set": function (params) {
      var values = (params && params.values) || {};
      if (values.digipeaterMaxHops !== undefined) {
        var hops = parseInt(values.digipeaterMaxHops, 10);
        if (!(hops >= 1 && hops <= 7)) {
          throw { code: "INVALID_PARAM", message: "最大转发跳数需为 1~7" };
        }
      }
      if (values.digipeaterMaxPerMinute !== undefined) {
        var perMinute = parseInt(values.digipeaterMaxPerMinute, 10);
        if (!(perMinute >= 1 && perMinute <= 120)) {
          throw { code: "INVALID_PARAM", message: "转发频率需为 1~120 包/分钟" };
        }
      }
      if (values.digipeaterFilterRegex !== undefined) {
        var regex = String(values.digipeaterFilterRegex || "");
        if (regex.length > 128) {
          throw { code: "INVALID_PARAM", message: "正则表达式过长（最多 128 字符）" };
        }
        if (regex) {
          try { new RegExp(regex); }
          catch (e) {
            throw { code: "INVALID_PARAM", message: "正则表达式无效" };
          }
        }
      }
      if (values.digipeaterEnabled === true) {
        var callsign = values.myCallsign !== undefined
          ? values.myCallsign
          : config.myCallsign;
        callsign = String(callsign || "").toUpperCase()
          .replace(/[^A-Z0-9]/g, "").slice(0, 6);
        if (!callsign || callsign === "N0CALL") {
          throw { code: "INVALID_PARAM", message: "请先配置呼号" };
        }
      }
      Object.keys(values).forEach(function (k) {
        config[k] = values[k];
      });
      if (config.sendPositionOnline === false) config.igateEnabled = false;
      if (config.receiveOnline === false) config.igateTwoWay = false;
      syncIgateLinkChange();
      return { config: JSON.parse(JSON.stringify(config)) };
    },

    "aprs.settings.get": function () {
      return aprsSettingsSnapshot();
    },

    "aprs.settings.set": function (params) {
      var values = params || {};
      var nextSendOnline = values.sendPositionOnline !== undefined
        ? !!values.sendPositionOnline
        : config.sendPositionOnline !== false;
      if (values.enabled === true) {
        if (!hasValidPasscode()) {
          throw { code: "PASSCODE_REQUIRED", message: "请先设置呼号与校验码" };
        }
        if (!config.licenseDeclaredAt) {
          throw { code: "LICENSE_REQUIRED", message: "请先确认持证声明" };
        }
      }
      if (values.igateEnabled === true) {
        if (!nextSendOnline) {
          throw { code: "PERMISSION_DENIED", message: "请先开启在线发送" };
        }
        if (!hasValidPasscode()) {
          throw { code: "PASSCODE_REQUIRED", message: "请先设置呼号与校验码" };
        }
        if (!config.licenseDeclaredAt) {
          throw { code: "LICENSE_REQUIRED", message: "请先确认持证声明" };
        }
      }
      if (values.host !== undefined) config.aprsIsHost = String(values.host).trim();
      if (values.port !== undefined) {
        config.aprsIsPort = Math.max(1, Math.min(65535, parseInt(values.port, 10) || 14580));
      }
      if (values.tls !== undefined) config.aprsIsTls = !!values.tls;
      if (values.onlineRangeHours !== undefined) {
        var hours = parseInt(values.onlineRangeHours, 10);
        config.onlineRangeHours = [0, 1, 3, 5, 12, 24].indexOf(hours) >= 0 ? hours : 3;
      }
      if (values.sendPositionOnline !== undefined) {
        config.sendPositionOnline = !!values.sendPositionOnline;
        if (!config.sendPositionOnline) {
          config.igateEnabled = false;
          if (!config.igateTwoWay) resetIgateCounts();
        }
      }
      if (values.receiveOnline !== undefined) {
        config.receiveOnline = !!values.receiveOnline;
        if (!config.receiveOnline) {
          config.igateTwoWay = false;
          resetIgateCounts();
        }
      }
      if (values.enabled !== undefined) {
        var nextEnabled = !!values.enabled;
        config.aprsIsEnabled = nextEnabled;
        aprsState.status = nextEnabled ? "connected" : "disconnected";
        aprsState.lastError = "";
        if (!nextEnabled) {
          config.igateTwoWay = false;
          resetIgateCounts();
        }
        push("aprs.status", aprsSettingsSnapshot());
      }
      if (values.igateEnabled !== undefined) {
        var nextIgate = !!values.igateEnabled;
        config.igateEnabled = nextIgate;
        if (!nextIgate && !config.igateTwoWay) resetIgateCounts();
        if (nextIgate) ensureIgateTicker();
        if (igateLinkSig === null) igateLinkSig = igateLinkSignature();
      }
      if (values.igateTwoWay !== undefined) {
        if (values.igateTwoWay) {
          var missing = igateMissingConditions();
          if (missing.length) {
            throw {
              code: "IGATE_CONDITIONS",
              message: "双向网关条件未满足",
              missing: missing
            };
          }
        }
        config.igateTwoWay = !!values.igateTwoWay;
      }
      if (values.igateEnabled !== undefined || values.igateTwoWay !== undefined ||
          values.receiveOnline !== undefined || values.sendPositionOnline !== undefined) {
        push("aprs.status", aprsSettingsSnapshot());
      }
      push("config.onChanged", JSON.parse(JSON.stringify(config)));
      return aprsSettingsSnapshot();
    },

    "aprs.passcode.verify": function (params) {
      var callsign = String((params && params.callsign) || "").toUpperCase();
      var ok = String(params && params.passcode) === String(aprsPasscodeOf(callsign));
      if (ok) {
        aprsState.passcodeCall = callsign;
        aprsState.passcodeSet = true;
      }
      return { ok: ok };
    },

    "aprs.passcode.compute": function (params) {
      if (!config.experimentalEnabled) {
        throw { code: "EXPERIMENTAL_DISABLED", message: "请先开启实验功能" };
      }
      if (!config.licenseDeclaredAt) {
        throw { code: "LICENSE_REQUIRED", message: "请先确认持证声明" };
      }
      return { passcode: String(aprsPasscodeOf(params && params.callsign)) };
    },

    "aprs.license.declare": function () {
      if (!config.licenseDeclaredAt) {
        config.licenseDeclaredAt = new Date().toISOString();
      }
      return { ok: true, licenseDeclaredAt: config.licenseDeclaredAt };
    },

    "aprs.license.revoke": function () {
      config.licenseDeclaredAt = null;
      // 撤销声明后不再具备在线发送资格，网关一并关闭
      config.aprsIsEnabled = false;
      aprsState.status = "disconnected";
      aprsState.lastError = "";
      config.igateTwoWay = false;
      resetIgateCounts();
      push("aprs.status", aprsSettingsSnapshot());
      return { ok: true, licenseDeclaredAt: null };
    },

    "aprs.reconnect": function () {
      config.igateTwoWay = false;
      resetIgateCounts();
      aprsState.status = config.aprsIsEnabled ? "connecting" : "disconnected";
      push("aprs.status", aprsSettingsSnapshot());
      setTimeout(function () {
        aprsState.status = config.aprsIsEnabled ? "connected" : "disconnected";
        push("aprs.status", aprsSettingsSnapshot());
      }, 300);
      return { ok: true };
    },

    "kiss.settings.get": function () {
      return kissSnapshot();
    },

    "kiss.settings.set": function (params) {
      var values = params || {};
      var transports = kissSupportedTransports();
      var reconnect = false;

      if (values.aprsLinkMode !== undefined) {
        if (["audio", "kiss", "gateway"].indexOf(values.aprsLinkMode) < 0) {
          throw { code: "KISS_INVALID_PARAM", message: "连接方式无效" };
        }
        if (config.aprsLinkMode !== values.aprsLinkMode) reconnect = true;
        config.aprsLinkMode = values.aprsLinkMode;
        if (values.aprsLinkMode === "gateway") {
          cancelQuanshengConnect();
          quanshengState.state = "disconnected";
          quanshengState.identified = false;
        }
      }
      if (values.kissTransport !== undefined) {
        if (transports.indexOf(values.kissTransport) < 0) {
          throw { code: "KISS_UNSUPPORTED", message: "当前平台不支持该连接方式" };
        }
        if (config.kissTransport !== values.kissTransport) reconnect = true;
        config.kissTransport = values.kissTransport;
      }
      if (values.kissBaudRate !== undefined) {
        config.kissBaudRate = parseInt(values.kissBaudRate, 10) || 115200;
      }
      if (values.kissInitString !== undefined) {
        config.kissInitString = String(values.kissInitString || "");
      }
      ["usb", "bluetoothClassic", "bluetoothLE"].forEach(function (transport) {
        var key = kissDeviceKey(transport);
        if (values[key] !== undefined) {
          if (config[key] !== (values[key] || null)) reconnect = true;
          config[key] = values[key] || null;
        }
      });

      if (config.aprsLinkMode !== "kiss") {
        disconnectKiss();
      } else if (reconnect || kissState.state === "disconnected" || kissState.state === "error") {
        var snapshot = kissSnapshot();
        if (snapshot.device) connectKiss();
        else {
          kissState.state = "disconnected";
          kissState.lastError = "";
          pushKissStatus();
        }
      }
      return kissSnapshot();
    },

    "kiss.devices.list": function (params) {
      var transport = (params && params.transport) || config.kissTransport;
      if (kissSupportedTransports().indexOf(transport) < 0) {
        throw { code: "KISS_UNSUPPORTED", message: "当前平台不支持该连接方式" };
      }
      return {
        devices: (kissDevices[transport] || []).slice(),
        permission: "granted"
      };
    },

    "kiss.connect": function (params) {
      var values = params || {};
      var transports = kissSupportedTransports();
      config.aprsLinkMode = "kiss";
      if (values.transport !== undefined) {
        if (transports.indexOf(values.transport) < 0) {
          throw { code: "KISS_UNSUPPORTED", message: "当前平台不支持该连接方式" };
        }
        config.kissTransport = values.transport;
      }
      if (values.deviceId !== undefined) {
        config[kissDeviceKey(config.kissTransport)] = values.deviceId || null;
      }
      return connectKiss();
    },

    "kiss.disconnect": function () {
      return disconnectKiss();
    },

    "quansheng.settings.get": function () {
      return quanshengSnapshot();
    },

    "quansheng.settings.set": function (params) {
      var values = params || {};
      if (values.aprsLinkMode !== undefined) {
        if (["audio", "kiss", "quanshengBle", "gateway"].indexOf(values.aprsLinkMode) < 0) {
          throw { code: "QBL_UNSUPPORTED", message: "连接方式无效" };
        }
        config.aprsLinkMode = values.aprsLinkMode;
        if (values.aprsLinkMode !== "quanshengBle") {
          cancelQuanshengConnect();
          quanshengState.state = "disconnected";
          quanshengState.identified = false;
        }
      }
      if (values.quanshengDeviceId !== undefined) {
        config.quanshengDeviceId = values.quanshengDeviceId || null;
      }
      if (config.aprsLinkMode === "quanshengBle" && config.quanshengDeviceId) {
        if (quanshengState.state !== "connected" && !quanshengConnectTimer) {
          connectQuansheng();
        }
      } else if (config.aprsLinkMode !== "quanshengBle") {
        disconnectQuansheng();
      }
      return quanshengSnapshot();
    },

    "quansheng.devices.scan": function () {
      return {
        devices: quanshengDevices.slice(),
        permission: permissionStates.bluetooth === "denied" ? "denied" : "granted"
      };
    },

    "quansheng.connect": function (params) {
      var values = params || {};
      if (values.deviceId) config.quanshengDeviceId = values.deviceId;
      return connectQuansheng();
    },

    "quansheng.disconnect": function () {
      return disconnectQuansheng();
    },

    "storage.stats": function () {
      return {
        fileAvailable: true,
        fileSizeMB: dbSizeMB,
        messageCount: messages.length,
        stationCount: stations.length
      };
    },

    "storage.overview": function () {
      return storageOverview();
    },

    "storage.purge": function (params) {
      // provider 优先，scope 为旧参数别名
      var provider = params.provider || params.scope;
      var range = params.range || "all";
      var purged = 0;

      if (provider === "messages") {
        var beforeMessages = messages.length;
        messages = range === "all" ? [] : messages.filter(function (m) {
          return keepByAge(m.timestamp, range);
        });
        purged = beforeMessages - messages.length;
      } else if (provider === "stations") {
        var beforeStations = stations.length;
        stations = range === "all" ? [] : stations.filter(function (s) {
          return keepByAge(s.lastHeard, range);
        });
        purged = beforeStations - stations.length;
      } else if (provider === "positions" || provider === "debugLogs") {
        purged = demoCounts[provider];
        demoCounts[provider] = 0;
      } else if (provider === "voiceMemos") {
        // 演示：语音缓存均为近 1 个月内录音，只有「全部」会真的清掉
        purged = range === "all" ? demoCounts.voiceMemos : 0;
        if (range === "all") demoCounts.voiceMemos = 0;
      } else {
        throw { code: "INVALID_PARAM", message: "该类型不支持清理" };
      }

      recomputeSize();
      return {
        purged: purged,
        stats: IMPL["storage.stats"](),
        overview: storageOverview()
      };
    },

    "device.listInputs": function () {
      var platform = global.__RC_PLATFORM || "ios";
      return {
        inputs: deviceInputs.map(function (i) { return Object.assign({}, i); }),
        // 独立输出设备仅 Android 提供，iOS 的发射去向固定跟随接收
        outputs: platform === "android"
          ? deviceOutputs.map(function (d) { return Object.assign({}, d); })
          : []
      };
    },

    "device.route.get": function () {
      return routeSnapshot();
    },

    "device.route.set": function (params) {
      return { route: applyRoute(params), supported: true };
    },

    // 校准音：演示环境只回报状态，不发声
    "device.calibrationTone": function (params) {
      var on = !!(params && params.on);
      if (on) push("voice.onLevel", { level: 0.62 });
      return { on: on };
    },
    "device.testTone": function () {
      // 跟随接收时，内置输入对应的实际输出是内置扬声器
      var uid = config.txPortUID ||
        (modeOf(config.rxPortUID) === "speaker" ? "builtin:speaker" : config.rxPortUID);
      // 模拟原生播放测试音时推送的输入电平，驱动自检 Sheet 的电平条
      [0.18, 0.42, 0.3, 0.66, 0.38, 0.52].forEach(function (level, index) {
        setTimeout(function () { push("voice.onLevel", { level: level }); }, index * 160);
      });
      return { routedUid: uid, routedName: deviceName(findDevice(uid)) };
    },

    "device.selfTest": function () {
      // 首次自检通过，再次自检演示电平异常
      selfTestServed = !selfTestServed;
      var pttOK = !!config.pttPortUID && config.pttPortUID !== config.rxPortUID;
      return {
        checks: [
          { id: "config", ok: !!config.myCallsign },
          { id: "port", ok: !!findDevice(config.rxPortUID) },
          { id: "level", ok: selfTestServed },
          { id: "tx", ok: !!(config.txPortUID || config.rxPortUID) },
          { id: "ptt", ok: pttOK }
        ]
      };
    },

    "chat.listMessages": function (params) {
      var limit = (params && params.limit) || 50;
      var sorted = messages.slice().sort(function (a, b) {
        return new Date(a.timestamp) - new Date(b.timestamp);
      });
      return { messages: sorted.slice(-limit), total: messages.length };
    },

    "chat.unread.get": function () {
      return { lastRead: chatUnreadMockRaw };
    },

    "chat.unread.set": function (params) {
      var raw = String((params && params.lastRead) || "");
      if (raw.length > 131072) {
        throw { code: "INVALID_PARAM", message: "已读记录过大" };
      }
      chatUnreadMockRaw = raw;
      try {
        if (raw) window.localStorage.setItem("rc.chat.unread.mock", raw);
        else window.localStorage.removeItem("rc.chat.unread.mock");
      } catch (e) { /* 隐私模式等场景仅内存生效 */ }
      return { ok: true };
    },

    "chat.sendText": function (params) {
      var text = (params.text || "").trim();
      if (!text) throw { code: "INVALID_PARAM", message: "文本为空" };
      requireGatewaySend();
      var target = (params.addressee || "ALL").trim() || "ALL";
      if (target.length > 9) throw { code: "INVALID_PARAM", message: "收件人过长" };

      // 长文本：与原生一致，按 RC1 F 分片，每片一条消息
      if (utf8Bytes(text) > 67) {
        var fragments = splitFragments(text, nextMessageId());
        if (!fragments) throw { code: "INVALID_PARAM", message: "正文超过分片上限" };
        var created = fragments.map(function (fragmentText) {
          var fragment = msg(
            "tx",
            fragmentText,
            config.myCallsign + "-" + config.ssid,
            "pending",
            new Date(),
            "text",
            target,
            "radiochat",
            currentVia()
          );
          messages.push(fragment);
          if (target.toUpperCase() === "ALL") progressStatus(fragment);
          else progressDirectStatus(fragment);
          return fragment;
        });
        return { message: created[0], messages: created };
      }

      var message = msg(
        "tx",
        text,
        config.myCallsign + "-" + config.ssid,
        "pending",
        new Date(),
        "text",
        target,
        "radiochat",
        currentVia()
      );
      messages.push(message);
      if (target.toUpperCase() === "ALL") progressStatus(message);
      else progressDirectStatus(message);
      return { message: message };
    },

    "debug.injectFrame": function () {
      // 演示环境没有射频链路，只回报成功，便于页面自测
      return { ok: true };
    },

    "ui.setTabBadge": function (params) {
      // 演示台没有原生 Tab 栏，只记录调用，便于观察
      push("ui.tabBadge", params || {});
      return { ok: true };
    },

    "ui.setBlankScreen": function (params) {
      push("ui.blankScreen", params || {});
      return { ok: true };
    },

    // ---- CW ----
    "cw.listMessages": function (params) {
      var limit = Math.min(Math.max(params && params.limit || 100, 1), 200);
      var before = params && params.before ? new Date(params.before).getTime() : null;
      var items = cwMessages
        .filter(function (m) { return before == null || new Date(m.timestamp).getTime() < before; })
        .sort(function (a, b) { return String(b.timestamp).localeCompare(String(a.timestamp)); })
        .slice(0, limit);
      return { items: items, unread: cwUnreadCount };
    },
    "cw.unread": function () {
      return { count: cwUnreadCount };
    },
    "cw.markRead": function () {
      cwUnreadCount = 0;
      push("cw.onUnread", { count: 0 });
      return { unread: 0 };
    },
    "cw.setVisible": function (params, requestId) {
      // 演示 Bridge 的回包延迟随机，切页时 false/true 可能乱序到达；
      // 用请求序号守住最后一次可见性，避免刚进入页面就停掉频谱。
      var seq = typeof requestId === "number" ? requestId : Number.MAX_SAFE_INTEGER;
      if (seq < cwVisibleRequest) return { visible: cwVisible };
      cwVisibleRequest = seq;
      cwVisible = !!(params && params.visible);
      syncCwSpectrumTimer();
      return { visible: cwVisible };
    },
    "cw.correctLive": function (params) {
      var index = params && params.index;
      var char = (params && params.char) || "";
      var chars = Array.from(cwLive.text || "");
      if (index >= 0 && index < chars.length && char) chars[index] = Array.from(char)[0];
      cwLive.text = chars.join("");
      cwLive.lowConfidence = (cwLive.lowConfidence || []).filter(function (i) { return i !== index; });
      push("cw.onLive", {
        text: cwLive.text,
        active: true,
        wpm: cwLive.wpm,
        toneHz: cwLive.toneHz,
        confidence: cwLive.confidence,
        lowConfidence: cwLive.lowConfidence
      });
      return { text: cwLive.text, lowConfidence: cwLive.lowConfidence, wpm: cwLive.wpm, toneHz: cwLive.toneHz };
    },
    "cw.discardLive": function () {
      cwLive = { text: "", lowConfidence: [], wpm: 0, toneHz: 0, confidence: 1 };
      push("cw.onLive", {
        text: "",
        active: false,
        wpm: 0,
        toneHz: 0,
        confidence: 0,
        lowConfidence: []
      });
      return { discarded: true };
    },
    "cw.correctMessage": function (params) {
      var message = cwMessages.find(function (m) { return m.id === (params && params.id); });
      if (!message) return null;
      message.content = String((params && params.content) || "").trim().toUpperCase();
      message.lowConfidence = [];
      return { message: message };
    },
    "cw.mergeMessage": function (params) {
      var current = cwMessages.find(function (m) { return m.id === (params && params.id); });
      if (!current) return null;
      var previous = cwMessages
        .filter(function (m) { return String(m.timestamp) < String(current.timestamp); })
        .sort(function (a, b) { return String(b.timestamp).localeCompare(String(a.timestamp)); })[0];
      if (!previous) return null;
      previous.content = previous.content + " " + current.content;
      cwMessages = cwMessages.filter(function (m) { return m.id !== current.id; });
      return { message: previous };
    },
    "cw.send": function (params) {
      if ((config.aprsLinkMode || "audio") !== "audio") {
        throw { code: "CAPABILITY_ABSENT", message: "CW 发送需切换到音频线（AFSK）连接方式" };
      }
      var text = String((params && params.text) || "").trim().toUpperCase();
      if (!text) return null;
      var appended = false;
      if (cwSettings.appendCallsign && text.indexOf(config.myCallsign) < 0) {
        var call = config.myCallsign + "-" + config.ssid;
        var tokens = text.split(" ");
        var last = tokens[tokens.length - 1];
        if (["K", "KN", "<AR>", "<SK>", "[AR]", "[SK]"].indexOf(last) >= 0) {
          text = tokens.slice(0, -1).join(" ") + " DE " + call + " " + last;
        } else {
          text = text + " DE " + call;
        }
        appended = true;
      }
      var id = "cw-" + Math.random().toString(36).slice(2, 9);
      var message = {
        id: id,
        content: text,
        direction: "tx",
        status: "transmitting",
        timestamp: new Date().toISOString(),
        lowConfidence: []
      };
      cwMessages.push(message);
      var duration = Math.round(Array.from(text).length * 10 * 1200 / Math.max(5, cwSettings.txWpm));
      push("cw.onProgress", { id: id, state: "transmitting", progress: 0.1 });
      setTimeout(function () {
        message.status = "sent";
        push("cw.onProgress", { id: id, state: "sent", progress: 1 });
      }, Math.min(1600, Math.max(400, duration)));
      return { id: id, durationMs: duration, charCount: Array.from(text).length, wpm: cwSettings.txWpm, appendedCallsign: appended };
    },
    "cw.cancel": function () { return { cancelled: true }; },
    "cw.listen.start": function () {
      if ((config.aprsLinkMode || "audio") !== "audio") {
        throw { code: "CAPABILITY_ABSENT", message: "CW 守听需切换到音频线（AFSK）连接方式" };
      }
      cwSettings.listening = true;
      syncCwSpectrumTimer();
      push("cw.onState", { listening: true, transmitting: false, receiving: false });
      return { listening: true, toneHz: cwSettings.toneHz, wpm: cwSettings.txWpm };
    },
    "cw.listen.stop": function () {
      cwSettings.listening = false;
      syncCwSpectrumTimer();
      push("cw.onState", { listening: false, transmitting: false, receiving: false });
      return { listening: false };
    },
    "cw.settings.get": function () { return cwSettings; },
    "cw.settings.set": function (params) {
      ["autoTone", "toneHz", "txWpm", "rxToneMinHz", "rxToneMaxHz", "rxWpmMin", "rxWpmMax",
        "appendCallsign", "voxWakeMs", "voxWakeHz"].forEach(function (key) {
        if (params && params[key] !== undefined) cwSettings[key] = params[key];
      });
      if (cwSettings.rxToneMinHz > cwSettings.rxToneMaxHz) cwSettings.rxToneMaxHz = cwSettings.rxToneMinHz;
      if (cwSettings.rxWpmMin > cwSettings.rxWpmMax) cwSettings.rxWpmMax = cwSettings.rxWpmMin;
      return cwSettings;
    },
    "cw.testWake": function () {
      if ((config.aprsLinkMode || "audio") !== "audio") {
        throw { code: "CAPABILITY_ABSENT", message: "CW 需切换到音频线（AFSK）连接方式" };
      }
      return { played: true, wakeHz: cwSettings.voxWakeHz, wakeMs: cwSettings.voxWakeMs };
    },


    // 演示占位：真实实现应由 PC 上传图片到手机（新增 media.stageImage + /upload 通道），
    // 这里直接把 data URL 记成媒体 token，便于验证后续预览与发送链路。
    stageImage: function (params) {
      var dataUrl = String((params && params.dataUrl) || "");
      if (!/^data:image\//.test(dataUrl)) {
        throw { code: "INVALID_PARAM", message: "图片数据无效" };
      }
      var token = "tok-" + Math.random().toString(36).slice(2, 10);
      imageTokens[token] = {
        mediaUrl: dataUrl,
        width: params.width || 320,
        height: params.height || 240
      };
      return { token: token, bytes: 24000 };
    },

    "media.pickImage": function () {
      var token = demoToken();
      var image = imageTokens[token];
      return {
        token: token,
        mediaUrl: image.mediaUrl,
        width: image.width,
        height: image.height,
        bytes: 24000
      };
    },

    "sstv.modes": function () {
      return {
        modes: [
          { id: "robot36", name: "Robot36", width: 320, height: 240, durationMs: 36000, color: "ycbcr" },
          { id: "martinM1", name: "Martin M1", width: 320, height: 256, durationMs: 114300, color: "rgb" },
          { id: "scottieS1", name: "Scottie S1", width: 320, height: 256, durationMs: 110000, color: "rgb" },
          { id: "pd120", name: "PD120", width: 640, height: 496, durationMs: 126100, color: "ycbcr" }
        ]
      };
    },

    "sstv.preview": function (params) {
      var token = imageTokens[params.token];
      if (!token) throw { code: "INVALID_TOKEN", message: "图片会话已失效" };
      var modes = IMPL["sstv.modes"]().modes;
      var mode = modes.filter(function (m) { return m.id === params.mode; })[0];
      if (!mode) throw { code: "UNSUPPORTED_MODE", message: "不支持的 SSTV 模式" };
      var overlayText = params.overlay === false ? ""
        : config.myCallsign + "-" + config.ssid + "  " +
          new Date().toISOString().slice(0, 16).replace("T", " ");
      imagePreviews[params.token] = {
        mediaUrl: token.mediaUrl,
        mode: mode.id,
        width: mode.width,
        height: mode.height
      };
      return {
        mediaUrl: token.mediaUrl,
        width: mode.width,
        height: mode.height,
        bytes: 24000,
        durationMs: mode.durationMs,
        overlayText: overlayText
      };
    },

    "chat.sendImage": function (params) {
      if ((config.aprsLinkMode || "audio") !== "audio") {
        throw { code: "CAPABILITY_ABSENT", message: "SSTV 发送需切换到音频线（AFSK）连接方式" };
      }
      var token = imageTokens[params.token];
      if (!token) throw { code: "INVALID_TOKEN", message: "图片会话已失效" };
      if (!params.force && Date.now() % 9 === 0) {
        return { id: "", status: "channelBusy", energy: 0.12 };
      }
      var mode = IMPL["sstv.modes"]().modes.filter(function (m) {
        return m.id === params.mode;
      })[0] || IMPL["sstv.modes"]().modes[0];
      var message = msg(
        "tx", "", config.myCallsign + "-" + config.ssid, "pending", new Date(),
        "image", (params.addressee || "ALL"), "sstv"
      );
      message.imageAssetId = "img-" + Math.random().toString(36).slice(2, 10);
      message.sstvMode = mode.id;
      message.imageComplete = true;
      message.mediaUrl = token.mediaUrl;
      message.imageDeleted = false;
      messages.push(message);
      imageAssets.unshift({
        id: message.imageAssetId,
        mediaUrl: token.mediaUrl,
        mode: mode.id,
        direction: "tx",
        complete: true,
        callsign: config.myCallsign + "-" + config.ssid,
        timestamp: message.timestamp,
        messageId: message.id,
        deleted: false,
        width: mode.width,
        height: mode.height,
        durationMs: mode.durationMs,
        bytes: 24000
      });
      // 模拟连续发射进度：进度条 → 完成
      var step = 0;
      var timer = setInterval(function () {
        step += 1;
        if (step <= 10) {
          push("sstv.onProgress", {
            id: message.id, direction: "tx", state: "transmitting",
            progress: step / 10, etaMs: 0, mode: mode.id
          });
        } else {
          clearInterval(timer);
          message.status = "sent";
          push("sstv.onProgress", {
            id: message.id, direction: "tx", state: "sent",
            progress: 1, etaMs: 0, mode: mode.id
          });
          push("chat.onStatus", { id: message.id, status: "sent", retryCount: 0 });
        }
      }, 300);
      return { id: message.id, status: message.status };
    },

    "chat.cancelImage": function (params) {
      var message = messages.filter(function (m) { return m.id === params.id; })[0];
      if (message) {
        message.status = "failed";
        push("chat.onStatus", { id: message.id, status: "failed", retryCount: 0 });
      }
      return { cancelled: !!message };
    },

    "sstv.settings.get": function () {
      return { receiveMode: receiveMode };
    },

    "sstv.settings.set": function (params) {
      var allowed = ["auto", "robot36", "martinM1", "scottieS1", "pd120"];
      if (allowed.indexOf(params.receiveMode) < 0) {
        throw { code: "INVALID_PARAM", message: "不支持的接收模式" };
      }
      receiveMode = params.receiveMode;
      return { receiveMode: receiveMode };
    },

    "sstv.history.list": function (params) {
      var limit = (params && params.limit) || 50;
      var offset = (params && params.offset) || 0;
      return {
        items: imageAssets.slice(offset, offset + limit),
        total: imageAssets.length,
        offset: offset,
        limit: limit
      };
    },

    "sstv.history.delete": function (params) {
      imageAssets = imageAssets.filter(function (item) { return item.id !== params.id; });
      messages.forEach(function (message) {
        if (message.imageAssetId === params.id) message.imageDeleted = true;
      });
      return { deleted: true };
    },

    "chat.sendCard": function (params) {
      requireGatewaySend();
      var kind = params.kind === "self" ? "self" : "contact";
      var addressee = String(params.addressee || "ALL").trim() || "ALL";
      if (addressee.length > 9) throw { code: "INVALID_PARAM", message: "收件人过长" };
      var card;
      if (kind === "self") {
        card = {
          callsign: config.myCallsign + (config.ssid ? "-" + config.ssid : ""),
          nickname: config.myNickname || "",
          avatarEmoji: config.myAvatarEmoji || ""
        };
      } else {
        var contact = findContact(params.callsign);
        if (!contact) throw { code: "INVALID_PARAM", message: "联系人不存在" };
        card = {
          callsign: contact.callsign,
          nickname: contact.nickname || "",
          avatarEmoji: contact.avatarEmoji || ""
        };
      }
      card.nickname = fitCardNickname(card);
      var readable = card.nickname ? card.nickname + "（" + card.callsign + "）" : card.callsign;
      var message = msg(
        "tx",
        readable,
        config.myCallsign + (config.ssid ? "-" + config.ssid : ""),
        "pending",
        new Date(),
        "card",
        addressee,
        "radiochat",
        currentVia()
      );
      message.cardCallsign = card.callsign;
      message.cardNickname = card.nickname;
      message.cardAvatarEmoji = card.avatarEmoji;
      messages.push(message);
      if (addressee.toUpperCase() === "ALL") progressStatus(message);
      else progressDirectStatus(message);
      return { message: message };
    },

    "chat.resend": function (params) {
      // 重发复用原消息与消息号，不新增气泡
      var message = messages.filter(function (m) { return m.id === params.id; })[0];
      if (!message) throw { code: "INVALID_PARAM", message: "消息不存在" };
      requireGatewaySend();
      message.status = "pending";
      message.retryCount = 0;
      message.via = currentVia();
      if ((message.addressee || "ALL").toUpperCase() === "ALL") progressStatus(message);
      else progressDirectStatus(message);
      return { message: message };
    },

    "chat.react": function (params) {
      var code = Number(params.code);
      if (!(code >= 1 && code <= 3)) throw { code: "INVALID_PARAM", message: "反馈码非法" };
      var target = messages.filter(function (m) {
        return m.callsign === params.station && m.remoteId === params.remoteId;
      })[0];
      if (!target) throw { code: "INVALID_PARAM", message: "目标消息不存在" };
      var reactor = config.myCallsign + "-" + config.ssid;
      target.reactions = (target.reactions || []).filter(function (item) {
        return item.reactor !== reactor;
      });
      target.reactions.push({ reactor: reactor, code: code, updatedAt: new Date().toISOString() });
      push("chat.onReaction", { station: params.station, remoteId: params.remoteId });
      return { ok: true };
    },

    "chat.delete": function (params) {
      messages = messages.filter(function (m) { return m.id !== params.id; });
      cwMessages = cwMessages.filter(function (m) { return m.id !== params.id; });
      recomputeSize();
      return { total: messages.length };
    },

    // ---- 桌面界面（远程访问） ----
    "desktop.status.get": function () {
      return desktopSnapshot();
    },

    "desktop.access.set": function (params) {
      var enabled = !!(params && params.enabled);
      desktopAccess.enabled = enabled;
      if (enabled) {
        var expired = !desktopAccess.pairingCode || desktopAccess.pairingExpiresAt <= Date.now();
        if (expired) generatePairingCode();
      } else {
        desktopAccess.connected = false;
        desktopAccess.peerAddress = null;
      }
      pushDesktopStatus();
      return desktopSnapshot();
    },

    "desktop.port.set": function (params) {
      var port = parseInt(params && params.port, 10);
      if (!port || port < 1024 || port > 65535) {
        throw { code: "INVALID_PORT", message: "端口需为 1024–65535" };
      }
      if (DESKTOP_OCCUPIED_PORTS.indexOf(port) >= 0) {
        throw { code: "PORT_IN_USE", message: "端口已被占用" };
      }
      desktopAccess.port = port;
      // 改端口会断开现有连接
      desktopAccess.connected = false;
      desktopAccess.peerAddress = null;
      pushDesktopStatus();
      return desktopSnapshot();
    },

    "desktop.pairing.regenerate": function () {
      generatePairingCode();
      return desktopSnapshot();
    },

    "desktop.disconnect": function () {
      desktopAccess.connected = false;
      desktopAccess.peerAddress = null;
      pushDesktopStatus();
      return desktopSnapshot();
    },

    "desktop.lock.password.set": function (params) {
      return desktopLockMock.setPassword(params && params.password);
    },

    "desktop.lock.reset": function () {
      return desktopLockMock.reset();
    },

    "desktop.devices.list": function () {
      return { devices: desktopDevicesPayload() };
    },

    "desktop.devices.revoke": function (params) {
      var id = String((params && params.id) || "").trim();
      if (!id) throw { code: "INVALID_PARAM", message: "设备标识不合法" };
      desktopDevices = desktopDevices.filter(function (device) { return device.id !== id; });
      persistDesktopDevices();
      if (desktopAccess.activeDeviceId === id) {
        desktopAccess.connected = false;
        desktopAccess.activeDeviceId = null;
        desktopAccess.peerAddress = null;
        pushDesktopStatus();
      }
      pushDesktopDevices();
      return { devices: desktopDevicesPayload() };
    },

    "station.list": function () {
      return {
        stations: stations.map(function (s) { return Object.assign({}, s); }),        me: {
          callsign: config.myCallsign + "-" + config.ssid,
          latitude: location.latitude,
          longitude: location.longitude
        }
      };
    },

    // 演示用轨迹：按台站当前位置生成一条弯曲折线
    "station.track": function (params) {
      var station = stations.filter(function (item) {
        return item.callsign === params.callsign;
      })[0];
      if (!station) {
        var selfCallsign = config.ssid > 0
          ? config.myCallsign + "-" + config.ssid
          : config.myCallsign;
        if (params.callsign === selfCallsign) {
          station = { callsign: selfCallsign, latitude: location.latitude, longitude: location.longitude };
        } else {
          throw { code: "INVALID_PARAM", message: "台站不存在" };
        }
      }
      var hours = params.rangeHours || 12;
      var count = Math.min(40, Math.max(6, Math.round(hours * 2)));
      var points = [];
      for (var i = 0; i < count; i++) {
        var t = count > 1 ? i / (count - 1) : 1;
        points.push({
          lat: station.latitude + (t - 1) * 0.012 + Math.sin(t * 6) * 0.004,
          lon: station.longitude + (t - 1) * 0.018 + Math.cos(t * 5) * 0.005,
          ts: Date.now() - (1 - t) * hours * 3600 * 1000
        });
      }
      return { callsign: params.callsign, points: points };
    },

    "station.purge": function (params) {
      return IMPL["storage.purge"]({ scope: "stations", range: params.range });
    },

    "phrase.list": function () {
      return { phrases: phrases.map(function (p) { return Object.assign({}, p); }) };
    },

    "phrase.save": function (params) {
      var value = params.phrase || {};
      if (value.id) {
        phrases = phrases.map(function (p) {
          return p.id === value.id ? Object.assign(p, value) : p;
        });
      } else {
        value.id = "p-" + Math.random().toString(36).slice(2, 8);
        value.sortOrder = phrases.filter(function (p) { return p.group === value.group; }).length;
        value.isBuiltIn = false;
        phrases.push(value);
      }
      recomputeSize();
      return { phrase: value, phrases: IMPL["phrase.list"]().phrases };
    },

    "phrase.delete": function (params) {
      phrases = phrases.filter(function (p) { return p.id !== params.id; });
      recomputeSize();
      return { phrases: IMPL["phrase.list"]().phrases };
    },

    "contact.list": function () {
      return {
        contacts: contacts.slice().sort(function (a, b) {
          return new Date(b.lastHeard) - new Date(a.lastHeard);
        }).map(function (contact) { return Object.assign({}, contact); })
      };
    },

    "contact.get": function (params) {
      var contact = ensureContact(params.callsign);
      if (!contact) throw { code: "INVALID_PARAM", message: "呼号不合法" };
      return { contact: Object.assign({}, contact) };
    },

    "contact.save": function (params) {
      var contact = ensureContact(params.callsign);
      if (!contact) throw { code: "INVALID_PARAM", message: "呼号不合法" };
      if ("nickname" in params) contact.nickname = String(params.nickname || "").trim().slice(0, 24);
      if ("avatarEmoji" in params) {
        var emoji = String(params.avatarEmoji || "").trim();
        if (emoji.length > 16 || /^(data:|https?:|file:)/i.test(emoji) || emoji.indexOf("/") >= 0) {
          throw { code: "INVALID_PARAM", message: "emoji 头像不合法" };
        }
        contact.avatarEmoji = emoji;
      }
      // 带 SSID 保存时登记该台站：备注可空，空备注表示只登记后缀
      var full = String(params.callsign || "").trim().toUpperCase();
      if (full.indexOf("-") > 0) {
        var ssid = ssidOf(full);
        if (!/^(0|[1-9]|1[0-5])$/.test(ssid)) {
          throw { code: "INVALID_PARAM", message: "SSID 不合法" };
        }
        if (!contact.ssidNotes) contact.ssidNotes = {};
        contact.ssidNotes[ssid] = "stationNote" in params
          ? String(params.stationNote || "").trim().slice(0, 16)
          : (contact.ssidNotes[ssid] || "");
      }
      contact.saved = true;
      contact.lastHeard = new Date().toISOString();
      push("contact.onChanged", { callsign: contact.callsign });
      return { contact: Object.assign({}, contact) };
    },

    /** 联系人下面出现过的台站：收/发消息里的完整呼号 + 用户登记的 SSID 备注 */
    "contact.devices": function (params) {
      return { devices: contactDevices(params.callsign) };
    },

    /** 为某个 SSID 后缀保存备注；带不带后缀都接受（不带后缀即 SSID 0） */
    "contact.saveDeviceNote": function (params) {
      var base = baseCallsign(params.callsign);
      var full = String(params.callsign || "").trim().toUpperCase();
      if (!base || baseCallsign(full) !== base) {
        throw { code: "INVALID_PARAM", message: "呼号不合法" };
      }
      var ssid = ssidOf(full);
      if (!/^(0|[1-9]|1[0-5])$/.test(ssid)) {
        throw { code: "INVALID_PARAM", message: "SSID 不合法" };
      }
      var contact = ensureContact(base);
      if (!contact.ssidNotes) contact.ssidNotes = {};
      var note = String(params.note == null ? "" : params.note).trim().slice(0, 16);
      // 空备注也保留后缀登记：用户可能只是先登记台站，之后再补备注
      contact.ssidNotes[ssid] = note;
      contact.updatedAt = new Date().toISOString();
      push("contact.onChanged", { callsign: base });
      return { devices: contactDevices(base) };
    },


    "contact.saveCard": function (params) {
      var base = baseCallsign(params.callsign);
      if (!base) throw { code: "INVALID_PARAM", message: "呼号不合法" };
      if (base === baseCallsign(config.myCallsign)) {
        throw { code: "INVALID_PARAM", message: "不能保存本机呼号" };
      }
      var nickname = String(params.nickname || "").trim().slice(0, 24);
      var emoji = String(params.avatarEmoji || "").trim();
      if (emoji && (emoji.length > 16 || /^(data:|https?:|file:)/i.test(emoji) || emoji.indexOf("/") >= 0)) {
        throw { code: "INVALID_PARAM", message: "emoji 头像不合法" };
      }
      var contact = ensureContact(base);
      var preserved = { nickname: false, avatarEmoji: false };
      if (contact.nickname) {
        if (nickname && contact.nickname !== nickname) preserved.nickname = true;
      } else if (nickname) {
        contact.nickname = nickname;
      }
      if (contact.avatarEmoji) {
        if (emoji && contact.avatarEmoji !== emoji) preserved.avatarEmoji = true;
      } else if (emoji) {
        contact.avatarEmoji = emoji;
      }
      if (nickname || emoji) contact.saved = true;
      contact.lastHeard = new Date().toISOString();
      push("contact.onChanged", { callsign: contact.callsign });
      return { contact: Object.assign({}, contact), preserved: preserved };
    },

    "contact.delete": function (params) {
      var base = baseCallsign(params.callsign);
      contacts = contacts.filter(function (contact) { return contact.callsign !== base; });
      push("contact.onChanged", { callsign: base });
      return { contacts: IMPL["contact.list"]().contacts };
    },

    "permissions.status": function () {
      return { permissions: permissionSnapshot() };
    },

    "permissions.request": function (params) {
      var id = String((params && params.id) || "");
      if (!permissionStates.hasOwnProperty(id)) {
        throw { code: "INVALID_PARAM", message: "未知权限" };
      }
      var current = permissionStates[id];
      if (current === "undetermined") {
        // 演示系统弹框中用户拒绝：状态转为 denied，操作按钮变为「去系统设置」
        setTimeout(function () {
          permissionStates[id] = "denied";
          push("permissions.onChanged", { id: id });
        }, 800);
        return { status: current, openedSettings: false };
      }
      if (current === "denied") {
        // 演示跳系统设置后用户开启权限并返回
        setTimeout(function () {
          permissionStates[id] = "granted";
          push("permissions.onChanged", { id: id });
        }, 1000);
        return { status: current, openedSettings: true };
      }
      return { status: current, openedSettings: false };
    },

    "background.status": function () {
      return backgroundSnapshot();
    },

    "background.enable": function () {
      backgroundState.enabled = true;
      backgroundState.reason = null;
      backgroundState.active = permissionStates.microphone === "granted";
      if (!backgroundState.active) {
        backgroundState.enabled = false;
        backgroundState.reason = "microphone_denied";
        return backgroundSnapshot();
      }
      clearBackgroundTimers();
      // 模拟系统权限弹窗依次返回：逐个授予，并以 background.onChanged 回推
      backgroundPermissionList().forEach(function (item, index) {
        if (item.status === "granted" || item.status === "unavailable") return;
        backgroundTimers.push(setTimeout(function () {
          permissionStates[item.id] = "granted";
          if (item.id === "notification") backgroundState.reason = null;
          push("background.onChanged", backgroundSnapshot());
        }, 700 + index * 700));
      });
      return backgroundSnapshot();
    },

    "background.disable": function () {
      clearBackgroundTimers();
      backgroundState.enabled = false;
      backgroundState.active = false;
      backgroundState.reason = null;
      push("background.onChanged", backgroundSnapshot());
      return backgroundSnapshot();
    },

    "scan.start": function () {
      showScanOverlay();
      return { started: true };
    },

    "scan.stop": function () {
      hideScanOverlay();
      return {};
    },

    "satellite.list": function () {
      var eph = global.RC && global.RC.satelliteEphemeris;
      var observer = {
        latitude: location.latitude, longitude: location.longitude, altitude: 42,
        granted: true, source: "gps", accuracy: location.accuracy,
        status: "authorized", fixAt: new Date(Date.now() - 12000).toISOString(), ageSec: 12
      };
      if (!eph) {
        return fallbackSatelliteSnapshot(observer, Date.now());
      }
      var now = Date.now();
      return eph.getSnapshot(satellites, observer, now).then(function (snap) {
        if (!snap || !snap.satellites || !snap.satellites.length) {
          return fallbackSatelliteSnapshot(observer, now);
        }
        var directory;
        if (snap.source === "network") {
          directory = {
            source: "network",
            updatedAt: snap.updatedAt || new Date(now).toISOString(),
            count: satellites.length,
            stale: false, hardStale: false, warning: null
          };
        } else {
          directory = directorySnapshot();
        }
        observer.fixAt = new Date(now - 12000).toISOString();
        return {
          observer: observer,
          catalog: {
            updatedAt: snap.updatedAt,
            source: snap.source,
            stale: !!snap.stale,
            count: snap.count,
            warning: null,
            directory: directory
          },
          satellites: snap.satellites
        };
      }).catch(function () {
        return fallbackSatelliteSnapshot(observer, now);
      });
    },

    "satellite.refresh": function () {
      var eph = global.RC && global.RC.satelliteEphemeris;
      if (!eph) {
        directoryState.warning = "network";
        return {
          status: "cached", updatedAt: null, count: satellites.length,
          stale: true, warning: "network", directory: directorySnapshot()
        };
      }
      return eph.refresh(satelliteIds()).then(function (ep) {
        catalogUpdatedAt = ep.fetchedAt || Date.now();
        directoryUpdatedAt = Date.now();
        directoryState = {
          source: "network", updatedAt: directoryUpdatedAt,
          stale: false, hardStale: false, warning: null
        };
        return {
          status: "network",
          updatedAt: new Date(catalogUpdatedAt).toISOString(),
          count: satellites.length,
          stale: false, warning: null,
          directory: directorySnapshot()
        };
      }).catch(function () {
        directoryState.warning = "network";
        return {
          status: "cached",
          updatedAt: catalogUpdatedAt ? new Date(catalogUpdatedAt).toISOString() : null,
          count: satellites.length,
          stale: true, warning: "network",
          directory: directorySnapshot()
        };
      });
    },

    "satellite.track.start": function (params) {
      var noradId = String((params && params.noradId) || "");
      var eph = global.RC && global.RC.satelliteEphemeris;
      var sat = satellites.filter(function (item) { return String(item.noradId) === noradId; })[0];
      if (!sat) return Promise.reject({ code: "NATIVE_ERROR", message: "暂无可用星历" });
      function resultFromInfo(info) {
        startDemoTracking(noradId, info);
        return {
          noradId: noradId,
          startedAt: new Date(info.aosMs).toISOString(),
          aos: new Date(info.aosMs).toISOString(),
          tca: new Date(info.tcaMs).toISOString(),
          los: new Date(info.losMs).toISOString(),
          maxElev: info.maxElev,
          path: info.path
        };
      }
      if (!eph || typeof eph.trackSnapshot !== "function") {
        return Promise.resolve(resultFromInfo(fallbackSatelliteTrack(sat, Date.now())));
      }
      return eph.trackSnapshot(sat, satelliteObserver(), Date.now()).then(function (info) {
        return resultFromInfo(info);
      }).catch(function () {
        return resultFromInfo(fallbackSatelliteTrack(sat, Date.now()));
      });
    },

    "satellite.track.stop": function () {
      stopDemoTracking();
      return { stopped: true };
    },

    "voice.supportsVoice": function () {
      // 仅音频线链路且外放模式之外支持语音对讲
      return {
        supported: config.aprsLinkMode === "audio" && config.connectionMode !== "speaker"
      };
    },

    "voice.requestPermission": function () {
      return { granted: true };
    },

    "voice.start": function () {
      if (config.aprsLinkMode !== "audio") {
        throw { code: "CAPABILITY_ABSENT", message: "当前连接方式不支持语音对讲，请切换到音频线" };
      }
      clearVoiceTimers();
      pushVoiceState("preparing");
      voiceTimers.push(setTimeout(function () { pushVoiceState("tx"); }, 240));
      return {};
    },

    "voice.stop": function () {
      clearVoiceTimers();
      pushVoiceState("draining");
      voiceTimers.push(setTimeout(function () { pushVoiceState("idle"); }, 320));
      return {};
    },

    "voice.cancel": function () {
      clearVoiceTimers();
      pushVoiceState("idle");
      return {};
    },

    "voice.onState": function () {
      return {};
    },

    "ui.setActiveTab": function () {
      return {};
    },

    "map.settings.get": function () {
      startDemoTileProgress();
      return mapSettingsSnapshot();
    },

    "map.settings.set": function (params) {
      params = params || {};
      var structural = false;
      if (typeof params.activeProvider === "string") {
        var active = params.activeProvider;
        if (active === "grid" || active === "overview" || active === "online" ||
            active.indexOf("custom:") === 0) {
          mapSettings.activeProvider = active;
          structural = true;
        }
      }
      if (params.provider === "tianditu" && typeof params.enabled === "boolean") {
        mapSettings.tiandituEnabled = params.enabled;
        if (!params.enabled && mapSettings.activeProvider === "online") mapSettings.activeProvider = "grid";
        structural = true;
      }
      if (typeof params.key === "string" && params.key.trim()) {
        mapSettings.hasKey = true;
        structural = true;
      }
      if (params.provider === "tianditu" && typeof params.offlineEnabled === "boolean") {
        mapSettings.offlineEnabled = params.offlineEnabled;
        structural = true;
      }
      if (typeof params.mapViewport === "string") {
        mapSettings.mapViewport = params.mapViewport;
        try {
          window.localStorage.setItem("rc.map.viewport.mock", params.mapViewport);
        } catch (e) { /* 演示台忽略 */ }
      }
      if (typeof params.customLabelsVisible === "boolean") {
        mapSettings.customLabelsVisible = params.customLabelsVisible;
        try {
          window.localStorage.setItem("rc.map.labelsVisible.mock",
            params.customLabelsVisible ? "1" : "0");
        } catch (e) { /* 演示台忽略 */ }
      }

      // 自定义图源动作：save / delete / setEnabled / setOfflineEnabled
      var action = params.customAction;
      if (action === "save") {
        var input = params.source || {};
        var existing = input.id ? customMapSourceById(input.id) : null;
        var name = validateCustomName(input.name, existing ? existing.id : "");
        var url = validateCustomUrl(input.urlTemplate);
        var labelUrl = validateOptionalCustomUrl(input.labelUrlTemplate);
        var datum = validateCustomDatum(input.datum == null || input.datum === "" ? "wgs84" : input.datum);
        var urlChanged = !existing || existing.urlTemplate !== url ||
          (existing.labelUrlTemplate || "") !== labelUrl;
        var validatedUrl = String(params.validatedUrl || "").trim();
        var validatedLabelUrl = String(params.validatedLabelUrl || "").trim();
        var validated = (validatedUrl === url && validatedLabelUrl === labelUrl) ||
          (!urlChanged && existing && existing.validatedAt &&
            existing.validatedUrl === url && (existing.validatedLabelUrl || "") === labelUrl);
        var source = existing || {
          id: "custom:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          enabled: false,
          offlineEnabled: false
        };
        source.name = name;
        source.urlTemplate = url;
        source.labelUrlTemplate = labelUrl;
        source.datum = datum;
        source.validatedAt = validated ? Date.now() : 0;
        source.validatedUrl = validated ? url : "";
        source.validatedLabelUrl = validated ? labelUrl : "";
        if (urlChanged) source.enabled = false;
        if (!existing) customMapSources.push(source);
        saveCustomMapSources();
        structural = true;
      } else if (action === "delete") {
        var target = customMapSourceById(params.providerId);
        if (target) {
          offlineRegions.forEach(function (region) {
            if (region.provider === target.id) {
              offlineStopTimer(region.id);
              if (offlineActiveId === region.id) offlineActiveId = null;
            }
          });
          offlineRegions = offlineRegions.filter(function (region) { return region.provider !== target.id; });
          customMapSources = customMapSources.filter(function (item) { return item.id !== target.id; });
          if (mapSettings.activeProvider === target.id) mapSettings.activeProvider = "grid";
          saveCustomMapSources();
          offlinePump();
          structural = true;
        }
      } else if (action === "setEnabled") {
        var item = customMapSourceById(params.providerId);
        if (!item) throw { code: "INVALID_PARAM", message: "图源不存在" };
        if (params.enabled && !item.validatedAt) {
          throw { code: "INVALID_PARAM", message: "请先通过测试连接" };
        }
        item.enabled = !!params.enabled;
        if (!item.enabled && mapSettings.activeProvider === item.id) mapSettings.activeProvider = "grid";
        saveCustomMapSources();
        structural = true;
      } else if (action === "setOfflineEnabled") {
        var offlineItem = customMapSourceById(params.providerId);
        if (!offlineItem) throw { code: "INVALID_PARAM", message: "图源不存在" };
        if (params.offlineEnabled && !offlineItem.enabled) {
          throw { code: "INVALID_PARAM", message: "请先启用该图源" };
        }
        offlineItem.offlineEnabled = !!params.offlineEnabled;
        saveCustomMapSources();
        structural = true;
      }

      try {
        window.localStorage.setItem("rc.map.activeProvider.mock", mapSettings.activeProvider);
      } catch (e) { /* 演示台忽略 */ }
      var snapshot = mapSettingsSnapshot();
      if (structural) push("map.onSettingsChanged", snapshot);
      return snapshot;
    },

    "map.provider.test": function (params) {
      params = params || {};
      if (params.provider === "custom") {
        var url = "";
        var labelUrl = "";
        try {
          url = validateCustomUrl(params.urlTemplate);
          labelUrl = validateOptionalCustomUrl(params.labelUrlTemplate);
        } catch (err) {
          return { ok: false, provider: "custom", error: err.message || "invalid_url" };
        }
        var tested = customMapSourceById(params.customId);
        if (tested && tested.urlTemplate === url &&
            (tested.labelUrlTemplate || "") === labelUrl) {
          tested.validatedAt = Date.now();
          tested.validatedUrl = url;
          tested.validatedLabelUrl = labelUrl;
          saveCustomMapSources();
        }
        return { ok: true, latencyMs: 120, provider: "custom" };
      }
      return { ok: true, latencyMs: 120, provider: "tianditu" };
    },

    "map.approval.get": function () {
      return {
        available: true,
        approvalNumber: "GS（2026）4921号",
        approvalDescription: "甲测资字 11110974",
        fetchedAt: Date.now(),
        stale: false
      };
    },

    "map.cache.regions": function (params) {
      params = params || {};
      var key = params.parentCode || "";
      return { provider: params.provider || "tianditu", items: offlineAdminTree[key] || [] };
    },

    "map.cache.estimate": function (params) {
      return offlineEstimate(params || {});
    },

    "map.cache.download": function (params) {
      params = params || {};
      var provider = params.provider || "tianditu";
      // 与原生一致：开关即授权声明，下载不再要求额外 authorized 参数
      if (!providerOfflineEnabled(provider)) {
        throw { code: "PERMISSION_DENIED", message: "离线地图未开启" };
      }
      if (provider !== "tianditu" && !customMapSourceById(provider)) {
        throw { code: "INVALID_PARAM", message: "图源不存在" };
      }
      var estimate = offlineEstimate(params);
      if (estimate.blocked) {
        throw { code: "INVALID_PARAM", message: "超过单次上限" };
      }
      var layers = providerLayers(provider, params.layers);
      var bbox = params.bbox || offlineRegionBBox(params.regionCode);
      var regionCode = params.regionCode || "";
      var existing = offlineFindReusable(provider, regionCode, bbox, params.minZoom, params.maxZoom, layers);
      if (existing) {
        if (existing.status !== "running" && existing.status !== "queued" &&
            existing.status !== "completed") {
          existing.status = "queued";
          offlinePump();
        }
        return {
          regionId: existing.id,
          provider: provider,
          tiles: existing.tiles,
          bytes: estimate.bytes,
          queued: existing.status === "queued",
          reused: true
        };
      }
      var perLevel = {};
      for (var z = params.minZoom; z <= params.maxZoom; z++) {
        perLevel[z] = offlineTilesPerLayer(bbox, z, z) * layers.length;
      }
      var tiles = 0;
      Object.keys(perLevel).forEach(function (key) { tiles += perLevel[key]; });
      var region = {
        id: "demo-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        provider: provider,
        regionCode: regionCode || null,
        name: params.regionName || "",
        bbox: bbox,
        minZoom: params.minZoom,
        maxZoom: params.maxZoom,
        layers: layers,
        tiles: tiles,
        bytes: 0,
        done: 0,
        status: "queued",
        createdAt: Date.now(),
        authorizedAt: Date.now(),
        levels: Object.keys(perLevel).map(function (key) {
          return { z: Number(key), total: perLevel[key], done: 0 };
        }).sort(function (a, b) { return a.z - b.z; })
      };
      var queued = !!offlineActiveId;
      offlineRegions.push(region);
      offlinePump();
      return {
        regionId: region.id,
        provider: provider,
        tiles: region.tiles,
        bytes: estimate.bytes,
        queued: queued
      };
    },

    "map.cache.resume": function (params) {
      params = params || {};
      var region = offlineRegions.find(function (item) { return item.id === params.regionId; });
      if (!region) throw { code: "INVALID_PARAM", message: "区域不存在" };
      if (!providerOfflineEnabled(region.provider)) {
        throw { code: "PERMISSION_DENIED", message: "离线地图未开启" };
      }
      region.status = "queued";
      offlinePump();
      return { regionId: region.id };
    },

    "map.cache.cancel": function (params) {
      params = params || {};
      var region = offlineRegions.find(function (item) { return item.id === params.regionId; });
      if (region) {
        offlineStopTimer(region.id);
        if (offlineActiveId === region.id) offlineActiveId = null;
        region.status = "cancelled";
        push("map.cache.onProgress", {
          regionId: region.id,
          provider: region.provider,
          done: region.done,
          total: region.tiles,
          bytes: region.bytes,
          status: "cancelled",
          rate: 0,
          remainingToday: offlineRemainingToday(region.provider, region.layers),
          levels: region.levels
        });
        offlinePump();
      }
      return { regionId: params.regionId };
    },

    "map.cache.list": function (params) {
      params = params || {};
      var provider = params.provider || "";
      var regions = provider
        ? offlineRegions.filter(function (item) { return item.provider === provider; })
        : offlineRegions;
      return {
        regions: regions.map(offlineRegionPayload),
        totalBytes: regions.reduce(function (sum, item) { return sum + item.bytes; }, 0),
        capacityBytes: 50 * 1024 * 1024 * 1024,
        freeBytes: 108 * 1024 * 1024 * 1024,
        safetyLineBytes: 12 * 1024 * 1024 * 1024,
        dailyBudget: offlineQuota.budget,
        quota: offlineQuotaPayload(provider || "tianditu")
      };
    },

    "map.cache.delete": function (params) {
      params = params || {};
      offlineStopTimer(params.regionId);
      if (offlineActiveId === params.regionId) offlineActiveId = null;
      offlineRegions = offlineRegions.filter(function (item) { return item.id !== params.regionId; });
      offlinePump();
      return { regionId: params.regionId };
    },

    "map.cache.clear": function (params) {
      params = params || {};
      var provider = params.provider || "";
      offlineRegions.forEach(function (item) {
        if (!provider || item.provider === provider) offlineStopTimer(item.id);
      });
      if (!provider) {
        offlineRegions = [];
        offlineActiveId = null;
      } else {
        var removedActive = offlineRegions.some(function (item) { return item.id === offlineActiveId && item.provider === provider; });
        offlineRegions = offlineRegions.filter(function (item) { return item.provider !== provider; });
        if (removedActive) offlineActiveId = null;
        offlinePump();
      }
      return { cleared: true, provider: provider };
    },

    "map.cache.quota": function (params) {
      return offlineQuotaPayload(params && params.provider);
    },

    "map.cache.setQuota": function (params) {
      offlineQuota.budget = params.dailyBudget;
      return { dailyBudget: offlineQuota.budget };
    },

    "location.getLast": function () {
      return Object.assign({
        callsign: config.ssid > 0 ? config.myCallsign + "-" + config.ssid : config.myCallsign
      }, location);
    },

    "location.setSmartBeaconing": function (params) {
      location.smartBeaconing = !!params.enabled;
      config.smartBeaconing = location.smartBeaconing;
      return { smartBeaconing: location.smartBeaconing };
    },

    "location.sendPositionReport": function (params) {
      requireGatewaySend();
      // 与原生一致：私聊会话传对方呼号，广播频道群发
      var target = String((params && params.addressee) || "ALL").trim() || "ALL";
      var message = msg(
        "tx",
        "Position: " + location.latitude.toFixed(4) + ", " + location.longitude.toFixed(4),
        config.myCallsign + "-" + config.ssid,
        target.toUpperCase() === "ALL" ? "acked" : "awaitingAck",
        new Date(),
        "position",
        target,
        "radiochat",
        currentVia()
      );
      messages.push(message);
      if (target.toUpperCase() === "ALL") progressStatus(message);
      else progressDirectStatus(message);
      return { message: message };
    },

    "location.sendBeacon": function () {
      // 手动标准信标：不生成会话消息，只模拟一次发射结果
      requireGatewaySend();
      if (!location.granted) {
        throw { code: "PERMISSION_DENIED", message: "定位不可用" };
      }
      return {
        sent: true,
        latitude: location.latitude,
        longitude: location.longitude,
        timestamp: new Date().toISOString(),
        online: !!config.sendPositionOnline
      };
    },

    "signal.list": function (params) {
      var limit = Math.min(Math.max(parseInt((params && params.limit) || 200, 10) || 200, 1), 1000);
      var before = params && params.before ? new Date(params.before).getTime() : null;
      var items = signalRecords
        .filter(function (item) {
          return before == null || new Date(item.timestamp).getTime() < before;
        })
        .slice()
        .sort(function (a, b) {
          return new Date(b.timestamp) - new Date(a.timestamp);
        })
        .slice(0, limit);
      return { items: items, total: signalRecords.length };
    },

    "signal.clear": function () {
      var cleared = signalRecords.length;
      signalRecords = [];
      return { cleared: cleared };
    },

    "aprs.deviceId.get": function () {
      if (!aprsDeviceIdCached || !RC.aprsDevices) {
        return { source: "none", data: null, updatedAt: null, count: 0 };
      }
      return {
        source: "cache",
        data: RC.aprsDevices.bundled,
        updatedAt: aprsDeviceIdUpdatedAt || null,
        count: (RC.aprsDevices.status() || {}).count || 0
      };
    },

    "aprs.deviceId.refresh": function () {
      aprsDeviceIdCached = true;
      aprsDeviceIdUpdatedAt = new Date().toISOString();
      return {
        updated: true,
        updatedAt: aprsDeviceIdUpdatedAt,
        count: (RC.aprsDevices && RC.aprsDevices.status && RC.aprsDevices.status().count) || 0
      };
    },

    "i18n.getLanguage": function () {
      return { language: config.language };
    },

    "i18n.setLanguage": function (params) {
      config.language = params.language;
      return { language: config.language };
    },

    "legal.getState": function () {
      return eulaSnapshot();
    },

    "legal.accept": function (params) {
      if (params.version !== EULA_VERSION) {
        var error = new Error("协议版本已更新");
        error.code = "INVALID_PARAM";
        throw error;
      }
      eulaRecord = {
        version: EULA_VERSION,
        acceptedAt: new Date().toISOString()
      };
      saveEulaRecord();
      return eulaSnapshot();
    },

    "legal.withdraw": function () {
      eulaRecord = null;
      saveEulaRecord();
      return eulaSnapshot();
    },

    "log.write": function (params) {
      return { level: params.level };
    }
  };

  /** 消息状态推进：pending → encoding → transmitting → sent → acked/failed */
  /** 定向消息：发射后进入 awaitingAck，模拟递增重传（30→60→90→120 压缩成 2s），最后 acked/failed */
  function progressDirectStatus(message) {
    setTimeout(function () {
      message.status = "encoding";
      push("chat.onStatus", { id: message.id, status: "encoding", retryCount: 0 });
    }, 220);
    setTimeout(function () {
      message.status = "transmitting";
      push("chat.onStatus", { id: message.id, status: "transmitting", retryCount: 0 });
    }, 520);
    setTimeout(function () {
      message.status = "awaitingAck";
      push("chat.onStatus", { id: message.id, status: "awaitingAck", retryCount: 0 });
    }, 1500);

    var retries = 0;
    var timer = setInterval(function () {
      retries += 1;
      message.retryCount = retries;
      message.status = "awaitingAck";
      push("chat.onStatus", { id: message.id, status: "awaitingAck", retryCount: retries });
      if (retries >= 5) {
        clearInterval(timer);
        // 演示：70% 收到确认，30% 失败
        message.status = Math.random() > 0.3 ? "acked" : "failed";
        push("chat.onStatus", {
          id: message.id,
          status: message.status,
          retryCount: retries
        });
      }
    }, 2000);
  }

  function progressStatus(message) {
    var steps = [
      { after: 220, status: "encoding" },
      { after: 520, status: "transmitting" },
      { after: 1500, status: "sent" }
    ];
    steps.forEach(function (step) {
      setTimeout(function () {
        message.status = step.status;
        push("chat.onStatus", { id: message.id, status: step.status });
      }, step.after);
    });
  }

  function keepByAge(iso, range) {
    var months = range === "1m" ? 1 : range === "3m" ? 3 : range === "6m" ? 6 : 0;
    if (!months) return true;
    var cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    return new Date(iso) >= cutoff;
  }

  // ---------------------------------------------------------------
  // 传输通道：接收 Web 请求 → 延时回包
  // ---------------------------------------------------------------

  function transport(message) {
    // 未同意协议时模拟原生门禁：写操作直接拒绝，读方法与 legal.* 放行
    if (!eulaSnapshot().accepted && isEulaGated(message.method)) {
      callbackResolve({
        requestId: message.requestId,
        ok: false,
        error: { code: "EULA_REQUIRED", message: "请先阅读并同意用户协议" }
      });
      return;
    }
    var impl = IMPL[message.method];
    if (!impl) {
      callbackResolve({
        requestId: message.requestId,
        ok: false,
        error: { code: "METHOD_NOT_ALLOWED", message: "原生未实现该方法" }
      });
      return;
    }
    var delay = LATENCY[0] + Math.random() * (LATENCY[1] - LATENCY[0]);
    setTimeout(function () {
      try {
        var data = impl(message.params || {}, message.requestId);
        if (data && typeof data.then === "function") {
          data.then(function (resolved) {
            callbackResolve({ requestId: message.requestId, ok: true, data: resolved });
          }, function (err) {
            callbackResolve({
              requestId: message.requestId,
              ok: false,
              error: {
                code: (err && err.code) || "NATIVE_ERROR",
                message: (err && err.message) || "原生层执行失败"
              }
            });
          });
          return;
        }
        callbackResolve({ requestId: message.requestId, ok: true, data: data });
      } catch (err) {
        callbackResolve({
          requestId: message.requestId,
          ok: false,
          error: {
            code: err.code || "NATIVE_ERROR",
            message: err.message || "原生层执行失败"
          }
        });
      }
    }, delay);
  }

  function localizeDemoFixtures() {
    if (config.language !== "en") return;
    config.myNickname = translateFixtureText(config.myNickname);
    [messages, signalRecords, contacts, stations, phrases, deviceInputs, deviceOutputs, satellites, cwMessages]
      .forEach(function (list) {
        if (!Array.isArray(list)) return;
        list.forEach(function (item) { translateFixtureDeep(item); });
      });
  }
  localizeDemoFixtures();

  RC.mockNative = {
    desktopLock: desktopLockMock,
    desktopDevice: desktopDeviceMock,
    attach: function (resolveFn, eventFn) {
      callbackResolve = resolveFn;
      callbackEvent = eventFn;
      startInboundTicker();
    },
    setLanguage: function (lang) {
      if (lang === "en" || lang === "zh-Hans") config.language = lang;
    },
    transport: transport,
    snapshot: function () {
      return { config: config, messages: messages, stations: stations, location: location };
    },
    resetEula: resetEula,
    bumpEulaVersion: bumpEulaVersion,
    // ---- 演示触发入口（对应真实环境中原生主动推送） ----
    /** 模拟射频收到一帧可识别信号：写入消息记录并推送 signal.onRecord */
    simulateSignal: function () {
      var samples = [
        {
          source: "tx", kind: "text", from: "BI1STF-7", to: "ALL",
          path: "WIDE1-1,WIDE2-1",
          summary: "73 DE BI1STF",
          raw: "BI1STF-7>APRS,WIDE1-1,WIDE2-1::ALL      :73 DE BI1STF{04540"
        },
        {
          source: "rf", kind: "position", from: "BI1STF-9", to: "APRS",
          path: "WIDE1-1*,WIDE2-1",
          summary: "位置 39.9242, 116.5148 · 朝阳北路",
          raw: "BI1STF-9>APRS,WIDE1-1*,WIDE2-1:!3955.45N/11630.89E>朝阳北路"
        },
        {
          source: "rf", kind: "text", from: "BI1STF-14", to: "BI1STF-7",
          path: "WIDE1-1*",
          summary: "新台站加入，守听中",
          raw: "BI1STF-14>APRS,WIDE1-1*::BI1STF-7 :新台站加入，守听中{04537"
        },
        {
          source: "rf", kind: "position", from: "BI1STF-7", to: "APRS",
          path: "WIDE1-1,WIDE2-1",
          summary: "位置 39.9580, 116.4720 · Hiking",
          raw: "BI1STF-7>APRS,WIDE1-1,WIDE2-1:!3957.48N/11628.32E>Hiking",
          relayed: true
        },
        {
          source: "tx", kind: "position", from: "BI1STF-7", to: "APRS",
          path: "BI1STF-7*,WIDE2-1",
          summary: "位置 22.3117, 114.1717 · Hiking",
          raw: "BI1STF-7>APRS,BI1STF-7*,WIDE2-1:!3957.48N/11628.32E>Hiking",
          relayed: true
        },
        {
          source: "rf", kind: "status", from: "BI1STF-1", to: "APRS",
          path: "WIDE2-1",
          summary: "状态：链路正常",
          raw: "BI1STF-1>APRS,WIDE2-1:>链路正常"
        }
      ];
      var pick = samples[Math.floor(Math.random() * samples.length)];
      return appendSignalRecord({
        id: nextSignalId(),
        timestamp: new Date().toISOString(),
        source: pick.source,
        kind: pick.kind,
        from: pick.from,
        to: pick.to,
        path: pick.path,
        summary: translateFixtureText(pick.summary),
        raw: translateFixtureText(pick.raw),
        relayed: !!pick.relayed
      });
    },
    simulateInboundMessage: function () {
      var message = msg("rx", translateFixtureText("应答：信号 59，QTH 已在 APRS 上报"), "BI1STF", "sent", new Date(), "text", "ALL", "radiochat");
      messages.push(message);
      return message;
    },
    /** 官网嵌入演示用：按官网事件生成一条入站消息并立即推送 */
    simulateSiteMessage: function (params) {
      var input = params || {};
      var message = msg(
        "rx",
        input.text || "QSL 73 DE BI1STF",
        input.callsign || "BI1STF",
        "sent",
        new Date(),
        "text",
        input.addressee || "ALL",
        input.origin || "radiochat"
      );
      messages.push(message);
      push("chat.onMessage", { message: message });
      return message;
    },
    /** 模拟一条发给本机的私聊（用于验证未读角标与私聊会话） */
    simulateDirectMessage: function () {
      var message = msg(
        "rx",
        translateFixtureText("私聊：收到请回 73"),
        "BI1STF",
        "acked",
        new Date(),
        "text",
        config.myCallsign + "-" + config.ssid,
        "radiochat"
      );
      messages.push(message);
      return message;
    },
    simulateDisconnect: function () {
      config.connectionMode = "off";
      config.listening = false;
      return {
        connectionMode: "off",
        connected: false,
        rxPortUID: config.rxPortUID,
        txPortUID: config.txPortUID,
        pttPortUID: config.pttPortUID
      };
    },
    simulateReconnect: function () {
      config.connectionMode = modeOf(config.rxPortUID);
      config.listening = true;
      return {
        connectionMode: config.connectionMode,
        connected: true,
        rxPortUID: config.rxPortUID,
        txPortUID: config.txPortUID,
        pttPortUID: config.pttPortUID
      };
    },
    // ---- 地图离线缓存（演示用：真实清理由地图模块自己的清理页实现） ----
    // ---- 桌面远程瓦片：由手机端缓存提供，未命中才取上游 ----
    // 演示占位：PC 上传图片到手机后的暂存入口（真实实现走 media.stageImage + /upload）
    stageImage: function (params) {
      return IMPL.stageImage(params);
    },
    tileFor: function (params) {
      var provider = (params && params.provider) || "tianditu";
      var layer = (params && params.layer) || "tile";
      var key = provider + "/" + layer + "/" + params.z + "/" + params.x + "/" + params.y;
      var cached = !!tileCache[key];
      if (cached) {
        tileStats.hits += 1;
      } else {
        tileCache[key] = true;
        tileStats.misses += 1;
        demoCounts.mapTiles += 1;
      }
      var url;
      if (provider === "online" || provider === "tianditu") {
        // 演示副本：在线底图直接使用高德瓦片
        url = amapTileUrl(params.z, params.x, params.y);
      } else if (params && params.urlTemplate) {
        // 演示台桌面端：自定义图源直接按模板加载真实瓦片（真机走原生 TileProxy）
        url = String(params.urlTemplate)
          .replace(/\{s\}/g, String(((params.x + params.y) % 4) + 1))
          .replace(/\{z\}/g, String(params.z))
          .replace(/\{x\}/g, String(params.x))
          .replace(/\{y\}/g, String(params.y));
      } else {
        url = tileSVG(params.z, params.x, params.y);
      }
      return {
        url: url,
        cached: cached,
        stats: { hits: tileStats.hits, misses: tileStats.misses, cached: Object.keys(tileCache).length }
      };
    },

    tileStats: function () {
      return { hits: tileStats.hits, misses: tileStats.misses, cached: Object.keys(tileCache).length };
    },

    mapCacheSnapshot: function () {
      return { tiles: demoCounts.mapTiles, region: translateFixtureText("北京朝阳 · 12–16 级") };
    },
    clearMapCache: function () {
      var cleared = demoCounts.mapTiles;
      demoCounts.mapTiles = 0;
      return cleared;
    },
    /** 演示页控制台可调用：text / url / rcqr1 / unsupported / cancel / permission */
    simulateScan: function (scenario) { emitScanScenario(scenario || "text"); },
    simulateCwReceive: function (text, lowConfidence) {
      cwLive = {
        text: text || "CQ DE BI1STF",
        lowConfidence: lowConfidence || [3],
        wpm: cwSettings.txWpm,
        toneHz: cwSettings.toneHz,
        confidence: 0.55
      };
      push("cw.onLive", {
        text: cwLive.text,
        active: true,
        wpm: cwLive.wpm,
        toneHz: cwLive.toneHz,
        confidence: cwLive.confidence,
        lowConfidence: cwLive.lowConfidence
      });
      var message = {
        id: "cw-" + Math.random().toString(36).slice(2, 9),
        content: cwLive.text,
        direction: "rx",
        status: "received",
        timestamp: new Date().toISOString(),
        lowConfidence: cwLive.lowConfidence
      };
      cwMessages.push(message);
      if (!cwVisible) {
        cwUnreadCount += 1;
        push("cw.onUnread", { count: cwUnreadCount });
      }
      setTimeout(function () { push("cw.onMessage", { message: message }); }, 600);
      return message;
    },
    push: push
  };

  RC.mockNative.recomputeSize = recomputeSize;
  recomputeSize();
})(window);
