/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/mini.js —— 聊天内嵌小网格
 *
 * 只画 Canvas 网格与相对位置，不创建 WebGL、不联网。
 * 数据来自 canvas 的 data-mini-* 属性，由页面渲染后调用 mountAll。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var V = RC.mapViewport;

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.documentElement).getPropertyValue(name);
    return value && value.trim() ? value.trim() : fallback;
  }

  function palette() {
    return {
      bg: cssVar("--rc-surface-2", "#eef2f7"),
      line: cssVar("--rc-border", "#d7dee8"),
      accent: cssVar("--rc-accent", "#2563eb"),
      blue: cssVar("--rc-blue", "#3b82f6"),
      text: cssVar("--rc-text-2", "#5b6b80")
    };
  }

  function numberAttr(canvas, name) {
    var raw = canvas.getAttribute(name);
    if (raw == null || raw === "") return null;
    var value = parseFloat(raw);
    return isFinite(value) ? value : null;
  }

  function draw(canvas, opts) {
    if (!canvas || !canvas.getContext) return;
    opts = opts || {};
    var rect = canvas.getBoundingClientRect();
    var width = rect.width;
    var height = rect.height;
    if (!width || !height) return;

    var dpr = global.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var p = palette();
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, width, height);

    var target = opts.target || null;
    var self = opts.self || null;
    if (!target && !self) return;

    var points = [];
    if (target) points.push(target);
    if (self) points.push(self);
    var fit = V.fitBounds(points, width, height, 22, 1, 15, 12) || {
      center: target || self,
      zoom: 12
    };
    var center = fit.center;
    var zoom = fit.zoom;

    ctx.lineWidth = 1;
    ctx.strokeStyle = p.line;
    for (var i = 1; i < 6; i++) {
      var x = width * i / 6;
      var y = height * i / 6;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    function drawPoint(point, color, radius) {
      if (!point) return;
      var screen = V.project(point.lat, point.lon, center, zoom, width, height);
      if (screen.x < -10 || screen.x > width + 10 || screen.y < -10 || screen.y > height + 10) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    if (self && target) {
      var a = V.project(self.lat, self.lon, center, zoom, width, height);
      var b = V.project(target.lat, target.lon, center, zoom, width, height);
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    drawPoint(self, p.blue, 5);
    drawPoint(target, p.accent, 5);

    if (!target) {
      ctx.fillStyle = p.text;
      ctx.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText("网格", 8, 14);
    }
  }

  function mountAll(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll("canvas[data-mini-lat][data-mini-lon]");
    Array.prototype.forEach.call(nodes, function (canvas) {
      var target = {
        lat: numberAttr(canvas, "data-mini-lat"),
        lon: numberAttr(canvas, "data-mini-lon")
      };
      var selfLat = numberAttr(canvas, "data-mini-self-lat");
      var selfLon = numberAttr(canvas, "data-mini-self-lon");
      var self = selfLat != null && selfLon != null ? { lat: selfLat, lon: selfLon } : null;
      if (target.lat == null || target.lon == null) return;
      var run = function () { draw(canvas, { target: target, self: self }); };
      if (global.requestAnimationFrame) global.requestAnimationFrame(run);
      else setTimeout(run, 0);
    });
  }

  RC.mapMini = { draw: draw, mountAll: mountAll };
})(window);
