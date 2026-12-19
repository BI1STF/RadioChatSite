/* ============================================================
 * RadioChat · 共用 Web 页面
 * js/map/overview.js —— 标准地图概览（固定比例）
 *
 * 约束：按原始宽高比完整显示，不缩放、不裁切、不重采样；
 * 只叠加经纬网格、中心读数与文字，不叠加台站点、不提供比例尺。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.documentElement).getPropertyValue(name);
    return value && value.trim() ? value.trim() : fallback;
  }

  function palette() {
    return {
      line: "rgba(15,23,42,.28)",
      text: "rgba(15,23,42,.72)",
      accent: cssVar("--rc-accent", "#2563eb")
    };
  }

  function formatLon(lon) {
    return Math.abs(lon).toFixed(2) + "°" + (lon < 0 ? "W" : "E");
  }

  function formatLat(lat) {
    return Math.abs(lat).toFixed(2) + "°" + (lat < 0 ? "S" : "N");
  }

  function create(container, opts) {
    opts = opts || {};
    var image = document.createElement("img");
    image.className = "map-overview-img";
    image.alt = "";
    image.decoding = "async";
    var canvas = document.createElement("canvas");
    canvas.className = "map-overview-grid";
    container.appendChild(image);
    container.appendChild(canvas);
    var ctx = canvas.getContext("2d");

    var loaded = false;
    var failed = false;
    var stations = [];
    var me = null;
    var selfStatus = "locating";
    var width = 0;
    var height = 0;
    var dpr = 1;

    var retried = false;
    image.addEventListener("load", function () {
      loaded = true;
      failed = false;
      render();
    });
    image.addEventListener("error", function () {
      failed = true;
      loaded = false;
      // 首次失败重试一次（换查询参数，绕开 WebView 的失败缓存）
      if (!retried && opts.image) {
        retried = true;
        image.src = opts.image + (opts.image.indexOf("?") >= 0 ? "&" : "?") + "retry=1";
        return;
      }
      if (opts.onError) opts.onError({ src: image.currentSrc || opts.image });
    });
    if (opts.image) image.src = opts.image;

    function containRect() {
      var boxW = width;
      var boxH = height;
      var iw = image.naturalWidth || 1;
      var ih = image.naturalHeight || 1;
      var scale = Math.min(boxW / iw, boxH / ih);
      var w = iw * scale;
      var h = ih * scale;
      return { x: (boxW - w) / 2, y: (boxH - h) / 2, w: w, h: h };
    }

    function render() {
      if (!ctx || !width || !height) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!loaded) return;

      var extent = opts.extent;
      if (!extent) return;
      var p = palette();
      var imageRect = containRect();
      var frame = opts.gridRect || { x: 0, y: 0, w: 1, h: 1 };
      var rect = {
        x: imageRect.x + imageRect.w * frame.x,
        y: imageRect.y + imageRect.h * frame.y,
        w: imageRect.w * frame.w,
        h: imageRect.h * frame.h
      };
      var cols = 6;
      var rows = 4;

      ctx.lineWidth = 1;
      ctx.strokeStyle = p.line;
      ctx.fillStyle = p.text;
      ctx.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";

      // 只铺主图区域；图幅自带标题/图例/南海诸岛插图不叠网格，避免遮挡
      for (var i = 0; i <= cols; i++) {
        var x = rect.x + rect.w * i / cols;
        ctx.beginPath();
        ctx.moveTo(x, rect.y);
        ctx.lineTo(x, rect.y + rect.h);
        ctx.stroke();
      }

      for (var j = 0; j <= rows; j++) {
        var y = rect.y + rect.h * j / rows;
        ctx.beginPath();
        ctx.moveTo(rect.x, y);
        ctx.lineTo(rect.x + rect.w, y);
        ctx.stroke();
      }

      drawSelf(p, rect, extent);
    }

    /** 本台定位点：概览图上只标本台位置，不标其他台站 */
    function selfPoint() {
      if (!me || !isFinite(me.latitude) || !isFinite(me.longitude)) return null;
      if (me.latitude === 0 && me.longitude === 0) return null;
      return { lat: me.latitude, lon: me.longitude };
    }

    function drawSelf(p, rect, extent) {
      var point = selfPoint();
      var text = point
        ? (RC.i18n ? RC.i18n.t("map.overview.self") + " " : "") +
          formatLat(point.lat) + " " + formatLon(point.lon)
        : (RC.i18n ? RC.i18n.t(
            selfStatus === "denied" ? "map.overview.denied" : "map.overview.no_fix"
          ) : "");

      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255,255,255,.9)";

      var x = rect.x + rect.w / 2;
      var y = rect.y + rect.h / 2;

      if (point) {
        var ratioX = (point.lon - extent.lonMin) / (extent.lonMax - extent.lonMin);
        var ratioY = (extent.latMax - point.lat) / (extent.latMax - extent.latMin);
        var inside = ratioX >= 0 && ratioX <= 1 && ratioY >= 0 && ratioY <= 1;
        x = rect.x + rect.w * Math.max(0, Math.min(1, ratioX));
        y = rect.y + rect.h * Math.max(0, Math.min(1, ratioY));
        // 超出图幅时贴边显示，并在坐标前标注「约」，避免误读为图内位置
        if (!inside) text = RC.i18n ? RC.i18n.t("map.overview.approx") + " " + text : text;

        ctx.strokeStyle = p.accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x - 9, y);
        ctx.lineTo(x + 9, y);
        ctx.moveTo(x, y - 9);
        ctx.lineTo(x, y + 9);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,.9)";
        ctx.lineWidth = 3;
      }

      var labelX = Math.max(rect.x + 70, Math.min(rect.x + rect.w - 70, x));
      var labelY = Math.min(rect.y + rect.h - 6, y + 22);
      ctx.strokeText(text, labelX, labelY);
      ctx.fillStyle = p.text;
      ctx.fillText(text, labelX, labelY);
      ctx.textAlign = "left";
      ctx.lineWidth = 1;
    }

    function resize() {
      var rect = container.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      dpr = global.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      render();
    }

    function setData(nextStations, nextMe, nextStatus) {
      stations = nextStations || [];
      me = nextMe || null;
      selfStatus = nextStatus || (me ? "authorized" : "locating");
      render();
    }

    function getCenter() {
      var point = selfPoint();
      if (point) return point;
      if (opts.center) return { lat: opts.center.lat, lon: opts.center.lon };
      var extent = opts.extent || {
        latMin: 3.8, latMax: 53.6, lonMin: 73.5, lonMax: 135.1
      };
      return {
        lat: (extent.latMin + extent.latMax) / 2,
        lon: (extent.lonMin + extent.lonMax) / 2
      };
    }

    function isReady() {
      return loaded;
    }

    function destroy() {
      if (image.parentNode) image.parentNode.removeChild(image);
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      ctx = null;
    }

    resize();

    return {
      resize: resize,
      setData: setData,
      getCenter: getCenter,
      isReady: isReady,
      destroy: destroy
    };
  }

  RC.mapOverview = { create: create };
})(window);
