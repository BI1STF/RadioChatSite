/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * js/map/grid.js —— Canvas 2D 交互式网格
 *
 * 不依赖 WebGL / 网络 / 地图引擎；负责经纬网、比例尺、中心读数、
 * 台站标注与拖拽/缩放/点选。所有坐标均为 WGS-84。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var V = RC.mapViewport;
  var C = RC.coord;
  var PI = Math.PI;

  var STEPS = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20];

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.documentElement).getPropertyValue(name);
    return value && value.trim() ? value.trim() : fallback;
  }

  function palette() {
    return {
      bg: cssVar("--rc-surface-2", "#eef2f7"),
      line: cssVar("--rc-border", "#d7dee8"),
      text: cssVar("--rc-text-2", "#5b6b80"),
      accent: cssVar("--rc-accent", "#2563eb"),
      blue: cssVar("--rc-blue", "#3b82f6"),
      green: cssVar("--rc-green", "#15803d"),
      red: cssVar("--rc-red", "#ef4444"),
      // 台站定位时效环：1H 内绿、4H 内黄、24H 内橘、更久灰
      recencyFresh: "#22c55e",
      recencyRecent: "#eab308",
      recencyDay: "#f97316",
      recencyStale: "#94a3b8",
      surface: cssVar("--rc-surface", "#ffffff"),
      // 文字描边用主题底色：亮色为白、暗色为深底，保证两种模式下都清晰
      halo: cssVar("--rc-surface", "#ffffff")
    };
  }

  function niceScaleMeters(mpp) {
    var raw = 90 * mpp;
    var pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var candidates = [1, 2, 5, 10];
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i] * pow >= raw) return candidates[i] * pow;
    }
    return 10 * pow;
  }

  function formatLon(lon) {
    return Math.abs(lon).toFixed(3) + "°" + (lon < 0 ? "W" : "E");
  }

  function formatLat(lat) {
    return Math.abs(lat).toFixed(3) + "°" + (lat < 0 ? "S" : "N");
  }

  function create(container, opts) {
    opts = opts || {};
    var config = (RC.mapConfig && RC.mapConfig.grid) || {};
    var state = {
      center: opts.center || config.defaultCenter || { lat: 35, lon: 105 },
      zoom: opts.zoom || config.defaultZoom || 4,
      stations: opts.stations || [],
      me: opts.me || null,
      heading: null,
      // 本台定位状态：locating / denied / timeout / authorized
      selfStatus: "locating",
      // 地图旋转角度（屏幕坐标系，0 = 正北朝上）；跟随模式取 -朝向
      rotationDeg: 0,
      rotationTarget: 0,
      selected: opts.selected || null,
      width: 0,
      height: 0,
      dpr: 1,
      userMoved: false
    };

    var canvas = document.createElement("canvas");
    canvas.className = "map-grid-canvas";
    container.appendChild(canvas);
    var ctx = canvas.getContext("2d");

    // 静态图层：经纬网 + 台站只在视口/数据变化时重绘，旋转只做一次贴图
    var staticCanvas = document.createElement("canvas");
    var staticCtx = staticCanvas.getContext("2d");
    var staticDirty = true;
    var pointers = {};
    var gesture = null;
    var frame = null;
    var destroyed = false;

    var onSelect = opts.onSelect || function () {};
    var onViewportChange = opts.onViewportChange || function () {};

    function scheduleDraw() {
      if (frame) return;
      frame = global.requestAnimationFrame(function () {
        frame = null;
        if (!destroyed) draw();
      });
    }

    function markStatic() {
      staticDirty = true;
      scheduleDraw();
    }

    function resize() {
      var rect = container.getBoundingClientRect();
      state.width = rect.width;
      state.height = rect.height;
      state.dpr = global.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * state.dpr));
      canvas.height = Math.max(1, Math.round(rect.height * state.dpr));
      canvas.style.width = rect.width + "px";
      canvas.style.height = rect.height + "px";
      markStatic();
    }

    function view() {
      return { center: state.center, zoom: state.zoom, w: state.width, h: state.height };
    }

    function project(lat, lon) {
      return V.project(lat, lon, state.center, state.zoom, state.width, state.height);
    }

    /** 以视口中心旋转（正角为顺时针） */
    function rotatePoint(x, y, deg) {
      if (!deg) return { x: x, y: y };
      var rad = deg * Math.PI / 180;
      var cx = state.width / 2;
      var cy = state.height / 2;
      var dx = x - cx;
      var dy = y - cy;
      return {
        x: cx + dx * Math.cos(rad) - dy * Math.sin(rad),
        y: cy + dx * Math.sin(rad) + dy * Math.cos(rad)
      };
    }

    /** 经纬度 → 实际屏幕坐标（含地图旋转，用于点选与命中判断） */
    function screenPoint(lat, lon) {
      var point = project(lat, lon);
      return rotatePoint(point.x, point.y, state.rotationDeg);
    }

    function unproject(x, y) {
      var point = rotatePoint(x, y, -state.rotationDeg);
      return V.unproject(point.x, point.y, state.center, state.zoom, state.width, state.height);
    }

    function pickStep() {
      var target = 90 * V.metersPerPixel(state.center.lat, state.zoom) /
        (111320 * Math.cos(state.center.lat * PI / 180));
      for (var i = 0; i < STEPS.length; i++) {
        if (STEPS[i] >= target) return STEPS[i];
      }
      return STEPS[STEPS.length - 1];
    }

    function draw() {
      if (!state.width || !state.height || !ctx) return;
      var p = palette();
      var w = state.width;
      var h = state.height;
      if (staticDirty) {
        renderStatic(p);
        staticDirty = false;
      }

      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      if (state.rotationDeg) {
        ctx.translate(w / 2, h / 2);
        ctx.rotate(state.rotationDeg * Math.PI / 180);
        ctx.translate(-w / 2, -h / 2);
      }
      ctx.drawImage(staticCanvas, 0, 0, w, h);
      drawSelf(p, w, h);
      ctx.restore();

      drawCenter(p, w, h);
      drawScaleBar(p, w, h);
      drawHeading(p, w, h);
      drawSelfStatus(p, w, h);
    }

    /** 经纬网与台站：只在视口/数据/主题变化时重绘 */
    function renderStatic(p) {
      var w = state.width;
      var h = state.height;
      staticCanvas.width = Math.max(1, Math.round(w * state.dpr));
      staticCanvas.height = Math.max(1, Math.round(h * state.dpr));
      var c = staticCtx;
      c.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      c.clearRect(0, 0, w, h);

      var step = pickStep();
      var topLeft = V.unproject(0, 0, state.center, state.zoom, w, h);
      var bottomRight = V.unproject(w, h, state.center, state.zoom, w, h);

      c.lineWidth = 1;
      c.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";

      // 经线
      var lonStart = Math.floor(topLeft.lon / step) * step;
      for (var lon = lonStart; lon <= bottomRight.lon + step; lon += step) {
        var x = V.project(state.center.lat, lon, state.center, state.zoom, w, h).x;
        if (x < -1 || x > w + 1) continue;
        c.strokeStyle = p.line;
        c.beginPath();
        c.moveTo(x, -h);
        c.lineTo(x, h * 2);
        c.stroke();
        c.fillStyle = p.text;
        var lonText = formatLon(lon);
        c.fillText(lonText, Math.min(w - 56, Math.max(2, x + 3)), 14);
        c.fillText(lonText, Math.min(w - 56, Math.max(2, x + 3)), h - 8);
      }

      // 纬线
      var latStart = Math.ceil(bottomRight.lat / step) * step;
      for (var lat = latStart; lat <= topLeft.lat + step; lat += step) {
        var y = V.project(lat, state.center.lon, state.center, state.zoom, w, h).y;
        if (y < -1 || y > h + 1) continue;
        c.strokeStyle = p.line;
        c.beginPath();
        c.moveTo(-w, y);
        c.lineTo(w * 2, y);
        c.stroke();
        if (y > 18 && y < h - 12) {
          c.fillStyle = p.text;
          c.fillText(formatLat(lat), 4, y - 4);
        }
      }

      drawStations(c, p, w, h);
      drawTracks(c, p, w, h);
    }

    // ---------------------- 轨迹 ----------------------

    var tracks = [];

    /** 逐点箭头最小屏幕间距（px），避免密集点糊成一片 */
    var TRACK_ARROW_GAP = 12;

    /** 画一个以 (x,y) 为尖端、朝 (ux,uy) 方向的小箭头 */
    function drawArrowHead(c, x, y, ux, uy, size) {
      var px = -uy;
      var py = ux;
      c.beginPath();
      c.moveTo(x + ux * size, y + uy * size);
      c.lineTo(x - ux * size * 0.55 + px * size * 0.55, y - uy * size * 0.55 + py * size * 0.55);
      c.lineTo(x - ux * size * 0.55 - px * size * 0.55, y - uy * size * 0.55 - py * size * 0.55);
      c.closePath();
      c.fill();
    }

    /** 按时间断档拆分轨迹，并为每个点计算全局渐隐进度（0..1） */
    function trackSegments(pts) {
      var api = RC.trackSegments;
      if (api && api.split) return api.split(pts, api.DEFAULT_GAP_MS);
      var total = pts.length;
      return [{
        points: pts,
        ratios: pts.map(function (_, index) { return total > 1 ? index / (total - 1) : 1; })
      }].filter(function (seg) { return seg.points.length > 0; });
    }

    function lineOpacity(ratio) {
      if (RC.trackSegments && RC.trackSegments.lineOpacity) {
        return RC.trackSegments.lineOpacity(ratio);
      }
      return 0.12 + 0.7 * ratio;
    }

    function dotOpacity(ratio) {
      if (RC.trackSegments && RC.trackSegments.dotOpacity) {
        return RC.trackSegments.dotOpacity(ratio);
      }
      return 0.15 + 0.6 * ratio;
    }

    function drawTrackLine(c, screen, style, color) {
      if (style === "fade" || style === "fadeDots") {
        // 渐隐：逐段绘制，按整条轨迹的时间进度由淡到深
        c.strokeStyle = color;
        c.lineWidth = 2;
        for (var i = 1; i < screen.length; i++) {
          c.globalAlpha = lineOpacity(screen[i].ratio);
          c.beginPath();
          c.moveTo(screen[i - 1].x, screen[i - 1].y);
          c.lineTo(screen[i].x, screen[i].y);
          c.stroke();
        }
        return;
      }
      // 逐点箭头样式把线压淡，让箭头本身更醒目
      c.globalAlpha = style === "dots" ? 0.38 : style === "arrows" ? 0.32 : 0.7;
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(screen[0].x, screen[0].y);
      for (var j = 1; j < screen.length; j++) c.lineTo(screen[j].x, screen[j].y);
      c.stroke();
    }

    /** 点线样式：在采样点上画小圆点；fade 时圆点按时间变淡 */
    function drawTrackDots(c, screen, color, fade) {
      c.fillStyle = color;
      var lastX = null;
      var lastY = null;
      screen.forEach(function (pt) {
        if (lastX != null && Math.abs(pt.x - lastX) + Math.abs(pt.y - lastY) < 9) return;
        c.globalAlpha = fade ? dotOpacity(pt.ratio) : 0.55;
        c.beginPath();
        c.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
        c.fill();
        lastX = pt.x;
        lastY = pt.y;
      });
    }

    /** 逐点箭头：每段方向一个小箭头，按屏幕间距抽稀 */
    function drawTrackArrows(c, screen, color) {
      c.globalAlpha = 0.75;
      c.fillStyle = color;
      var lastX = -Infinity;
      var lastY = -Infinity;
      for (var i = 1; i < screen.length - 1; i++) {
        var a = screen[i - 1];
        var b = screen[i];
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len < 2) continue;
        if (Math.abs(b.x - lastX) + Math.abs(b.y - lastY) < TRACK_ARROW_GAP) continue;
        drawArrowHead(c, b.x, b.y, dx / len, dy / len, 5.5);
        lastX = b.x;
        lastY = b.y;
      }
    }

    /** 末端用略大的箭头表示当前运动方向（不画文字） */
    function drawTrackEnd(c, screen, color) {
      var a = screen[screen.length - 2];
      var b = screen[screen.length - 1];
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len < 2) return;
      c.globalAlpha = 0.9;
      c.fillStyle = color;
      drawArrowHead(c, b.x, b.y, dx / len, dy / len, 7);
    }

    /** 绘制台站历史轨迹：按时间断档分段绘制折线 + 方位箭头 */
    function drawTracks(c, p, w, h) {
      if (!tracks.length) return;
      tracks.forEach(function (track) {
        var pts = track.points || [];
        if (!pts.length) return;
        var color = track.color || "#3b82f6";
        var style = track.style || "line";
        var segments = trackSegments(pts);
        segments.forEach(function (segment, segIndex) {
          var screen = [];
          segment.points.forEach(function (pt, index) {
            var q = project(pt.lat, pt.lon);
            if (q.x < -2000 || q.x > w + 2000 || q.y < -2000 || q.y > h + 2000) return;
            q.ratio = segment.ratios[index];
            screen.push(q);
          });
          if (!screen.length) return;
          c.save();
          c.lineJoin = "round";
          c.lineCap = "round";
          if (screen.length >= 2) {
            drawTrackLine(c, screen, style, color);
            if (style === "arrows") drawTrackArrows(c, screen, color);
            if (segIndex === segments.length - 1) drawTrackEnd(c, screen, color);
          }
          if (style === "dots" || style === "fadeDots") {
            drawTrackDots(c, screen, color, style === "fadeDots");
          }
          c.restore();
        });
      });
    }

    /** @param {Array<{callsign:string, points:Array, color:string}>} list */
    function setTracks(list) {
      tracks = list || [];
      markStatic();
      scheduleDraw();
    }

    /** 把视野落到已开启的轨迹上（轨迹在当前层级过小时避免看不见） */
    function fitToTracks() {
      var points = [];
      tracks.forEach(function (track) {
        (track.points || []).forEach(function (pt) {
          if (isFinite(pt.lat) && isFinite(pt.lon)) points.push({ lat: pt.lat, lon: pt.lon });
        });
      });
      if (points.length < 2) return false;
      var fit = V.fitBounds(points, state.width, state.height, 48, config.minZoom || 2, 16, 12);
      if (!fit) return false;
      state.center = fit.center;
      state.zoom = fit.zoom;
      markStatic();
      onViewportChange(state.center, state.zoom);
      return true;
    }

    function drawStations(c, p, w, h) {
      (state.stations || []).forEach(function (station) {
        if (!station || !isFinite(station.latitude) || !isFinite(station.longitude)) return;
        var point = project(station.latitude, station.longitude);
        if (point.x < -20 || point.x > w + 20 || point.y < -20 || point.y > h + 20) return;
        var active = state.selected && state.selected === station.callsign;
        drawStationIcon(c, point.x, point.y, p, station, active);
      });
    }

    /** 台站位置时效 → 描边颜色 */
    function recencyColor(station, p, now) {
      var heard = station.lastHeard ? Date.parse(station.lastHeard) : NaN;
      if (!isFinite(heard)) return p.recencyStale;
      var age = now - heard;
      if (age <= 3600 * 1000) return p.recencyFresh;
      if (age <= 4 * 3600 * 1000) return p.recencyRecent;
      if (age <= 24 * 3600 * 1000) return p.recencyDay;
      return p.recencyStale;
    }

    /** 台站图标：统一走共享绘制契约（22/26px + 呼号标签 + 选中描边） */
    function drawStationIcon(c, x, y, p, station, active) {
      if (RC.mapStationStyle && RC.mapStationStyle.drawStation(c, station, {
        x: x, y: y, selected: active,
        halo: p.halo, text: p.text, accent: p.accent
      })) {
        return;
      }
      // 兜底：符号模块未加载时保持旧圆点，避免整页不显示台站
      var radius = active ? 6 : 4.5;
      c.beginPath();
      c.arc(x, y, radius, 0, Math.PI * 2);
      c.fillStyle = p.red;
      c.fill();
      c.lineWidth = 1;
    }

    /** 本台位置 + 手机朝向（视图扇形指向手机正前方） */
    function drawSelf(p, w, h) {
      if (!state.me || !isFinite(state.me.latitude) || !isFinite(state.me.longitude)) return;
      var me = project(state.me.latitude, state.me.longitude);
      if (me.x < -20 || me.x > w + 20 || me.y < -20 || me.y > h + 20) return;

      var heading = state.heading;
      if (RC.mapStationStyle) {
        RC.mapStationStyle.drawSelfSector(ctx, me.x, me.y, heading, {
          fill: "rgba(59,130,246,.22)",
          stroke: p.blue
        });
      } else if (heading != null && isFinite(heading)) {
        // canvas 0° 指向 +x，正北为 -y，故减去 90°
        var angle = (heading - 90) * Math.PI / 180;
        var spread = Math.PI / 7;
        ctx.fillStyle = "rgba(59,130,246,.22)";
        ctx.beginPath();
        ctx.moveTo(me.x, me.y);
        ctx.arc(me.x, me.y, 52, angle - spread, angle + spread);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = p.blue;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(me.x, me.y);
        ctx.lineTo(me.x + Math.cos(angle) * 52, me.y + Math.sin(angle) * 52);
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      ctx.fillStyle = "rgba(59,130,246,.18)";
      ctx.beginPath();
      ctx.arc(me.x, me.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.blue;
      ctx.beginPath();
      ctx.arc(me.x, me.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.lineWidth = 1;

    }

    /** 无本台位置时的状态提示（左下角），避免「看不到蓝点」的困惑 */
    function drawSelfStatus(p, w, h) {
      if (state.me) return;
      var key = state.selfStatus === "denied" ? "map.overview.denied"
        : state.selfStatus === "timeout" ? "map.self.no_fix_timeout"
        : "map.overview.no_fix";
      var text = RC.i18n ? RC.i18n.t(key) : "";
      if (!text) return;
      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "left";
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.halo;
      ctx.strokeText(text, 12, h - 32);
      ctx.fillStyle = p.text;
      ctx.fillText(text, 12, h - 32);
      ctx.lineWidth = 1;
    }

    /** 手机朝向读数（固定右下角，不随地图旋转） */
    function drawHeading(p, w, h) {
      var heading = state.heading;
      var text = heading != null && isFinite(heading)
        ? RC.i18n.t("map.grid.heading", { deg: Math.round(heading) })
        : RC.i18n.t("map.grid.heading_unknown");
      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "right";
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.halo;
      ctx.strokeText(text, w - 10, h - 32);
      ctx.fillStyle = p.text;
      ctx.fillText(text, w - 10, h - 32);
      ctx.textAlign = "left";
      ctx.lineWidth = 1;
    }

    function drawCenter(p, w, h) {
      var cx = w / 2;
      var cy = h / 2;
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy);
      ctx.lineTo(cx + 9, cy);
      ctx.moveTo(cx, cy - 9);
      ctx.lineTo(cx, cy + 9);
      ctx.stroke();

      var text = formatLat(state.center.lat) + " " + formatLon(state.center.lon) +
        " · z" + (Math.round(state.zoom * 10) / 10);
      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.halo;
      ctx.strokeText(text, cx, cy + 22);
      ctx.fillStyle = p.text;
      ctx.fillText(text, cx, cy + 22);
      ctx.textAlign = "left";
      ctx.lineWidth = 1;
    }

    function drawScaleBar(p, w, h) {
      var mpp = V.metersPerPixel(state.center.lat, state.zoom);
      var meters = niceScaleMeters(mpp);
      var px = meters / mpp;
      var x0 = 12;
      var y0 = 30;
      ctx.strokeStyle = p.text;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - 4);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + px, y0);
      ctx.lineTo(x0 + px, y0 - 4);
      ctx.stroke();
      ctx.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillStyle = p.text;
      ctx.fillText(meters >= 1000 ? (meters / 1000) + " km" : meters + " m", x0, y0 - 8);
      ctx.lineWidth = 1;
    }

    function clampZoom(zoom) {
      var min = (config.minZoom || 2);
      var max = (config.maxZoom || 18);
      return Math.max(min, Math.min(max, zoom));
    }

    function setCenter(lat, lon) {
      state.center = { lat: V.clampLat(lat), lon: lon };
      state.userMoved = true;
      markStatic();
      onViewportChange(state.center, state.zoom);
    }

    function setZoom(zoom) {
      state.zoom = clampZoom(zoom);
      state.userMoved = true;
      markStatic();
      onViewportChange(state.center, state.zoom);
    }

    function zoomAt(px, py, delta) {
      var geo = unproject(px, py);
      var next = clampZoom(state.zoom + delta);
      if (next === state.zoom) return;
      var worldX = V.lonToWorldX(geo.lon, next);
      var worldY = V.latToWorldY(geo.lat, next);
      state.zoom = next;
      state.center = {
        lon: V.worldXToLon(worldX - (px - state.width / 2), next),
        lat: V.worldYToLat(worldY - (py - state.height / 2), next)
      };
      state.userMoved = true;
      markStatic();
      onViewportChange(state.center, state.zoom);
    }

    function nearestStation(px, py) {
      var best = null;
      var bestDistance = 22;
      (state.stations || []).forEach(function (station) {
        if (!station || !isFinite(station.latitude) || !isFinite(station.longitude)) return;
        var point = screenPoint(station.latitude, station.longitude);
        var distance = Math.sqrt((point.x - px) * (point.x - px) + (point.y - py) * (point.y - py));
        if (distance < bestDistance) {
          bestDistance = distance;
          best = station;
        }
      });
      return best;
    }

    function pointerPosition(event) {
      var rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function pointerDown(event) {
      if (!event.isPrimary && Object.keys(pointers).length === 0) return;
      var pos = pointerPosition(event);
      pointers[event.pointerId] = pos;
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(event.pointerId); } catch (ignored) {}
      }
      if (Object.keys(pointers).length === 1) {
        gesture = { type: "pan", start: pos, last: pos, moved: false };
      } else if (Object.keys(pointers).length === 2) {
        var ids = Object.keys(pointers);
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        gesture = {
          type: "pinch",
          distance: Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)),
          startZoom: state.zoom
        };
      }
    }

    function pointerMove(event) {
      var pos = pointers[event.pointerId];
      if (!pos) return;
      pos.x = pointerPosition(event).x;
      pos.y = pointerPosition(event).y;
      if (!gesture) return;

      if (gesture.type === "pan" && Object.keys(pointers).length === 1) {
        var dx = pos.x - gesture.last.x;
        var dy = pos.y - gesture.last.y;
        if (Math.abs(pos.x - gesture.start.x) + Math.abs(pos.y - gesture.start.y) > 3) {
          gesture.moved = true;
        }
        var center = unproject(state.width / 2 - dx, state.height / 2 - dy);
        state.center = center;
        gesture.last = { x: pos.x, y: pos.y };
        state.userMoved = true;
        markStatic();
        onViewportChange(state.center, state.zoom);
      } else if (gesture.type === "pinch" && Object.keys(pointers).length === 2) {
        var ids = Object.keys(pointers);
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var distance = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
        if (gesture.distance > 0) {
          var zoom = clampZoom(gesture.startZoom + Math.log(distance / gesture.distance) / Math.LN2);
          if (zoom !== state.zoom) {
            state.zoom = zoom;
            state.userMoved = true;
            markStatic();
            onViewportChange(state.center, state.zoom);
          }
        }
      }
    }

    function pointerUp(event) {
      var wasPan = gesture && gesture.type === "pan" && !gesture.moved;
      delete pointers[event.pointerId];
      if (canvas.releasePointerCapture) {
        try { canvas.releasePointerCapture(event.pointerId); } catch (ignored) {}
      }
      if (wasPan) {
        var pos = pointerPosition(event);
        var station = nearestStation(pos.x, pos.y);
        if (station) onSelect(station);
      }
      if (Object.keys(pointers).length === 0) gesture = null;
      else if (Object.keys(pointers).length === 1) {
        var id = Object.keys(pointers)[0];
        gesture = { type: "pan", start: pointers[id], last: pointers[id], moved: true };
      } else if (Object.keys(pointers).length === 2) {
        var ids = Object.keys(pointers);
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        gesture = {
          type: "pinch",
          distance: Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)),
          startZoom: state.zoom
        };
      }
    }

    function wheel(event) {
      event.preventDefault();
      var pos = pointerPosition(event);
      zoomAt(pos.x, pos.y, -event.deltaY * 0.002);
    }

    function normalizeAngle(deg) {
      return ((deg % 360) + 360) % 360;
    }

    /** 最短角差，避免 359°→0° 反向转一大圈 */
    function angleDelta(target, current) {
      var delta = normalizeAngle(target) - normalizeAngle(current);
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      return delta;
    }

    var rotationFrame = null;

    function stepRotation() {
      rotationFrame = null;
      var delta = angleDelta(state.rotationTarget, state.rotationDeg);
      if (Math.abs(delta) <= 0.15) {
        state.rotationDeg = state.rotationTarget;
        draw();
        return;
      }
      // 低通插值：既跟得上罗盘，又不抖
      state.rotationDeg = normalizeAngle(state.rotationDeg + delta * 0.3);
      draw();
      rotationFrame = global.requestAnimationFrame(stepRotation);
    }

    /** 地图旋转：0 = 正北朝上，跟随模式传 -朝向；按帧平滑过渡 */
    function setRotation(deg) {
      var target = normalizeAngle(deg);
      if (Math.abs(angleDelta(target, state.rotationTarget)) < 0.01) return;
      state.rotationTarget = target;
      if (!rotationFrame) rotationFrame = global.requestAnimationFrame(stepRotation);
    }

    function setData(stations, me, heading, selfStatus) {
      // 台站列表换引用才需要重绘静态层；朝向/本台位置每帧单独绘制
      var stationsChanged = state.stations !== stations;
      state.stations = stations || [];
      state.me = me || null;
      state.heading = heading == null || heading < 0 ? null : heading;
      state.selfStatus = selfStatus || (me ? "authorized" : "locating");
      if (stationsChanged) markStatic();
      else scheduleDraw();
    }

    function setSelected(callsign) {
      state.selected = callsign || null;
      markStatic();
    }

    function fitToData() {
      var points = [];
      (state.stations || []).forEach(function (station) {
        if (station && isFinite(station.latitude) && isFinite(station.longitude)) {
          points.push({ lat: station.latitude, lon: station.longitude });
        }
      });
      if (state.me && isFinite(state.me.latitude) && isFinite(state.me.longitude)) {
        points.push({ lat: state.me.latitude, lon: state.me.longitude });
      }
      var fit = V.fitBounds(
        points,
        state.width,
        state.height,
        42,
        config.minZoom || 2,
        config.maxZoom || 18,
        12
      );
      if (fit) {
        state.center = fit.center;
        state.zoom = fit.zoom;
      } else {
        state.center = config.defaultCenter || { lat: 35, lon: 105 };
        state.zoom = config.defaultZoom || 4;
      }
      state.userMoved = false;
      markStatic();
      onViewportChange(state.center, state.zoom);
    }

    /** 回到指定坐标（默认保持当前缩放） */
    function centerOn(lat, lon, zoom) {
      state.center = { lat: V.clampLat(lat), lon: lon };
      if (zoom != null) state.zoom = clampZoom(zoom);
      state.userMoved = true;
      markStatic();
      onViewportChange(state.center, state.zoom);
    }

    function getZoom() {
      return state.zoom;
    }

    function getCenter() {
      return { lat: state.center.lat, lon: state.center.lon };
    }

    function destroy() {
      destroyed = true;
      if (offSymbols) { offSymbols(); offSymbols = null; }
      if (themeObserver) themeObserver.disconnect();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerUp);
      canvas.removeEventListener("wheel", wheel);
      if (frame) global.cancelAnimationFrame(frame);
      if (rotationFrame) global.cancelAnimationFrame(rotationFrame);
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      canvas = null;
      ctx = null;
    }

    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerUp);
    canvas.addEventListener("wheel", wheel, { passive: false });

    var themeObserver = null;
    if (global.MutationObserver) {
      themeObserver = new MutationObserver(markStatic);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }

    resize();

    var offSymbols = null;
    if (RC.aprsSymbols && RC.aprsSymbols.onReady) {
      offSymbols = RC.aprsSymbols.onReady(function () {
        if (destroyed) return;
        markStatic();
        draw();
      });
    }

    return {
      resize: resize,
      setData: setData,
      setTracks: setTracks,
      fitToTracks: fitToTracks,
      setSelected: setSelected,
      setRotation: setRotation,
      fitToData: fitToData,
      getCenter: getCenter,
      getZoom: getZoom,
      screenToLatLon: function (x, y) {
        var geo = unproject(x, y);
        return { lat: geo.lat, lon: geo.lon };
      },
      centerOn: centerOn,
      hasUserMoved: function () { return state.userMoved; },
      destroy: destroy,
      // 调试/自动化用：立即重绘（后台标签页 rAF 暂停时也能出图）
      debugDraw: function () {
        markStatic();
        draw();
      },
      // 调试/自动化用：读取渲染状态
      debugState: function () {
        return {
          width: state.width,
          height: state.height,
          dpr: state.dpr,
          destroyed: destroyed,
          staticDirty: staticDirty,
          rotation: state.rotationDeg
        };
      }
    };
  }

  RC.mapGrid = { create: create };
})(window);
