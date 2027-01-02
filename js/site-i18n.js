/* ============================================================
 * RadioChat 官网 · 中英文案
 * 所有界面文案集中在本文件，与演示页共享同一套语言标识：
 *   zh-Hans（简体中文） / en（English）
 * ============================================================ */

(function (global) {
  var STRINGS = {
    "zh-Hans": {
      "meta.title": "RadioChat · 业余无线电 APRS 与对讲机智能终端",
      "meta.description": "RadioChat 是面向业余无线电玩家的本地通信工具，支持 APRS 文字与位置、智能信标、离线地图、卫星过境追踪、KISS TNC 音频/蓝牙连接与桌面端远程界面，无需云端服务。",

      "nav.features": "核心功能",
      "nav.demo": "在线演示",
      "nav.faq": "常见问题",
      "nav.programmer": "写频工具",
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
      "hero.cta.download": "软件下载",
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
      "download.title": "软件下载",
      "download.desc": "当前版本 0.1.0-261227-2。Android 提供 APK 安装包；iOS 提供无签名 IPA，需自行签名后安装；桌面端仍在打磨中。",
      "download.ios.name": "iOS",
      "download.ios.meta": "无签名 IPA · 0.1.0-261227-2",
      "download.ios.action": "下载 IPA",
      "download.android.name": "Android",
      "download.android.meta": "APK · 0.1.0-261227-2",
      "download.android.action": "下载 APK",
      "download.pc.name": "桌面端",
      "download.pc.meta": "请在移动端开启桌面模式访问使用",
      "download.soon": "敬请期待",
      "download.firmware.title": "配套固件",
      "download.firmware.desc": "可以配合任何支持 TNC 的固件使用，也可使用作者实测过的其他固件；刷机与版本说明请查看对应 GitHub 仓库。",
      "download.firmware.k5": "泉盛 UV-K5 系列 TNC 固件",
      "download.tested.title": "测试过的手台固件",
      "download.tested.desc": "已在 RadioChat 上实测可用的手台固件与 TNC 插件，刷机与安装说明请查看对应仓库。",
      "download.tested.k5apr.name": "K5-APRS",
      "download.tested.k5apr.meta": "泉盛 UV-K5 · nsnw/uv-k5-aprs",
      "download.tested.k5apr.desc": "泉盛 UV-K5 开源 APRS 固件：支持接收、信标、数字中继、消息与 KISS TNC，无需硬件改装。",
      "download.tested.k5apr.action": "查看 K5-APRS 仓库",
      "download.tested.f4tnc.name": "F4HWN KISS TNC 插件",
      "download.tested.f4tnc.meta": "泉盛 UV-K1 / UV-K5 V3 · F4HWN Fusion",
      "download.tested.f4tnc.desc": "F4HWN Fusion 固件的 KISS TNC 叠加应用；在 UV Studio 的 App Manager 中安装，并在电台 Apps 菜单中启动。",
      "download.tested.f4tnc.action": "查看 TNC 插件",

      "faq.eyebrow": "FAQ",
      "faq.title": "使用前必读",
      "faq.desc": "关于法规资质、呼号与网关、设备连接、地图瓦片与通信可靠性的常见问题。RadioChat 只是本地通信辅助工具，实际能否发射取决于所连接电台及其设置。",
      "faq.reg.q": "业余无线电发射、中继与网关有哪些法规要求？违法会有什么后果？",
      "faq.reg.a": "<p>RadioChat 只是手机与电台之间的<strong>本地通信辅助工具</strong>：它负责生成、解析报文与交互，<strong>能否实际发射、以多大功率在什么频率发射，取决于你连接的对讲机/电台及其设置</strong>。使用发射、中继或网关功能前，你必须持有当地无线电管理机构颁发的有效业余无线电操作证书与电台执照，或符合当地免执照规定。</p><p>各国与各地区对可用频段、功率、发射模式、呼号标识、中继/网关与报文内容的要求不同，请自行核实并遵守所在国家或地区的法律法规。未经许可发射、超出执照条件操作、干扰合法无线电业务或发送违法内容，可能面临警告、罚款、没收设备、吊销执照，甚至刑事责任。中继转发与网关转发同样属于发射行为，需取得相应许可并遵守当地约定。</p>",
      "faq.callsign.q": "APRS 发射、中继与网关为什么必须设置合法呼号？",
      "faq.callsign.a": "<p>发送 APRS 消息、信标，或开启数字中继与 iGate 网关时，必须在设置中填写<strong>本人真实有效的业余无线电呼号</strong>（必要时带 SSID），并确保与执照信息一致。不得借用、伪造或使用未分配给自己的呼号；未取得相应资质时请勿发射或开启网关。</p><p>APRS-IS 网关还需要与呼号对应的校验码（passcode），并遵守 APRS-IS 服务条款与当地网络约定。使用中继路径（如 WIDE1-1、WIDE2-1）和网关前，请确认当地 APRS 频率、路径与转发规则，避免造成无意的泛洪转发或信道占用。</p><p><strong>APRS 校验码（Passcode）生成工具：</strong></p><ul><li><a href=\"https://aprs.do3sww.de/\" target=\"_blank\" rel=\"noopener noreferrer\">https://aprs.do3sww.de/</a></li><li><a href=\"https://nzcong.cn/aprs.html\" target=\"_blank\" rel=\"noopener noreferrer\">https://nzcong.cn/aprs.html</a></li></ul>",
      "faq.link.q": "音频线、USB、蓝牙 KISS/SPP 与泉盛 K8 协议该怎么选？",
      "faq.link.a": "<ul><li><strong>音频线（AFSK）：当前不建议作为首选</strong>，受手机音频路由、音量与增益、VOX/PTT 和线材射频干扰影响，稳定性仍不理想，仅建议在无其他方案时尝试。</li><li><strong>USB KISS TNC</strong>：Android 可通过 OTG 连接支持 KISS TNC 的手台固件（如泉盛 UV-K1 刷 F4HWN 固件并启用 KISS TNC；老 UV-K6 刷<a href=\"https://github.com/BI1STF/uv-k5-firmware-custom-tnc/releases/tag/0.13.3-kiss-tnc\" target=\"_blank\" rel=\"noopener noreferrer\">这个固件</a>）或外置 USB KISS TNC；iOS 不支持通用 USB 串口。</li><li><strong>蓝牙 KISS / SPP / BLE</strong>：Android 支持已配对的蓝牙 SPP TNC；iOS 仅支持标准蓝牙 LE KISS TNC。常见可用设备包括 Mobilinkd TNC3/TNC4（BLE 模式）、BTECH UV-PRO 及 HC-05 等 SPP 模块，具体以设备说明与固件为准。</li><li><strong>泉盛 K8 协议</strong>：通过蓝牙 BLE 对接 K8 协议，目前支持泉盛 UV-K10 Pro，已验证 8.01.49 与 8.02.16 固件；其他固件可能提示未验证。RadioChat 不修改电台参数，发送成功只代表电台已接受。</li></ul>",
      "faq.tested.q": "目前测试过哪些设备和连接方式？",
      "faq.tested.a": "<p>以下组合已实际测试可用：</p><ul><li><strong>iPhone 14 / iPhone XR</strong>：通过蓝牙连接泉盛 UV-K10 Pro。</li><li><strong>Android</strong>：通过 USB 连接泉盛 UV-K6（老款，刷<a href=\"https://github.com/BI1STF/uv-k5-firmware-custom-tnc/releases/tag/0.13.3-kiss-tnc\" target=\"_blank\" rel=\"noopener noreferrer\">这个固件</a>）。</li><li><strong>Android</strong>：通过 USB 连接刷有 F4HWN 固件并启用 KISS 插件的泉盛 UV-K1。</li></ul><p>其他机型、固件版本或线材也可能兼容，但尚未逐一验证，欢迎通过邮件反馈你的设备组合。</p>",
      "faq.map.q": "地图底图和离线瓦片怎么使用？",
      "faq.map.a": "<p>内置底图使用<strong>天地图</strong>在线服务，需要你<a href=\"https://cloudcenter.tianditu.gov.cn/center/development/myApp\" target=\"_blank\" rel=\"noopener noreferrer\">自行申请</a>并填写天地图 Key，地图上的署名与审图号会自动展示。需要离线使用时，在已获得对应数据源离线使用授权的区域添加离线区域即可，下载在后台进行，可在离线地图管理中查看和管理。</p><p>海外或想使用其他地图时，可在自定义图源中配置自己的瓦片服务，<strong>需要配置地图瓦片服务地址，可选高德、腾讯、百度、天地图、Esri（ArcGIS）、OpenStreetMap、OpenTopoMap、CARTO、Stamen（Stadia Maps）、Mapbox、Google 地图、Bing 地图等常见图源，支持底图和标注两个图层</strong>；坐标系需与图源匹配（高德 / 腾讯为 GCJ-02，百度为 BD-09，天地图 / Esri / OpenStreetMap 等多为 WGS-84 / CGCS2000）。</p>",
      "faq.delivery.q": "消息发送成功就能保证对方收到吗？中文和长消息有什么限制？",
      "faq.delivery.a": "<p><strong>不能保证。</strong>APRS 本身没有端到端送达确认；界面显示发送成功通常只表示报文已交给电台或网络，消息仍可能因地形、设备、干扰、信道繁忙而延迟、丢失或重复。</p><p>中文、UTF-8 长文本、名片与位置共享属于非标准 APRS 扩展能力，标准接收端或 aprs.fi 等平台可能显示乱码或无法解析，建议仅在 RadioChat 用户之间使用。部分链路（如泉盛 K10 BLE）正文最多 67 个 UTF-8 字节，超过上限会被拒绝或需要缩短内容；长消息会自动分片，但依赖对端支持。</p>",
      "faq.gateway.q": "使用数字中继与 APRS-IS 网关时要注意什么？",
      "faq.gateway.a": "<p>数字中继会把收到的报文再次发射，让同一频率更拥挤，可能影响其他用户收发；请按当地约定设置路径与最大跳数，只转发确有必要且合法的报文，避免长路径、重复转发或持续占用频道。APRS-IS 网关仅应在合法呼号、校验码与当地网络许可下开启，并遵守服务端规则。</p><p>原始报文仅用于查看与排错，非标准或未覆盖的报文类型可能显示为未识别；请勿通过软件批量注入或伪造无线电报文。</p>",
      "faq.satellite.q": "卫星过境、定位与多普勒数据准确吗？",
      "faq.satellite.a": "<p>卫星目录、过境预报、方位俯仰与多普勒频移基于公开星历和本机时间、位置计算，<strong>仅供参考</strong>；实际通联请以最新星历、天气、地形与设备状态为准。定位来自系统 GPS 或网络辅助定位，精度有限，室内、地下或网络定位可能存在较大偏差；位置共享可能被射频范围内任何人接收，请勿在敏感场景使用。</p>",
      "faq.privacy.q": "隐私、权限和本地数据安全吗？",
      "faq.privacy.a": "<p><strong>权限透明</strong>：应用仅在用到对应功能时申请所需权限——位置用于位置上报与地图显示，麦克风用于语音和音频线收发，相机用于扫描二维码，蓝牙 / USB 用于连接电台，网络用于 APRS-IS、星历更新与网络辅助定位，通知与后台定位用于后台提示和信标发送；可随时在系统设置中关闭。</p><p><strong>截至目前，RadioChat 只是本地工具程序，没有开发者服务器</strong>：消息、联系人、台站、短语与设置默认只保存在本机，不会上传到开发者服务器；卸载应用或在存储管理中清理会删除本机数据。使用 APRS-IS 网关、在线地图或星历更新时，应用会直接连接对应的第三方服务，不经过开发者服务器。</p><p>开启桌面端远程界面后，同一局域网内的浏览器可以访问手机端；请在可信网络中按需开启，不要将端口暴露到公网，不用时关闭远程访问。官网与演示页展示的事件、消息和位置为模拟或公开数据，仅用于演示界面效果。</p>",
      "faq.safety.q": "刷第三方固件、连接设备和日常使用时还要注意什么？",
      "faq.safety.a": "<p>使用支持 KISS 的第三方固件（如 F4HWN）或其他外置 TNC 时，请遵守设备厂商与固件许可，并了解刷机、射频串扰、USB 断线或蓝牙发射瞬间掉线的风险，必要时使用短线、磁环并让天线远离手机与线缆；第三方设备与 RadioChat 开发者无隶属关系。驾车或步行操作时请勿分心操作手机，射频发射前请确认周围环境与设备安全要求，本应用不适用于应急救援或生命安全保障。</p>",

      "footer.tagline": "为业余无线电玩家打造的新玩具",
      "footer.contact": "BI1STF",
      "footer.rights": "© 2026 RadioChat",

      "support.eyebrow": "SUPPORT & FEEDBACK",
      "support.title": "反馈 Bug 与支持开发",
      "support.desc": "使用中遇到问题或有建议，欢迎发邮件反馈；如果 RadioChat 对你有帮助，也欢迎扫码打赏支持持续开发。",
      "support.bug": "提 Bug 发邮件",
      "support.bug.subject": "RadioChat Bug 反馈",
      "support.bug.body": "请尽量补充以下信息：\n\n1. 问题描述：\n2. 复现步骤：\n3. 预期结果与实际结果：\n4. 手机型号与系统版本：\n5. RadioChat 版本（设置 → 关于）：\n6. 连接方式（音频线 / USB KISS TNC / 蓝牙 KISS / 泉盛 K8 等）：\n7. 手台 / 电台型号与固件版本：\n8. 相关截图或日志（可附件发送）：\n",
      "support.qr": "扫码打赏支持",
      "support.qr.alt": "RadioChat 打赏二维码",
      "support.qr.label": "查看打赏二维码大图"
    },

    "en": {
      "meta.title": "RadioChat · APRS & Smart Terminal for Amateur Radio",
      "meta.description": "RadioChat is a local-first communication tool for amateur radio operators, with APRS messaging and positions, SmartBeaconing, offline maps, satellite pass tracking, KISS TNC audio/Bluetooth links and a desktop remote UI.",

      "nav.features": "Features",
      "nav.demo": "Live Demo",
      "nav.faq": "FAQ",
      "nav.programmer": "Programmer",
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
      "hero.cta.download": "Download",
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
      "download.title": "Download",
      "download.desc": "Current version 0.1.0-261227-2. Android provides an APK installer; iOS provides an unsigned IPA that must be signed before installing; the desktop build is still in progress.",
      "download.ios.name": "iOS",
      "download.ios.meta": "Unsigned IPA · 0.1.0-261227-2",
      "download.ios.action": "Download IPA",
      "download.android.name": "Android",
      "download.android.meta": "APK · 0.1.0-261227-2",
      "download.android.action": "Download APK",
      "download.pc.name": "Desktop",
      "download.pc.meta": "Enable Desktop Mode in the mobile app to access",
      "download.soon": "Coming soon",
      "download.firmware.title": "Companion firmware",
      "download.firmware.desc": "Works with any TNC-capable firmware, or with other firmware tested by the author. See the linked GitHub repository for flashing and version notes.",
      "download.firmware.k5": "Quansheng UV-K5 series TNC firmware",
      "download.tested.title": "Tested handheld firmware",
      "download.tested.desc": "Handheld firmware and TNC plugins verified with RadioChat. See each repository for flashing and installation notes.",
      "download.tested.k5apr.name": "K5-APRS",
      "download.tested.k5apr.meta": "Quansheng UV-K5 · nsnw/uv-k5-aprs",
      "download.tested.k5apr.desc": "Open-source APRS firmware for the Quansheng UV-K5: receive, beacon, digipeat, messaging and KISS TNC with no hardware mods.",
      "download.tested.k5apr.action": "View K5-APRS repository",
      "download.tested.f4tnc.name": "F4HWN KISS TNC plugin",
      "download.tested.f4tnc.meta": "Quansheng UV-K1 / UV-K5 V3 · F4HWN Fusion",
      "download.tested.f4tnc.desc": "KISS TNC overlay app for F4HWN Fusion firmware. Install it from UV Studio's App Manager and launch KISS TNC from the radio's Apps menu.",
      "download.tested.f4tnc.action": "View TNC plugin",

      "faq.eyebrow": "FAQ",
      "faq.title": "Read before you transmit",
      "faq.desc": "Common questions about licensing, callsigns and gateways, device connections, map tiles and reliability. RadioChat is only a local communication aid — whether a radio actually transmits depends on the connected radio and its settings.",
      "faq.reg.q": "What are the rules for amateur radio transmission, digipeating and gateways — and what are the consequences of breaking them?",
      "faq.reg.a": "<p>RadioChat is only a <strong>local communication aid</strong> between your phone and radio: it builds and decodes packets and provides the interface. <strong>Whether a signal is actually transmitted, and at what frequency and power, depends entirely on the radio you connect and how it is configured.</strong> Before using transmit, digipeater or gateway features, you must hold a valid amateur radio licence and station authorization from your local telecommunications regulator, or operate within applicable licence-exempt rules.</p><p>Permitted bands, power limits, modes, callsign identification, repeater/digipeater and gateway operation, and message content rules vary by country and region. Check and follow the laws and regulations that apply where you are. Unlicensed transmission, operating outside your licence conditions, interfering with licensed radio services or sending unlawful content may result in warnings, fines, equipment seizure, licence suspension or revocation, or even criminal liability. Relaying and gateway forwarding are also transmissions and require the same authorization and care.</p>",
      "faq.callsign.q": "Why must a valid callsign be configured for APRS transmission, digipeating and gateways?",
      "faq.callsign.a": "<p>Every APRS message or beacon you transmit, and any digipeater or iGate you enable, must be identified with <strong>your own valid amateur radio callsign</strong> (with an SSID where applicable), matching your licence. Never borrow, forge or use a callsign that is not assigned to you; do not transmit or run a gateway without the required authorization.</p><p>APRS-IS gateways also require the passcode derived from your callsign and must comply with APRS-IS and server operator terms as well as local network conventions. Before using digipeater paths (such as WIDE1-1, WIDE2-1) or gateways, check the local APRS frequency, path and forwarding rules to avoid unnecessary flooding or channel congestion.</p><p><strong>APRS passcode generators:</strong></p><ul><li><a href=\"https://aprs.do3sww.de/\" target=\"_blank\" rel=\"noopener noreferrer\">https://aprs.do3sww.de/</a></li><li><a href=\"https://nzcong.cn/aprs.html\" target=\"_blank\" rel=\"noopener noreferrer\">https://nzcong.cn/aprs.html</a></li></ul>",
      "faq.link.q": "How should I choose between audio cable, USB, Bluetooth KISS/SPP and the Quansheng K8 protocol?",
      "faq.link.a": "<ul><li><strong>Audio cable (AFSK): not recommended as the first choice.</strong> It is affected by phone audio routing, volume and gain, VOX/PTT behaviour, cable quality and RF interference, and is still not stable enough for everyday use. Try it only when no other option is available.</li><li><strong>USB KISS TNC</strong>: on Android, connect via USB OTG to radios running KISS TNC firmware (for example Quansheng UV-K1 with F4HWN firmware and KISS TNC enabled; older UV-K6 with <a href=\"https://github.com/BI1STF/uv-k5-firmware-custom-tnc/releases/tag/0.13.3-kiss-tnc\" target=\"_blank\" rel=\"noopener noreferrer\">this firmware</a>) or an external USB KISS TNC. iOS does not support generic USB serial devices.</li><li><strong>Bluetooth KISS / SPP / BLE</strong>: Android supports paired Bluetooth SPP TNCs; iOS supports standard Bluetooth LE KISS TNCs only. Common working devices include Mobilinkd TNC3/TNC4 (BLE mode), BTECH UV-PRO and SPP modules such as HC-05; check your device manual and firmware for details.</li><li><strong>Quansheng K8 protocol</strong>: connects over Bluetooth LE using the K8 protocol; currently supports Quansheng UV-K10 Pro, verified on firmware 8.01.49 and 8.02.16; other firmware versions may show as unverified. RadioChat does not modify radio parameters, and a successful send only means the radio accepted the frame.</li></ul>",
      "faq.tested.q": "Which devices and connection methods have been tested?",
      "faq.tested.a": "<p>The following combinations have been tested and confirmed working:</p><ul><li><strong>iPhone 14 / iPhone XR</strong>: Bluetooth with Quansheng UV-K10 Pro.</li><li><strong>Android</strong>: USB with an older Quansheng UV-K6 (running <a href=\"https://github.com/BI1STF/uv-k5-firmware-custom-tnc/releases/tag/0.13.3-kiss-tnc\" target=\"_blank\" rel=\"noopener noreferrer\">this firmware</a>).</li><li><strong>Android</strong>: USB with a Quansheng UV-K1 running F4HWN firmware and the KISS plugin enabled.</li></ul><p>Other models, firmware versions or cables may also work but have not been individually verified; feel free to report your setup by email.</p>",
      "faq.map.q": "How do I use basemap tiles and offline tiles?",
      "faq.map.a": "<p>The built-in basemap uses <strong>Tianditu</strong> online services and requires you to <a href=\"https://cloudcenter.tianditu.gov.cn/center/development/myApp\" target=\"_blank\" rel=\"noopener noreferrer\">apply for a Tianditu key</a> and enter it; attribution and map approval numbers are shown on the map automatically. For offline use, add an offline region for a data source you are authorized to cache offline; downloads run in the background and can be viewed and managed in offline map settings.</p><p>For other regions, configure your own tile service in custom map sources. <strong>Configure map tile service URLs using common sources such as Gaode (Amap), Tencent, Baidu, Tianditu, Esri (ArcGIS), OpenStreetMap, OpenTopoMap, CARTO, Stamen (Stadia Maps), Mapbox, Google Maps or Bing Maps, supporting separate base map and label layers</strong>; the coordinate system must match the source (GCJ-02 for Gaode/Tencent, BD-09 for Baidu, WGS-84 / CGCS2000 for most international sources).</p>",
      "faq.delivery.q": "Does a successful send guarantee the other side receives it? Are there limits on Chinese text or long messages?",
      "faq.delivery.a": "<p><strong>No.</strong> APRS has no end-to-end delivery confirmation. A successful send usually only means the frame was handed to the radio or network; messages can still be delayed, lost or duplicated because of terrain, equipment, interference or a busy channel.</p><p>Chinese text, longer UTF-8 messages, profile cards and location sharing are non-standard APRS extensions. Standard receivers or services such as aprs.fi may display garbled text or fail to decode them — use them mainly between RadioChat users. Some links (such as the Quansheng K10 BLE link) accept at most 67 UTF-8 bytes of message text; longer content is rejected or must be shortened. Long messages are fragmented automatically, but the other end must support it.</p>",
      "faq.gateway.q": "What should I watch out for when using a digipeater or APRS-IS gateway?",
      "faq.gateway.a": "<p>A digipeater retransmits received packets, which makes the same frequency busier and can affect other users. Configure paths and hop limits according to local conventions, relay only lawful and necessary packets, and avoid long paths, duplicate forwarding or continuously occupying the channel. Enable an APRS-IS gateway only with a valid callsign, passcode and local network permission, and follow the server operator's rules.</p><p>Raw packet views are for inspection and troubleshooting; unsupported or non-standard packet types may appear as unrecognized. Do not use the app to inject or forge radio packets in bulk.</p>",
      "faq.satellite.q": "Are satellite pass, position and Doppler data accurate?",
      "faq.satellite.a": "<p>Satellite catalogues, pass predictions, azimuth/elevation and Doppler calculations are derived from public ephemerides and your device's time and position, and are <strong>for reference only</strong>. For actual contacts, rely on current ephemeris data, weather, terrain and your equipment. Positioning comes from GPS or network assistance and has limited accuracy; indoor, underground or network-based fixes can be significantly off. Location sharing can be received by anyone within RF range — avoid it in sensitive situations.</p>",
      "faq.privacy.q": "How private are my data and permissions, and is the desktop remote UI safe?",
      "faq.privacy.a": "<p><strong>Transparent permissions</strong>: permissions are requested only when the matching feature is used — location for position reports and map display, microphone for voice and audio-cable transmission/reception, camera for scanning QR codes, Bluetooth / USB for connecting radios, network for APRS-IS, ephemeris updates and network-assisted positioning, and notifications / background location for background status and beacon sending. You can turn them off at any time in system settings.</p><p><strong>As of now, RadioChat is only a local tool app with no developer-operated servers</strong>: messages, contacts, stations, phrases and settings are stored only on your device and are not uploaded to developer servers; uninstalling the app or clearing storage deletes this local data. When you use an APRS-IS gateway, online maps or ephemeris updates, the app connects directly to the corresponding third-party service, not through developer servers.</p><p>When the desktop remote UI is enabled, browsers on the same local network can access the phone — enable it only on trusted networks, never expose the port to the public internet, and turn remote access off when not in use. Events, messages and positions shown on this website or in the demo are simulated or public data for demonstration only.</p>",
      "faq.safety.q": "What else should I know about third-party firmware, device connections and daily use?",
      "faq.safety.a": "<p>When using third-party KISS-capable firmware (such as F4HWN) or other external TNCs, respect the radio vendor's and firmware's terms and be aware of flashing, RF coupling, USB dropouts or Bluetooth disconnects during transmission. Use short cables, add ferrite chokes where needed and keep antennas away from the phone and cables; third-party devices are not affiliated with the RadioChat developer. Do not operate the phone distracted while driving or walking, and check your surroundings and equipment safety before transmitting. This app is not intended for emergency response or life-safety use.</p>",

      "footer.tagline": "A new toy built for amateur radio operators",
      "footer.contact": "BI1STF",
      "footer.rights": "© 2026 RadioChat",

      "support.eyebrow": "SUPPORT & FEEDBACK",
      "support.title": "Report bugs & support development",
      "support.desc": "Found a problem or have a suggestion? Send an email. If RadioChat helps you, scan the QR code to support ongoing development.",
      "support.bug": "Report a bug by email",
      "support.bug.subject": "RadioChat bug report",
      "support.bug.body": "Please include the following details:\n\n1. Problem description:\n2. Steps to reproduce:\n3. Expected vs. actual result:\n4. Phone model and OS version:\n5. RadioChat version (Settings → About):\n6. Connection method (audio cable / USB KISS TNC / Bluetooth KISS / Quansheng K8, etc.):\n7. Radio model and firmware version:\n8. Relevant screenshots or logs (attach if possible):\n",
      "support.qr": "Scan to support",
      "support.qr.alt": "RadioChat donation QR code",
      "support.qr.label": "View full-size donation QR code"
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
    var titleText = t("meta.title");
    var descText = t("meta.description");
    var metaPairs = [
      ['meta[property="og:title"]', titleText],
      ['meta[property="og:description"]', descText],
      ['meta[name="twitter:title"]', titleText],
      ['meta[name="twitter:description"]', descText],
      ['meta[property="og:locale"]', current === "en" ? "en_US" : "zh_CN"]
    ];
    metaPairs.forEach(function (pair) {
      var node = document.querySelector(pair[0]);
      if (node) node.setAttribute("content", pair[1]);
    });
    var mailLink = document.querySelector(".support-mail[data-mailto]");
    if (mailLink) {
      var mailSubject = encodeURIComponent(t("support.bug.subject"));
      var mailBody = encodeURIComponent(t("support.bug.body"));
      mailLink.setAttribute("href", "mailto:BI1STF@outlook.com?subject=" + mailSubject + "&body=" + mailBody);
    }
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
