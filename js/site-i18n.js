/* ============================================================
 * RadioChat 官网 · 中英文案
 * 所有界面文案集中在本文件，与演示页共享同一套语言标识：
 *   zh-Hans（简体中文） / en（English）
 * ============================================================ */

(function (global) {
  var STRINGS = {
    "zh-Hans": {
      "meta.title": "RadioChat · 让每一台对讲机成为智能终端",
      "meta.description": "RadioChat 是面向业余无线电玩家的本地通信新玩具，支持 APRS 文字与位置、智能信标、离线地图、卫星过境追踪与桌面端远程界面。",

      "nav.features": "核心功能",
      "nav.demo": "在线演示",
      "nav.download": "下载",
      "nav.lang.aria": "切换界面语言",
      "nav.theme.toLight": "切换到浅色样式",
      "nav.theme.toDark": "切换到深色样式",
      "nav.theme.light": "浅色",
      "nav.theme.dark": "深色",

      "hero.badge": "业余无线电 · APRS · 智能信标 · 离线地图",
      "hero.title": "让每一台对讲机<br /><span class=\"title-highlight\">成为智能通信终端</span>",
      "hero.desc": "RadioChat 用一根 K 型音频线、蓝牙链路或 KISS TNC，把文字与位置送进你已有的对讲机。无需蜂窝网络、无需改装硬件，在真实空口上建立可靠的本地通信。",
      "hero.cta.demo": "体验在线演示",
      "hero.cta.download": "软件下载 · 敬请期待",
      "hero.stat.offline.title": "本地运行",
      "hero.stat.offline.desc": "消息与设置保存在本机，不依赖云端服务",
      "hero.stat.air.title": "标准空口",
      "hero.stat.air.desc": "APRS / AX.25 · AFSK 1200 bps",
      "hero.stat.link.title": "多链路",
      "hero.stat.link.desc": "音频线 / KISS TNC / 泉盛 BLE / 网关",
      "hero.visual.brand": "RADIOCHAT",
      "hero.visual.freq.label": "守听频点",
      "hero.visual.freq.value": "145.825",
      "hero.visual.freq.unit": "MHz",
      "hero.visual.status": "守听中",
      "hero.visual.card1.title": "APRS-IS",
      "hero.visual.card1.desc": "在线网关已连接",
      "hero.visual.card2.title": "AFSK 1200",
      "hero.visual.card2.desc": "Bell 202 · AX.25",
      "hero.visual.card3.title": "BI1STF-7",
      "hero.visual.card3.desc": "本台信标 · 已上报",
      "hero.visual.wave": "实时音频波形",
      "hero.visual.packet": "BI1STF-7>APRS,WIDE1-1,WIDE2-1:!3955.36N/11630.71E>朝阳大悦城",

      "features.eyebrow": "CORE CAPABILITIES",
      "features.title": "一套完整的无线电通信台",
      "features.desc": "从空口协议到 IM 式聊天界面，从手台音频线到 PC 远程操作，RadioChat 把业余无线电常用能力装进同一套应用。",
      "feature.aprs.title": "APRS 文字与位置",
      "feature.aprs.desc": "标准 AX.25 / APRS 报文收发，支持中文长消息自动分片、定向私聊、确认重发与原始报文查看。",
      "feature.beacon.title": "智能信标",
      "feature.beacon.desc": "按速度、转向角度与时间间隔自动上报位置，内置徒步、骑行、自驾预设与固定间隔模式。",
      "feature.map.title": "离线地图与轨迹",
      "feature.map.desc": "离线瓦片、台站筛选、轨迹回放与在线图层，无蜂窝信号时也能掌握队伍位置。",
      "feature.satellite.title": "卫星过境追踪",
      "feature.satellite.desc": "内置业余卫星目录与过境预报，提供方位俯仰、多普勒频移与指向罗盘辅助。",
      "feature.igate.title": "APRS-IS 网关",
      "feature.igate.desc": "开启 iGate 后把射频帧转发到互联网，也能把在线台站与消息带回本地频道。",
      "feature.tnc.title": "KISS TNC 与泉盛 BLE",
      "feature.tnc.desc": "支持 USB / 蓝牙 KISS TNC 与泉盛 UV-K 系列 BLE 固件，直接走数字链路收发 APRS。",
      "feature.digi.title": "数字中继转发",
      "feature.digi.desc": "按最大跳数、路径与正则过滤规则进行 WIDE1-1 / WIDE2-1 转发，并统计链路计数。",
      "feature.desktop.title": "桌面端远程界面",
      "feature.desktop.desc": "手机开启远程访问后，在 PC 浏览器里以大屏布局收发消息、查看地图与操作设置。",
      "feature.local.title": "本地优先与隐私",
      "feature.local.desc": "消息、联系人、台站与设置全部保存在本机，运行期零云端依赖，离线同样可用。",

      "demo.eyebrow": "EVENT-DRIVEN",
      "demo.title": "事件驱动，界面实时响应",
      "demo.desc": "RadioChat 采用事件驱动架构：消息、定位、设备状态与协同操作都以事件推送，界面即时响应。下方在线演示循环呈现移动端与桌面端的事件效果；深浅样式与中英文可随时切换。",
      "demo.console.title": "演示事件流",
      "demo.console.min": "最小化",
      "demo.console.max": "展开",
      "demo.console.close": "关闭",
      "demo.console.reopen": "显示演示事件流",
      "demo.pause": "暂停事件",
      "demo.resume": "继续事件",
      "demo.waiting": "等待演示页就绪…",
      "demo.theme.label": "演示样式",
      "demo.theme.light": "浅色",
      "demo.theme.dark": "深色",
      "demo.badge.live": "实时事件循环",
      "demo.badge.mobile": "iOS / Android 共用界面",
      "demo.badge.desktop": "PC 浏览器远程界面",
      "demo.mobile.title": "移动端 · 握在手里的电台控制台",
      "demo.mobile.desc": "IM 式聊天、APRS 地图、卫星过境与智能信标共用同一套 Web 页面，由 iOS WKWebView 与 Android WebView 原生承载。",
      "demo.mobile.tag1": "APRS 会话",
      "demo.mobile.tag2": "地图台站",
      "demo.mobile.tag3": "卫星助手",
      "demo.desktop.title": "桌面端 · 大屏远程操作",
      "demo.desktop.desc": "PC 浏览器远程接入手机端，三栏布局同时呈现在线台站地图、消息流与手机预览，键盘输入更高效。",
      "demo.desktop.tag1": "三栏工作台",
      "demo.desktop.tag2": "大屏地图",
      "demo.desktop.tag3": "手机预览",
      "demo.iframe.mobile.title": "RadioChat 移动端演示页",
      "demo.iframe.desktop.title": "RadioChat 桌面端演示页",
      "demo.log.title": "事件记录",
      "demo.log.hint": "循环模拟 APRS 收发、定位与界面动作",
      "demo.status.ready": "演示页已连接",
      "demo.status.connecting": "正在等待演示页…",
      "demo.status.paused": "事件循环已暂停",
      "demo.log.mobile": "移动端",
      "demo.log.desktop": "桌面端",
      "demo.log.system": "系统",
      "demo.boot": "实时演示已就绪",

      "events.mobile.open_chat": "切换到会话频道",
      "events.mobile.inbound": "收到一条新的 APRS 消息",
      "events.mobile.send": "发送报文：73 DE BI1STF",
      "events.mobile.map": "打开 APRS 台站地图",
      "events.mobile.location": "推送 GPS 定位更新",
      
      "events.mobile.satellite": "浏览业余卫星过境",
      "events.mobile.contacts": "查看通讯录与名片",
      "events.mobile.settings": "打开设置中心",
      "events.mobile.disconnect": "模拟电台链路断开",
      "events.mobile.reconnect": "恢复电台链路连接",
      "events.desktop.open_chat": "切换到会话工作台",
      "events.desktop.inbound": "收到一条新的 APRS 消息",
      "events.desktop.send": "从桌面端发送：QSL 73",
      "events.desktop.contacts": "查看通讯录列表",
      "events.desktop.map": "打开在线台站地图",
      "events.desktop.location": "定位更新，地图跟随移动",
      "events.desktop.satellite": "查看卫星过境与多普勒",
      "events.desktop.skin_paper": "切换桌面视觉风格：纸感",
      "events.desktop.settings": "打开桌面端设置",
      "events.desktop.skin_instrument": "切换桌面视觉风格：仪表",

      "download.eyebrow": "DOWNLOAD",
      "download.title": "软件下载 · 敬请期待",
      "download.desc": "iOS、Android 与桌面端正在打磨中，发布后将在此提供下载入口。",
      "download.ios.name": "iOS",
      "download.ios.meta": "App Store · 即将上线",
      "download.android.name": "Android",
      "download.android.meta": "APK · 即将上线",
      "download.pc.name": "桌面端",
      "download.pc.meta": "PC 浏览器远程界面 · 敬请期待",
      "download.soon": "敬请期待",

      "footer.tagline": "为业余无线电玩家打造的新玩具",
      "footer.contact": "BI1STF",
      "footer.rights": "© 2026 RadioChat"
    },

    "en": {
      "meta.title": "RadioChat · Turn Every Radio into a Smart Terminal",
      "meta.description": "RadioChat is a local-first new toy for amateur radio operators, with APRS messaging and positions, SmartBeaconing, offline maps, satellite pass tracking and a desktop remote UI.",

      "nav.features": "Features",
      "nav.demo": "Live Demo",
      "nav.download": "Download",
      "nav.lang.aria": "Switch interface language",
      "nav.theme.toLight": "Switch to light style",
      "nav.theme.toDark": "Switch to dark style",
      "nav.theme.light": "Light",
      "nav.theme.dark": "Dark",

      "hero.badge": "AMATEUR RADIO · APRS · SMART BEACON · OFFLINE MAPS",
      "hero.title": "Turn every radio<br /><span class=\"title-highlight\">into a smart terminal</span>",
      "hero.desc": "RadioChat connects your existing radio through a K-type audio cable, Bluetooth link or KISS TNC, sending text and positions over the real air. No cellular network, no hardware mods — just reliable local communication.",
      "hero.cta.demo": "Try the live demo",
      "hero.cta.download": "Download · Coming soon",
      "hero.stat.offline.title": "Local-first",
      "hero.stat.offline.desc": "Messages and settings stay on your device — no cloud dependency",
      "hero.stat.air.title": "Standard air",
      "hero.stat.air.desc": "APRS / AX.25 · AFSK 1200 bps",
      "hero.stat.link.title": "Multiple links",
      "hero.stat.link.desc": "Audio cable / KISS TNC / Quansheng BLE / Gateway",
      "hero.visual.brand": "RADIOCHAT",
      "hero.visual.freq.label": "Listening frequency",
      "hero.visual.freq.value": "145.825",
      "hero.visual.freq.unit": "MHz",
      "hero.visual.status": "Listening",
      "hero.visual.card1.title": "APRS-IS",
      "hero.visual.card1.desc": "Online gateway connected",
      "hero.visual.card2.title": "AFSK 1200",
      "hero.visual.card2.desc": "Bell 202 · AX.25",
      "hero.visual.card3.title": "BI1STF-7",
      "hero.visual.card3.desc": "Beacon reported",
      "hero.visual.wave": "Live audio waveform",
      "hero.visual.packet": "BI1STF-7>APRS,WIDE1-1,WIDE2-1:!3955.36N/11630.71E>Chaoyang Joy City",

      "features.eyebrow": "CORE CAPABILITIES",
      "features.title": "A complete radio communication desk",
      "features.desc": "From air-interface protocols to an IM-style chat UI, from a handheld audio cable to remote PC control — RadioChat brings the essential amateur radio tools into one app.",
      "feature.aprs.title": "APRS text & position",
      "feature.aprs.desc": "Standard AX.25 / APRS packets with automatic UTF-8 fragmentation for long messages, private chats, ack retries and raw frame inspection.",
      "feature.beacon.title": "SmartBeaconing",
      "feature.beacon.desc": "Automatic position reports by speed, turn angle and interval, with hiking, cycling, driving presets and fixed-interval mode.",
      "feature.map.title": "Offline maps & tracks",
      "feature.map.desc": "Offline tiles, station filters, track playback and online layers keep the team visible even without cellular coverage.",
      "feature.satellite.title": "Satellite pass tracking",
      "feature.satellite.desc": "Built-in amateur satellite catalog and pass predictions with azimuth/elevation, Doppler shift and a pointing compass.",
      "feature.igate.title": "APRS-IS gateway",
      "feature.igate.desc": "Enable iGate to forward RF frames to the internet and bring online stations and messages back to the local channel.",
      "feature.tnc.title": "KISS TNC & Quansheng BLE",
      "feature.tnc.desc": "USB / Bluetooth KISS TNC and Quansheng UV-K series BLE firmware support for direct digital APRS links.",
      "feature.digi.title": "Digital digipeater",
      "feature.digi.desc": "WIDE1-1 / WIDE2-1 relaying with hop limits, path rules, regex filters and link counters.",
      "feature.desktop.title": "Desktop remote UI",
      "feature.desktop.desc": "Once remote access is enabled on the phone, use a large-screen layout in a PC browser for messaging, maps and settings.",
      "feature.local.title": "Local-first privacy",
      "feature.local.desc": "Messages, contacts, stations and settings stay on-device with zero runtime cloud dependency — fully usable offline.",

      "demo.eyebrow": "EVENT-DRIVEN",
      "demo.title": "Event-driven, responsive by design",
      "demo.desc": "RadioChat is event-driven: messages, positions, device states and remote actions arrive as events and the UI responds instantly. The live demos below replay real event flows on mobile and desktop; light/dark style and Chinese/English can be switched at any time.",
      "demo.console.title": "Demo events",
      "demo.console.min": "Minimize",
      "demo.console.max": "Expand",
      "demo.console.close": "Close",
      "demo.console.reopen": "Show demo events",
      "demo.pause": "Pause events",
      "demo.resume": "Resume events",
      "demo.waiting": "Waiting for demo pages…",
      "demo.theme.label": "Demo style",
      "demo.theme.light": "Light",
      "demo.theme.dark": "Dark",
      "demo.badge.live": "Live event loop",
      "demo.badge.mobile": "Shared iOS / Android UI",
      "demo.badge.desktop": "PC browser remote UI",
      "demo.mobile.title": "Mobile · your radio console in hand",
      "demo.mobile.desc": "IM-style chat, APRS map, satellite passes and SmartBeaconing share one Web page, hosted natively by iOS WKWebView and Android WebView.",
      "demo.mobile.tag1": "APRS chat",
      "demo.mobile.tag2": "Station map",
      "demo.mobile.tag3": "Satellite assistant",
      "demo.desktop.title": "Desktop · big-screen remote control",
      "demo.desktop.desc": "A PC browser connects to the phone remotely. The three-column layout shows the online station map, message stream and phone preview together with efficient keyboard input.",
      "demo.desktop.tag1": "Three-column workspace",
      "demo.desktop.tag2": "Large map",
      "demo.desktop.tag3": "Phone preview",
      "demo.iframe.mobile.title": "RadioChat mobile demo page",
      "demo.iframe.desktop.title": "RadioChat desktop demo page",
      "demo.log.title": "Event log",
      "demo.log.hint": "Simulated APRS traffic, positions and UI actions in a loop",
      "demo.status.ready": "Demo pages connected",
      "demo.status.connecting": "Waiting for demo pages…",
      "demo.status.paused": "Event loop paused",
      "demo.log.mobile": "Mobile",
      "demo.log.desktop": "Desktop",
      "demo.log.system": "System",
      "demo.boot": "Live demo ready",

      "events.mobile.open_chat": "Switch to the chat channel",
      "events.mobile.inbound": "New APRS message received",
      "events.mobile.send": "Send packet: 73 DE BI1STF",
      "events.mobile.map": "Open the APRS station map",
      "events.mobile.location": "Push a GPS location update",
      
      "events.mobile.satellite": "Browse amateur satellite passes",
      "events.mobile.contacts": "Open contacts and profile cards",
      "events.mobile.settings": "Open the settings center",
      "events.mobile.disconnect": "Simulate a radio link drop",
      "events.mobile.reconnect": "Restore the radio link",
      "events.desktop.open_chat": "Switch to the chat workspace",
      "events.desktop.inbound": "New APRS message received",
      "events.desktop.send": "Send from desktop: QSL 73",
      "events.desktop.contacts": "Open the contact list",
      "events.desktop.map": "Open the online station map",
      "events.desktop.location": "Location update — map follows",
      "events.desktop.satellite": "View satellite passes and Doppler",
      "events.desktop.skin_paper": "Switch desktop skin: paper",
      "events.desktop.settings": "Open desktop settings",
      "events.desktop.skin_instrument": "Switch desktop skin: instrument",

      "download.eyebrow": "DOWNLOAD",
      "download.title": "Download · Coming soon",
      "download.desc": "The iOS, Android and desktop builds are being polished. Download links will appear here at release.",
      "download.ios.name": "iOS",
      "download.ios.meta": "App Store · Coming soon",
      "download.android.name": "Android",
      "download.android.meta": "APK · Coming soon",
      "download.pc.name": "Desktop",
      "download.pc.meta": "PC browser remote UI · Coming soon",
      "download.soon": "Coming soon",

      "footer.tagline": "A new toy built for amateur radio operators",
      "footer.contact": "BI1STF",
      "footer.rights": "© 2026 RadioChat"
    }
  };

  var LANGUAGES = [
    { id: "zh-Hans", label: "中文" },
    { id: "en", label: "EN" }
  ];
  var current = "zh-Hans";
  var listeners = [];

  function normalize(lang) {
    return lang === "en" ? "en" : "zh-Hans";
  }

  function t(key, params) {
    var table = STRINGS[current] || STRINGS["zh-Hans"];
    var raw = table[key];
    if (raw == null) raw = STRINGS["zh-Hans"][key];
    if (raw == null) return key;
    if (!params) return raw;
    return raw.replace(/\{(\w+)\}/g, function (match, name) {
      return params[name] != null ? params[name] : match;
    });
  }

  function apply(root) {
    var scope = root || document;
    var textNodes = scope.querySelectorAll("[data-i18n]");
    for (var i = 0; i < textNodes.length; i += 1) {
      var el = textNodes[i];
      var key = el.getAttribute("data-i18n");
      var value = t(key);
      if (el.hasAttribute("data-i18n-attr")) {
        el.setAttribute(el.getAttribute("data-i18n-attr"), value);
      } else {
        el.textContent = value;
      }
    }
    var htmlNodes = scope.querySelectorAll("[data-i18n-html]");
    for (var j = 0; j < htmlNodes.length; j += 1) {
      htmlNodes[j].innerHTML = t(htmlNodes[j].getAttribute("data-i18n-html"));
    }
    var titleNodes = scope.querySelectorAll("[data-i18n-title]");
    for (var k = 0; k < titleNodes.length; k += 1) {
      titleNodes[k].setAttribute("title", t(titleNodes[k].getAttribute("data-i18n-title")));
    }
    var metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", t("meta.description"));
  }

  function setLanguage(lang, opts) {
    var next = normalize(lang);
    if (next === current) {
      apply();
      return;
    }
    current = next;
    document.documentElement.setAttribute("lang", next);
    try { localStorage.setItem("rc-site-lang", next); } catch (err) { /* ignore */ }
    var metaTitle = document.querySelector("title");
    if (metaTitle) metaTitle.textContent = t("meta.title");
    apply();
    listeners.forEach(function (fn) {
      try { fn(next); } catch (err) { /* ignore listener failure */ }
    });
    if (!opts || opts.notify !== false) {
      var event = new CustomEvent("rc-site-language", { detail: { lang: next } });
      document.dispatchEvent(event);
    }
  }

  function detectBrowserLanguage() {
    var nav = global.navigator || {};
    var list = nav.languages && nav.languages.length ? nav.languages : [nav.language || ""];
    for (var i = 0; i < list.length; i += 1) {
      var lang = String(list[i] || "").toLowerCase();
      if (lang.indexOf("zh") === 0) return "zh-Hans";
      if (lang.indexOf("en") === 0) return "en";
    }
    var first = String(nav.language || "").toLowerCase();
    return first.indexOf("zh") === 0 ? "zh-Hans" : "en";
  }

  function init() {
    var saved = "";
    try { saved = localStorage.getItem("rc-site-lang") || ""; } catch (err) { /* ignore */ }
    current = (saved === "en" || saved === "zh-Hans") ? saved : detectBrowserLanguage();
    document.documentElement.setAttribute("lang", current);
    var metaTitle = document.querySelector("title");
    if (metaTitle) metaTitle.textContent = t("meta.title");
    apply();
    return current;
  }

  global.RC_SITE_I18N = {
    languages: LANGUAGES,
    t: t,
    init: init,
    detectBrowserLanguage: detectBrowserLanguage,
    apply: apply,
    setLanguage: setLanguage,
    getLanguage: function () { return current; },
    onChange: function (fn) { listeners.push(fn); }
  };
})(window);
