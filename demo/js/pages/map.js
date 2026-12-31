/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/map.js —— APRS 台站地图页
 *
 * 当前：网格模式（标准地图概览已按配置关闭，代码保留待后续启用）。
 * 网格完全离线：Canvas 2D 绘制经纬网、APRS 图标与手机朝向。
 * 在线台站范围开关只影响展示，数据由原生 APRS-IS 客户端提供。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;
  var CFG = RC.mapConfig;
  // 概览图幅暂不启用：坐标系与真机定位的匹配度未达要求
  var OVERVIEW_ENABLED = CFG.overview.enabled !== false;
  // 页面实例会被 Tab 切换销毁重建；在 IIFE 里保留最近一次视野，
  // 避免原生设置读写在切换瞬间存在延迟时回到旧视野。
  var lastViewportCache = null;

  function validPoint(lat, lon) {
    return isFinite(lat) && isFinite(lon) && !(lat === 0 && lon === 0);
  }

  function inExtent(lat, lon, extent) {
    return extent && lat >= extent.latMin && lat <= extent.latMax &&
      lon >= extent.lonMin && lon <= extent.lonMax;
  }

  /** 轨迹样式预览（小 SVG，随轨迹颜色着色） */
  function trackStylePreview(style, color) {
    var c = color || "#3b82f6";
    function line(d, opacity) {
      return '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2.2" ' +
        'stroke-linecap="round" stroke-linejoin="round"' +
        (opacity != null ? ' opacity="' + opacity + '"' : "") + "/>";
    }
    var dots = [[12, 17.5], [28, 14.5], [44, 12.5], [58, 8]].map(function (p) {
      return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.1" fill="' + c + '"/>';
    }).join("");
    var arrows = [[19, 15.8], [34, 13.4], [49, 11.2]].map(function (p) {
      return '<path d="M' + (p[0] - 3) + " " + (p[1] - 2.4) + " l6 2.4 -6 2.4 z\" fill=\"" + c + '"/>';
    }).join("");
    var fade = line("M4 19 L20 13", 0.18) + line("M20 13 L38 16", 0.42) +
      line("M38 16 L60 7", 0.85);
    if (style === "arrows") {
      return '<svg viewBox="0 0 64 24">' + line("M4 19 L60 7", 0.28) + arrows + "</svg>";
    }
    if (style === "dots") {
      return '<svg viewBox="0 0 64 24">' + line("M4 19 L60 7", 0.35) + dots + "</svg>";
    }
    if (style === "fade") {
      return '<svg viewBox="0 0 64 24">' + fade + "</svg>";
    }
    if (style === "fadeDots") {
      return '<svg viewBox="0 0 64 24">' + fade + dots + "</svg>";
    }
    return '<svg viewBox="0 0 64 24">' + line("M4 19 L60 7") + "</svg>";
  }

  // 轨迹样式编辑：大号样式预览 + 大色块（移动端可直接点）
  RC.shell.register({
    id: "track-style",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var styles = params.styles || [];
      var palette = params.palette || [];
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(RC.i18n.t("map.track.style_title"), function () { ctx.closeOverlay(); })
      ]);

      var styleSection = U.el("div", { class: "track-sheet-section" });
      styleSection.innerHTML =
        '<div class="track-sheet-title">' + U.esc(RC.i18n.t("map.track.custom_style")) + "</div>" +
        '<div class="track-style-grid">' +
        styles.map(function (style) {
          return '<button type="button" class="track-style-tile" data-style="' + style +
            '" aria-pressed="' + String(params.style === style) + '">' +
            '<span class="track-style-preview" data-preview="' + style + '">' +
            trackStylePreview(style, params.color) + "</span>" +
            '<span class="track-style-name">' + U.esc(RC.i18n.t("map.track.style." + style)) +
            "</span></button>";
        }).join("") + "</div>";
      wrap.appendChild(styleSection);

      var colorSection = U.el("div", { class: "track-sheet-section" });
      colorSection.innerHTML =
        '<div class="track-sheet-title">' + U.esc(RC.i18n.t("map.track.color")) + "</div>" +
        '<div class="track-color-grid">' +
        palette.map(function (color) {
          return '<button type="button" class="track-color-cell" data-color="' + color +
            '" aria-label="' + color + '" style="background:' + color + '"></button>';
        }).join("") + "</div>" +
        '<div class="track-sheet-actions">' +
          '<button type="button" class="track-sheet-default" data-color-default>' +
            '<span class="track-color-dot" style="background:' + params.defaultColor + '"></span>' +
            U.esc(RC.i18n.t("map.track.color.default")) + "</button>" +
          '<label class="track-sheet-custom">' + U.esc(RC.i18n.t("map.track.color.custom")) +
            '<input type="color" data-color-custom value="' + params.color + '" /></label>' +
        "</div>";
      wrap.appendChild(colorSection);

      function syncColor(color, isDefault) {
        Array.prototype.forEach.call(wrap.querySelectorAll("[data-color]"), function (cell) {
          var same = !isDefault &&
            cell.getAttribute("data-color").toLowerCase() === color.toLowerCase();
          cell.setAttribute("aria-pressed", String(same));
        });
        wrap.querySelector("[data-color-default]").setAttribute("aria-pressed", String(isDefault));
        wrap.querySelector("[data-color-custom]").value = color;
        Array.prototype.forEach.call(wrap.querySelectorAll("[data-preview]"), function (el) {
          el.innerHTML = trackStylePreview(el.getAttribute("data-preview"), color);
        });
      }
      syncColor(params.color, !!params.isDefault);

      Array.prototype.forEach.call(wrap.querySelectorAll("[data-style]"), function (btn) {
        btn.addEventListener("click", function () {
          Array.prototype.forEach.call(wrap.querySelectorAll("[data-style]"), function (other) {
            other.setAttribute("aria-pressed", String(other === btn));
          });
          if (params.onStyle) params.onStyle(btn.getAttribute("data-style"));
        });
      });
      Array.prototype.forEach.call(wrap.querySelectorAll("[data-color]"), function (cell) {
        cell.addEventListener("click", function () {
          var color = cell.getAttribute("data-color");
          syncColor(color, false);
          if (params.onColor) params.onColor(color);
        });
      });
      wrap.querySelector("[data-color-default]").addEventListener("click", function () {
        syncColor(params.defaultColor, true);
        if (params.onColor) params.onColor(null);
      });
      wrap.querySelector("[data-color-custom]").addEventListener("input", function (event) {
        syncColor(event.target.value, false);
        if (params.onColor) params.onColor(event.target.value);
      });

      return { el: wrap };
    }
  });

  // 台站详情：底部弹层，避免在地图列表里上下翻找卡片
  RC.shell.register({
    id: "station-detail",
    kind: "sheet",
    mount: function (ctx) {
      var params = ctx.params || {};
      var station = params.station || {};
      var ranges = params.ranges || [];
      var range = params.range || "12h";
      var trackOn = !!params.trackOn;
      var style = params.style || "fadeDots";
      var color = params.color || "#3b82f6";
      var isDefault = params.isDefault !== false;
      var isSelf = !!params.isSelf;
      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(station.callsign || RC.i18n.t("map.me"), function () {
          ctx.closeOverlay();
        })
      ]);

      var details = U.el("div", { class: "rc-card station-detail-card" });
      var rows = isSelf ? [
        [RC.i18n.t("station.latitude"), Number(station.latitude || 0).toFixed(4)],
        [RC.i18n.t("station.longitude"), Number(station.longitude || 0).toFixed(4)],
        [RC.i18n.t("station.status"), RC.i18n.t("map.me")]
      ] : [
        [RC.i18n.t("station.latitude"), Number(station.latitude || 0).toFixed(4)],
        [RC.i18n.t("station.longitude"), Number(station.longitude || 0).toFixed(4)],
        [RC.i18n.t("station.speed"), Number(station.speed || 0).toFixed(1) + " km/h"],
        [RC.i18n.t("station.course"), Number(station.course || 0).toFixed(0) + "°"],
        [RC.i18n.t("station.status"), station.statusText || "--"],
        [RC.i18n.t("station.last_heard"), U.fmtRelative(station.lastHeard)]
      ];
      details.innerHTML =
        '<dl class="station-grid">' +
        rows.map(function (row) {
          return "<dt>" + U.esc(row[0]) + "</dt><dd>" + U.esc(row[1]) + "</dd>";
        }).join("") +
        "</dl>";
      wrap.appendChild(details);

      var trackCard = U.el("div", { class: "rc-card station-track-sheet" });
      var offLabel = RC.i18n.t("map.track.off");
      var styleLabel = RC.i18n.t("map.track.style." + style);
      trackCard.innerHTML =
        '<div class="rc-slider-box track-range-box">' +
          '<div class="rc-slider-head">' +
            '<span>' + U.esc(RC.i18n.t("map.track.title")) + "</span>" +
            '<span class="rc-slider-val" data-range-value></span>' +
          "</div>" +
          '<input type="range" class="rc-slider" min="0" max="' + ranges.length +
            '" step="1" data-track-range aria-label="' +
            U.esc(RC.i18n.t("map.track.range")) + '" />' +
          '<div class="track-range-ticks">' +
          [offLabel].concat(ranges).map(function (label, index) {
            return '<button type="button" class="track-range-tick" data-range-tick="' + index +
              '" aria-pressed="false">' + label + "</button>";
          }).join("") +
          "</div>" +
        "</div>" +
        '<div class="track-style-row" data-style-row>' +
          '<span class="track-row-label">' + U.esc(RC.i18n.t("map.track.style")) + "</span>" +
          '<button type="button" class="track-style-summary" data-style-open>' +
            '<span class="track-style-preview-sm">' + trackStylePreview(style, color) + "</span>" +
            '<span data-style-name>' + U.esc(styleLabel) + "</span>" +
            '<span class="track-color-dot" style="background:' + color + '"></span>' +
            '<span class="track-color-text">' +
              U.esc(isDefault ? RC.i18n.t("map.track.color.default") : color.toUpperCase()) +
            "</span>" +
            '<span class="track-expand-caret">' + U.icon("chevron", 14) + "</span>" +
          "</button>" +
        "</div>";
      wrap.appendChild(trackCard);

      var slider = trackCard.querySelector("[data-track-range]");
      var valueEl = trackCard.querySelector("[data-range-value]");
      var styleRow = trackCard.querySelector("[data-style-row]");

      function paint(index) {
        var isOff = index === 0;
        valueEl.textContent = isOff ? offLabel : ranges[index - 1];
        valueEl.classList.toggle("is-off", isOff);
        slider.value = String(index);
        styleRow.classList.toggle("is-hidden", isOff);
        Array.prototype.forEach.call(trackCard.querySelectorAll("[data-range-tick]"), function (tick) {
          tick.setAttribute("aria-pressed",
            String(Number(tick.getAttribute("data-range-tick")) === index));
        });
      }
      paint(trackOn ? ranges.indexOf(range) + 1 : 0);

      slider.addEventListener("input", function () {
        paint(Number(slider.value));
      });
      slider.addEventListener("change", function () {
        if (params.onRange) params.onRange(Number(slider.value));
      });
      Array.prototype.forEach.call(trackCard.querySelectorAll("[data-range-tick]"), function (tick) {
        tick.addEventListener("click", function () {
          var index = Number(tick.getAttribute("data-range-tick"));
          paint(index);
          if (params.onRange) params.onRange(index);
        });
      });
      trackCard.querySelector("[data-style-open]").addEventListener("click", function () {
        if (params.onStyleOpen) params.onStyleOpen();
      });

      return { el: wrap };
    }
  });

  RC.shell.register({
    id: "map",
    tab: "map",
    icon: "map",

    title: "map.title",

    actions: function (ctx) {
      return [
        {
          icon: "refresh",
          title: RC.i18n.t("web.action.foreground"),
          onClick: function () { ctx.refresh(); }
        },
        {
          icon: "paperplane",
          title: RC.i18n.t("map.send_position"),
          onClick: function () { ctx.openSheet("location-confirm"); }
        }
      ];
    },

    mount: function (ctx) {
      var stations = [];
      var me = null;
      var selected = null;
      var smartBeaconing = false;
      var mode = OVERVIEW_ENABLED ? "overview" : "grid";
      // 地图朝向：north = 正北朝上，follow = 跟随手机朝向旋转
      var orientation = "north";
      var heading = null;
      var overview = null;
      var grid = null;
      var gridView = null;
      var rasterView = null;
      var onlineView = null;
      // 在线底图（可选）：设置、MapLibre 实例与失败计数
      var settings = null;
      var onlineProviderId = null;
      var onlineDatum = null;
      var onlineStyleKey = "";

      function customSources() {
        return (settings && settings.customSources) || [];
      }

      function customSourceById(id) {
        var list = customSources();
        for (var i = 0; i < list.length; i += 1) {
          if (list[i].id === id) return list[i];
        }
        return null;
      }

      function normalizeDatum(value) {
        return value === "gcj02" || value === "bd09" ? value : "wgs84";
      }

      function providerDatum() {
        var provider = currentProvider();
        return normalizeDatum(provider && provider.datum);
      }

      function isOnlineMode(modeName) {
        return modeName === "online" ||
          (typeof modeName === "string" && modeName.indexOf("custom:") === 0);
      }

      function providerIdForMode(modeName) {
        return modeName === "online" ? "tianditu" : modeName;
      }

      function currentProviderId() {
        return providerIdForMode(mode);
      }

      function currentProvider() {
        return RC.mapProviders.get(currentProviderId());
      }

      function customTileTemplate(source, settingsObj, layer) {
        layer = layer === "label" ? "label" : "tile";
        var base = (source && source.tileBase) || "";
        // 演示台 mock 直接返回完整模板；真机返回本地 tileBase，由原生 TileProxy 代取
        if (base && base.indexOf("{z}") >= 0) {
          if (layer === "label") return (source && source.labelUrlTemplate) || "";
          return base;
        }
        if (base) return base.replace(/\/$/, "") + "/" + layer + "/{z}/{x}/{y}";
        var root = (settingsObj && settingsObj.tileBase) || "";
        return root.replace(/\/$/, "") + "/" + source.id + "/" + layer + "/{z}/{x}/{y}";
      }

      function safeProviderKey(id) {
        return String(id || "").replace(/[^a-zA-Z0-9_-]/g, "_");
      }

      function customLabelLayerId(source) {
        return source ? "custom-label-" + safeProviderKey(source.id) : "";
      }

      function customTileLayerId(source) {
        return source ? "custom-tile-" + safeProviderKey(source.id) : "";
      }

      function providerHasLabelLayer(modeName) {
        if (!isOnlineMode(modeName) || modeName === "online") return false;
        var source = customSourceById(modeName);
        return !!(source && source.labelUrlTemplate);
      }

      function providerLabelLayerId(modeName) {
        if (!providerHasLabelLayer(modeName)) return "";
        return customLabelLayerId(customSourceById(modeName));
      }

      function currentRasterLayers() {
        // 演示副本：高德瓦片为单层底图，直接按 tile 模板加载
        if (mode === "online") return ["tile"];
        if (isOnlineMode(mode) && labelsVisible && providerHasLabelLayer(mode)) {
          return ["tile", "label"];
        }
        return ["tile"];
      }

      function providerStyleSignature() {
        if (!settings) return "";
        var id = currentProviderId();
        if (id === "tianditu") return "tianditu";
        var source = customSourceById(id);
        if (!source) return String(id);
        return [
          id,
          source.urlTemplate || "",
          source.labelUrlTemplate || "",
          source.datum || "wgs84",
          source.tileBase || ""
        ].join("|");
      }

      function registerCustomProviders(settingsObj) {
        customSources().forEach(function (source) {
          RC.mapProviders.register({
            id: source.id,
            label: source.name,
            kind: "raster",
            datum: normalizeDatum(source.datum),
            maxZoom: 18,
            requiresKey: false,
            custom: true,
            hasLabelLayer: !!source.labelUrlTemplate,
            attribution: "自定义图源",
            buildStyle: function (st) {
              var template = customTileTemplate(source, st, "tile");
              var sources = {
                tile: {
                  type: "raster",
                  tiles: [template],
                  tileSize: 256,
                  minzoom: 0,
                  maxzoom: 18
                }
              };
              var layers = [{
                id: customTileLayerId(source),
                type: "raster",
                source: "tile"
              }];
              if (source.labelUrlTemplate) {
                var labelTemplate = customTileTemplate(source, st, "label");
                if (labelTemplate) {
                  sources.label = {
                    type: "raster",
                    tiles: [labelTemplate],
                    tileSize: 256,
                    minzoom: 0,
                    maxzoom: 18
                  };
                  layers.push({
                    id: customLabelLayerId(source),
                    type: "raster",
                    source: "label",
                    layout: { visibility: labelsVisible ? "visible" : "none" }
                  });
                }
              }
              return { version: 8, sources: sources, layers: layers };
            }
          });
        });
      }

      function providerAvailable(modeName) {
        if (modeName === "online") {
          if (!settings) return false;
          var tianditu = (settings.providers || {}).tianditu || {};
          var approval = settings.approval || {};
          return !!(tianditu.enabled && tianditu.hasKey && approval.approvalNumber);
        }
        if (typeof modeName === "string" && modeName.indexOf("custom:") === 0) {
          var source = customSourceById(modeName);
          return !!(source && source.enabled && source.validatedAt);
        }
        return false;
      }

      function providerOfflineEnabled(modeName) {
        if (modeName === "online") {
          var tianditu = settings && settings.providers && settings.providers.tianditu;
          return !!(tianditu && tianditu.offlineEnabled);
        }
        var source = customSourceById(modeName);
        return !!(source && source.offlineEnabled);
      }

      function providerTileBase(modeName) {
        if (!settings) return "";
        if (modeName === "online") return settings.tileBase || "";
        var source = customSourceById(modeName);
        return source ? customTileTemplate(source, settings) : "";
      }
      // 在线台站：配置来自原生 APRS-IS 客户端
      var aprsSettings = null;
      var onlineRangeHours = 3;
      var onlineReceptionOn = true;
      var aprsStatus = "disconnected";
      var aprsLastError = "";
      var fullscreen = false;
      // 底部列表来源筛选：默认只显示本地射频台站
      var listSourceFilter = "local";
      var onlinePanelOpen = false;
      var onlineMap = null;
      // 老 WebView（无 WebGL）时的 Canvas 栅格后端
      var raster = null;
      // 自定义图源标注层显示开关：默认仅底图；用户选择由原生设置持久化
      var labelsVisible = false;
      var layerPanelOpen = false;
      // 统一视图状态：两种模式共用同一个「当前 z 与中心」，
      // 切换模式时以当前生效的那一侧为准，另一侧照着重新渲染
      var currentZoom = null;
      var currentCenter = null;
      // ---------------------- 视野持久化（1 天） ----------------------
      var VIEWPORT_TTL = 24 * 3600 * 1000;

      /** 读取有效期内（24h）的历史视野；损坏/过期/越界一律视为无记录 */
      function readStoredViewport() {
        var view = null;
        try {
          var raw = settings && settings.mapViewport;
          if (raw) view = JSON.parse(raw);
        } catch (e) {
          view = null;
        }
        // 内存缓存比原生持久化更新时优先使用（Tab 切换时 set/get 可能仍在途中）
        if (lastViewportCache &&
            (!view || lastViewportCache.savedAt > view.savedAt)) {
          view = lastViewportCache;
        }
        if (!view || typeof view.lat !== "number" || typeof view.lon !== "number" ||
            typeof view.zoom !== "number" || typeof view.savedAt !== "number") return null;
        if (Math.abs(view.lat) > 85 || Math.abs(view.lon) > 180) return null;
        if (!(view.zoom >= 2 && view.zoom <= 18)) return null;
        if (Date.now() - view.savedAt > VIEWPORT_TTL) return null;
        return view;
      }

      function saveViewportNow() {
        if (!viewportReady || currentZoom == null || !currentCenter) return;
        var view = {
          lat: currentCenter.lat, lon: currentCenter.lon,
          zoom: currentZoom, savedAt: Date.now()
        };
        // 先写内存缓存：即使原生 set 还没回包，切页回来也能立即恢复
        lastViewportCache = view;
        var payload;
        try {
          payload = JSON.stringify(view);
        } catch (e) {
          return;
        }
        // 不再用 localStorage：iOS 自定义 scheme 下是 null，改由原生设置持久化
        ctx.bridge.call("map.settings.set", { mapViewport: payload }).catch(function () {});
      }

      var saveViewportTimer = null;
      /** 真防抖：拖拽过程中不断重置，停止交互 500ms 后才写一次 */
      function scheduleSaveViewport() {
        if (saveViewportTimer) global.clearTimeout(saveViewportTimer);
        saveViewportTimer = global.setTimeout(function () {
          saveViewportTimer = null;
          saveViewportNow();
        }, 500);
      }

      var onlineReady = false;
      var onlineLib = null;
      var onlineMarkers = [];
      var onlineMarkerRef = null;
      var onlineSelfRef = null;
      var onlineBearing = null;
      var onlineErrors = 0;
      // 本轮在线渲染中成功出图（网络/缓存/父级）的瓦片数
      var onlineTileServed = 0;
      var onlineFallbackTimer = null;
      // 本轮在线渲染中成功返回的瓦片数（网络或缓存）
      var onlineTileHits = 0;
      var onlineFallbackShown = false;
      var maplibrePromise = null;
      var destroyed = false;
      var compassState = { rotation: null };
      var onlineEl = U.el("div", { class: "map-online is-hidden" });
      // 在线底图的朝向扇形叠加层：与网格使用同一套绘制参数
      var onlineSector = U.el("canvas", { class: "map-online-sector is-hidden" });
      // 在线底图失败时不再自动踢回网格：保留地图与台站图标，给可重试的提示条
      var onlineNotice = U.el("div", { class: "map-online-notice is-hidden" });
      // 本台定位状态：authorized / denied / locating
      var selfStatus = "locating";
      var hadFix = false;
      // 长时间无定位时给出明确提示（避免一直显示「定位中」）
      var fixTimeoutTimer = setTimeout(function () {
        if (!me && selfStatus !== "denied") {
          selfStatus = "timeout";
          applyMode();
          if (grid) grid.setData(visibleStations(), me, heading, selfStatus);
        }
      }, 20000);

      var wrap = U.el("div", { class: "rc-scrollpad" });
      // 署名/审图号叠加在地图内右下角
      var attribution = U.el("div", { class: "map-attribution" });

      // 顶部条：模式切换（网格 / 在线，概览启用时含概览）；朝向由右上角指北针切换
      var topbar = U.el("div", { class: "map-modebar" });

      var stage = U.el("div", { class: "map-stage map-page-stage" });
      var overviewEl = U.el("div", { class: "map-overview is-hidden" });
      var gridEl = U.el("div", { class: "map-grid" });
      // 指北针：点击切换「正北朝上 / 跟随旋转」，针体随地图旋转
      var compass = U.el("button", { class: "map-compass", type: "button", role: "button" });
      compass.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path class="map-compass-needle" d="M12 2.6 15.4 12 12 10.4 8.6 12z"></path>' +
        '<path class="map-compass-tail" d="M12 21.4 8.6 12 12 13.6 15.4 12z"></path>' +
        "</svg>" +
        '<span class="map-compass-n">N</span>' +
        '<span class="map-compass-state"></span>';
      // 回到站台（本台）位置：位于指北针下方
      var recenter = U.el("button", { class: "map-recenter is-disabled", type: "button" });
      recenter.innerHTML = U.icon("location", 18);
      // 在线台站范围：右上角 APRS 图标，点击展开 6 档选择
      var onlineToggle = U.el("button", {
        class: "map-online-toggle", type: "button",
        "aria-label": RC.i18n.t("map.online.toggle"), "aria-expanded": "false"
      });
      onlineToggle.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ' +
        'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="12" cy="12" r="3.2"></circle>' +
        '<path d="M7.6 7.6a6.2 6.2 0 0 0 0 8.8M16.4 7.6a6.2 6.2 0 0 1 0 8.8"></path>' +
        '<path d="M4.8 4.8a10.2 10.2 0 0 0 0 14.4M19.2 4.8a10.2 10.2 0 0 1 0 14.4"></path>' +
        "</svg>";
      var onlinePanel = U.el("div", { class: "map-online-panel is-hidden" });
      // 图层选项：自定义双图层图源（底图 + 标注）显示悬浮按钮
      var layerToggle = U.el("button", {
        class: "map-layer-toggle is-hidden", type: "button",
        "aria-label": RC.i18n.t("map.layers.toggle"), "aria-expanded": "false"
      });
      layerToggle.innerHTML = U.icon("layers", 18);
      var layerPanel = U.el("div", { class: "map-layer-panel is-hidden" });
      // 全屏：右上角最下方
      var fullscreenBtn = U.el("button", {
        class: "map-fullscreen", type: "button",
        "aria-label": RC.i18n.t("map.fullscreen.enter")
      });
      fullscreenBtn.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ' +
        'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
        '<path class="map-fullscreen-enter" d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"></path>' +
        '<path class="map-fullscreen-exit is-hidden" d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"></path>' +
        "</svg>";
      // 瓦片处理进度：右上角、指北针左侧，小字右对齐
      var tileProgress = U.el("div", { class: "map-tile-progress is-hidden" });
      // 缩放时在左上角显示层级，便于判断当前范围
      var zoomBadge = U.el("div", { class: "map-zoom-badge is-hidden" });
      // 自绘比例尺：与网格模式同一套取整规则
      var scaleBar = U.el("div", { class: "map-scale is-hidden" });
      scaleBar.innerHTML = '<span class="map-scale-text"></span><span class="map-scale-line"></span>';
      var onlineWrap = U.el("div", { class: "map-fab-group" });
      U.append(onlineWrap, [onlineToggle, onlinePanel]);
      var layerWrap = U.el("div", { class: "map-fab-group is-hidden" });
      U.append(layerWrap, [layerToggle, layerPanel]);
      var sideTools = U.el("div", { class: "map-fab-stack" });
      U.append(sideTools, [compass, recenter, onlineWrap, layerWrap, fullscreenBtn]);
      U.append(stage, [overviewEl, gridEl, onlineEl, onlineSector, onlineNotice, sideTools,
        scaleBar, zoomBadge, tileProgress, attribution]);

      var controls = U.el("div", { class: "map-controls" });
      var section = U.el("section", { class: "rc-section" });
      U.append(wrap, [topbar, stage, controls, section]);

      function referencePoint() {
        if (me && validPoint(me.latitude, me.longitude)) {
          return { lat: me.latitude, lon: me.longitude };
        }
        if (grid) return grid.getCenter();
        return {
          lat: (CFG.overview.extent.latMin + CFG.overview.extent.latMax) / 2,
          lon: (CFG.overview.extent.lonMin + CFG.overview.extent.lonMax) / 2
        };
      }

      function bearingDistance(station) {
        var ref = referencePoint();
        var target = { lat: station.latitude, lon: station.longitude };
        if (!validPoint(ref.lat, ref.lon) || !validPoint(target.lat, target.lon)) return "";
        var bearing = Math.round(RC.coord.bearingDegrees(ref, target));
        var distance = RC.coord.formatDistance(RC.coord.haversineMeters(ref, target));
        return RC.i18n.t("map.bearing", { bearing: bearing, distance: distance });
      }

      // ---------------------- 在线台站范围 ----------------------
      var ONLINE_RANGES = [1, 3, 5, 12, 24];
      var ONLINE_RADIUS_METERS = 50000;

      /** 台站与本台（或地图中心）的直线距离 */
      function stationDistanceMeters(station) {
        var ref = referencePoint();
        var target = { lat: station.latitude, lon: station.longitude };
        if (!validPoint(ref.lat, ref.lon) || !validPoint(target.lat, target.lon)) return Infinity;
        return RC.coord.haversineMeters(ref, target);
      }

      /** 在线台站是否应展示：网关/在线接收开启，且 lastHeard 落在所选时间档内 */
      function onlineStationVisible(station) {
        if (station.source !== "aprsIs") return true;
        if (!onlineReceptionOn || !onlineRangeHours) return false;
        var heard = station.lastHeard ? Date.parse(station.lastHeard) : NaN;
        if (!isFinite(heard)) return false;
        // 50 km 半径由原生 APRS-IS filter 保证；Web 只按时间过滤，
        // 避免用户把地图拖远后在线台站凭空消失
        return heard >= Date.now() - onlineRangeHours * 3600 * 1000;
      }

      /** 当前应展示的台站：本地全量 + 在线按时间档与 50 km 过滤 */
      function visibleStations() {
        return (stations || []).filter(onlineStationVisible);
      }

      function rangeLabel(hours) {
        return hours
          ? RC.i18n.t("map.online.range.h" + hours)
          : RC.i18n.t("map.online.local");
      }

      function renderOnlineRange() {
        // 按钮始终显示；是否展示在线台站由网关开关与时间档共同决定
        onlineToggle.classList.remove("is-hidden");
        onlineWrap.classList.remove("is-hidden");
        onlineToggle.classList.toggle("is-active", !!onlineRangeHours);
        onlineToggle.setAttribute("aria-expanded", String(onlinePanelOpen));
        onlinePanel.classList.toggle("is-hidden", !onlinePanelOpen);
        if (!onlinePanelOpen) return;
        var options = [0].concat(ONLINE_RANGES);
        onlinePanel.innerHTML =
          '<div class="map-online-panel-title">' +
            U.esc(RC.i18n.t("map.online.title")) + "</div>" +
          options.map(function (hours) {
            return '<button type="button" class="map-online-option' +
              (hours === onlineRangeHours ? " is-active" : "") +
              '" data-range="' + hours + '" role="radio" aria-checked="' +
              String(hours === onlineRangeHours) + '">' +
              U.esc(rangeLabel(hours)) + "</button>";
          }).join("") +
          '<div class="map-online-panel-hint">' +
            U.esc(onlineReceptionOn && aprsStatus === "connected"
              ? RC.i18n.t("map.online.hint")
              : RC.i18n.t("map.online.offline")) +
          "</div>";
        Array.prototype.forEach.call(onlinePanel.querySelectorAll("[data-range]"), function (btn) {
          btn.addEventListener("click", function () {
            setOnlineRange(parseInt(btn.getAttribute("data-range"), 10) || 0);
          });
        });
      }

      function setOnlineRange(hours) {
        onlineRangeHours = hours;
        onlinePanelOpen = false;
        renderOnlineRange();
        applyMode();
        renderControls();
        renderList();
        ctx.bridge.call("aprs.settings.set", { onlineRangeHours: hours }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function renderLayerControl() {
        var available = providerHasLabelLayer(mode);
        if (!available) layerPanelOpen = false;
        layerWrap.classList.toggle("is-hidden", !available);
        layerToggle.classList.toggle("is-hidden", !available);
        layerToggle.classList.toggle("is-active", available && labelsVisible);
        layerToggle.setAttribute("aria-expanded", String(layerPanelOpen));
        layerToggle.setAttribute("aria-label", RC.i18n.t("map.layers.toggle"));
        layerToggle.title = RC.i18n.t("map.layers.title");
        layerPanel.classList.toggle("is-hidden", !(available && layerPanelOpen));
        if (!available || !layerPanelOpen) return;
        var options = [
          { value: true, label: RC.i18n.t("map.layers.both") },
          { value: false, label: RC.i18n.t("map.layers.base") }
        ];
        layerPanel.innerHTML =
          '<div class="map-layer-panel-title">' +
            U.esc(RC.i18n.t("map.layers.title")) + "</div>" +
          options.map(function (opt) {
            return '<button type="button" class="map-layer-option' +
              (labelsVisible === opt.value ? " is-active" : "") +
              '" data-labels="' + String(opt.value) + '" role="radio" aria-checked="' +
              String(labelsVisible === opt.value) + '">' +
              U.esc(opt.label) + "</button>";
          }).join("");
        Array.prototype.forEach.call(layerPanel.querySelectorAll("[data-labels]"), function (btn) {
          btn.addEventListener("click", function (event) {
            event.stopPropagation();
            labelsVisible = btn.getAttribute("data-labels") === "true";
            layerPanelOpen = false;
            applyLayerVisibility();
            renderLayerControl();
            ctx.bridge.call("map.settings.set", { customLabelsVisible: labelsVisible })
              .catch(function (err) { ctx.toast((err && (err.message || err.code)) || "error"); });
          });
        });
      }

      function applyLayerVisibility() {
        var layerId = providerLabelLayerId(mode);
        if (onlineMap && onlineMap.getLayer && layerId && onlineMap.getLayer(layerId)) {
          try {
            onlineMap.setLayoutProperty(layerId, "visibility", labelsVisible ? "visible" : "none");
          } catch (e) { /* 旧样式无该层时忽略 */ }
        }
        if (raster && raster.setLayers) {
          raster.setLayers(currentRasterLayers());
        }
      }

      function toggleLayerPanel(event) {
        if (event) event.stopPropagation();
        if (!providerHasLabelLayer(mode)) return;
        layerPanelOpen = !layerPanelOpen;
        if (layerPanelOpen && onlinePanelOpen) {
          onlinePanelOpen = false;
          renderOnlineRange();
        }
        renderLayerControl();
      }

      function toggleOnlinePanel(event) {
        if (event) event.stopPropagation();
        onlinePanelOpen = !onlinePanelOpen;
        if (onlinePanelOpen && layerPanelOpen) {
          layerPanelOpen = false;
          renderLayerControl();
        }
        renderOnlineRange();
      }

      function applyAprsSettings(res) {
        aprsSettings = res || null;
        var hours = aprsSettings ? parseInt(aprsSettings.onlineRangeHours, 10) : 3;
        onlineRangeHours = ONLINE_RANGES.indexOf(hours) >= 0 ? hours : 3;
        // 网关总开关与在线接收同时开启，才展示在线台站与范围按钮
        onlineReceptionOn = aprsSettings
          ? (!!aprsSettings.enabled && aprsSettings.receiveOnline !== false)
          : true;
        if (!onlineReceptionOn && listSourceFilter === "online") listSourceFilter = "local";
        aprsStatus = (aprsSettings && aprsSettings.status) || "disconnected";
        aprsLastError = (aprsSettings && aprsSettings.lastError) || "";
        renderOnlineRange();
        applyMode();
        renderList();
      }

      function loadAprsSettings() {
        if (RC.bridge.supports && !RC.bridge.supports("aprs.settings.get")) {
          renderOnlineRange();
          return;
        }
        ctx.bridge.call("aprs.settings.get")
          .then(applyAprsSettings)
          .catch(function () { renderOnlineRange(); });
      }

      // ---------------------- 地图全屏 ----------------------
      var fullscreenPushed = false;
      var fullscreenScrollTop = 0;

      function applyFullscreen(next) {
        var entering = !!next && !fullscreen;
        var content = wrap.parentNode;
        // 必须在隐藏列表/地图之前记录滚动位置，否则滚动高度收缩会被夹成 0
        if (entering && content) fullscreenScrollTop = content.scrollTop;
        fullscreen = !!next;
        stage.classList.toggle("is-map-fullscreen", fullscreen);
        wrap.classList.toggle("is-map-fullscreen", fullscreen);
        // 全屏隐藏地图类型选择、台站列表与详情卡，只保留地图与地图内控件
        topbar.classList.toggle("is-hidden", fullscreen);
        controls.classList.toggle("is-hidden", fullscreen);
        section.classList.toggle("is-hidden", fullscreen);
        topbar.style.top = "";
        topbar.classList.remove("is-map-fullscreen");
        stage.style.top = "";
        stage.style.paddingTop = "";
        // 全屏时锁住内容区滚动，退出时恢复原滚动位置：
        // iOS 的滚动容器会把 fixed 变成随内容滚动，绝对定位 + 锁滚动更稳
        if (content && content.classList) {
          content.classList.toggle("is-map-fullscreen", fullscreen);
          if (fullscreen) {
            content.scrollTop = 0;
          } else {
            // 等列表/地图恢复布局后再还原滚动位置，避免被滚动高度夹成 0
            global.requestAnimationFrame(function () {
              global.requestAnimationFrame(function () {
                content.scrollTop = fullscreenScrollTop;
              });
            });
          }
        }
        fullscreenBtn.setAttribute("aria-label",
          RC.i18n.t(fullscreen ? "map.fullscreen.exit" : "map.fullscreen.enter"));
        fullscreenBtn.querySelector(".map-fullscreen-enter")
          .classList.toggle("is-hidden", fullscreen);
        fullscreenBtn.querySelector(".map-fullscreen-exit")
          .classList.toggle("is-hidden", !fullscreen);
        if (onlinePanelOpen) {
          onlinePanelOpen = false;
          renderOnlineRange();
        }
        if (layerPanelOpen) {
          layerPanelOpen = false;
          renderLayerControl();
        }
        if (grid) grid.resize();
        if (onlineMap) onlineMap.resize();
        if (raster && raster.resize) raster.resize();
      }

      function enterFullscreen() {
        if (fullscreen) return;
        applyFullscreen(true);
        fullscreenPushed = true;
        try { global.history.pushState({ rcMapFullscreen: true }, ""); } catch (e) { fullscreenPushed = false; }
      }

      function exitFullscreen() {
        fullscreenPushed = false;
        if (!fullscreen) return;
        applyFullscreen(false);
      }

      function onFullscreenBack() {
        if (!fullscreen) return;
        applyFullscreen(false);
        fullscreenPushed = false;
      }


      function ensureOverview() {
        if (!OVERVIEW_ENABLED) return null;
        if (overview) return overview;
        overview = RC.mapOverview.create(overviewEl, {
          image: CFG.overview.image,
          extent: CFG.overview.extent,
          gridRect: CFG.overview.gridRect,
          center: CFG.overview.center,
          onError: function (info) {
            ctx.bridge.call("log.write", {
              level: "error",
              message: "overview image failed: " + (info && info.src ? info.src : "unknown")
            }).catch(function () {});
            ctx.toast(RC.i18n.t("map.overview_unavailable"));
            setMode("grid");
          }
        });
        return overview;
      }

      function ensureGrid() {
        if (grid) return grid;
        gridView = RC.mapViews.create("grid", gridEl, {
          stations: stations,
          me: me,
          onSelect: function (station) {
            openStationDetail(station);
          },
          // 网格缩放/平移时记录统一视图状态，并同步左下角层级徽标
          onViewportChange: function (center, zoom) {
            if (mode !== "grid") return;
            currentZoom = zoom;
            currentCenter = { lat: center.lat, lon: center.lon };
            scheduleSaveViewport();
            showZoomLevel(zoom);
          }
        });
        grid = gridView.raw;
        if (global.RC) RC.__mapGrid = grid; // 演示页调试用
        return grid;
      }

      /** 与网格 map/grid.js 的 niceScaleMeters 完全一致 */
      function niceScaleMeters(mpp) {
        var raw = 90 * mpp;
        var pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
        var candidates = [1, 2, 5, 10];
        for (var i = 0; i < candidates.length; i++) {
          if (candidates[i] * pow >= raw) return candidates[i] * pow;
        }
        return 10 * pow;
      }

      /** WebGL 是否可用 */
      function hasWebGL() {
        try {
          var probe = document.createElement("canvas");
          return !!(probe.getContext("webgl") || probe.getContext("experimental-webgl"));
        } catch (e) {
          return false;
        }
      }

      /** MapLibre 需要的现代 API（Android 7 的 Chromium 5x 全缺） */
      function hasModernWebView() {
        return !!(global.AbortController && global.ResizeObserver && global.Worker);
      }

      function onlineBackend() {
        // 演示副本：直接使用 Canvas 栅格后端 + 高德瓦片，不依赖 MapLibre 资源
        return "raster";
      }

      function updateOnlineScale() {
        if (!isOnlineMode(mode) || (!onlineMap && !raster)) {
          scaleBar.classList.add("is-hidden");
          return;
        }
        var center = onlineMap ? onlineMap.getCenter()
          : { lat: raster.getCenter().lat, lng: raster.getCenter().lon };
        var zoom = onlineMap ? onlineMap.getZoom() : raster.getZoom();
        // 与 grid 的 metersPerPixel 完全一致（256px 世界口径）
        var mpp = 156543.03392 * Math.cos(Math.max(-85, Math.min(85, center.lat)) * Math.PI / 180)
          / Math.pow(2, zoom);
        var meters = niceScaleMeters(mpp);
        var px = Math.max(28, Math.round(meters / mpp));
        scaleBar.querySelector(".map-scale-line").style.width = px + "px";
        scaleBar.querySelector(".map-scale-text").textContent =
          meters >= 1000 ? (meters / 1000) + " km" : meters + " m";
        scaleBar.classList.remove("is-hidden");
      }

      function showZoomLevel(zoom) {
        // overview 只有静态图幅，不需要层级指示；网格与在线都要
        if (mode === "overview") return;
        if (typeof zoom !== "number" || !isFinite(zoom)) return;
        zoomBadge.textContent = "z" + (Math.round(zoom * 10) / 10);
        zoomBadge.classList.remove("is-hidden");
        // 与徽标同步刷新比例尺，避免首次加载时漏画
        updateOnlineScale();
      }

      var progressHideTimer = null;

      /** 隐藏进度：默认渐隐（加载结束），切换模式时立即隐藏 */
      function hideTileProgress(immediate) {
        if (progressHideTimer) {
          global.clearTimeout(progressHideTimer);
          progressHideTimer = null;
        }
        if (immediate) {
          tileProgress.classList.add("is-hidden");
          tileProgress.classList.remove("is-fading");
          tileProgress.textContent = "";
          return;
        }
        tileProgress.classList.add("is-fading");
        progressHideTimer = global.setTimeout(function () {
          progressHideTimer = null;
          tileProgress.classList.add("is-hidden");
          tileProgress.classList.remove("is-fading");
          tileProgress.textContent = "";
        }, 240);
      }

      /** 瓦片处理进度：在线/离线完成数，处理完由原生发 0 值清空（渐隐） */
      function renderTileProgress(payload) {
        if (!payload) return;
        var onlineTotal = payload.onlineTotal | 0;
        var offlineTotal = payload.offlineTotal | 0;
        if (!onlineTotal && !offlineTotal) {
          hideTileProgress(false);
          return;
        }
        var sep = RC.i18n.t("map.tile_progress.sep");
        var parts = [];
        if (payload.throttled) parts.push(RC.i18n.t("map.tile_progress.throttled"));
        parts.push(RC.i18n.t("map.tile_progress.online") +
          (payload.onlineDone | 0) + "/" + onlineTotal);
        parts.push(RC.i18n.t("map.tile_progress.offline") +
          (payload.offlineDone | 0) + "/" + offlineTotal);
        if (progressHideTimer) {
          global.clearTimeout(progressHideTimer);
          progressHideTimer = null;
        }
        tileProgress.textContent = parts.join(sep);
        tileProgress.classList.remove("is-hidden", "is-fading");
      }

      function updateAttribution() {
        if (mode === "online") {
          // 演示副本：底图直连高德瓦片
          attribution.textContent = RC.i18n.t("map.attribution.amap");
          return;
        }
        previousMode = mode;
        if (isOnlineMode(mode)) {
          var source = customSourceById(mode);
          attribution.textContent = RC.i18n.t("map.attribution.custom", {
            name: source ? source.name : mode
          });
          return;
        }
        if (mode === "overview") {
          attribution.textContent = CFG.overview.source + " · " +
            RC.i18n.t("map.approval", { code: CFG.overview.approvalNumber });
          return;
        }
        attribution.textContent = RC.i18n.t("map.grid.attribution") + " · " +
          RC.i18n.t(orientation === "follow" ? "map.grid.orientation.follow" : "map.grid.orientation.north");
      }

      /** 天地图是否可用：已启用 + 有 Key + 审图号可用 */
      function onlineAvailable() {
        return providerAvailable("online");
      }

      function renderTopbar() {
        var items = [];
        if (OVERVIEW_ENABLED) items.push({ mode: "overview", label: RC.i18n.t("map.mode.overview") });
        items.push({ mode: "grid", label: RC.i18n.t("map.mode.grid") });
        if (onlineAvailable()) items.push({ mode: "online", label: RC.i18n.t("map.mode.tianditu") });
        customSources().forEach(function (source) {
          if (source.enabled && source.validatedAt) {
            items.push({ mode: source.id, label: source.name });
          }
        });
        // 只有一种模式时不占用顶部空间
        if (items.length < 2) {
          topbar.innerHTML = "";
          return;
        }
        topbar.innerHTML = items.map(function (item) {
          return '<button class="map-mode" data-mode="' + U.esc(item.mode) + '">' +
            U.esc(item.label) + "</button>";
        }).join("");

        Array.prototype.forEach.call(topbar.querySelectorAll("[data-mode]"), function (button) {
          button.addEventListener("click", function () {
            setMode(button.getAttribute("data-mode"), true);
          });
        });
        updateTopbarState();
      }

      function updateTopbarState() {
        if (!topbar.querySelector("[data-mode]")) return;
        Array.prototype.forEach.call(topbar.querySelectorAll("[data-mode]"), function (button) {
          button.classList.toggle("is-active", button.getAttribute("data-mode") === mode);
        });
      }

      function updateTopbar() {
        updateTopbarState();
      }

      /** 指北针：跟随态高亮 + 针体随地图旋转；正北态针体朝上 */
      function updateCompass() {
        var follow = orientation === "follow";
        var rotation = follow && heading != null ? -heading : 0;
        compass.classList.toggle("is-follow", follow);
        var state = RC.i18n.t(follow ? "map.compass.follow" : "map.compass.north");
        if (compass.getAttribute("data-follow") !== String(follow)) {
          compass.setAttribute("data-follow", String(follow));
          compass.setAttribute("aria-label", state);
          compass.querySelector(".map-compass-state").textContent = state;
        }
        if (compassState.rotation !== rotation) {
          compassState.rotation = rotation;
          compass.querySelector("svg").style.transform = "rotate(" + rotation + "deg)";
        }
      }

      /** 在线底图朝向扇形：与网格同参数，叠加在 MapLibre 画布上 */
      var sectorFrame = null;
      function scheduleOnlineSector() {
        if (sectorFrame) return;
        sectorFrame = global.requestAnimationFrame(renderOnlineSector);
      }

      function renderOnlineSector() {
        sectorFrame = null;
        var context = onlineSector.getContext("2d");
        var width = onlineEl.clientWidth;
        var height = onlineEl.clientHeight;
        var visible = isOnlineMode(mode) && onlineMap && me &&
          heading != null && isFinite(heading);
        if (!visible || !width || !height) {
          onlineSector.classList.add("is-hidden");
          context.clearRect(0, 0, onlineSector.width, onlineSector.height);
          return;
        }
        var point = displayPoint(me.latitude, me.longitude);
        var projected = onlineMap.project([point.lon, point.lat]);
        var dpr = Math.min(3, global.devicePixelRatio || 2);
        var pixelWidth = Math.round(width * dpr);
        var pixelHeight = Math.round(height * dpr);
        if (onlineSector.width !== pixelWidth || onlineSector.height !== pixelHeight) {
          onlineSector.width = pixelWidth;
          onlineSector.height = pixelHeight;
        }
        onlineSector.style.width = width + "px";
        onlineSector.style.height = height + "px";
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, width, height);
        RC.mapStationStyle.drawSelfSector(context, projected.x, projected.y, heading, {
          fill: "rgba(59,130,246,.22)",
          stroke: "#3b82f6"
        });
        onlineSector.classList.remove("is-hidden");
      }

      /** 跟随模式把地图按手机朝向反向旋转，使手机正面朝上 */
      function applyRotation() {
        var follow = orientation === "follow" && heading != null && isFinite(heading);
        var view = mapView();
        if (view) view.setRotation(follow ? heading : 0);
        else if (grid) grid.setRotation(follow ? -heading : 0);
        updateCompass();
        scheduleOnlineSector();
      }

      function renderControls() {
        controls.innerHTML = "";
        controls.appendChild(buildToolbar());
      }

      var debugZoomApplied = false;

      /** 仅调试：URL 带 debugMapZoom 时自动缩放到该层级，用于自动化复现缩放问题 */
      function applyDebugZoom() {
        if (debugZoomApplied) return;
        var match = /(?:^|[?&])debugMapZoom=([0-9.,]+)/.exec(global.location.search || "");
        if (!match) return;
        var steps = match[1].split(",").map(parseFloat).filter(isFinite);
        if (!steps.length) return;
        debugZoomApplied = true;
        steps.forEach(function (target, index) {
          global.setTimeout(function () {
            if (destroyed) return;
            if (onlineMap) {
              onlineMap.easeTo({ zoom: target, duration: 1200 });
            } else if (raster) {
              var center = raster.getCenter();
              raster.centerOn(center.lat, center.lon, target);
              currentZoom = target;
              currentCenter = { lat: center.lat, lon: center.lon };
              showZoomLevel(target);
              scheduleSaveViewport();
            }
          }, 3000 + index * 6000);
        });
        if (/(?:^|[?&])debugRecenter=1/.test(global.location.search || "")) {
          steps.forEach(function (target, index) {
            global.setTimeout(function () {
              if (!destroyed) recenterToSelf();
            }, 3000 + index * 6000 + 2500);
          });
        }
      }

      var hudFrame = null;

      /** 层级徽标与比例尺每帧最多刷新一次（move/zoom 会重复触发） */
      function scheduleHudUpdate() {
        if (hudFrame) return;
        hudFrame = global.requestAnimationFrame(function () {
          hudFrame = null;
          if (!onlineMap || !isOnlineMode(mode)) return;
          showZoomLevel(onlineMap.getZoom());
          updateOnlineScale();
        });
      }

      /** 仅调试：$debugPerf 开启后每 5 秒上报一次掉帧统计 */
      var perfStats = { frames: 0, slow: 0, max: 0, last: 0, since: Date.now() };
      function perfTick(ts) {
        if (perfStats.last) {
          var dt = ts - perfStats.last;
          if (dt > 50) perfStats.slow += 1;
          if (dt > perfStats.max) perfStats.max = dt;
        }
        perfStats.frames += 1;
        perfStats.last = ts;
        var now = Date.now();
        if (now - perfStats.since >= 5000) {
          ctx.bridge.call("log.write", {
            level: "warn",
            message: "perf 5s frames=" + perfStats.frames + " slow>50ms=" + perfStats.slow +
              " max=" + Math.round(perfStats.max) + "ms"
          }).catch(function () {});
          perfStats = { frames: 0, slow: 0, max: 0, last: ts, since: now };
        }
        global.requestAnimationFrame(perfTick);
      }
      var perfEnabled = /(?:^|[?&])debugPerf=1/.test(global.location.search || "");
      if (perfEnabled) {
        global.requestAnimationFrame(perfTick);
      }

      /** 在线地图当前视口写回统一状态 */
      function rememberOnlineView() {
        if (!onlineMap || !isOnlineMode(mode)) return;
        var center = onlineMap.getCenter();
        // 在线底图可能是 GCJ-02：写回统一状态前转回 WGS-84，避免跨页面/切网格累计偏移
        var wgs = fromDisplayPoint(center.lat, center.lng);
        currentZoom = onlineMap.getZoom();
        currentCenter = { lat: wgs.lat, lon: wgs.lon };
        scheduleSaveViewport();
      }

      function applyMode() {
        if (isOnlineMode(mode) && !providerAvailable(mode)) mode = "grid";
        if (mode === "overview" && !OVERVIEW_ENABLED) mode = "grid";

        var overviewHidden = mode !== "overview";
        var gridHidden = mode !== "grid";
        var onlineHidden = !isOnlineMode(mode);
        overviewEl.classList.toggle("is-hidden", overviewHidden);
        gridEl.classList.toggle("is-hidden", gridHidden);
        onlineEl.classList.toggle("is-hidden", onlineHidden);
        // 网格模式同样显示层级徽标（规范要求两模式一致）；在线比例尺仅在线模式
        if (isOnlineMode(mode)) {
          updateOnlineScale();
        } else {
          hideTileProgress(true);
          scaleBar.classList.add("is-hidden");
          var gridZoom = grid ? grid.getZoom() : (onlineMap ? onlineMap.getZoom() : null);
          if (gridZoom != null) showZoomLevel(gridZoom);
        }
        updateTopbar();
        renderLayerControl();
        updateAttribution();
        scheduleOnlineSector();

        if (mode === "overview") {
          var view = ensureOverview();
          if (view) {
            view.setData(visibleStations(), me, selfStatus);
            view.resize();
          }
        } else if (isOnlineMode(mode)) {
          if (onlineFallbackTimer) global.clearTimeout(onlineFallbackTimer);
          onlineTileServed = 0;
          hideOnlineNotice();
          // 无网络且无任何本地缓存时，10 秒内出不了图就回落网格，避免白屏
          onlineFallbackTimer = global.setTimeout(function () {
            onlineFallbackTimer = null;
            if (!isOnlineMode(mode) || destroyed) return;
            var offlineReady = providerOfflineEnabled(mode);
            if (!offlineReady && onlineTileServed === 0) showOnlineNotice();
          }, 10000);
          // 以统一视图状态为准：切进来时按当前 z/中心重绘
          if (currentZoom != null && currentCenter && raster) {
            raster.centerOn(currentCenter.lat, currentCenter.lon, currentZoom);
          }
          if (onlineMap && currentZoom != null) {
            if (currentCenter) {
              var viewPoint = displayPoint(currentCenter.lat, currentCenter.lon);
              onlineMap.jumpTo({ center: [viewPoint.lon, viewPoint.lat], zoom: currentZoom });
            } else {
              // 无统一中心时直接沿用相机当前（已是出图坐标），不要再转一次
              var camera = onlineMap.getCenter();
              onlineMap.jumpTo({ center: [camera.lng, camera.lat], zoom: currentZoom });
            }
          }
          activateOnline();
        } else {
          var canvas = ensureGrid();
          canvas.setData(visibleStations(), me, heading, selfStatus);
          canvas.resize();
          // 切回网格时按统一 z 重新渲染；没有统一状态才退回自适应
          if (currentZoom != null && currentCenter) {
            canvas.centerOn(currentCenter.lat, currentCenter.lon, currentZoom);
          } else if (!canvas.hasUserMoved()) {
            canvas.fitToData();
          }
          canvas.setSelected(selected ? selected.callsign : null);
          applyRotation();
        }
      }

      // ---------------------- 在线底图（可选） ----------------------

      function loadMapLibre() {
        if (global.maplibregl) return Promise.resolve(global.maplibregl);
        if (maplibrePromise) return maplibrePromise;
        maplibrePromise = new Promise(function (resolve, reject) {
          var css = document.createElement("link");
          css.rel = "stylesheet";
          css.href = "vendor/maplibre/maplibre-gl.css";
          document.head.appendChild(css);
          var script = document.createElement("script");
          script.src = "vendor/maplibre/maplibre-gl.js";
          script.onload = function () { resolve(global.maplibregl); };
          script.onerror = function () { reject(new Error("maplibre_load_failed")); };
          document.head.appendChild(script);
        });
        return maplibrePromise;
      }

      function displayPoint(lat, lon) {
        if (!RC.coord || !RC.coord.toDisplay) return { lat: lat, lon: lon };
        return RC.coord.toDisplay(lat, lon, providerDatum());
      }

      /** 出图坐标 → WGS-84：统一视图状态与持久化必须存 WGS-84 */
      function fromDisplayPoint(lat, lon) {
        if (!RC.coord || !RC.coord.fromDisplay) return { lat: lat, lon: lon };
        return RC.coord.fromDisplay(lat, lon, providerDatum());
      }

      /** 本台定位位于地图中间区域时，随移动平移视野（保持点相对屏幕位置不变） */
      var SELF_FOLLOW_HALF_RATIO = 0.25;

      function selfViewportSize() {
        var rect = stage.getBoundingClientRect ? stage.getBoundingClientRect() : null;
        return {
          width: rect && rect.width ? rect.width : 0,
          height: rect && rect.height ? rect.height : 0
        };
      }

      function selfInFollowZone(lat, lon) {
        if (!validPoint(lat, lon) || !currentCenter || currentZoom == null) return false;
        var size = selfViewportSize();
        if (!size.width || !size.height) return false;
        var centerDisplay = displayPoint(currentCenter.lat, currentCenter.lon);
        var pointDisplay = displayPoint(lat, lon);
        var projected = RC.mapViewport.project(
          pointDisplay.lat, pointDisplay.lon,
          centerDisplay, currentZoom, size.width, size.height
        );
        return Math.abs(projected.x - size.width / 2) <= size.width * SELF_FOLLOW_HALF_RATIO &&
          Math.abs(projected.y - size.height / 2) <= size.height * SELF_FOLLOW_HALF_RATIO;
      }

      function followSelfMovement(previous, next) {
        if (!previous || !next || mapGestureActive()) return;
        if (!validPoint(previous.latitude, previous.longitude) ||
            !validPoint(next.latitude, next.longitude)) return;
        if (!selfInFollowZone(previous.latitude, previous.longitude)) return;
        var dLat = next.latitude - previous.latitude;
        var dLon = next.longitude - previous.longitude;
        if (Math.abs(dLat) < 1e-8 && Math.abs(dLon) < 1e-8) return;
        var view = mapView();
        if (!view || !view.setViewport) return;
        var center = currentCenter;
        if (!center && view.getViewport) {
          var viewport = view.getViewport();
          if (viewport) center = { lat: viewport.lat, lon: viewport.lon };
        }
        if (!center) return;
        var target = {
          lat: Math.max(-85, Math.min(85, center.lat + dLat)),
          lon: ((center.lon + dLon + 540) % 360) - 180
        };
        var zoom = currentZoom != null
          ? currentZoom
          : (view.getViewport ? (view.getViewport() || {}).zoom : null);
        currentCenter = target;
        view.setViewport({ lat: target.lat, lon: target.lon, zoom: zoom });
        scheduleSaveViewport();
      }

      /** MapLibre 图片 key：table + code + 选中态，避免特殊字符 */
      function symbolImageKey(table, code, selected) {
        var value = String(table == null || table === "" ? "/" : table);
        return "aprs-sym-" + value.charCodeAt(0) + "-" +
          String(code == null ? "?" : code).charCodeAt(0) +
          (selected ? "-sel" : "");
      }

      /** 注册普通/选中两套符号图，尺寸与网格一致（22/26px） */
      function ensureStationImages(list) {
        if (!onlineMap || !onlineMap.hasImage || !RC.aprsSymbols) return;
        if (!RC.aprsSymbols.ready || !RC.aprsSymbols.ready()) return;
        (list || []).forEach(function (station) {
          [false, true].forEach(function (selected) {
            var key = symbolImageKey(station.symbolTable, station.symbolCode, selected);
            if (onlineMap.hasImage(key)) return;
            var canvas = RC.aprsSymbols.image(
              station.symbolTable,
              station.symbolCode,
              selected ? 26 : 22,
              { selected: selected, accent: "rgba(37,99,235,.20)" }
            );
            var context = canvas.getContext("2d");
            // MapLibre addImage 不接受 canvas，转 ImageData 并按 DPR 指定 pixelRatio
            var pixels = context.getImageData(0, 0, canvas.width, canvas.height);
            onlineMap.addImage(key, pixels, { pixelRatio: RC.aprsSymbols.pixelRatio() });
          });
        });
      }

      function onlineFeatureCollection() {
        var features = visibleStations().filter(function (station) {
          return station && isFinite(station.latitude) && isFinite(station.longitude);
        }).map(function (station) {
          var point = displayPoint(station.latitude, station.longitude);
          var active = !!(selected && selected.callsign === station.callsign);
          return {
            type: "Feature",
            properties: {
              callsign: station.callsign,
              label: station.callsign || "",
              selected: active,
              icon: symbolImageKey(station.symbolTable, station.symbolCode, false),
              iconSelected: symbolImageKey(station.symbolTable, station.symbolCode, true)
            },
            geometry: { type: "Point", coordinates: [point.lon, point.lat] }
          };
        });
        return { type: "FeatureCollection", features: features };
      }

      function selfFeatureCollection() {
        if (!me) return { type: "FeatureCollection", features: [] };
        var point = displayPoint(me.latitude, me.longitude);
        return {
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: [point.lon, point.lat] }
          }]
        };
      }

      /** 打开在线地图前确保审图号可用（原生 24h 缓存） */
      var approvalRequested = false;
      function ensureApproval() {
        if (approvalRequested) return;
        approvalRequested = true;
        ctx.bridge.call("map.approval.get", {}).then(function (res) {
          if (settings) settings.approval = res;
          // 审图号到手后可能需要暴露「在线」入口
          renderTopbar();
          applyMode();
          updateAttribution();
        }).catch(function () {});
      }

      /** 在线底图依赖 WebGL + AbortController + ResizeObserver；Android 7 等老 WebView 不具备 */
      function onlineBasemapSupported() {
        try {
          if (!global.AbortController || !global.ResizeObserver || !global.Worker) return false;
          var canvas = document.createElement("canvas");
          return !!(canvas.getContext("webgl") || canvas.getContext("experimental-webgl"));
        } catch (e) {
          return false;
        }
      }

      function activateOnline() {
        var provider = currentProvider();
        if (!provider || !settings) {
          fallbackToGrid();
          return;
        }
        if (mode === "online") ensureApproval();
        // 切换不同在线图源、URL 模板或坐标系时重建地图实例，避免复用旧样式
        var styleKey = providerStyleSignature();
        if (onlineProviderId && (onlineProviderId !== currentProviderId() ||
            (onlineStyleKey && onlineStyleKey !== styleKey))) {
          destroyOnline();
        }
        // 老 WebView（无 WebGL / 缺 AbortController 等）直接用 Canvas 栅格后端
        if (onlineBackend() === "raster") {
          activateRaster();
          applyDebugZoom();
          return;
        }
        loadMapLibre().then(function (ml) {
          if (destroyed) return;
          // 每次进入在线模式重置失败/命中计数
          onlineErrors = 0;
          onlineTileHits = 0;
          onlineTileServed = 0;
          if (!onlineMap) {
            onlineProviderId = currentProviderId();
            onlineStyleKey = styleKey;
            onlineDatum = providerDatum();
            var style = provider.buildStyle(settings);
            if (!style) { fallbackToGrid(); return; }
            // 首次进入在线模式：优先用本台位置，层级至少到城市级，避免拿到网格的大范围层级后只看到世界图
            var fallbackCenter = grid ? grid.getCenter() : { lat: 35, lon: 105 };
            var anchor = me && validPoint(me.latitude, me.longitude)
              ? { lat: me.latitude, lon: me.longitude }
              : fallbackCenter;
            var base = currentCenter || anchor;
            var center = displayPoint(base.lat, base.lon);
            // 首次创建在线地图：沿用统一 z，但全国视野（网格 fit）太远，至少给到城市级
            var zoom = currentZoom != null
              ? currentZoom
              : Math.max(grid ? grid.getZoom() : 4, 11);
            onlineLib = ml;
            onlineMap = new ml.Map({
              container: onlineEl,
              style: style,
              center: [center.lon, center.lat],
              zoom: zoom,
              attributionControl: false,
              dragRotate: false,
              pitchWithRotate: false,
              touchPitch: false,
              fadeDuration: 0,
              // 64 块会在缩放/平移时频繁淘汰重取（表现为模糊与卡顿）
              // 连续缩放会把各层瓦片都拉进内存，256 容易反复淘汰，给到 512
              maxTileCacheSize: 512
            });
            // 调试缩放不依赖 style/瓦片加载完成，避免离线或弱网时自动化永远等不到
            applyDebugZoom();
            // 北向上时不允许手势旋转，只有「跟随朝向」由代码设置 bearing
            // 禁用双指上下倾斜（pitch），地图始终保持正俯视
            try { onlineMap.touchPitch.disable(); } catch (e) { /* 旧版本忽略 */ }
            try { onlineMap.touchZoomRotate.disableRotation(); } catch (e) { /* 旧版本忽略 */ }
            try { onlineMap.keyboard.disableRotation(); } catch (e) { /* 同上 */ }
            onlineMap.on("webglcontextlost", function () {
              ctx.bridge.call("log.write", { level: "warn", message: "maplibre webglcontextlost" }).catch(function () {});
            });
            onlineMap.on("webglcontextrestored", function () {
              ctx.bridge.call("log.write", { level: "warn", message: "maplibre webglcontextrestored" }).catch(function () {});
            });
            /* 缩放中 MapLibre 会取消部分瓦片请求；自定义 scheme 下取消后不会回包，
             * tile 会永久停在 loading，表现为一块块空洞。这里在移动结束后检查一次：
             * 仍有 loading 的 source 直接重载，让瓦片重新入队。 */
            /** 诊断：仅 debugPerf=1 时输出各 source 的瓦片状态，正常使用零开销 */
            function reportMapDiag(tag) {
              if (!perfEnabled) return;
              if (!onlineMap || !onlineMap.style) return;
              var caches = onlineMap.style.sourceCaches || {};
              var parts = [];
              ["vec", "cva"].forEach(function (id) {
                var cache = caches[id];
                if (!cache) { parts.push(id + "=none"); return; }
                var st = {};
                var loadingKeys = [];
                if (cache._tiles) {
                  Object.keys(cache._tiles).forEach(function (key) {
                    var state = cache._tiles[key].state;
                    st[state] = (st[state] || 0) + 1;
                    if (state === "loading" && loadingKeys.length < 4) loadingKeys.push(key);
                  });
                }
                parts.push(id + "=" + JSON.stringify(st) +
                  (loadingKeys.length ? "[" + loadingKeys.join("|") + "]" : ""));
              });
              ctx.bridge.call("log.write", {
                level: "warn",
                message: "map diag[" + tag + "] zoom=" + onlineMap.getZoom().toFixed(2) +
                  " tiles=" + (onlineMap.areTilesLoaded ? onlineMap.areTilesLoaded() : "?") +
                  " " + parts.join(" ")
              }).catch(function () {});
            }

            function countLoadingTiles() {
              if (!onlineMap || !onlineMap.style) return 0;
              var caches = onlineMap.style.sourceCaches || {};
              var total = 0;
              Object.keys(caches).forEach(function (id) {
                var cache = caches[id];
                if (!cache || !cache._tiles) return;
                Object.keys(cache._tiles).forEach(function (key) {
                  if (cache._tiles[key].state === "loading") total += 1;
                });
              });
              return total;
            }

            function markLoadingSince() {
              var now = Date.now();
              var caches = onlineMap.style.sourceCaches || {};
              Object.keys(caches).forEach(function (id) {
                var cache = caches[id];
                if (!cache || !cache._tiles) return;
                Object.keys(cache._tiles).forEach(function (key) {
                  var tile = cache._tiles[key];
                  if (tile.state === "loading" && !tile._rcSince) tile._rcSince = now;
                });
              });
            }

            /**
             * 只重载「卡住」的 source：loading 超过 4 秒才算卡住。
             * 正常加载 1-3 秒内完成，不能因为还有 loading 就 reload，
             * 否则每次拖动都会清空并重新加载全部瓦片，表现为「全部加载完才显示」。
             */
            function retryStuckTiles() {
              if (!onlineMap || !onlineMap.style) return 0;
              var caches = onlineMap.style.sourceCaches || {};
              var now = Date.now();
              var retried = 0;
              Object.keys(caches).forEach(function (id) {
                var cache = caches[id];
                if (!cache || !cache._tiles) return;
                var stuck = [];
                Object.keys(cache._tiles).forEach(function (key) {
                  var tile = cache._tiles[key];
                  if (tile.state === "loading") {
                    if (!tile._rcSince) { tile._rcSince = now; return; }
                    if (now - tile._rcSince > 4000) stuck.push(key);
                    return;
                  }
                  // errored 只补一次，避免失败瓦片被反复重载成「一直加载」
                  if (tile.state === "errored") {
                    if (tile._rcRetried) return;
                    if (!tile._rcSince) { tile._rcSince = now; return; }
                    if (now - tile._rcSince > 2000) {
                      tile._rcRetried = true;
                      stuck.push(key);
                    }
                    return;
                  }
                  tile._rcSince = 0;
                });
                if (!stuck.length) return;
                var err = "";
                try { cache.reload(); } catch (e) { err = (e && e.message) || String(e); }
                retried += stuck.length;
                ctx.bridge.call("log.write", {
                  level: "warn",
                  message: "stuck retry " + id + " n=" + stuck.length +
                    " keys=" + stuck.slice(0, 3).join(",") + (err ? " err=" + err : "")
                }).catch(function () {});
              });
              return retried;
            }

            var stuckCheckTimer = null;

            /** 移动结束后先等 3 秒；之后每 1.5 秒检查一次卡住的瓦片（最多 3 轮） */
            function scheduleStuckRetry(attempt) {
              if (stuckCheckTimer) global.clearTimeout(stuckCheckTimer);
              stuckCheckTimer = global.setTimeout(function () {
                stuckCheckTimer = null;
                if (!onlineMap || !onlineMap.style) return;
                if (mapGestureActive()) {
                  if (attempt < 5) scheduleStuckRetry(attempt);
                  return;
                }
                var retried = retryStuckTiles();
                if (retried > 0) return;
                if (countLoadingTiles() && attempt < 3) scheduleStuckRetry(attempt + 1);
              }, attempt === 0 ? 3000 : 1500);
            }

            onlineMap.on("movestart", function () {
              mapMoving = true;
              mapMovingAt = Date.now();
            });
            onlineMap.on("moveend", function () {
              mapMoving = false;
              mapMovingAt = 0;
              flushPendingSelfSnapshot();
              scheduleStationRefresh();
              reportMapDiag("moveend");
              global.setTimeout(function () {
                if (onlineMap) reportMapDiag("t+10s");
              }, 10000);
              scheduleStuckRetry(0);
            });
            onlineMap.on("load", function () {
              onlineReady = true;
              applyLayerVisibility();
              addOnlineLayers();
              syncOnlineData();
              showZoomLevel(onlineMap.getZoom());
              updateOnlineScale();
              applyDebugZoom();
            });
            onlineTileHits = 0;
            onlineMap.on("zoom", function () {
              mapMoving = true;
              mapMovingAt = Date.now();
              rememberOnlineView();
              scheduleHudUpdate();
              scheduleOnlineSector();
            });
            onlineMap.on("move", function () {
              // 记录最后一次相机移动时间：手势状态滞留时据此超时清理
              mapMoving = true;
              mapMovingAt = Date.now();
              rememberOnlineView();
              scheduleHudUpdate();
              scheduleOnlineSector();
            });
            // 北向上时地图不允许被旋转（手势已禁用，这里兜底修正键盘/惯性等路径）
            onlineMap.on("rotate", function () {
              scheduleOnlineSector();
              if (orientation === "follow") return;
              if (Math.abs(onlineMap.getBearing()) < 0.1) return;
              onlineMap.setBearing(0);
            });
            onlineMap.on("error", function (event) {
              onlineErrors += 1;
              var message = event && event.error
                ? (event.error.message || String(event.error)) : "unknown";
              ctx.bridge.call("log.write", {
                level: "warn",
                message: "maplibre error " + onlineErrors + ": " + message
              }).catch(function () {});
              // 仅当本轮没有任何瓦片成功时才回退；离线地图开启时不回退——
              // 本地已下载区域就是可用数据源，缺的瓦片由父级降级或留白处理
              var offlineReady = providerOfflineEnabled(mode);
              if (!offlineReady && onlineTileHits === 0 && onlineErrors >= 4) showOnlineNotice();
            });
            onlineMap.on("click", "online-stations", function (event) {
              var feature = event.features && event.features[0];
              if (!feature) return;
              var callsign = feature.properties.callsign;
              selected = stations.filter(function (s) { return s.callsign === callsign; })[0] || null;
              renderControls();
              renderList();
              syncOnlineData();
            });
          }
          onlineMap.resize();
          syncOnlineData();
          applyRotation();
        }).catch(function (err) {
          ctx.bridge.call("log.write", {
            level: "error",
            message: "maplibre load failed: " + (err && err.message ? err.message : String(err))
          }).catch(function () {});
          // MapLibre 资源加载失败时退回 Canvas 栅格后端（仍走本地 tileBase）
          if (providerTileBase(mode)) {
            activateRaster();
          } else {
            fallbackToGrid();
          }
        });
      }

      /** 无 WebGL 时的栅格后端：直接拼瓦片，复用同一套比例尺/徽标/台站数据 */
      function activateRaster() {
        var tileBase = providerTileBase(mode);
        if (!settings || !tileBase) {
          ctx.toast(RC.i18n.t("map.online.unsupported"));
          fallbackToGrid();
          return;
        }
        var styleKey = providerStyleSignature();
        if (raster && (onlineProviderId !== currentProviderId() ||
            (onlineStyleKey && onlineStyleKey !== styleKey))) {
          destroyOnline();
        }
        if (!raster) {
          onlineProviderId = currentProviderId();
          onlineStyleKey = styleKey;
          onlineDatum = providerDatum();
          var customSource = mode === "online" ? null : customSourceById(mode);
          var tileTemplates = customSource ? {
            tile: customTileTemplate(customSource, settings, "tile"),
            label: customSource.labelUrlTemplate
              ? customTileTemplate(customSource, settings, "label") : ""
          } : null;
          var base = currentCenter || (grid ? grid.getCenter() : { lat: 35, lon: 105 });
          var zoom = currentZoom != null
            ? currentZoom
            : Math.max(grid ? grid.getZoom() : 4, 11);
          rasterView = RC.mapViews.create("raster", onlineEl, {
            tileBase: tileBase,
            tileTemplates: tileTemplates,
            datum: providerDatum(),
            layers: currentRasterLayers(),
            lat: base.lat,
            lon: base.lon,
            zoom: zoom,
            onSelect: function (station) {
              openStationDetail(station);
            },
            onViewportChange: function (center, level) {
              if (!isOnlineMode(mode)) return;
              currentZoom = level;
              currentCenter = { lat: center.lat, lon: center.lon };
              showZoomLevel(level);
              updateOnlineScale();
            }
          });
          raster = rasterView.raw;
        }
        raster.resize();
        raster.setData(visibleStations(), me);
        raster.setSelected(selected ? selected.callsign : null);
        if (currentZoom != null && currentCenter) {
          raster.centerOn(currentCenter.lat, currentCenter.lon, currentZoom);
        }
        showZoomLevel(raster.getZoom());
        updateOnlineScale();
      }

      /** 末端方向箭头：SDF 白色三角，便于按轨迹颜色着色 */
      function ensureTrackArrowImage() {
        if (!onlineMap || trackArrowReady) return;
        var size = 28;
        var arrow = document.createElement("canvas");
        arrow.width = size;
        arrow.height = size;
        var c = arrow.getContext("2d");
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.moveTo(size / 2, 4);
        c.lineTo(size * 0.28, size * 0.8);
        c.lineTo(size * 0.72, size * 0.8);
        c.closePath();
        c.fill();
        onlineMap.addImage("rc-track-arrow", c.getImageData(0, 0, size, size), { sdf: true });
        trackArrowReady = true;
      }

      function addOnlineLayers() {
        if (!onlineMap) return;
        ensureTrackArrowImage();

        onlineMap.addSource("online-tracks", { type: "geojson", data: trackGeoJSON(currentTracks) });
        onlineMap.addSource("online-track-arrows", { type: "geojson", data: trackArrowGeoJSON(currentTracks) });
        onlineMap.addSource("online-track-dots", { type: "geojson", data: trackDotsGeoJSON(currentTracks) });
        onlineMap.addLayer({
          id: "online-tracks",
          type: "line",
          source: "online-tracks",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": 2.5,
            "line-opacity": ["get", "opacity"]
          }
        });
        onlineMap.addLayer({
          id: "online-track-arrows",
          type: "symbol",
          source: "online-track-arrows",
          layout: {
            "icon-image": "rc-track-arrow",
            "icon-size": ["get", "size"],
            "icon-rotate": ["get", "bearing"],
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true
          },
          paint: {
            "icon-color": ["get", "color"],
            "icon-opacity": 0.9
          }
        });

        onlineMap.addLayer({
          id: "online-track-dots",
          type: "circle",
          source: "online-track-dots",
          layout: {
            visibility: trackStyle === "dots" || trackStyle === "fadeDots" ? "visible" : "none"
          },
          paint: {
            "circle-radius": 2.2,
            "circle-color": ["get", "color"],
            "circle-opacity": ["coalesce", ["get", "opacity"], 0.6]
          }
        });

        onlineMap.addSource("online-stations", { type: "geojson", data: onlineFeatureCollection() });
        onlineMap.addSource("online-self", { type: "geojson", data: selfFeatureCollection() });
        ensureStationImages(visibleStations());
        onlineMap.addLayer({
          id: "online-stations",
          type: "circle",
          source: "online-stations",
          paint: {
            // 透明命中区：图标本身不画时效圆环，只保留点击热区
            "circle-radius": 14,
            "circle-color": "rgba(0,0,0,0)",
            "circle-stroke-width": 0
          }
        });
        onlineMap.addLayer({
          id: "online-station-icons",
          type: "symbol",
          source: "online-stations",
          layout: {
            "icon-image": ["case", ["get", "selected"], ["get", "iconSelected"], ["get", "icon"]],
            "icon-size": 1,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true
          }
        });

        onlineMap.addLayer({
          id: "online-self",
          type: "circle",
          source: "online-self",
          paint: {
            "circle-radius": 7,
            "circle-color": "#3b82f6",
            "circle-stroke-width": 3,
            "circle-stroke-color": "#ffffff"
          }
        });
      }

      /** 按变化量更新：台站/本台分区更新，朝向只改 bearing */
      function syncOnlineData() {
        var visible = visibleStations();
        if (raster) {
          raster.setData(visible, me);
          raster.setSelected(selected ? selected.callsign : null);
          return;
        }
        if (!onlineMap || !onlineReady) return;
        var key = stationSignature(visible);
        if (onlineMarkerRef !== key) {
          onlineMarkerRef = key;
          ensureStationImages(visible);
          var stationsSource = onlineMap.getSource("online-stations");
          if (stationsSource) stationsSource.setData(onlineFeatureCollection());
          syncOnlineMarkers(visible);
        }
        var selfKey = me ? me.latitude + "," + me.longitude : "";
        if (onlineSelfRef !== selfKey) {
          onlineSelfRef = selfKey;
          var selfSource = onlineMap.getSource("online-self");
          if (selfSource) selfSource.setData(selfFeatureCollection());
        }
      }

      /** 台站集合签名：位置/符号/时间/选中变化时才重建在线注记 */
      function stationSignature(list) {
        return (list || []).map(function (station) {
          return station.callsign + ":" + station.latitude + "," + station.longitude +
            ":" + station.symbolTable + ":" + station.symbolCode + ":" +
            station.lastHeard + ":" + station.source;
        }).join("|") + "|sel:" + (selected ? selected.callsign : "");
      }

      /** 台站呼号用 DOM Marker（在线样式不带 glyphs，避免依赖字体服务） */
      function syncOnlineMarkers(list) {
        if (!onlineMap || !onlineLib) return;
        onlineMarkers.forEach(function (marker) { marker.remove(); });
        onlineMarkers = [];
        (list || []).forEach(function (station) {
          if (!station || !isFinite(station.latitude) || !isFinite(station.longitude)) return;
          var point = displayPoint(station.latitude, station.longitude);
          var el = document.createElement("div");
          el.className = "map-online-label" +
            (selected && selected.callsign === station.callsign ? " is-selected" : "");
          el.textContent = station.callsign || "";
          // 与网格/栅格一致：呼号位于图标正右方并垂直居中，始终显示
          var marker = new onlineLib.Marker({ element: el, anchor: "left", offset: [15, 0] })
            .setLngLat([point.lon, point.lat])
            .addTo(onlineMap);
          onlineMarkers.push(marker);
        });
      }

      function destroyOnline() {
        onlineMarkers.forEach(function (marker) { marker.remove(); });
        onlineMarkers = [];
        onlineMarkerRef = null;
        onlineSelfRef = null;
        onlineBearing = null;
        if (onlineMap) {
          onlineMap.remove();
          onlineMap = null;
        }
        if (raster) {
          raster.destroy();
          raster = null;
        }
        rasterView = null;
        onlineView = null;
        onlineProviderId = null;
        onlineStyleKey = "";
        onlineDatum = null;
        onlineLib = null;
        onlineReady = false;
        trackArrowReady = false;
        onlineErrors = 0;
      }

      function showOnlineNotice() {
        onlineNotice.innerHTML =
          '<span>' + U.esc(RC.i18n.t("map.online.failed")) + "</span>" +
          '<button type="button" data-online-retry>' +
          U.esc(RC.i18n.t("map.online.retry")) + "</button>";
        onlineNotice.classList.remove("is-hidden");
        var retry = onlineNotice.querySelector("[data-online-retry]");
        if (retry) {
          retry.addEventListener("click", function () {
            onlineNotice.classList.add("is-hidden");
            onlineErrors = 0;
            onlineTileHits = 0;
            onlineTileServed = 0;
            destroyOnline();
            applyMode();
          });
        }
      }

      function hideOnlineNotice() {
        onlineNotice.classList.add("is-hidden");
      }

      /** 把当前在线后端（MapLibre / 栅格）适配为统一的 MapView */
      function ensureOnlineView() {
        if (onlineView && onlineView.raw === (onlineMap || raster)) return onlineView;
        onlineView = {
          id: "online",
          raw: onlineMap || raster,
          resize: function () {
            if (onlineMap) onlineMap.resize();
            else if (raster) raster.resize();
          },
          setData: function () { syncOnlineData(); },
          setTracks: function (list) {
            currentTracks = list || currentTracks;
            if (raster) raster.setTracks(currentTracks);
            syncOnlineTracks();
          },
          setSelected: function (callsign) {
            if (raster) raster.setSelected(callsign);
          },
          setRotation: function (deg) {
            if (!onlineMap) return;
            var target = orientation === "follow" ? deg : 0;
            var current = onlineMap.getBearing();
            // 定位以 8Hz 推送，朝向没变时不要反复 setBearing：
            // 相机写入会和拖动/缩放抢状态，表现为拖动一顿一顿或中断
            var delta = Math.abs(((target - current + 540) % 360) - 180);
            if (delta < 0.3) return;
            onlineMap.setBearing(target);
          },
          getViewport: function () {
            if (onlineMap) {
              var c = onlineMap.getCenter();
              return { lat: c.lat, lon: c.lng, zoom: onlineMap.getZoom() };
            }
            if (raster) {
              var rc = raster.getCenter();
              return { lat: rc.lat, lon: rc.lon, zoom: raster.getZoom() };
            }
            return null;
          },
          setViewport: function (view) {
            if (onlineMap) {
              var point = displayPoint(view.lat, view.lon);
              onlineMap.jumpTo({ center: [point.lon, point.lat], zoom: view.zoom });
            } else if (raster) {
              raster.centerOn(view.lat, view.lon, view.zoom);
            }
          },
          hasUserMoved: function () { return true; },
          destroy: function () { destroyOnline(); }
        };
        return onlineView;
      }

      /** 当前生效的地图视图：后续卫星视图也走同一契约 */
      function mapView() {
        if (mode === "grid" && gridView) return gridView;
        if (isOnlineMode(mode) && (onlineMap || raster)) return ensureOnlineView();
        return null;
      }

      /** 统一把台站/本台/朝向下发给当前视图，页面不再按后端写分支 */
      function applyViewData() {
        var view = mapView();
        if (!view) return;
        view.setData({
          stations: visibleStations(),
          me: me,
          heading: heading,
          selfStatus: selfStatus
        });
      }

      function fallbackToGrid() {
        if (!isOnlineMode(mode)) return;
        destroyOnline();
        if (!onlineFallbackShown) {
          onlineFallbackShown = true;
          ctx.toast(RC.i18n.t("map.online.unavailable"));
        }
        setMode("grid");
      }

      /** 记住用户手动选择的底图模式，下次进入地图页沿用 */
      function rememberActiveProvider(provider) {
        if (!settings) return;
        settings.activeProvider = provider;
        ctx.bridge.call("map.settings.set", { activeProvider: provider })
          .then(function (res) {
            if (res && res.activeProvider) settings.activeProvider = res.activeProvider;
          })
          .catch(function () {});
      }

      function setMode(next, persist) {
        if (next === "overview" && !OVERVIEW_ENABLED) next = "grid";
        if (isOnlineMode(next) && !providerAvailable(next)) next = "grid";
        if (next !== "grid" && next !== "overview" && next !== "online" && !isOnlineMode(next)) return;
        if (next !== mode && isOnlineMode(mode) && isOnlineMode(next)) destroyOnline();
        mode = next;
        onlinePanelOpen = false;
        layerPanelOpen = false;
        if (persist) rememberActiveProvider(next);
        applyMode();
        renderControls();
        renderList();
      }

      function setOrientation(next) {
        if (next !== "north" && next !== "follow") return;
        orientation = next;
        applyRotation();
        updateCompass();
        updateAttribution();
      }

      /** 本台不可用或已回到位时置灰，避免误触 */
      function updateRecenter() {
        var ready = !!me;
        recenter.classList.toggle("is-disabled", !ready);
        recenter.setAttribute("aria-label", RC.i18n.t("map.recenter"));
        recenter.title = RC.i18n.t("map.recenter");
      }

      function recenterToSelf() {
        if (!me) return;
        if (isOnlineMode(mode) && (onlineMap || raster)) {
          var point = displayPoint(me.latitude, me.longitude);
          if (raster) {
            raster.centerOn(me.latitude, me.longitude, Math.max(raster.getZoom(), 14));
            return;
          }
          // 先停掉进行中的动画/手势，避免「缩小还没停就点回本台」时相互覆盖
          try { onlineMap.stop(); } catch (e) { /* 忽略 */ }
          var targetZoom = Math.max(onlineMap.getZoom(), 14);
          var span = Math.abs(targetZoom - onlineMap.getZoom());
          if (span > 4) {
            // 跨层级太大时飞行动画会逐层请求上百张瓦片，直接跳转只取目标层
            onlineMap.jumpTo({ center: [point.lon, point.lat], zoom: targetZoom });
          } else {
            onlineMap.easeTo({ center: [point.lon, point.lat], zoom: targetZoom, duration: 600 });
          }
          return;
        }
        if (grid) grid.centerOn(me.latitude, me.longitude, Math.max(grid.getZoom(), 14));
      }

      function toggleOrientation() {
        setOrientation(orientation === "follow" ? "north" : "follow");
      }

      /** 立即发送一次标准 APRS 信标：与智能信标设置页共用同一套确认流程 */
      function sendBeacon(button) {
        RC.shell.ensureGatewaySend(ctx).then(function (allowed) {
          if (!allowed) return;
          ctx.confirm({
            title: RC.i18n.t("beacon.confirm.title"),
            message: RC.i18n.t("beacon.confirm.message"),
            confirmText: RC.i18n.t("beacon.send"),
            cancelText: RC.i18n.t("phrases.cancel")
          }).then(function (ok) {
            if (!ok) return;
            button.setAttribute("disabled", "disabled");
            ctx.bridge.call("location.sendBeacon").then(function (res) {
              button.removeAttribute("disabled");
              ctx.toast(RC.i18n.t(res && res.sent ? "beacon.sent" : "beacon.failed"));
            }).catch(function (err) {
              button.removeAttribute("disabled");
              ctx.toast(RC.i18n.t(err && err.code === "PERMISSION_DENIED"
                ? "beacon.no_fix"
                : "beacon.failed"));
            });
          });
        });
      }

      function buildToolbar() {
        var card = U.el("div", { class: "map-toolbar map-toolbar-stack" });

        // 第一行：智能信标开关与设置入口
        var top = U.el("div", { class: "rc-row" });
        top.innerHTML =
          '<div class="rc-row-grow"><div class="rc-row-label">' + U.icon("timer", 17) +
          "<span>" + U.esc(RC.i18n.t("map.smart_beaconing")) + "</span></div>" +
          '<div class="rc-row-sub">' + U.esc(RC.i18n.t("map.smart_beaconing.hint")) + "</div></div>";
        var switchBtn = U.el("button", {
          class: "rc-switch",
          type: "button",
          role: "switch",
          "aria-label": RC.i18n.t("map.smart_beaconing"),
          "aria-checked": String(smartBeaconing)
        });
        switchBtn.addEventListener("click", function () {
          smartBeaconing = !smartBeaconing;
          switchBtn.setAttribute("aria-checked", String(smartBeaconing));
          ctx.bridge.call("location.setSmartBeaconing", { enabled: smartBeaconing }).catch(function () {});
        });
        top.appendChild(switchBtn);
        var settingsBtn = U.el("button", {
          class: "rc-iconbtn",
          "aria-label": RC.i18n.t("settings.section.smart_beacon")
        });
        settingsBtn.innerHTML = U.icon("chevron", 16);
        settingsBtn.addEventListener("click", function () {
          ctx.navigate("settings-beacon");
        });
        top.appendChild(settingsBtn);
        card.appendChild(top);

        // 第二行：立即发送一次，与开关同属智能信标分组
        var sendRow = U.el("button", { class: "rc-row", type: "button" });
        sendRow.innerHTML =
          '<div class="rc-row-label">' + U.icon("antenna", 17) +
          "<span>" + U.esc(RC.i18n.t("settings.beacon.send_now")) + "</span></div>" +
          '<div class="rc-row-grow"></div>' +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        sendRow.addEventListener("click", function () { sendBeacon(sendRow); });
        card.appendChild(sendRow);

        return card;
      }

      /** 当前视野：在线模式取地图 bbox；网格模式按中心与缩放折算，保证入口始终可用 */
      // ---------------------- 轨迹（演示页先用 mock station.track） ----------------------
      var MAX_TRACKS = 5;
      var trackRanges = ["1h", "4h", "12h", "24h", "3d"];
      var trackRange = "12h";
      // 轨迹样式：线条 / 逐点箭头 / 点线 / 渐隐 / 渐隐点线（默认渐隐点线）
      var trackStyles = ["line", "arrows", "dots", "fade", "fadeDots"];
      var trackStyle = "fadeDots";
      var trackEnabled = {};
      var trackColors = {};
      var TRACK_PALETTE = ["#e5484d", "#f76b15", "#f2b90c", "#46a758", "#12a594",
        "#0091ff", "#6e56cf", "#d6409f", "#8d6e63", "#5c7cfa", "#0ca678", "#d9480f"];

      function trackRangeHours() {
        return { "1h": 1, "4h": 4, "12h": 12, "24h": 24, "3d": 72 }[trackRange] || 12;
      }

      function hashHue(text) {
        var h = 0;
        for (var i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
        return h;
      }

      function trackColorOf(callsign) {
        return trackColors[callsign] || TRACK_PALETTE[hashHue(callsign) % TRACK_PALETTE.length];
      }

      function persistTrackColors() {
        ctx.bridge.call("config.set", {
          values: { trackColors: JSON.stringify(trackColors) }
        }).catch(function () { /* 颜色持久化失败不阻塞绘制 */ });
      }

      function loadTrackColors() {
        ctx.bridge.call("config.get").then(function (res) {
          if (!res || typeof res.trackColors !== "string") return;
          try {
            var stored = JSON.parse(res.trackColors);
            if (stored && typeof stored === "object") trackColors = stored;
          } catch (e) { /* 旧数据损坏时用默认色 */ }
        }).catch(function () {});
      }

      var currentTracks = [];
      var trackRequestSeq = 0;
      var trackFocusPending = false;
      var trackArrowReady = false;

      /** 相邻两点方位角（0° 正北，顺时针） */
      function trackBearing(a, b) {
        var lat1 = a.lat * Math.PI / 180;
        var lat2 = b.lat * Math.PI / 180;
        var dLon = (b.lon - a.lon) * Math.PI / 180;
        var y = Math.sin(dLon) * Math.cos(lat2);
        var x = Math.cos(lat1) * Math.sin(lat2) -
          Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
      }

      /** 轨迹经纬度包围盒 */
      function trackBounds(list) {
        var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
        (list || []).forEach(function (track) {
          (track.points || []).forEach(function (pt) {
            if (!validPoint(pt.lat, pt.lon)) return;
            minLat = Math.min(minLat, pt.lat); maxLat = Math.max(maxLat, pt.lat);
            minLon = Math.min(minLon, pt.lon); maxLon = Math.max(maxLon, pt.lon);
          });
        });
        return isFinite(minLat) ? { minLat: minLat, maxLat: maxLat, minLon: minLon, maxLon: maxLon } : null;
      }

      /** 两点球面距离（米） */
      function trackDistance(a, b) {
        var R = 6371000;
        var lat1 = a.lat * Math.PI / 180;
        var lat2 = b.lat * Math.PI / 180;
        var dLat = lat2 - lat1;
        var dLon = (b.lon - a.lon) * Math.PI / 180;
        var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * R * Math.asin(Math.sqrt(h));
      }

      /** 轨迹时间进度：优先按时间戳，缺失时退回点序号 */
      function trackRatios(pts) {
        if (RC.trackSegments && RC.trackSegments.ratios) return RC.trackSegments.ratios(pts);
        var total = pts.length;
        return pts.map(function (_, index) { return total > 1 ? index / (total - 1) : 1; });
      }

      function trackOpacity(ratio, kind) {
        if (RC.trackSegments) {
          if (kind === "line" && RC.trackSegments.lineOpacity) return RC.trackSegments.lineOpacity(ratio);
          if (kind === "dot" && RC.trackSegments.dotOpacity) return RC.trackSegments.dotOpacity(ratio);
        }
        return kind === "dot" ? 0.15 + 0.6 * ratio : 0.12 + 0.7 * ratio;
      }

      /** 按时间断档把轨迹拆成连续片段；跨断档不连线（避免过夜位置跨城拉线） */
      function trackSegments(pts) {
        if (RC.trackSegments && RC.trackSegments.split) {
          return RC.trackSegments.split(pts, RC.trackSegments.DEFAULT_GAP_MS);
        }
        return [{ points: pts || [], ratios: trackRatios(pts || []) }];
      }

      /** 在线底图：线条数据（按时间断档分段；渐隐样式按段透明度绘制） */
      function trackGeoJSON(list) {
        var features = [];
        (list || []).forEach(function (track) {
          var pts = track.points || [];
          if (pts.length < 2) return;
          var color = track.color;
          trackSegments(pts).forEach(function (segment) {
            var segmentPts = segment.points;
            if (!segmentPts.length) return;
            if (trackStyle === "fade" || trackStyle === "fadeDots") {
              if (segmentPts.length < 2) return;
              for (var i = 1; i < segmentPts.length; i++) {
                var prev = displayPoint(segmentPts[i - 1].lat, segmentPts[i - 1].lon);
                var cur = displayPoint(segmentPts[i].lat, segmentPts[i].lon);
                features.push({
                  type: "Feature",
                  properties: {
                    callsign: track.callsign,
                    color: color,
                    opacity: trackOpacity(segment.ratios[i], "line")
                  },
                  geometry: {
                    type: "LineString",
                    coordinates: [[prev.lon, prev.lat], [cur.lon, cur.lat]]
                  }
                });
              }
              return;
            }
            if (segmentPts.length < 2) return;
            features.push({
              type: "Feature",
              properties: {
                callsign: track.callsign,
                color: color,
                opacity: trackStyle === "dots" ? 0.38 : trackStyle === "arrows" ? 0.32 : 0.72
              },
              geometry: { type: "LineString", coordinates: segmentPts.map(function (pt) {
                var p = displayPoint(pt.lat, pt.lon);
                return [p.lon, p.lat];
              }) }
            });
          });
        });
        return { type: "FeatureCollection", features: features };
      }

      /** 在线底图：方向箭头（逐点样式按距离抽稀，其余只画末端；按断档分段） */
      function trackArrowGeoJSON(list) {
        var features = [];
        (list || []).forEach(function (track) {
          var pts = track.points || [];
          if (pts.length < 2) return;
          var color = track.color;
          var segments = trackSegments(pts);
          segments.forEach(function (segment, segIndex) {
            var segmentPts = segment.points;
            if (!segmentPts.length) return;
            if (trackStyle === "arrows" && segmentPts.length >= 2) {
              var last = segmentPts[0];
              var arrowLimit = segIndex === segments.length - 1
                ? segmentPts.length - 1 : segmentPts.length;
              for (var i = 1; i < arrowLimit; i++) {
                if (trackDistance(last, segmentPts[i]) < 40) continue;
                var arrowPoint = displayPoint(segmentPts[i].lat, segmentPts[i].lon);
                features.push({
                  type: "Feature",
                  properties: {
                    color: color,
                    bearing: trackBearing(segmentPts[i - 1], segmentPts[i]),
                    size: 0.5
                  },
                  geometry: { type: "Point", coordinates: [arrowPoint.lon, arrowPoint.lat] }
                });
                last = segmentPts[i];
              }
            }
            if (segIndex === segments.length - 1 && segmentPts.length >= 2) {
              var end = segmentPts[segmentPts.length - 1];
              var endPoint = displayPoint(end.lat, end.lon);
              features.push({
                type: "Feature",
                properties: {
                  color: color,
                  bearing: trackBearing(segmentPts[segmentPts.length - 2], end),
                  size: 0.68
                },
                geometry: { type: "Point", coordinates: [endPoint.lon, endPoint.lat] }
              });
            }
          });
        });
        return { type: "FeatureCollection", features: features };
      }

      /** 在线底图：点线样式的采样点（渐隐点线时圆点按时间变淡；断档处不连接） */
      function trackDotsGeoJSON(list) {
        var features = [];
        var fade = trackStyle === "fadeDots";
        (list || []).forEach(function (track) {
          var pts = track.points || [];
          trackSegments(pts).forEach(function (segment) {
            var last = null;
            segment.points.forEach(function (pt, index) {
              if (last && trackDistance(last, pt) < 40) return;
              var properties = { color: track.color };
              if (fade) properties.opacity = trackOpacity(segment.ratios[index], "dot");
              var dotPoint = displayPoint(pt.lat, pt.lon);
              features.push({
                type: "Feature",
                properties: properties,
                geometry: { type: "Point", coordinates: [dotPoint.lon, dotPoint.lat] }
              });
              last = pt;
            });
          });
        });
        return { type: "FeatureCollection", features: features };
      }

      function syncOnlineTracks() {
        if (!onlineMap || !onlineReady) return;
        var lines = onlineMap.getSource("online-tracks");
        if (lines) lines.setData(trackGeoJSON(currentTracks));
        var arrows = onlineMap.getSource("online-track-arrows");
        if (arrows) arrows.setData(trackArrowGeoJSON(currentTracks));
        var dots = onlineMap.getSource("online-track-dots");
        if (dots) dots.setData(trackDotsGeoJSON(currentTracks));
        if (onlineMap.getLayer("online-track-dots")) {
          onlineMap.setLayoutProperty("online-track-dots", "visibility",
            trackStyle === "dots" || trackStyle === "fadeDots" ? "visible" : "none");
        }
      }

      function applyTracks(list) {
        currentTracks = (list || []).map(function (track) {
          return {
            callsign: track.callsign,
            points: track.points || [],
            color: track.color,
            style: trackStyle
          };
        });
        var view = mapView();
        if (view) view.setTracks(currentTracks);
        else syncOnlineTracks();
        if (!trackFocusPending || !currentTracks.length) return;
        trackFocusPending = false;
        if (mode === "grid" && grid) {
          grid.fitToTracks();
          return;
        }
        var bounds = trackBounds(currentTracks);
        if (isOnlineMode(mode) && onlineMap && onlineReady && bounds) {
          onlineMap.fitBounds(
            [[bounds.minLon, bounds.minLat], [bounds.maxLon, bounds.maxLat]],
            { padding: 48, maxZoom: 16, duration: 500 }
          );
        }
      }

      /** 按已开启台站拉取轨迹（演示页 mock 返回折线；真实端接 station.track） */
      function refreshTracks() {
        var ids = Object.keys(trackEnabled);
        if (!ids.length) {
          trackRequestSeq += 1;
          applyTracks([]);
          return;
        }
        var seq = ++trackRequestSeq;
        var result = [];
        var pending = ids.length;
        ids.forEach(function (id) {
          ctx.bridge.call("station.track", {
            callsign: id, rangeHours: trackRangeHours(), limit: 2000
          }).then(function (res) {
            result.push({
              callsign: id,
              points: (res && res.points) || [],
              color: trackColorOf(id)
            });
          }).catch(function () { /* 忽略单个失败 */ }).then(function () {
            if (--pending === 0 && seq === trackRequestSeq && !destroyed) applyTracks(result);
          });
        });
      }

      function toggleTrack(station) {
        var id = station.callsign;
        if (trackEnabled[id]) {
          delete trackEnabled[id];
        } else {
          if (Object.keys(trackEnabled).length >= MAX_TRACKS) {
            ctx.toast(RC.i18n.t("map.track.max"));
            return;
          }
          trackEnabled[id] = true;
          // 首次开启时把视野落到轨迹上：网格 z4 等低层级下轨迹只有几个像素，容易以为没画
          trackFocusPending = true;
        }
        refreshTracks();
        renderControls();
        renderList();
      }

      function setTrackStyle(style) {
        if (trackStyle === style) return;
        trackStyle = style;
        if (currentTracks.length) applyTracks(currentTracks);
      }

      /** 指定或恢复默认轨迹颜色（不重新请求轨迹） */
      function setTrackColor(callsign, color) {
        if (color) {
          trackColors[callsign] = color;
        } else {
          delete trackColors[callsign];
        }
        currentTracks.forEach(function (track) {
          if (track.callsign === callsign) track.color = trackColorOf(callsign);
        });
        persistTrackColors();
        applyTracks(currentTracks);
      }

      function setTrackRange(range) {
        trackRange = range;
        if (Object.keys(trackEnabled).length) {
          trackFocusPending = true;
          refreshTracks();
        }
      }

      /** 打开台站详情弹层：详情、轨迹范围、样式入口都在底部弹层内 */
      function openStationDetail(station) {
        if (!station) return;
        selected = station;
        var view = mapView();
        if (view) view.setSelected(station.callsign);
        else if (grid) grid.setSelected(station.callsign);
        renderList();
        var callsign = station.callsign;
        var isSelf = !!station.isSelf;
        var defaultColor = TRACK_PALETTE[hashHue(callsign) % TRACK_PALETTE.length];
        ctx.openSheet("station-detail", {
          station: station,
          isSelf: isSelf,
          trackOn: !!trackEnabled[callsign],
          range: trackRange,
          ranges: trackRanges,
          style: trackStyle,
          color: trackColorOf(callsign),
          isDefault: !trackColors[callsign],
          defaultColor: defaultColor,
          onRange: function (index) {
            if (index === 0) {
              delete trackEnabled[callsign];
            } else {
              trackRange = trackRanges[index - 1];
              trackEnabled[callsign] = true;
              trackFocusPending = true;
            }
            refreshTracks();
            renderList();
          },
          onStyleOpen: function () {
            openTrackStyleSheet(callsign);
          }
        });
      }

      function openTrackStyleSheet(callsign) {
        var defaultColor = TRACK_PALETTE[hashHue(callsign) % TRACK_PALETTE.length];
        ctx.openSheet("track-style", {
          style: trackStyle,
          color: trackColorOf(callsign),
          isDefault: !trackColors[callsign],
          defaultColor: defaultColor,
          palette: TRACK_PALETTE,
          styles: trackStyles,
          onStyle: function (style) {
            setTrackStyle(style);
          },
          onColor: function (color) {
            setTrackColor(callsign, color);
          }
        });
      }

      /** 本台轨迹入口：合成一个台站对象，复用轨迹滑块/样式/颜色 */
      function selfStation() {
        if (!me || !validPoint(me.latitude, me.longitude)) return null;
        return {
          callsign: me.callsign || RC.i18n.t("map.me"),
          latitude: me.latitude,
          longitude: me.longitude,
          speed: 0,
          course: 0,
          statusText: RC.i18n.t("map.track.self_hint"),
          symbolCode: "-",
          lastHeard: new Date().toISOString(),
          isSelf: true
        };
      }

      function stationForCallsign(callsign) {
        var self = selfStation();
        if (self && self.callsign === callsign) return self;
        return stations.filter(function (s) { return s.callsign === callsign; })[0] || null;
      }

      /** 列表顺序：本台最前，通讯录台站优先，其余按最后听到时间倒序 */
      /** 底部列表数据源：默认仅本地，可切换在线/全部（地图图标不受影响） */
      function listStations() {
        // 列表筛选按来源，在线台站同样跟随地图在线时间档过滤
        var all = stations || [];
        if (listSourceFilter === "online") {
          return all.filter(function (station) {
            return station.source === "aprsIs" && onlineStationVisible(station);
          });
        }
        if (listSourceFilter === "all") return all.filter(onlineStationVisible);
        return all.filter(function (station) { return station.source !== "aprsIs"; });
      }

      function sortedStations() {
        return (listStations() || []).slice().sort(function (a, b) {
          if (!!a.isContact !== !!b.isContact) return a.isContact ? -1 : 1;
          return (Date.parse(b.lastHeard || 0) || 0) - (Date.parse(a.lastHeard || 0) || 0);
        });
      }

      function trackQuickHtml(callsign) {
        return '<span class="track-quick' + (trackEnabled[callsign] ? " is-on" : "") +
          '" data-track-quick role="button" tabindex="0" aria-label="' +
          U.esc(RC.i18n.t("map.track.title")) + '">' + U.icon("location", 14) + "</span>";
      }

      function renderList() {
        // 筛选弹层打开时不要替换任何列表 DOM，否则 Android/iOS 原生 select 会立即收起
        if (listFilterOpen) return;
        var self = selfStation();
        var selfRow = self
          ? '<button class="rc-row" data-callsign="' + U.esc(self.callsign) + '" data-self="1">' +
              '<div class="rc-row-label">' + U.icon("location", 18) + "</div>" +
              '<div class="rc-row-grow"><div>' + U.esc(RC.i18n.t("map.track.self")) +
              ' <span class="rc-row-sub">' + U.esc(self.callsign) + "</span></div>" +
              '<div class="rc-row-sub">' + U.esc(RC.i18n.t("map.track.self_hint")) + "</div></div>" +
              '<div class="rc-row-value">' + U.esc(RC.i18n.t("map.me")) + "</div>" +
              trackQuickHtml(self.callsign) +
              '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span></button>"
          : "";
        var rowsHtml = selfRow + sortedStations().map(function (station) {
          var active = selected && selected.callsign === station.callsign;
          var outside = mode === "overview" &&
            !inExtent(station.latitude, station.longitude, CFG.overview.extent);
          var sub = outside
            ? RC.i18n.t("map.station.out_of_range")
            : bearingDistance(station);
          return (
            '<button class="rc-row" data-callsign="' + U.esc(station.callsign) + '">' +
            '<div class="rc-row-label">' + U.icon("antenna", 18) + "</div>" +
            '<div class="rc-row-grow"><div>' + U.esc(station.callsign) +
            (active ? ' <span class="rc-badge rc-badge-web">✓</span>' : "") + "</div>" +
            '<div class="rc-row-sub">' + U.esc(station.statusText || "") + " · " +
            U.esc(RC.views.symbolHint(station.symbolCode)) + "</div>" +
            (sub ? '<div class="rc-row-sub">' + U.esc(sub) + "</div>" : "") +
            "</div>" +
            '<div class="rc-row-value">' + U.esc(U.fmtRelative(station.lastHeard)) + "</div>" +
            trackQuickHtml(station.callsign) +
            '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span></button>"
          );
        }).join("");

        // 标题/筛选只建一次：定时刷新只替换行
        var body = section.querySelector("[data-list-body]");
        var filterButton = section.querySelector("[data-list-filter]");
        var hadOnlineOption = filterButton &&
          filterButton.getAttribute("data-online") === "1";
        // 在线接收开关变化时重建筛选，保证「在线电台」选项与可用性一致
        if (!!hadOnlineOption !== !!onlineReceptionOn) body = null;
        if (!body) {
          section.innerHTML =
            '<div class="rc-section-head">' +
              '<div class="rc-section-title">' + U.esc(RC.i18n.t("map.stations")) + "</div>" +
              '<button type="button" class="rc-select rc-select-compact rc-select-button" ' +
                'data-list-filter data-online="' + (onlineReceptionOn ? "1" : "0") + '" ' +
                'aria-label="' + U.esc(RC.i18n.t("map.list.filter")) + '">' +
                U.esc(RC.i18n.t("map.list.filter." + listSourceFilter)) +
              "</button>" +
            "</div>" +
            '<div class="rc-card station-list"><div data-list-body></div></div>';
          body = section.querySelector("[data-list-body]");
          filterButton = section.querySelector("[data-list-filter]");
          if (filterButton) {
            filterButton.addEventListener("click", function () {
              var options = ["local", "online", "all"].filter(function (value) {
                return value !== "online" || onlineReceptionOn;
              }).map(function (value) {
                return { value: value, label: RC.i18n.t("map.list.filter." + value) };
              });
              ctx.openSheet("option-picker", {
                title: RC.i18n.t("map.list.filter"),
                options: options,
                value: listSourceFilter,
                onPick: function (value) {
                  listSourceFilter = value;
                  renderList();
                }
              });
            });
          }
        }
        body.innerHTML = rowsHtml;
        filterButton = section.querySelector("[data-list-filter]");
        if (filterButton) {
          filterButton.textContent = RC.i18n.t("map.list.filter." + listSourceFilter);
        }

        Array.prototype.forEach.call(body.querySelectorAll("[data-callsign]"), function (row) {
          row.addEventListener("click", function () {
            var callsign = row.getAttribute("data-callsign");
            var station = stationForCallsign(callsign);
            if (station) openStationDetail(station);
          });
          var quick = row.querySelector("[data-track-quick]");
          if (quick) {
            quick.addEventListener("click", function (event) {
              event.stopPropagation();
              var callsign = row.getAttribute("data-callsign");
              var station = stationForCallsign(callsign);
              if (station) toggleTrack(station);
            });
          }
        });
      }

      // ---------------------- 初始视野（无有效历史时） ----------------------

      var autoFramePending = false;
      // 视野是否已确定（恢复或自动取景完成），未确定前不写回，避免覆盖历史记录
      var viewportReady = false;

      function applyViewport(view) {
        if (!view) return;
        currentCenter = { lat: view.lat, lon: view.lon };
        currentZoom = view.zoom;
        if (mode === "grid" && grid) {
          grid.centerOn(view.lat, view.lon, view.zoom);
        } else if (onlineMap) {
          var point = displayPoint(view.lat, view.lon);
          onlineMap.jumpTo({ center: [point.lon, point.lat], zoom: view.zoom });
        } else if (raster) {
          raster.centerOn(view.lat, view.lon, view.zoom);
        }
        showZoomLevel(view.zoom);
        updateOnlineScale();
      }

      /** 近 24h 收到的台站，按最后听到时间倒序 */
      function recentStations() {
        var now = Date.now();
        return (visibleStations() || []).filter(function (station) {
          if (!validPoint(station.latitude, station.longitude)) return false;
          var heard = station.lastHeard ? Date.parse(station.lastHeard) : NaN;
          return isFinite(heard) ? (now - heard) <= 24 * 3600 * 1000 : true;
        }).sort(function (a, b) {
          return (Date.parse(b.lastHeard || 0) || 0) - (Date.parse(a.lastHeard || 0) || 0);
        });
      }

      function mapPixelSize() {
        var rect = gridEl.getBoundingClientRect ? gridEl.getBoundingClientRect() : null;
        return {
          width: Math.max(240, Math.round(rect && rect.width ? rect.width : 360)),
          height: Math.max(240, Math.round(rect && rect.height ? rect.height : 360))
        };
      }

      /**
       * 无历史视野时的取景规则：
       * 有定位 → 以定位为中心；附近（≤5km）台站 ≥2 个时 fit（z11–14），否则 z12；
       * 无定位 → 最近台站为中心，最近 ≤5 个里 ≥2 个时 fit（z9–12），否则 z11；
       * 都没有 → 中国中心 z4。
       */
      function deriveInitialView(recent) {
        var size = mapPixelSize();
        if (me) {
          var near = recent.filter(function (station) {
            return RC.coord.haversineMeters(me, { lat: station.latitude, lon: station.longitude }) <= 5000;
          });
          if (near.length >= 2) {
            var points = near.map(function (station) {
              return { lat: station.latitude, lon: station.longitude };
            });
            points.push({ lat: me.latitude, lon: me.longitude });
            var fit = RC.mapViewport.fitBounds(points, size.width, size.height, 42, 11, 14, 12);
            if (fit) return { lat: fit.center.lat, lon: fit.center.lon, zoom: fit.zoom };
          }
          return { lat: me.latitude, lon: me.longitude, zoom: 12 };
        }
        if (recent.length) {
          var anchor = recent[0];
          var pick = recent.slice(0, 5);
          if (pick.length >= 2) {
            var points2 = pick.map(function (station) {
              return { lat: station.latitude, lon: station.longitude };
            });
            var fit2 = RC.mapViewport.fitBounds(points2, size.width, size.height, 42, 9, 12, 11);
            if (fit2) return { lat: fit2.center.lat, lon: fit2.center.lon, zoom: fit2.zoom };
          }
          return { lat: anchor.latitude, lon: anchor.longitude, zoom: 11 };
        }
        return { lat: 35, lon: 105, zoom: 4 };
      }

      /** 数据到齐后只自动取景一次；用户已操作或已有历史视野时不介入 */
      function maybeAutoFrame() {
        if (!autoFramePending) return;
        var recent = recentStations();
        if (!me && !recent.length) return;
        autoFramePending = false;
        viewportReady = true;
        applyViewport(deriveInitialView(recent));
        scheduleSaveViewport();
      }

      /** 设置到达后恢复视野；无有效记录则交回初始取景逻辑 */
      function restoreViewportFromSettings() {
        if (viewportReady) return;
        // 记录已确定（恢复或退回默认视野），此后允许写回，避免用户操作丢失
        viewportReady = true;
        var view = readStoredViewport();
        if (view) {
          autoFramePending = false;
          // 已有历史视野：本次会话不再自动 fit 到台站，避免切换页面后缩放被重置
          onlineEverFitted = true;
          applyViewport(view);
          return;
        }
        autoFramePending = true;
      }

      /** 本台定位快照：地图页主动触发权限与定位，并带上手机朝向 */
      var pendingSelfSnapshot = null;
      // MapLibre 的相机是否在移动（含惯性）；与手指是否按下分开记录
      var mapMoving = false;
      // 最近一次相机移动事件时间：用于识别 MapLibre 手势状态滞留（例如丢失 touchend）
      var mapMovingAt = 0;
      var mapStopping = false;
      var pendingSelfFlushTimer = null;

      function settleStaleMapInteraction(now) {
        now = now || Date.now();
        if (mapInteracting && mapInteractionAt && now - mapInteractionAt > 3000) {
          mapPointers = {};
          mapInteracting = false;
          mapInteractionAt = 0;
        }
      }

      /** 地图相机或手指是否仍在交互；超时未收到新事件视为状态滞留并清理，避免永久跳过刷新 */
      function mapGestureActive(now) {
        if (mapStopping) return false;
        now = now || Date.now();
        settleStaleMapInteraction(now);
        if (mapInteracting) return true;
        var moving = mapMoving || !!(onlineMap && onlineMap.isMoving && onlineMap.isMoving());
        if (!moving) {
          mapMovingAt = 0;
          return false;
        }
        if (!mapMovingAt) {
          // MapLibre 可能先处于 moving 才收到首个事件：先记时间，超时后再判定滞留
          mapMovingAt = now;
          return true;
        }
        if (now - mapMovingAt <= 3000) return true;
        mapMoving = false;
        mapMovingAt = 0;
        if (onlineMap && onlineMap.stop) {
          mapStopping = true;
          try { onlineMap.stop(); } catch (e) { /* 忽略 */ }
          mapStopping = false;
        }
        return false;
      }

      function schedulePendingSelfFlush() {
        if (pendingSelfFlushTimer) return;
        pendingSelfFlushTimer = global.setTimeout(function () {
          pendingSelfFlushTimer = null;
          flushPendingSelfSnapshot();
        }, 500);
      }

      function flushPendingSelfSnapshot() {
        if (!pendingSelfSnapshot || destroyed) return;
        if (mapGestureActive()) {
          schedulePendingSelfFlush();
          return;
        }
        var pending = pendingSelfSnapshot;
        pendingSelfSnapshot = null;
        applySelfSnapshot(pending);
      }

      function applySelfSnapshot(loc) {
        if (!loc) return false;
        // 拖动/缩放期间先缓存定位推送，避免 8Hz 数据更新打断手势
        if (mapGestureActive()) {
          pendingSelfSnapshot = loc;
          schedulePendingSelfFlush();
          return false;
        }
        selfStatus = loc.status || (loc.granted ? "authorized" : "denied");
        if (typeof loc.smartBeaconing === "boolean") smartBeaconing = loc.smartBeaconing;
        var ok = loc.granted && validPoint(loc.latitude, loc.longitude);
        var selfCallsign = loc.callsign || (me && me.callsign) || null;
        var previousSelfCallsign = me && me.callsign;
        var previousMe = me;
        me = ok ? {
          callsign: selfCallsign,
          latitude: loc.latitude,
          longitude: loc.longitude
        } : null;
        heading = typeof loc.heading === "number" && loc.heading >= 0 ? loc.heading : null;

        if (ok) {
          clearTimeout(fixTimeoutTimer);
          followSelfMovement(previousMe, me);
        }
        // 只更新当前可见图层，隐藏视图不再重绘
        if (mode === "grid" && grid) grid.setData(visibleStations(), me, heading, selfStatus);
        if (mode === "overview" && overview) overview.setData(visibleStations(), me, selfStatus);
        else applyViewData();
        applyRotation();

        maybeAutoFrame();
        updateRecenter();
        if (ok !== hadFix || previousSelfCallsign !== (me && me.callsign)) {
          hadFix = ok;
          renderControls();
          renderList();
        }
        return ok;
      }

      /** 首次取定位：触发系统授权与定位/罗盘更新，后续由 location.onUpdate 推送 */
      function requestInitialFix() {
        ctx.bridge.call("location.getLast", RC.shell.locationLookupParams()).then(function (loc) {
          applySelfSnapshot(loc);
        }).catch(function () {
          // 定位不可用时保持既有画面
        });
      }

      /** 只刷新台站数据与列表，不动视野/模式：避免定时刷新把缩放等级拉回 */
      var stationRefreshTimer = null;
      var pendingTrackRefresh = false;
      // 筛选弹层打开时暂停列表刷新，避免原生 select 被 DOM 更新关掉
      var listFilterOpen = false;
      // 手指还在地图上时不做列表/数据刷新，避免 DOM 更新打断双指缩放
      var mapInteracting = false;
      var mapPointers = {};
      var mapInteractionAt = 0;

      function resetMapInteraction() {
        mapPointers = {};
        mapInteracting = false;
        mapMoving = false;
        mapInteractionAt = 0;
        mapMovingAt = 0;
      }

      function trackMapPointer(active, event) {
        if (event && event.pointerId != null) {
          if (active) mapPointers[event.pointerId] = true;
          else delete mapPointers[event.pointerId];
        }
        mapInteractionAt = Date.now();
        mapInteracting = Object.keys(mapPointers).length > 0;
        if (!mapInteracting) {
          scheduleStationRefresh();
          global.setTimeout(flushPendingSelfSnapshot, 0);
        }
      }

      function refreshStations(options) {
        if (destroyed) return;
        // 手势期间暂停列表与台站刷新，避免 DOM 更新打断拖动/双指缩放；
        // 超过 3 秒没有新事件视为手势状态滞留并清理，避免刷新被永久跳过。
        if (listFilterOpen || mapGestureActive()) {
          scheduleStationRefresh();
          return;
        }
        var forceTracks = !!(options && options.refreshTracks) || pendingTrackRefresh;
        var beforeSig = stationSignature(stations || []);
        return ctx.bridge.call("station.list").then(function (res) {
          // 请求期间用户开始拖动/缩放：丢弃这次结果，等手势结束后再拉
          if (destroyed) return;
          if (mapGestureActive()) {
            scheduleStationRefresh();
            return;
          }
          stations = res.stations || [];
          var changed = stationSignature(stations) !== beforeSig;
          if (selected) {
            selected = stations.filter(function (s) {
              return s.callsign === selected.callsign;
            })[0] || null;
          }
          applyViewData();
          renderList();
          if (forceTracks || changed) {
            pendingTrackRefresh = false;
            if (Object.keys(trackEnabled).length) refreshTracks();
          }
        }).catch(function () {});
      }

      function scheduleStationRefresh() {
        if (stationRefreshTimer) return;
        stationRefreshTimer = global.setTimeout(function () {
          stationRefreshTimer = null;
          refreshStations();
        }, 5000);
      }

      function load() {
        return ctx.bridge.call("station.list").then(function (res) {
          stations = res.stations || [];
          if (selected) {
            selected = stations.filter(function (s) { return s.callsign === selected.callsign; })[0] || null;
          }
          applyMode();
          maybeAutoFrame();
          renderControls();
          renderList();
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      Array.prototype.forEach.call(topbar.querySelectorAll("[data-mode]"), function (button) {
        button.addEventListener("click", function () {
          setMode(button.getAttribute("data-mode"), true);
        });
      });
      compass.addEventListener("click", toggleOrientation);
      recenter.addEventListener("click", function () {
        if (!me) {
          ctx.toast(RC.i18n.t("input.location.unavailable"));
          return;
        }
        recenterToSelf();
      });
      onlineToggle.addEventListener("click", toggleOnlinePanel);
      onlinePanel.addEventListener("click", function (event) { event.stopPropagation(); });
      layerToggle.addEventListener("click", toggleLayerPanel);
      layerPanel.addEventListener("click", function (event) { event.stopPropagation(); });
      stage.addEventListener("pointerdown", function (event) {
        trackMapPointer(true, event);
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach(function (type) {
        stage.addEventListener(type, function (event) {
          trackMapPointer(false, event);
        });
      });
      // 手指在舞台外抬起时也要清掉指针，否则列表/台站刷新会一直被判为“手势中”
      ["pointerup", "pointercancel"].forEach(function (type) {
        global.addEventListener(type, function (event) {
          trackMapPointer(false, event);
        }, true);
      });
      stage.addEventListener("click", function (event) {
        if (onlinePanelOpen) {
          if (!onlinePanel.contains(event.target) && !onlineToggle.contains(event.target)) {
            onlinePanelOpen = false;
            renderOnlineRange();
          }
        }
        if (layerPanelOpen) {
          if (!layerPanel.contains(event.target) && !layerToggle.contains(event.target)) {
            layerPanelOpen = false;
            renderLayerControl();
          }
        }
      });

      // 长按地图选择手动位置：只在网格/在线图层上生效，避免误触指北针/按钮
      var pickPress = null;
      var pickSuppressClickUntil = 0;

      function isMapLayerTarget(target) {
        return (mode === "grid" && gridEl.contains(target)) ||
          (isOnlineMode(mode) && onlineEl.contains(target));
      }

      function cancelPickPress() {
        if (!pickPress) return;
        global.clearTimeout(pickPress.timer);
        pickPress = null;
      }

      /** 当前地图图层屏幕点 → WGS-84；在线底图需要转回统一坐标 */
      function manualPickPoint(clientX, clientY) {
        if (mode === "grid") {
          var g = grid || ensureGrid();
          if (!g) return null;
          var gridRect = gridEl.getBoundingClientRect();
          return g.screenToLatLon(clientX - gridRect.left, clientY - gridRect.top);
        }
        if (!isOnlineMode(mode)) return null;
        var onlineRect = onlineEl.getBoundingClientRect();
        var x = clientX - onlineRect.left;
        var y = clientY - onlineRect.top;
        if (onlineMap) {
          var point = onlineMap.unproject([x, y]);
          return fromDisplayPoint(point.lat, point.lng);
        }
        if (raster) {
          // 栅格视图内部已按图源坐标系转换，screenToLatLon 直接返回 WGS-84
          return raster.screenToLatLon(x, y);
        }
        return null;
      }

      function openManualPosition(lat, lon) {
        if (!isFinite(lat) || !isFinite(lon)) return;
        ctx.openSheet("location-confirm", { manualLat: lat, manualLon: lon });
      }

      stage.addEventListener("pointerdown", function (event) {
        if (!isMapLayerTarget(event.target)) return;
        cancelPickPress();
        pickPress = {
          x: event.clientX,
          y: event.clientY,
          timer: global.setTimeout(function () {
            if (pickPress) pickPress.ready = true;
          }, 600)
        };
      }, true);
      stage.addEventListener("pointermove", function (event) {
        if (!pickPress) return;
        if (Math.abs(event.clientX - pickPress.x) > 8 ||
            Math.abs(event.clientY - pickPress.y) > 8) {
          cancelPickPress();
        }
      }, true);
      stage.addEventListener("pointerup", function (event) {
        if (!pickPress) return;
        var ready = pickPress.ready;
        var x = pickPress.x;
        var y = pickPress.y;
        cancelPickPress();
        if (!ready) return;
        var geo = manualPickPoint(x, y);
        if (!geo) return;
        pickSuppressClickUntil = Date.now() + 500;
        event.stopPropagation();
        event.preventDefault();
        openManualPosition(geo.lat, geo.lon);
      }, true);
      stage.addEventListener("pointercancel", cancelPickPress, true);
      global.addEventListener("pointerup", cancelPickPress);
      global.addEventListener("pointercancel", cancelPickPress);
      stage.addEventListener("click", function (event) {
        if (Date.now() >= pickSuppressClickUntil) return;
        event.stopPropagation();
        event.preventDefault();
        pickSuppressClickUntil = 0;
      }, true);

      fullscreenBtn.addEventListener("click", function () {
        if (fullscreen) {
          if (fullscreenPushed) {
            try { global.history.back(); } catch (e) { exitFullscreen(); }
            return;
          }
          exitFullscreen();
          return;
        }
        enterFullscreen();
      });
      global.addEventListener("popstate", onFullscreenBack);

      var offAprsStatus = ctx.bridge.on("aprs.status", function (payload) {
        if (!payload) return;
        aprsStatus = payload.status || "disconnected";
        aprsLastError = payload.lastError || "";
        renderOnlineRange();
      });

      // 在线/射频包写入台站后刷新列表/地图/已开启轨迹（300ms 合并，避免高频包反复拉取）
      var stationReloadTimer = null;
      var offStationChanged = ctx.bridge.on("station.onChanged", function () {
        pendingTrackRefresh = true;
        if (stationReloadTimer) return;
        stationReloadTimer = global.setTimeout(function () {
          stationReloadTimer = null;
          refreshStations({ refreshTracks: true });
        }, 300);
      });
      // 兜底轮询：即使原生事件在容器重建时漏发，也保证在线台站能出现
      var stationPollTimer = global.setInterval(function () {
        scheduleStationRefresh();
      }, 15000);

      // 原生推送定位/朝向（约 8Hz），比定时轮询更省电、更跟手
      var offLocation = ctx.bridge.on("location.onUpdate", function (payload) {
        applySelfSnapshot(payload);
      });

      /** 读取地图 provider 设置并刷新顶部模式 */
      function applySettings(next) {
        settings = next || null;
        labelsVisible = !!(settings && settings.customLabelsVisible);
        registerCustomProviders(settings);
        if (isOnlineMode(mode) && onlineProviderId === currentProviderId() &&
            onlineDatum && onlineDatum !== providerDatum()) {
          destroyOnline();
          onlineDatum = null;
        }
        restoreViewportFromSettings();
        if (settings) {
          var tianditu = (settings.providers || {}).tianditu || {};
          var approval = settings.approval || {};
          if (tianditu.enabled && tianditu.hasKey && !approval.approvalNumber) {
            ensureApproval();
          }
          onlineFallbackShown = false;
          if (isOnlineMode(mode) && !providerAvailable(mode)) {
            destroyOnline();
            mode = "grid";
          }
          if (mode === "grid" && settings.activeProvider &&
              isOnlineMode(settings.activeProvider) && providerAvailable(settings.activeProvider)) {
            mode = settings.activeProvider;
          }
        }
        renderTopbar();
        applyMode();
        maybeAutoFrame();
        renderControls();
        renderList();
      }

      function loadMapSettings() {
        ctx.bridge.call("map.settings.get").then(function (res) {
          applySettings(res);
        }).catch(function () {
          applySettings(null);
        });
      }

      // 瓦片来源：仅用于内部降级判断（本轮是否有瓦片成功），不在界面展示
      var offTileSource = ctx.bridge.on("map.cache.onTileSource", function (payload) {
        if (!payload || !isOnlineMode(mode)) return;
        onlineTileHits += 1;
        onlineTileServed += 1;
        hideOnlineNotice();
      });

      var offTileProgress = ctx.bridge.on("map.cache.onTileProgress", function (payload) {
        if (!isOnlineMode(mode)) return;
        renderTileProgress(payload);
      });

      function persistViewportOnHide() { saveViewportNow(); }
      function persistViewportOnHidden() {
        if (global.document.hidden) saveViewportNow();
      }
      if (global.document && global.document.addEventListener) {
        global.document.addEventListener("visibilitychange", persistViewportOnHidden);
        global.addEventListener("pagehide", persistViewportOnHide);
      }

      var offMapSettings = ctx.bridge.on("map.onSettingsChanged", function () {
        loadMapSettings();
      });

      var offOnlineSymbols = null;
      if (RC.aprsSymbols && RC.aprsSymbols.onReady) {
        offOnlineSymbols = RC.aprsSymbols.onReady(function () {
          if (destroyed || !onlineMap || !onlineReady) return;
          ensureStationImages(visibleStations());
          syncOnlineData();
          onlineMap.triggerRepaint();
        });
      }

      applyMode();
      updateCompass();
      updateRecenter();
      renderControls();
      renderList();
      renderOnlineRange();
      renderLayerControl();
      loadAprsSettings();
      loadTrackColors();
      load();
      requestInitialFix();
      loadMapSettings();

      return {
        el: wrap,
        onResume: function () {
          resetMapInteraction();
          load();
          requestInitialFix();
          // 回到前台/恢复页面后补齐后台期间漏掉的定位与轨迹刷新
          flushPendingSelfSnapshot();
          if (Object.keys(trackEnabled).length) refreshTracks();
          scheduleStationRefresh();
        },
        onLeave: function () {
          destroyed = true;
          saveViewportNow();
          if (fullscreen) applyFullscreen(false);
          if (global.document && global.document.removeEventListener) {
            global.document.removeEventListener("visibilitychange", persistViewportOnHidden);
            global.removeEventListener("pagehide", persistViewportOnHide);
          }
          global.removeEventListener("popstate", onFullscreenBack);
          if (offAprsStatus) { offAprsStatus(); offAprsStatus = null; }
          if (offStationChanged) { offStationChanged(); offStationChanged = null; }
          if (offOnlineSymbols) { offOnlineSymbols(); offOnlineSymbols = null; }
          if (stationReloadTimer) { global.clearTimeout(stationReloadTimer); stationReloadTimer = null; }
          if (stationPollTimer) { global.clearInterval(stationPollTimer); stationPollTimer = null; }
          if (stationRefreshTimer) { global.clearTimeout(stationRefreshTimer); stationRefreshTimer = null; }
          if (pendingSelfFlushTimer) { global.clearTimeout(pendingSelfFlushTimer); pendingSelfFlushTimer = null; }
          pendingSelfSnapshot = null;
          if (raster) { raster.destroy(); raster = null; }
          clearTimeout(fixTimeoutTimer);
          if (onlineFallbackTimer) global.clearTimeout(onlineFallbackTimer);
          if (offLocation) offLocation();
          if (offMapSettings) offMapSettings();
          if (offTileSource) offTileSource();
          if (offTileProgress) offTileProgress();
          destroyOnline();
          if (grid) { grid.destroy(); grid = null; }
          if (overview) { overview.destroy(); overview = null; }
        }
      };
    }
  });
})(window);
