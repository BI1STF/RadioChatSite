/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/raster.js —— Canvas 栅格底图（不依赖 WebGL / MapLibre）
 *
 * 用途：老 WebView（Android 7 / Chromium 5x）没有 WebGL 时，用 Canvas 直接拼
 * 天地图栅格瓦片，保证在线底图与已下载离线区域都能显示。
 *
 * 瓦片来自本地代理（`tileBase/{vec|cva}/{z}/{x}/{y}`），Key 不出原生；
 * 缺瓦片时由原生父级降级返回放大图，前端直接绘制。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var V = RC.mapViewport;

  var TILE = 256;
  var MIN_ZOOM = 2;
  var MAX_ZOOM = 18;
  var MAX_REQUESTS = 6;
  var DPR_LIMIT = 2;
  var RETRY_DELAYS = [1000, 2000, 4000];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /** 按设备内存选瓦片缓存上限：低端 64、中端 128、高端 256 */
  function memoryTileLimit() {
    var mb = (global.performance && global.performance.memory &&
      global.performance.memory.jsHeapSizeLimit) || 0;
    var gb = mb > 0 ? mb / (1024 * 1024 * 1024) : 0;
    if (gb > 0 && gb < 0.5) return 64;
    var cores = global.navigator && global.navigator.hardwareConcurrency || 4;
    return cores >= 6 ? 256 : 128;
  }

  RC.mapRaster = {
    create: function (el, opts) {
      opts = opts || {};
      var canvas = document.createElement("canvas");
      canvas.className = "map-raster-canvas";
      el.appendChild(canvas);
      var ctx = canvas.getContext("2d");

      var datum = opts.datum || "wgs84";
      function toDisplay(lat, lon) {
        if (RC.coord && RC.coord.toDisplay) return RC.coord.toDisplay(lat, lon, datum);
        return { lat: lat, lon: lon };
      }
      function fromDisplay(lat, lon) {
        if (RC.coord && RC.coord.fromDisplay) return RC.coord.fromDisplay(lat, lon, datum);
        return { lat: lat, lon: lon };
      }
      var initialDisplay = toDisplay(opts.lat || 35, opts.lon || 105);
      var state = {
        center: { lat: initialDisplay.lat, lon: initialDisplay.lon },
        zoom: clamp(opts.zoom || 11, MIN_ZOOM, MAX_ZOOM),
        width: 0,
        height: 0,
        dpr: 1,
        userMoved: false
      };
      var stations = [];
      var me = null;
      var selectedCallsign = null;
      var tracks = [];

      // 瓦片缓存：key -> { img, state, attempts, retryAt, lastUsed }
      var tiles = new Map();
      var tileLimit = memoryTileLimit();

      // 请求队列（并发 ≤6）
      var queue = [];
      var inflight = 0;
      var offlineFailures = 0;

      var rafId = 0;
      var drawCount = 0;
      var notifyRaw = typeof opts.onViewportChange === "function" ? opts.onViewportChange : function () {};
      function notify(center, zoom) {
        var wgs = fromDisplay(center.lat, center.lon);
        notifyRaw(wgs, zoom);
      }

      // ---------------------- 尺寸与投影 ----------------------

      function resize() {
        var rect = el.getBoundingClientRect();
        state.width = Math.max(1, Math.round(rect.width));
        state.height = Math.max(1, Math.round(rect.height));
        state.dpr = Math.min(DPR_LIMIT, global.devicePixelRatio || 1);
        canvas.width = Math.round(state.width * state.dpr);
        canvas.height = Math.round(state.height * state.dpr);
        canvas.style.width = state.width + "px";
        canvas.style.height = state.height + "px";
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        schedule();
      }

      /** 当前中心在世界像素坐标（按整数层级） */
      function worldCenter(zoom) {
        var z = Math.round(zoom);
        return {
          z: z,
          x: V.lonToWorldX(state.center.lon, z),
          y: V.latToWorldY(state.center.lat, z)
        };
      }

      // ---------------------- 瓦片调度 ----------------------

      function tileUrl(layer, z, x, y) {
        var base = (opts.tileBase || "").replace(/\/$/, "");
        if (base.indexOf("{z}") >= 0) {
          if (base.indexOf("{s}") >= 0) {
            base = base.replace(/\{s\}/g, String(((x + y) % 4) + 1));
          }
          return base.replace(/\{z\}/g, String(z))
            .replace(/\{x\}/g, String(x))
            .replace(/\{y\}/g, String(y));
        }
        return base + "/" + layer + "/" + z + "/" + x + "/" + y;
      }

      function requestTile(layer, z, x, y) {
        var key = layer + "/" + z + "/" + x + "/" + y;
        var entry = tiles.get(key);
        if (entry) {
          entry.lastUsed = Date.now();
          if (entry.state === "error" && entry.attempts < RETRY_DELAYS.length &&
              Date.now() >= entry.retryAt) {
            entry.state = "queued";
          } else if (entry.state !== "queued") {
            return;
          }
        } else {
          entry = { img: null, state: "queued", attempts: 0, retryAt: 0, lastUsed: Date.now() };
          tiles.set(key, entry);
        }
        if (queue.indexOf(key) < 0) queue.push(key);
        pump();
        evictTiles();
      }

      function pump() {
        while (inflight < MAX_REQUESTS && queue.length) {
          var key = queue.shift();
          var entry = tiles.get(key);
          if (!entry || entry.state === "ready") continue;
          var parts = key.split("/");
          loadTile(key, entry, parts[0], +parts[1], +parts[2], +parts[3]);
        }
      }

      function loadTile(key, entry, layer, z, x, y) {
        entry.state = "loading";
        inflight += 1;
        var img = new Image();
        var done = false;
        function finish(ok) {
          if (done) return;
          done = true;
          inflight -= 1;
          if (ok) {
            entry.state = "ready";
            entry.img = img;
            entry.attempts = 0;
            offlineFailures = 0;
          } else {
            entry.state = "error";
            entry.attempts += 1;
            entry.retryAt = Date.now() +
              (RETRY_DELAYS[Math.min(entry.attempts - 1, RETRY_DELAYS.length - 1)] || 4000);
            offlineFailures += 1;
          }
          schedule();
          pump();
        }
        img.onload = function () { finish(true); };
        img.onerror = function () { finish(false); };
        img.src = tileUrl(layer, z, x, y);
      }

      /** 只保留当前 z ±1，超出按 LRU 释放 */
      function evictTiles() {
        if (tiles.size <= tileLimit) return;
        var currentZ = Math.round(state.zoom);
        var candidates = [];
        tiles.forEach(function (entry, key) {
          var z = +key.split("/")[1];
          if (Math.abs(z - currentZ) > 1) candidates.push([key, entry.lastUsed]);
        });
        candidates.sort(function (a, b) { return a[1] - b[1]; });
        for (var i = 0; i < candidates.length && tiles.size > tileLimit; i++) {
          tiles.delete(candidates[i][0]);
        }
      }

      // ---------------------- 绘制 ----------------------

      function schedule() {
        if (rafId) return;
        // 页面不可见时 rAF 会被挂起（切后台、自动化环境），退回定时器保证仍能出图
        if (global.document.hidden) {
          rafId = global.setTimeout(function () { rafId = 0; draw(); }, 16);
          return;
        }
        rafId = global.requestAnimationFrame(function () {
          rafId = 0;
          draw();
        });
      }

      function draw() {
        drawCount += 1;
        if (!state.width || !state.height) return;
        ctx.clearRect(0, 0, state.width, state.height);

        // MapLibre 口径 zoom 0 世界宽 512px，对应 256px 栅格瓦片的 z+1 级
        var z = Math.max(0, Math.min(18, Math.floor(state.zoom) + 1));
        var scale = Math.pow(2, state.zoom + 1 - z);
        var tilePx = TILE * scale;
        // V.* 在 z-1 级正好给出标准 256px 世界坐标
        var wc = {
          x: V.lonToWorldX(state.center.lon, z - 1),
          y: V.latToWorldY(state.center.lat, z - 1)
        };
        var halfW = state.width / 2;
        var halfH = state.height / 2;

        // 视口左上角对应的世界像素
        var left = wc.x * scale - halfW;
        var top = wc.y * scale - halfH;

        var x0 = Math.floor(left / tilePx);
        var y0 = Math.floor(top / tilePx);
        var cols = Math.ceil(state.width / tilePx) + 1;
        var rows = Math.ceil(state.height / tilePx) + 1;
        var maxIndex = Math.pow(2, z) - 1;

        var layers = opts.layers && opts.layers.length ? opts.layers : ["vec", "cva"];
        layers.forEach(function (layer) {
          drawLayer(layer, z, x0, y0, cols, rows, maxIndex, left, top, tilePx);
        });
        drawTracks(left, top, scale, z);
        drawStations(left, top, scale, z);
      }

      function drawTrackArrow(x, y, ux, uy, size) {
        var px = -uy;
        var py = ux;
        ctx.beginPath();
        ctx.moveTo(x + ux * size, y + uy * size);
        ctx.lineTo(x - ux * size * 0.55 + px * size * 0.55,
                   y - uy * size * 0.55 + py * size * 0.55);
        ctx.lineTo(x - ux * size * 0.55 - px * size * 0.55,
                   y - uy * size * 0.55 - py * size * 0.55);
        ctx.closePath();
        ctx.fill();
      }

      function trackOpacity(ratio, kind) {
        if (RC.trackSegments) {
          if (kind === "line" && RC.trackSegments.lineOpacity) return RC.trackSegments.lineOpacity(ratio);
          if (kind === "dot" && RC.trackSegments.dotOpacity) return RC.trackSegments.dotOpacity(ratio);
        }
        return kind === "dot" ? 0.15 + 0.6 * ratio : 0.12 + 0.7 * ratio;
      }

      function trackSegments(pts) {
        if (RC.trackSegments && RC.trackSegments.split) {
          return RC.trackSegments.split(pts, RC.trackSegments.DEFAULT_GAP_MS);
        }
        var total = pts.length;
        return [{ points: pts, ratios: pts.map(function (_, i) { return total > 1 ? i / (total - 1) : 1; }) }];
      }

      function drawTracks(left, top, scale, z) {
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
              var d = toDisplay(pt.lat, pt.lon);
              var q = project(d.lat, d.lon, z, scale, left, top);
              if (!q) return;
              q.ratio = segment.ratios[index];
              screen.push(q);
            });
            if (!screen.length) return;
            ctx.save();
            ctx.lineJoin = "round";
            ctx.lineCap = "round";
            ctx.strokeStyle = color;
            if (style === "fade" || style === "fadeDots") {
              ctx.lineWidth = 2;
              for (var i = 1; i < screen.length; i++) {
                ctx.globalAlpha = trackOpacity(screen[i].ratio, "line");
                ctx.beginPath();
                ctx.moveTo(screen[i - 1].x, screen[i - 1].y);
                ctx.lineTo(screen[i].x, screen[i].y);
                ctx.stroke();
              }
            } else if (screen.length >= 2) {
              ctx.globalAlpha = style === "dots" ? 0.38 : style === "arrows" ? 0.32 : 0.7;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(screen[0].x, screen[0].y);
              for (var j = 1; j < screen.length; j++) ctx.lineTo(screen[j].x, screen[j].y);
              ctx.stroke();
            }
            ctx.fillStyle = color;
            if (style === "dots" || style === "fadeDots") {
              var lastX = null;
              var lastY = null;
              screen.forEach(function (pt) {
                if (lastX != null && Math.abs(pt.x - lastX) + Math.abs(pt.y - lastY) < 9) return;
                ctx.globalAlpha = style === "fadeDots" ? trackOpacity(pt.ratio, "dot") : 0.55;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
                ctx.fill();
                lastX = pt.x;
                lastY = pt.y;
              });
            }
            if (style === "arrows" && screen.length >= 2) {
              ctx.globalAlpha = 0.75;
              var prevX = -Infinity;
              var prevY = -Infinity;
              for (var k = 1; k < screen.length - 1; k++) {
                var a = screen[k - 1];
                var b = screen[k];
                var dx = b.x - a.x;
                var dy = b.y - a.y;
                var len = Math.sqrt(dx * dx + dy * dy);
                if (len < 2) continue;
                if (Math.abs(b.x - prevX) + Math.abs(b.y - prevY) < 12) continue;
                drawTrackArrow(b.x, b.y, dx / len, dy / len, 5.5);
                prevX = b.x;
                prevY = b.y;
              }
              if (segIndex === segments.length - 1) {
                var ea = screen[screen.length - 2];
                var eb = screen[screen.length - 1];
                var ex = eb.x - ea.x;
                var ey = eb.y - ea.y;
                var elen = Math.sqrt(ex * ex + ey * ey);
                if (elen > 2) {
                  ctx.globalAlpha = 0.9;
                  drawTrackArrow(eb.x, eb.y, ex / elen, ey / elen, 7);
                }
              }
            }
            ctx.restore();
          });
        });
      }

      function drawLayer(layer, z, x0, y0, cols, rows, maxIndex, left, top, tilePx) {
        for (var row = 0; row < rows; row++) {
          for (var col = 0; col < cols; col++) {
            var x = x0 + col;
            var y = y0 + row;
            if (y < 0 || y > maxIndex) continue;
            var wrappedX = ((x % (maxIndex + 1)) + maxIndex + 1) % (maxIndex + 1);
            var key = layer + "/" + z + "/" + wrappedX + "/" + y;
            var entry = tiles.get(key);
            if (entry && entry.state === "ready" && entry.img) {
              ctx.drawImage(entry.img, x * tilePx - left, y * tilePx - top, tilePx, tilePx);
            } else {
              requestTile(layer, z, wrappedX, y);
            }
          }
        }
      }

      function ageColor(minutes) {
        if (minutes <= 15) return "#ef4444";
        if (minutes <= 60) return "#f59e0b";
        return "#94a3b8";
      }

      function drawStations(left, top, scale, z) {
        stations.forEach(function (station) {
          var point = project(
            station.displayLatitude != null ? station.displayLatitude : station.latitude,
            station.displayLongitude != null ? station.displayLongitude : station.longitude,
            z, scale, left, top);
          if (!point) return;
          var color = station.isSelf ? "#2563eb" : ageColor(station.ageMinutes || 0);
          var active = !!(selectedCallsign && station.callsign === selectedCallsign);
          if (!station.isSelf && RC.mapStationStyle &&
              RC.mapStationStyle.drawStation(ctx, station, {
                x: point.x, y: point.y, selected: active,
                halo: "#ffffff", text: "#0f172a", accent: "#2563eb"
              })) {
            return;
          }
          if (!station.isSelf && RC.aprsSymbols) {
            RC.aprsSymbols.draw(ctx, station.symbolTable, station.symbolCode,
              point.x, point.y, active ? 26 : 22, {
                selected: active,
                accent: "rgba(37,99,235,.20)"
              });
            return;
          }
          ctx.beginPath();
          ctx.arc(point.x, point.y, station.isSelf ? 7 : 5, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();
          if (active) {
            ctx.beginPath();
            ctx.arc(point.x, point.y, 11, 0, Math.PI * 2);
            ctx.strokeStyle = color;
            ctx.stroke();
          }
        });
      }

      function project(lat, lon, z, scale, left, top) {
        var x = V.lonToWorldX(lon, z - 1) * scale - left;
        var y = V.latToWorldY(lat, z - 1) * scale - top;
        if (x < -2000 || y < -2000 || x > state.width + 2000 || y > state.height + 2000) return null;
        return { x: x, y: y };
      }

      // ---------------------- 手势 ----------------------

      var pointers = new Map();
      var gesture = null;

      function localPoint(event) {
        var rect = canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
      }

      function onPointerDown(event) {
        canvas.setPointerCapture && canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, localPoint(event));
        if (pointers.size === 1) {
          gesture = { mode: "pan", start: localPoint(event),
            center: { lat: state.center.lat, lon: state.center.lon } };
        } else if (pointers.size === 2) {
          var pts = Array.from(pointers.values());
          gesture = {
            mode: "pinch",
            distance: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
            mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
            zoom: state.zoom,
            center: { lat: state.center.lat, lon: state.center.lon }
          };
        }
      }

      function onPointerMove(event) {
        if (!pointers.has(event.pointerId)) return;
        pointers.set(event.pointerId, localPoint(event));
        if (!gesture) return;
        if (gesture.mode === "pan" && pointers.size === 1) {
          var now = localPoint(event);
          panBy(gesture.start.x - now.x, gesture.start.y - now.y);
        } else if (gesture.mode === "pinch" && pointers.size === 2) {
          var pts = Array.from(pointers.values());
          var distance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          var ratio = distance / (gesture.distance || 1);
          var zoom = clamp(gesture.zoom + Math.log(ratio) / Math.LN2, MIN_ZOOM, MAX_ZOOM);
          zoomAt(pts[0].x + (pts[1].x - pts[0].x) / 2,
                 pts[0].y + (pts[1].y - pts[0].y) / 2, zoom);
        }
      }

      function onPointerUp(event) {
        pointers.delete(event.pointerId);
        if (pointers.size === 0) gesture = null;
        if (pointers.size === 1) {
          var pts = Array.from(pointers.values());
          gesture = { mode: "pan", start: pts[0],
            center: { lat: state.center.lat, lon: state.center.lon } };
        }
      }

      function panBy(dx, dy) {
        if (!dx && !dy) return;
        var z = Math.round(state.zoom);
        var worldX = V.lonToWorldX(state.center.lon, z) + dx;
        var worldY = V.latToWorldY(state.center.lat, z) + dy;
        state.center = {
          lon: V.worldXToLon(worldX, z),
          lat: V.worldYToLat(worldY, z)
        };
        state.userMoved = true;
        schedule();
        notify(state.center, state.zoom);
      }

      function zoomAt(px, py, nextZoom) {
        nextZoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
        if (Math.abs(nextZoom - state.zoom) < 1e-4) return;
        // 保持 (px, py) 下的地理点不动
        var z0 = Math.round(state.zoom);
        var scale0 = Math.pow(2, state.zoom - z0);
        var wc = worldCenter(state.zoom);
        var left0 = wc.x * scale0 - state.width / 2;
        var top0 = wc.y * scale0 - state.height / 2;
        var baseX = (left0 + px) / scale0;
        var baseY = (top0 + py) / scale0;

        var z1 = Math.round(nextZoom);
        var scale1 = Math.pow(2, nextZoom - z1);
        var worldX = baseX * scale1 - px;
        var worldY = baseY * scale1 - py;
        // 换成新层级的世界像素再求中心
        var newCenterX = (worldX + state.width / 2) / scale1;
        var newCenterY = (worldY + state.height / 2) / scale1;
        state.zoom = nextZoom;
        state.center = {
          lon: V.worldXToLon(newCenterX, z1),
          lat: V.worldYToLat(newCenterY, z1)
        };
        state.userMoved = true;
        schedule();
        notify(state.center, state.zoom);
      }

      function onWheel(event) {
        event.preventDefault();
        var point = localPoint(event);
        zoomAt(point.x, point.y, state.zoom - Math.sign(event.deltaY) * 0.5);
      }

      var dblTimer = null;
      function onDoubleClick(event) {
        var point = localPoint(event);
        var target = clamp(state.zoom + 1, MIN_ZOOM, MAX_ZOOM);
        var start = state.zoom;
        var startedAt = Date.now();
        if (dblTimer) global.clearInterval(dblTimer);
        dblTimer = global.setInterval(function () {
          var t = Math.min(1, (Date.now() - startedAt) / 200);
          zoomAt(point.x, point.y, start + (target - start) * t);
          if (t >= 1) {
            global.clearInterval(dblTimer);
            dblTimer = null;
          }
        }, 16);
      }

      function onClick(event) {
        var point = localPoint(event);
        var z = Math.max(0, Math.min(18, Math.floor(state.zoom) + 1));
        var scale = Math.pow(2, state.zoom + 1 - z);
        var wc = {
          x: V.lonToWorldX(state.center.lon, z - 1),
          y: V.latToWorldY(state.center.lat, z - 1)
        };
        var left = wc.x * scale - state.width / 2;
        var top = wc.y * scale - state.height / 2;
        var hit = null;
        var best = 16;
        stations.forEach(function (station) {
          var p = project(
            station.displayLatitude != null ? station.displayLatitude : station.latitude,
            station.displayLongitude != null ? station.displayLongitude : station.longitude,
            z, scale, left, top);
          if (!p) return;
          var d = Math.hypot(p.x - point.x, p.y - point.y);
          if (d < best) { best = d; hit = station; }
        });
        if (hit && typeof opts.onSelect === "function") opts.onSelect(hit);
      }

      // ---------------------- 对外接口 ----------------------

      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerUp);
      canvas.addEventListener("pointercancel", onPointerUp);
      canvas.addEventListener("wheel", onWheel, { passive: false });
      canvas.addEventListener("dblclick", onDoubleClick);
      canvas.addEventListener("click", onClick);

      resize();

      return {
        el: canvas,
        resize: resize,
        setData: function (list, self) {
          stations = (list || []).map(function (item) {
            var d = toDisplay(item.latitude, item.longitude);
            return {
              callsign: item.callsign,
              latitude: item.latitude,
              longitude: item.longitude,
              displayLatitude: d.lat,
              displayLongitude: d.lon,
              symbolTable: item.symbolTable,
              symbolCode: item.symbolCode,
              ageMinutes: item.ageMinutes || 0,
              isSelf: false
            };
          });
          if (self && typeof self.latitude === "number") {
            var sd = toDisplay(self.latitude, self.longitude);
            stations.push({
              callsign: self.callsign || "本台",
              latitude: self.latitude,
              longitude: self.longitude,
              displayLatitude: sd.lat,
              displayLongitude: sd.lon,
              ageMinutes: 0,
              isSelf: true
            });
          }
          me = self || null;
          schedule();
        },
        setSelected: function (callsign) {
          selectedCallsign = callsign;
          schedule();
        },
        setTracks: function (list) {
          tracks = list || [];
          schedule();
        },
        setRotation: function () { /* 栅格模式固定正北朝上 */ },
        getCenter: function () {
          var wgs = fromDisplay(state.center.lat, state.center.lon);
          return { lat: wgs.lat, lon: wgs.lon };
        },
        getZoom: function () { return state.zoom; },
        screenToLatLon: function (x, y) {
          var z = Math.round(state.zoom);
          var scale = Math.pow(2, state.zoom - z);
          var wc = worldCenter(state.zoom);
          var left = wc.x * scale - state.width / 2;
          var top = wc.y * scale - state.height / 2;
          return fromDisplay(V.worldYToLat(top + y, state.zoom),
                             V.worldXToLon(left + x, state.zoom));
        },
        centerOn: function (lat, lon, zoom) {
          state.center = toDisplay(lat, lon);
          if (typeof zoom === "number") state.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
          state.userMoved = true;
          schedule();
          notify(state.center, state.zoom);
        },
        hasUserMoved: function () { return state.userMoved; },
        // 调试/自检用：同步立即重绘（后台标签页 rAF 被挂起时使用）
        flush: function () { draw(); },
        // 调试/自检用：读取渲染状态
        debugState: function () {
          var center = fromDisplay(state.center.lat, state.center.lon);
          return {
            width: state.width, height: state.height, zoom: state.zoom,
            center: center, tiles: tiles.size, queued: queue.length, draws: drawCount,
            ready: Array.from(tiles.values()).filter(function (t) { return t.state === "ready"; }).length
          };
        },
        destroy: function () {
          canvas.removeEventListener("pointerdown", onPointerDown);
          canvas.removeEventListener("pointermove", onPointerMove);
          canvas.removeEventListener("pointerup", onPointerUp);
          canvas.removeEventListener("pointercancel", onPointerUp);
          canvas.removeEventListener("wheel", onWheel);
          canvas.removeEventListener("dblclick", onDoubleClick);
          canvas.removeEventListener("click", onClick);
          if (rafId) global.cancelAnimationFrame(rafId);
          tiles.clear();
          queue.length = 0;
          if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        }
      };
    }
  };
})(window);
