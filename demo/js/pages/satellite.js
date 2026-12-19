/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/satellite.js —— 卫星通联助手
 *
 * 数据来自原生 satellite.list / satellite.onTrack / sensor.onAttitude。
 * 页面不自行计算 SGP4，只做展示、罗盘插值与交互。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  function t(key, vars) { return RC.i18n.t(key, vars); }

  /** 角度差，归一化到 [-180, 180] */
  function angleDelta(target, current) {
    var value = ((target - current) % 360 + 540) % 360 - 180;
    return value;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  // 导航栏右侧「更新星历」动作在页面挂载时绑定
  var live = { refresh: null };

  function freq(value) {
    return value == null ? t("satellite.frequency.unset") : Number(value).toFixed(4) + " MHz";
  }

  function timeText(iso) {
    if (!iso) return "--";
    return U.fmtTime(iso);
  }

  function remaining(iso) {
    if (!iso) return "--";
    var ms = new Date(iso).getTime() - Date.now();
    return ms <= 0 ? "--" : U.fmtDuration(ms / 1000);
  }

  function locationLabel(observer) {
    if (!observer || observer.granted === false) {
      return { text: t("satellite.location.unavailable"), stale: false };
    }
    var source = observer.source || "system";
    var key = "satellite.location." + (source === "lastKnown" ? "last_known" : source);
    var label = t(key);
    if (label === key) label = t("satellite.location.system");
    var accuracy = observer.accuracy > 0 ? t("satellite.location.accuracy", { m: Math.round(observer.accuracy) }) : "";
    var stale = (observer.ageSec || 0) > 30 * 60;
    if (stale) {
      return {
        text: t("satellite.location.stale", { min: Math.round((observer.ageSec || 0) / 60) }) +
          (label ? " · " + label : ""),
        stale: true
      };
    }
    return { text: [label, accuracy].filter(Boolean).join(" · "), stale: false };
  }

  function satelliteStatus(sat) {
    if (!sat.hasGp) return t("satellite.no_ephemeris");
    if (sat.inPass) return t("satellite.hero.current") + " · " + Math.round(sat.elevation) + "°";
    if (!sat.aos) return t("satellite.no_pass");
    return t("satellite.aos") + " " + timeText(sat.aos);
  }

  function dopplerChannels(sat, track) {
    var shifts = [-3200, -1600, 0, 1600, 3200];
    var current = track && track.dopplerHz ? track.dopplerHz : 0;
    var nearest = shifts.reduce(function (best, shift) {
      return Math.abs(shift - current) < Math.abs(best - current) ? shift : best;
    }, shifts[0]);
    return shifts.map(function (shift) {
      return {
        channel: shifts.indexOf(shift) + 1,
        freq: ((sat.downlink * 1e6 + shift) / 1e6).toFixed(4),
        shift: shift,
        active: shift === nearest
      };
    });
  }

  function isAprs(sat) {
    return !!sat && sat.mode === "APRS";
  }

  function aprsModulation(sat) {
    return sat && sat.modulation ? sat.modulation : t("satellite.frequency.unset");
  }

  function aprsBaud(sat) {
    return sat && sat.baud != null ? String(sat.baud) + " bps" : t("satellite.frequency.unset");
  }

  function aprsDigiPath(sat) {
    return sat && sat.digiPath ? sat.digiPath : t("satellite.frequency.unset");
  }

  function aprsRows(sat) {
    return [
      [t("satellite.aprs.modulation"), aprsModulation(sat)],
      [t("satellite.aprs.baud"), aprsBaud(sat)],
      [t("satellite.aprs.digi_path"), aprsDigiPath(sat)]
    ];
  }

  function directoryWarningText(warning) {
    if (warning === "rateLimited") return t("satellite.directory.rate_limited");
    if (warning === "retryLater") return t("satellite.directory.retry_later");
    if (warning === "invalidData") return t("satellite.directory.invalid");
    if (warning === "cacheWriteFailed") return t("satellite.directory.cache_failed");
    return t("satellite.directory.refresh_failed");
  }

  RC.shell.register({
    id: "satellite",
    tab: "satellite",
    icon: "satellite",
    title: "satellite.title",
    subtitle: function () {
      var extra = live.header ? live.header() : "";
      return extra ? t("satellite.section.passes") + " · " + extra : t("satellite.section.passes");
    },

    actions: function () {
      return [{
        icon: "refresh",
        title: t("satellite.data.refresh"),
        onClick: function () { if (live.refresh) live.refresh(); }
      }];
    },

    mount: function (ctx) {
      var state = {
        data: null,
        selected: null,
        track: null,
        attitude: null,
        loading: true,
        refreshing: false,
        autoRefreshTried: false,
        path: [],
        ringRotation: null,
        lastHeading: null,
        error: null,
        retryTimer: null,
        sheet: null,
        directoryWarning: null,
        // 筛选：all / amateur / aprs，默认业余频段，持久化到原生配置
        filter: "amateur"
      };
      var refs = {};

      var wrap = U.el("div", { class: "rc-scrollpad sat-page" });
      var noticeHost = U.el("div", { class: "sat-alert-host" });
      var listCard = U.el("div", { class: "rc-card" });
      var detailCard = U.el("div", { class: "rc-card sat-detail-card" });
      var listSection = U.el("section", { class: "rc-section" });
      var detailSection = U.el("section", { class: "rc-section" });
      var listHead = U.el("div", { class: "sat-section-head" });
      var listTitle = U.el("div", { class: "rc-section-title", text: t("satellite.section.passes") });
      var filterBtn = U.el("button", {
        class: "sat-filter-chip",
        type: "button",
        "aria-pressed": "true"
      });
      var listMeta = U.el("span", { class: "sat-section-meta" });
      U.append(listHead, [listTitle, filterBtn, listMeta]);
      listSection.appendChild(listHead);
      listSection.appendChild(listCard);
      detailSection.appendChild(detailCard);
      U.append(wrap, [noticeHost, detailSection, listSection]);

      /** 业余频率判定：V 段 144–148、U 段 430–440，任一命中即保留 */
      function hasAmateurBand(sat) {
        var values = [sat && sat.uplink, sat && sat.downlink]
          .map(Number)
          .filter(function (value) { return isFinite(value) && value > 0; });
        return values.some(function (value) {
          return (value >= 144 && value <= 148) || (value >= 430 && value <= 440);
        });
      }

      function normalizeFilter(value) {
        return value === "all" || value === "aprs" || value === "amateur" ? value : "amateur";
      }

      function hasAprs(sat) {
        return String(sat && sat.mode || "").toUpperCase() === "APRS";
      }

      function filterOptions() {
        return [
          { value: "all", label: t("satellite.filter.all"), meta: t("satellite.filter.all_hint") },
          { value: "amateur", label: t("satellite.filter.amateur"), meta: t("satellite.filter.amateur_hint") },
          { value: "aprs", label: t("satellite.filter.aprs"), meta: t("satellite.filter.aprs_hint") }
        ];
      }

      function filterLabel(value) {
        if (value === "all") return t("satellite.filter.all");
        if (value === "aprs") return t("satellite.filter.aprs");
        return t("satellite.filter.amateur");
      }

      /** 当前展示的卫星：按全部 / 业余频段 / APRS 筛选 */
      function visibleSatellites() {
        var all = state.data && state.data.satellites ? state.data.satellites : [];
        if (state.filter === "all") return all;
        if (state.filter === "aprs") return all.filter(hasAprs);
        return all.filter(hasAmateurBand);
      }

      function selectedSatellite() {
        var list = visibleSatellites();
        var found = list.filter(function (sat) {
          return sat.noradId === state.selected;
        })[0];
        if (!found && list.length && list[0].noradId !== state.selected) {
          state.selected = list[0].noradId;
          found = list[0];
        }
        return found || null;
      }

      function ephemerisHeaderText(catalog) {
        if (!catalog) return "";
        if (catalog.stale) return t("satellite.data.stale");
        if (!catalog.updatedAt) return t("satellite.data.bundled");
        var online = catalog.source === "network" || catalog.source === "cache" || catalog.source === "celestrak";
        return t("satellite.data.title") + " " + U.fmtTime(catalog.updatedAt) +
          (online ? " · CelesTrak" : "");
      }

      function directoryHeaderText(directory) {
        if (!directory) return "";
        if (directory.source === "bundled") return t("satellite.directory.bundled");
        if (directory.hardStale || directory.stale) return t("satellite.directory.stale");
        return t("satellite.directory.title") + " " +
          (directory.updatedAt ? U.fmtTime(directory.updatedAt) : "--");
      }

      function headerText() {
        var catalog = state.data ? state.data.catalog : null;
        if (!catalog) return "";
        var parts = [ephemerisHeaderText(catalog), directoryHeaderText(catalog.directory)];
        return parts.filter(Boolean).join(" · ");
      }

      /** 主区域只保留一条状态信息，更新时间与刷新入口放在导航栏 */
      function renderChrome() {
        var data = state.data;
        var catalog = data ? data.catalog : null;
        var location = locationLabel(data ? data.observer : null);
        var meta = data ? location.text : "";
        var metaWarn = !!data && (location.stale || data.observer && data.observer.granted === false);
        var notes = [];

        if (state.refreshing) notes.push([t("satellite.data.refreshing"), false]);
        if (catalog && catalog.stale) notes.push([t("satellite.data.stale_hint"), true]);
        if (catalog && catalog.warning === "rateLimited") notes.push([t("satellite.data.rate_limited"), true]);
        else if (catalog && catalog.warning === "retryLater") notes.push([t("satellite.data.retry_later"), true]);
        var directory = catalog && catalog.directory;
        var directoryWarning = state.directoryWarning || (directory && directory.warning);
        if (directoryWarning) {
          notes.push([directoryWarningText(directoryWarning), true]);
        }
        if (directory && (directory.hardStale || directory.stale)) {
          notes.push([t("satellite.directory.stale_hint"), true]);
        } else if (directory && directory.source === "bundled" && !directoryWarning) {
          notes.push([t("satellite.directory.bundled_hint"), false]);
        }
        if (state.error) notes.push([state.error.message || t("satellite.data.refresh_failed"), true]);

        listMeta.textContent = meta;
        listMeta.classList.toggle("is-warn", !!metaWarn);
        noticeHost.innerHTML = notes.map(function (note) {
          return '<div class="rc-note ' + (note[1] ? "is-warn" : "is-info") + '">' +
            U.icon("info", 14) + "<span>" + U.esc(note[0]) + "</span></div>";
        }).join("");
        if (RC.shell.updateNav) RC.shell.updateNav();
      }

      function bandFrequency(sat, band) {
        var values = [sat.uplink, sat.downlink]
          .filter(function (value) { return value != null && isFinite(Number(value)); })
          .map(Number);
        var found = values.filter(function (value) {
          return band === "u" ? value >= 300 : value < 300;
        })[0];
        return t("satellite.band." + band) + " " +
          (found == null ? t("satellite.frequency.unset") : found.toFixed(4) + " MHz");
      }

      function bearingText(deg) {
        if (deg == null || !isFinite(Number(deg))) return "--";
        var value = ((Number(deg) % 360) + 360) % 360;
        var cards = [
          { name: "N", angle: 0 }, { name: "E", angle: 90 },
          { name: "S", angle: 180 }, { name: "W", angle: 270 }
        ];
        var best = cards[0];
        cards.forEach(function (card) {
          if (Math.abs(angleDelta(value, card.angle)) < Math.abs(angleDelta(value, best.angle))) best = card;
        });
        var delta = angleDelta(value, best.angle);
        if (Math.abs(delta) < 0.5) return best.name + " 0°";
        return best.name + (delta > 0 ? "+" : "-") + Math.round(Math.abs(delta)) + "°";
      }

      function passLine(left, label, value, time) {
        return '<div class="sat-pass-line"><span class="sat-band">' + U.esc(left) + "</span>" +
          '<span class="sat-pass-right"><span class="sat-pass-label">' + U.esc(label) + "</span>" +
          '<span class="sat-pass-value">' + U.esc(value) + "</span>" +
          '<span class="sat-pass-time">' + U.esc(time) + "</span></span></div>";
      }

      function renderList() {
        var list = visibleSatellites();
        filterBtn.textContent = filterLabel(state.filter);
        filterBtn.setAttribute("aria-pressed", String(state.filter !== "all"));
        filterBtn.setAttribute("title", t("satellite.filter.hint"));
        if (!list.length) {
          listCard.innerHTML = '<div class="sat-empty-row">' +
            U.esc(t(state.filter === "all" ? "satellite.no_satellite" : "satellite.filter.empty")) +
            "</div>";
          return;
        }
        listCard.innerHTML = list.map(function (sat, index) {
          var active = sat.noradId === state.selected;
          var badges = "";
          if (index === 0) {
            badges += '<span class="sat-badge' + (sat.inPass ? " is-live" : "") + '">' +
              U.esc(sat.inPass ? t("satellite.hero.current") : t("satellite.hero.nearest")) + "</span>";
          }
          if (!sat.hasGp) {
            badges += '<span class="sat-badge is-muted">' + U.esc(t("satellite.badge.no_ephemeris")) + "</span>";
          }
          var aos = sat.aosAzimuth == null || !sat.aos ? "--" : bearingText(sat.aosAzimuth);
          var tca = sat.maxElev == null || !sat.tca
            ? "--" : t("satellite.pass.elevation_short") + " " + sat.maxElev + "°";
          var los = sat.losAzimuth == null || !sat.los ? "--" : bearingText(sat.losAzimuth);
          return '<div class="sat-row sat-row-wide' + (active ? " is-active" : "") + '" data-norad="' + U.esc(sat.noradId) + '">' +
            '<span class="rc-dot" data-state="' + (sat.inPass ? "idle" : "off") + '"></span>' +
            '<div class="rc-row-grow">' +
            '<div class="sat-row-title"><span class="sat-name">' + U.esc(sat.displayName || sat.name) + "</span>" +
            badges +
            '<button class="sat-row-detail" type="button" data-detail="' + U.esc(sat.noradId) + '" aria-label="' +
            U.esc(t("satellite.detail.open")) + '">' + U.esc(t("satellite.detail.open")) + "</button></div>" +
            passLine(bandFrequency(sat, "u"), t("satellite.pass.aos"), aos, timeText(sat.aos)) +
            passLine(bandFrequency(sat, "v"), t("satellite.pass.tca"), tca, timeText(sat.tca)) +
            passLine(sat.mode || "--", t("satellite.pass.los"), los, timeText(sat.los)) +
            "</div></div>";
        }).join("");
        Array.prototype.forEach.call(listCard.querySelectorAll(".sat-row"), function (row) {
          row.addEventListener("click", function () {
            selectSatellite(row.getAttribute("data-norad"));
          });
          var detail = row.querySelector(".sat-row-detail");
          if (detail) {
            detail.addEventListener("click", function (event) {
              event.stopPropagation();
              var sat = (state.data.satellites || []).filter(function (item) {
                return item.noradId === detail.getAttribute("data-detail");
              })[0];
              if (sat) openDetailSheet(sat);
            });
          }
        });
      }

      function passRows(sat, track) {
        return [
          [t("satellite.azimuth"), track ? track.azimuth.toFixed(1) + "°" : "--"],
          [t("satellite.elevation"), track ? track.elevation.toFixed(1) + "°" : "--"],
          [t("satellite.range"), track ? track.rangeKm.toFixed(1) + " km" : "--"],
          [t("satellite.doppler_short"), track ? Math.round(track.dopplerHz) + " Hz" : "--"],
          [t("satellite.uplink"), freq(sat.uplink)],
          [t("satellite.downlink"), freq(sat.downlink)],
          [t("satellite.aos"), timeText(track && track.aos ? track.aos : sat.aos)],
          [t("satellite.los"), timeText(track && track.los ? track.los : sat.los)],
          [t("satellite.max_elev"), (track && track.maxElev != null ? track.maxElev : sat.maxElev) == null
            ? "--" : (track && track.maxElev != null ? track.maxElev : sat.maxElev) + "°"]
        ];
      }

      function compassMarkup(below, loading) {
        return '<div class="sat-compass-hud">' +
          '<div class="sat-compass' + (below ? " is-below" : "") + (loading ? " is-loading" : "") +
          '" data-ref="compass">' +
          '<div class="sat-compass-ring" data-ref="ring">' +
          '<span class="sat-cardinal sat-n">N</span><span class="sat-cardinal sat-e">E</span>' +
          '<span class="sat-cardinal sat-s">S</span><span class="sat-cardinal sat-w">W</span>' +
          '<div class="sat-compass-tick"></div></div>' +
          '<svg class="sat-compass-overlay" viewBox="0 0 228 228" aria-hidden="true">' +
          "<defs><linearGradient id=\"satOrbitFade\" gradientUnits=\"userSpaceOnUse\">" +
          '<stop offset="0" class="sat-orbit-stop" stop-opacity="0.12"/>' +
          '<stop data-ref="orbitMid" offset="0.5" class="sat-orbit-stop" stop-opacity="0.95"/>' +
          '<stop offset="1" class="sat-orbit-stop" stop-opacity="0.12"/>' +
          "</linearGradient></defs>" +
          '<g class="sat-compass-rotor" data-ref="rotor">' +
          '<polyline class="sat-orbit" data-ref="orbit" points="" stroke="url(#satOrbitFade)"></polyline>' +
          '<polygon class="sat-orbit-arrow" data-ref="orbitArrow" points=""></polygon>' +
          '<text class="sat-aos-label" data-ref="aosLabel">AOS</text>' +
          '<text class="sat-los-label" data-ref="losLabel">LOS</text>' +
          '<circle class="sat-target-marker" data-ref="satMarker" r="6"></circle>' +
          "</g>" +
          '<g class="sat-phone-marker" data-ref="phoneMarker"><line x1="-7" y1="0" x2="7" y2="0"></line><line x1="0" y1="-7" x2="0" y2="7"></line></g>' +
          "</svg>" +
          "</div>" +
          '<div class="sat-compass-readout is-hud" data-ref="readout"></div>' +
          '<div class="sat-align' + (loading ? " is-warn" : "") + '" data-ref="align">' +
          (loading ? U.esc(t("satellite.compass.loading")) : "") + "</div>" +
          "</div>";
      }

      /** 页面参数网格：方位角/仰角已在罗盘读数中展示，这里不再重复 */
      function pageMetricsMarkup(sat, track) {
        var keys = ["range", "doppler", "uplink", "downlink", "aos", "los", "maxElev"];
        return '<div class="sat-metrics">' +
          passRows(sat, track).slice(2).map(function (row, index) {
            var key = keys[index];
            return '<div class="sat-metric"><span class="sat-metric-label">' + U.esc(row[0]) + "</span>" +
              '<span class="sat-metric-value" data-metric="' + key + '">' + U.esc(row[1]) + "</span></div>";
          }).join("") + "</div>";
      }

      function aprsInfoMarkup(sat) {
        if (!isAprs(sat)) return "";
        return '<div class="sat-aprs-info">' + aprsRows(sat).map(function (row) {
          return '<div class="sat-aprs-row"><span>' + U.esc(row[0]) + "</span><b>" + U.esc(row[1]) + "</b></div>";
        }).join("") + "</div>";
      }

      function detailTitleMarkup(sat, canTrack) {
        return '<div class="sat-detail-head"><div><div class="sat-hero-name">' + U.esc(sat.displayName || sat.name) + "</div>" +
          '<div class="sat-meta">' + U.esc(sat.mode || "") + " · " + U.esc(freq(sat.downlink)) + "</div></div>" +
          (canTrack
            ? '<button class="sat-track-btn" type="button" data-action="track">' +
              U.esc(t("satellite.compass.track")) + "</button>"
            : "") +
          "</div>";
      }

      function renderDetail() {
        if (state.data && state.data.observer && state.data.observer.granted === false) {
          detailCard.innerHTML = emptyState(t("satellite.location.unavailable"), t("satellite.location.unavailable_hint"));
          refs = {};
          return;
        }
        var sat = selectedSatellite();
        if (!sat) {
          detailCard.innerHTML = emptyState(t("satellite.select_hint"), "");
          refs = {};
          return;
        }
        if (!sat.hasGp) {
          detailCard.innerHTML = detailTitleMarkup(sat, false) + aprsInfoMarkup(sat) +
            emptyState(t("satellite.no_ephemeris"), t("satellite.no_ephemeris_hint"));
          refs = {};
          return;
        }
        var track = state.track && state.track.noradId === sat.noradId ? state.track : null;
        state.ringRotation = null;
        state.lastHeading = null;
        var title = detailTitleMarkup(sat, true);
        var below = track ? track.visible === false : false;
        var loading = !track;
        var compass = compassMarkup(below, loading);
        var metrics = pageMetricsMarkup(sat, track);
        var belowNote = track && track.visible === false
          ? '<div class="rc-note is-info sat-below-note">' + U.icon("info", 14) + "<span>" +
            U.esc(t("satellite.compass.below_horizon")) + " · " +
            U.esc(t("satellite.compass.wait_aos", { time: remaining(track.aos || sat.aos) })) + "</span></div>"
          : "";

        var doppler = "";
        if (sat.downlink != null && track) {
          doppler = '<div class="rc-section-title" style="margin-top:12px">' +
            U.esc(t("satellite.doppler")) + "</div><div class=\"doppler-list\">" +
            dopplerChannels(sat, track).map(function (channel) {
              return '<div class="doppler-ch' + (channel.active ? " is-active" : "") + '">' +
                '<span class="ch-id">CH' + channel.channel + "</span>" +
                '<span class="ch-freq">' + channel.freq + " MHz</span>" +
                '<span class="ch-shift">' + (channel.shift > 0 ? "+" : "") + channel.shift + " Hz" +
                (channel.active ? " · " + U.esc(t("satellite.recommend")) : "") + "</span></div>";
            }).join("") + "</div>";
        }

        detailCard.innerHTML = title + aprsInfoMarkup(sat) +
          '<div class="rc-section-title sat-compass-title">' + U.esc(t("satellite.compass.title")) + "</div>" +
          compass + belowNote + metrics + doppler;

        refs = {
          compass: detailCard.querySelector('[data-ref="compass"]'),
          ring: detailCard.querySelector('[data-ref="ring"]'),
          orbit: detailCard.querySelector('[data-ref="orbit"]'),
          orbitArrow: detailCard.querySelector('[data-ref="orbitArrow"]'),
          orbitGradient: detailCard.querySelector('#satOrbitFade'),
          orbitMid: detailCard.querySelector('[data-ref="orbitMid"]'),
          rotor: detailCard.querySelector('[data-ref="rotor"]'),
          aos: detailCard.querySelector('[data-ref="aos"]'),
          aosLabel: detailCard.querySelector('[data-ref="aosLabel"]'),
          losLabel: detailCard.querySelector('[data-ref="losLabel"]'),
          satMarker: detailCard.querySelector('[data-ref="satMarker"]'),
          phoneMarker: detailCard.querySelector('[data-ref="phoneMarker"]'),
          metrics: detailCard.querySelector(".sat-metrics"),
          readout: detailCard.querySelector('[data-ref="readout"]'),
          align: detailCard.querySelector('[data-ref="align"]')
        };
        var trackBtn = detailCard.querySelector('[data-action="track"]');
        if (trackBtn) {
          trackBtn.addEventListener("click", function () {
            startTracking(sat.noradId);
          });
        }
        updateLive();
      }

      function arrowSvg() {
        return '<svg viewBox="0 0 24 40" width="24" height="40" aria-hidden="true">' +
          '<path d="M12 2 L22 24 L12 19 L2 24 Z" fill="currentColor"/></svg>';
      }

      function emptyState(title, hint) {
        return '<div class="sat-empty"><div class="sat-empty-title">' + U.esc(title) + "</div>" +
          (hint ? '<div class="sat-empty-hint">' + U.esc(hint) + "</div>" : "") + "</div>";
      }

      function updateLive() {
        var sat = selectedSatellite();
        if (!sat || !refs.compass) return;
        var track = state.track && state.track.noradId === sat.noradId ? state.track : null;
        var attitude = state.attitude || {};
        var hasHeading = attitude.heading != null;
        var heading = hasHeading ? Number(attitude.heading) : 0;
        var pitch = attitude.pitch == null ? null : Number(attitude.pitch);
        var targetAz = track ? track.azimuth : 0;
        var deltaAz = track ? angleDelta(targetAz, heading) : 0;
        var visible = track ? track.visible !== false : false;
        var center = 114;
        var radius = 112;
        var rad = Math.PI / 180;

        function projectAbsolute(az, el) {
          var rel = (Number(az) || 0) * rad;
          var elevation = clamp(el, 0, 90);
          var r = (90 - elevation) / 90 * radius;
          return {
            x: center + r * Math.sin(rel),
            y: center - r * Math.cos(rel)
          };
        }

        function projectLabel(az) {
          var rel = (Number(az) || 0) * rad;
          var r = radius + 12;
          return {
            x: center + r * Math.sin(rel),
            y: center - r * Math.cos(rel)
          };
        }

        // 预期过境轨迹：方位角 + 仰角 → 极坐标内的弧线
        var path = state.path || [];
        var pathPoints = [];
        path.forEach(function (point) {
          if (!point || point.el == null || point.el < 0) return;
          var p = projectAbsolute(Number(point.az), Number(point.el));
          pathPoints.push({ x: p.x, y: p.y, az: Number(point.az), el: Number(point.el) });
        });
        if (refs.orbit) {
          refs.orbit.setAttribute("points", pathPoints.map(function (p) {
            return p.x.toFixed(1) + "," + p.y.toFixed(1);
          }).join(" "));
        }
        if (refs.orbitArrow) {
          if (pathPoints.length >= 2) {
            var tcaIndex = 0;
            for (var ti = 1; ti < pathPoints.length; ti++) {
              if (pathPoints[ti].el > pathPoints[tcaIndex].el) tcaIndex = ti;
            }
            var a = pathPoints[Math.max(0, tcaIndex - 1)];
            var b = pathPoints[Math.min(pathPoints.length - 1, tcaIndex + 1)];
            var arrowAt = pathPoints[tcaIndex];
            var dx = b.x - a.x;
            var dy = b.y - a.y;
            var len = Math.sqrt(dx * dx + dy * dy) || 1;
            var ux = dx / len;
            var uy = dy / len;
            var size = 5.5;
            var px = -uy;
            var py = ux;
            var tipX = arrowAt.x + ux * size;
            var tipY = arrowAt.y + uy * size;
            var baseX = arrowAt.x - ux * size * 0.55;
            var baseY = arrowAt.y - uy * size * 0.55;
            refs.orbitArrow.setAttribute("points",
              tipX.toFixed(1) + "," + tipY.toFixed(1) + " " +
              (baseX + px * size * 0.55).toFixed(1) + "," + (baseY + py * size * 0.55).toFixed(1) + " " +
              (baseX - px * size * 0.55).toFixed(1) + "," + (baseY - py * size * 0.55).toFixed(1));
            refs.orbitArrow.classList.add("is-visible");
            if (refs.orbitMid) {
              var midOffset = Math.min(0.85, Math.max(0.15, tcaIndex / Math.max(1, pathPoints.length - 1)));
              refs.orbitMid.setAttribute("offset", midOffset.toFixed(3));
            }
          } else {
            refs.orbitArrow.setAttribute("points", "");
            refs.orbitArrow.classList.remove("is-visible");
            if (refs.orbitMid) refs.orbitMid.setAttribute("offset", "0.5");
          }
        }
        if (refs.orbitGradient && pathPoints.length >= 2) {
          var first = pathPoints[0];
          var final = pathPoints[pathPoints.length - 1];
          refs.orbitGradient.setAttribute("x1", first.x.toFixed(1));
          refs.orbitGradient.setAttribute("y1", first.y.toFixed(1));
          refs.orbitGradient.setAttribute("x2", final.x.toFixed(1));
          refs.orbitGradient.setAttribute("y2", final.y.toFixed(1));
        }
        if (pathPoints.length) {
          var firstPoint = pathPoints[0];
          var lastPoint = pathPoints[pathPoints.length - 1];
          var firstLabel = projectLabel(firstPoint.az);
          var lastLabel = projectLabel(lastPoint.az);
          if (refs.aos) {
            refs.aos.setAttribute("cx", firstPoint.x);
            refs.aos.setAttribute("cy", firstPoint.y);
            refs.aos.classList.add("is-visible");
          }
          if (refs.aosLabel) {
            refs.aosLabel.setAttribute("x", firstLabel.x);
            refs.aosLabel.setAttribute("y", firstLabel.y);
            refs.aosLabel.classList.add("is-visible");
          }
          if (refs.losLabel) {
            refs.losLabel.setAttribute("x", lastLabel.x);
            refs.losLabel.setAttribute("y", lastLabel.y);
            refs.losLabel.classList.add("is-visible");
          }
        } else {
          if (refs.aos) refs.aos.classList.remove("is-visible");
          if (refs.aosLabel) refs.aosLabel.classList.remove("is-visible");
          if (refs.losLabel) refs.losLabel.classList.remove("is-visible");
        }

        // 用累计角度走最短弧，避免 heading 跨 0/360 时整圈倒转
        var firstRotation = state.ringRotation == null;
        var lastHeading = state.lastHeading == null ? heading : state.lastHeading;
        var headingDelta = hasHeading ? angleDelta(heading, lastHeading) : 0;
        state.ringRotation = firstRotation ? -heading : state.ringRotation - headingDelta;
        state.lastHeading = heading;
        if (firstRotation) {
          if (refs.ring) refs.ring.style.transition = "none";
          if (refs.rotor) refs.rotor.style.transition = "none";
        }
        if (refs.ring) refs.ring.style.transform = "rotate(" + state.ringRotation + "deg)";
        if (refs.rotor) refs.rotor.style.transform = "rotate(" + state.ringRotation + "deg)";
        if (firstRotation) {
          global.setTimeout(function () {
            if (refs.ring) refs.ring.style.transition = "";
            if (refs.rotor) refs.rotor.style.transition = "";
          }, 30);
        }

        if (refs.compass) {
          refs.compass.classList.remove("is-loading");
          refs.compass.classList.toggle("is-below", !!track && !visible);
        }

        // 手机顶部指向：始终显示；未知罗盘时只固定顶部
        var phoneEl = pitch == null ? 0 : clamp(pitch, 0, 90);
        var phonePoint = {
          x: center,
          y: center - (90 - phoneEl) / 90 * radius
        };
        if (refs.phoneMarker) {
          refs.phoneMarker.setAttribute("transform", "translate(" + phonePoint.x.toFixed(1) + " " + phonePoint.y.toFixed(1) + ")");
          refs.phoneMarker.classList.add("is-visible");
          refs.phoneMarker.classList.toggle("is-unknown", !hasHeading);
        }

        var aligned = visible && hasHeading && pitch != null &&
          Math.abs(deltaAz) <= 5 && Math.abs(track.elevation - pitch) <= 5;
        if (refs.satMarker) {
          if (track && visible) {
            var satPoint = projectAbsolute(track.azimuth, track.elevation);
            refs.satMarker.setAttribute("cx", satPoint.x);
            refs.satMarker.setAttribute("cy", satPoint.y);
            refs.satMarker.classList.add("is-visible");
            refs.satMarker.classList.remove("is-below");
          } else {
            refs.satMarker.classList.remove("is-visible");
            refs.satMarker.classList.add("is-below");
          }
          refs.satMarker.classList.toggle("is-aligned", aligned);
        }
        if (refs.phoneMarker) refs.phoneMarker.classList.toggle("is-aligned", aligned);
        if (refs.compass) refs.compass.classList.toggle("is-aligned", aligned);

        if (refs.metrics) {
          // 斜距与多普勒是实时值，随 1 Hz 追踪刷新；其余参数按过境固定
          var liveValues = {
            range: track ? track.rangeKm.toFixed(1) + " km" : "--",
            doppler: track ? Math.round(track.dopplerHz) + " Hz" : "--"
          };
          Object.keys(liveValues).forEach(function (key) {
            var node = refs.metrics.querySelector('[data-metric="' + key + '"]');
            if (node) node.textContent = liveValues[key];
          });
        }
        if (refs.readout) {
          var items = [
            U.esc(t("satellite.compass.heading")) + " <b>" + (hasHeading ? Math.round(heading) + "°" : "--") + "</b>",
            U.esc(t("satellite.compass.phone_elevation")) + " <b>" + (pitch == null ? "--" : Math.round(pitch) + "°") + "</b>",
            U.esc(t("satellite.azimuth")) + " <b>" + (track ? Math.round(targetAz) + "°" : "--") + "</b>",
            U.esc(t("satellite.elevation")) + " <b>" + (track ? Math.round(track.elevation) + "°" : "--") + "</b>"
          ];
          var hudClasses = ["sat-hud-tl", "sat-hud-tr", "sat-hud-bl", "sat-hud-br"];
          refs.readout.innerHTML = items.map(function (item, index) {
            return '<span class="' + hudClasses[index] + '">' + item + "</span>";
          }).join("");
        }
        if (!refs.align) return;
        if (track && !visible) {
          // 地平线下的说明由罗盘下方的信息提示统一展示，避免重复
          refs.align.className = "sat-align";
          refs.align.textContent = "";
          return;
        }
        if (!track) return;
        var message = "";
        var warn = "";
        if (!hasHeading) warn = t("satellite.compass.unavailable");
        else if (pitch == null) warn = t("satellite.compass.no_pitch");
        else if (aligned) message = t("satellite.compass.aligned");
        else if (Math.abs(deltaAz) > 5) {
          message = deltaAz > 0 ? t("satellite.compass.turn_right", { deg: Math.round(Math.abs(deltaAz)) })
            : t("satellite.compass.turn_left", { deg: Math.round(Math.abs(deltaAz)) });
        } else {
          var deltaEl = track.elevation - pitch;
          message = deltaEl > 0 ? t("satellite.compass.raise", { deg: Math.round(deltaEl) })
            : t("satellite.compass.lower", { deg: Math.round(-deltaEl) });
        }
        if (attitude.accuracy === "poor") warn = t("satellite.compass.calibrate");
        refs.align.className = "sat-align" + (aligned ? " is-aligned" : "") + (warn ? " is-warn" : "");
        refs.align.textContent = warn || message;
      }

      function closeDetailSheet() {
        if (state.sheet) {
          state.sheet.remove();
          state.sheet = null;
        }
      }

      function openDetailSheet(sat) {
        closeDetailSheet();
        var mask = U.el("div", { class: "sat-sheet-mask" });
        var sheet = U.el("div", { class: "sat-sheet" });
        var rows = passRows(sat, state.track && state.track.noradId === sat.noradId ? state.track : null);
        if (isAprs(sat)) rows = rows.concat(aprsRows(sat));
        sheet.innerHTML =
          '<div class="sat-sheet-head">' +
          '<div class="sat-sheet-head-main">' +
          '<div class="sat-sheet-title">' + U.esc(sat.displayName || sat.name) + "</div>" +
          '<div class="sat-meta">' + U.esc(sat.mode || "") + " · " + U.esc(satelliteStatus(sat)) + "</div></div>" +
          '<div class="sat-sheet-head-actions">' +
          '<button class="sat-sheet-compass" type="button" data-sheet-compass="1">' +
          U.esc(t("satellite.detail.compass")) + "</button>" +
          '<button class="sat-sheet-close" type="button" data-sheet-close="1" aria-label="' +
          U.esc(t("satellite.detail.close")) + '">' + U.icon("x", 17) + "</button></div></div>" +
          '<div class="sat-sheet-metrics">' +
          rows.map(function (row) {
            return '<div class="sat-sheet-metric"><span>' + U.esc(row[0]) + "</span>" +
              "<b>" + U.esc(row[1]) + "</b></div>";
          }).join("") + "</div>" +
          (sat.notes ? '<div class="sat-sheet-note">' + U.esc(sat.notes) + "</div>" : "");
        mask.appendChild(sheet);
        document.body.appendChild(mask);
        state.sheet = mask;
        mask.addEventListener("click", function (event) {
          if (event.target === mask) closeDetailSheet();
        });
        sheet.querySelector("[data-sheet-close]").addEventListener("click", closeDetailSheet);
        sheet.querySelector("[data-sheet-compass]").addEventListener("click", function () {
          closeDetailSheet();
          selectSatellite(sat.noradId);
        });
      }

      function selectSatellite(noradId) {
        if (state.selected === noradId) {
          detailSection.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        state.selected = noradId;
        state.track = null;
        state.path = [];
        renderList();
        renderDetail();
        detailSection.scrollIntoView({ behavior: "smooth", block: "start" });
        var sat = selectedSatellite();
        if (sat && sat.hasGp) startTracking(noradId);
      }

      function startTracking(noradId) {
        if (!noradId) return;
        // 先停再启，避免 stop 的异步回包晚于 start 把新定时器清掉
        ctx.bridge.call("satellite.track.stop").catch(function () {}).then(function () {
          return ctx.bridge.call("satellite.track.start", { noradId: noradId });
        }).then(function (res) {
          state.path = res && res.path ? res.path : [];
          renderDetail();
        }).catch(function (err) {
          state.path = [];
          ctx.toast(err.message || err.code);
        });
      }

      function load() {
        state.loading = true;
        state.error = null;
        return ctx.bridge.call("satellite.list").then(function (res) {
          state.data = res;
          state.loading = false;
          var list = res.satellites || [];
          var current = list.filter(function (sat) { return sat.inPass; })[0] || list[0];
          var keep = list.filter(function (sat) { return sat.noradId === state.selected; })[0];
          state.selected = keep ? state.selected : current ? current.noradId : null;
          renderChrome();
          renderList();
          renderDetail();
          if (state.selected) startTracking(state.selected);
          var directory = res.catalog && res.catalog.directory;
          var needRefresh = res.catalog && res.catalog.stale ||
            directory && (directory.stale || directory.hardStale);
          if (needRefresh && !state.autoRefreshTried) {
            state.autoRefreshTried = true;
            refreshData(true);
          }
        }).catch(function (err) {
          state.loading = false;
          state.error = err;
          renderChrome();
          listCard.innerHTML = "";
          detailCard.innerHTML = "";
        });
      }

      var ownRefresh = function () { refreshData(false); };
      var ownHeader = function () { return headerText(); };
      live.refresh = ownRefresh;
      live.header = ownHeader;
      ctx.onCleanup(function () {
        if (live.refresh === ownRefresh) live.refresh = null;
        if (live.header === ownHeader) live.header = null;
      });

      function refreshData(silent) {
        if (state.refreshing) return;
        state.refreshing = true;
        renderChrome();
        ctx.bridge.call("satellite.refresh").then(function (res) {
          state.refreshing = false;
          var directory = res && res.directory;
          var directoryWarning = directory && directory.warning;
          state.directoryWarning = directoryWarning || null;
          if (!silent && directoryWarning) ctx.toast(directoryWarningText(directoryWarning));
          else if (!silent && res && res.warning === "rateLimited") ctx.toast(t("satellite.data.rate_limited"));
          else if (!silent && res && res.warning === "retryLater") ctx.toast(t("satellite.data.retry_later"));
          else if (!silent && res && res.warning) ctx.toast(t("satellite.data.refresh_failed"));
          return load();
        }).catch(function (err) {
          state.refreshing = false;
          ctx.toast(err.message || t("satellite.data.refresh_failed"));
          renderChrome();
        });
      }

      function onTrack(payload) {
        if (!payload || payload.noradId !== state.selected) return;
        state.track = payload;
        if (!refs.compass) renderDetail();
        else updateLive();
      }

      function onAttitude(payload) {
        state.attitude = payload || null;
        updateLive();
      }

      ctx.onNative("satellite.onTrack", onTrack);
      ctx.onNative("sensor.onAttitude", onAttitude);
      ctx.onCleanup(closeDetailSheet);
      ctx.bridge.call("location.getLast", RC.shell.locationLookupParams()).catch(function () {});

      // 页面隐藏时停止追踪与姿态；恢复后重新开始
      function onVisibility() {
        if (global.document.hidden) {
          ctx.bridge.call("satellite.track.stop").catch(function () {});
        } else if (state.selected) {
          startTracking(state.selected);
        }
      }
      if (global.document && global.document.addEventListener) {
        global.document.addEventListener("visibilitychange", onVisibility);
        ctx.onCleanup(function () {
          global.document.removeEventListener("visibilitychange", onVisibility);
        });
      }

      function applyFilter(value) {
        state.filter = normalizeFilter(value);
        ctx.bridge.call("config.set", {
          values: {
            satelliteFilter: state.filter,
            satelliteAmateurOnly: state.filter === "amateur"
          }
        }).catch(function (err) { ctx.toast(err.message || err.code); });
        renderList();
        renderDetail();
        var sat = selectedSatellite();
        if (sat && sat.hasGp) startTracking(sat.noradId);
      }

      renderChrome();
      filterBtn.addEventListener("click", function () {
        ctx.openSheet("option-picker", {
          title: t("satellite.filter.title"),
          options: filterOptions(),
          value: state.filter,
          onPick: applyFilter
        });
      });

      load();
      ctx.bridge.call("config.get").then(function (res) {
        var stored = res && res.satelliteFilter;
        if (stored === "all" || stored === "aprs" || stored === "amateur") {
          state.filter = stored;
        } else {
          state.filter = res && res.satelliteAmateurOnly === false ? "all" : "amateur";
        }
        renderList();
      }).catch(function () {});

      return {
        el: wrap,
        onResume: function () { load(); },
        onLeave: function () {
          closeDetailSheet();
          ctx.bridge.call("satellite.track.stop").catch(function () {});
        }
      };
    }
  });
})(window);
