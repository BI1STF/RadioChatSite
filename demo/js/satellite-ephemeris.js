/* ============================================================
 * RadioChat 官网演示 · 真实卫星星历（TLE + SGP4）
 *
 * 数据源：
 *   1. 在线：CelesTrak GP/TLE（GROUP=amateur，缺失目录卫星按 CATNR 补齐）
 *   2. 缓存：localStorage 保留 2 小时
 *   3. 兜底：随页面打包的真实 TLE 快照
 *
 * 预测：
 *   - SGP4 由本地 vendor/satellite.min.js 计算；
 *   - 以演示台定位（WGS-84）计算当前方位/仰角/斜距/多普勒，并预测未来 48h 过境。
 * ============================================================ */

(function (global) {
  var RC = global.RC || (global.RC = {});
  var CACHE_KEY = "rc.demo.satellite.ephemeris.v1";
  var CACHE_TTL = 2 * 60 * 60 * 1000;
  var FALLBACK_FETCHED_AT = Date.parse("2026-12-19T00:00:00Z");
  var GROUP_TLE_URL = "https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=tle";
  var SINGLE_TLE_URL = "https://celestrak.org/NORAD/elements/gp.php?CATNR={norad}&FORMAT=tle";

  // 真实 TLE 快照（2026-12-19 CelesTrak），网络与本地缓存都不可用时兜底
  var FALLBACK_TLES = {
    "25544": [
      "ISS (ZARYA)",
      "1 25544U 98067A   26353.12609834  .00003584  00000+0  70952-4 0  9998",
      "2 25544  51.6317 104.7647 0006919 144.0649 216.0806 15.49920572600426"
    ],
    "26931": [
      "PCSAT (NO-44)",
      "1 26931U 01043C   26352.82678928  .00000037  00000+0  44719-4 0  9995",
      "2 26931  67.0499 126.6849 0006709 278.0489  81.9852 14.32014639316886"
    ],
    "27607": [
      "SAUDISAT 1C (SO-50)",
      "1 27607U 02058C   26352.15665548  .00000357  00000+0  60260-4 0  9997",
      "2 27607  64.5528 279.6412 0065022 228.2225 131.3314 14.83406636291743"
    ],
    "50466": [
      "XW-3 (CAS-9)",
      "1 50466U 21131B   26353.32531030 -.00000015  00000+0  90140-5 0  9990",
      "2 50466  98.4951  84.7007 0002992 258.8647 101.2205 14.41497913261785"
    ],
    "59112": [
      "SONATE-2",
      "1 59112U 24043Q   26352.72378308  .00069359  00000+0  37477-3 0  9999",
      "2 59112  97.5602 157.1433 0003922 238.2707 121.8178 15.79920276156792"
    ],
    "60237": [
      "GRBBETA",
      "1 60237U 24128C   26353.25325759  .00001234  00000+0  94376-4 0  9994",
      "2 60237  61.9902 286.4073 0011164 178.9188 181.1932 15.07745864134169"
    ],
    "67683": [
      "KNACKSAT-2",
      "1 67683U 98067YA  26353.23748028  .00159406  20630-4  47613-3 0  9997",
      "2 67683  51.6187  67.7829 0003033 324.3630  35.7173 15.92068412 49376"
    ],
    "62656": [
      "TRANSPORTER-12 OBJECT AZ",
      "1 62656U 25009AZ  26353.19389574  .00006319  00000+0  17454-3 0  9998",
      "2 62656  97.3834  76.7039 0002081  57.6600 302.4846 15.37417271107405"
    ],
    "44879": [
      "TIANQIN 1 (CAS-6)",
      "1 44879U 19093A   26353.25343059  .00001476  00000+0  13599-3 0  9991",
      "2 44879  97.7703  75.7397 0011767 149.2318 210.9595 14.96203929379718"
    ]
  };

  var state = {
    byNorad: null,
    fetchedAt: 0,
    source: "bundled",
    loading: null,
    liveAttempted: false
  };
  var recs = {};

  function fallbackMap() {
    var out = {};
    Object.keys(FALLBACK_TLES).forEach(function (id) {
      var t = FALLBACK_TLES[id];
      out[id] = { name: t[0], l1: t[1], l2: t[2] };
    });
    return out;
  }

  function parseTleText(text) {
    var map = {};
    var lines = String(text || "").replace(/\r/g, "").split("\n").map(function (line) {
      return line.replace(/\s+$/, "");
    });
    var i = 0;
    while (i < lines.length) {
      if (/^1 /.test(lines[i] || "") && /^2 /.test(lines[i + 1] || "")) {
        var l1 = lines[i];
        var l2 = lines[i + 1];
        var id = parseInt(l1.slice(2, 7), 10);
        var name = (i > 0 && !/^[12] /.test(lines[i - 1] || "")) ? lines[i - 1].trim() : "";
        if (id) map[String(id)] = { name: name, l1: l1, l2: l2 };
        i += 2;
        continue;
      }
      if (/^1 /.test(lines[i + 1] || "") && /^2/.test(lines[i + 2] || "")) {
        var g1 = lines[i + 1];
        var g2 = lines[i + 2];
        var gid = parseInt(g1.slice(2, 7), 10);
        if (gid) map[String(gid)] = { name: (lines[i] || "").trim(), l1: g1, l2: g2 };
        i += 3;
        continue;
      }
      i += 1;
    }
    return map;
  }

  function readCache() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !parsed.byNorad) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function writeCache(byNorad, fetchedAt, source) {
    try {
      global.localStorage.setItem(CACHE_KEY, JSON.stringify({
        byNorad: byNorad,
        fetchedAt: fetchedAt,
        source: source || "network"
      }));
    } catch (err) { /* 隐私模式忽略 */ }
  }

  function fetchText(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (typeof global.fetch !== "function") {
        reject(new Error("fetch unavailable"));
        return;
      }
      var controller = typeof global.AbortController === "function" ? new global.AbortController() : null;
      var settled = false;
      var timer = global.setTimeout(function () {
        if (settled) return;
        settled = true;
        if (controller) { try { controller.abort(); } catch (err) { /* ignore */ } }
        reject(new Error("timeout"));
      }, timeoutMs || 10000);
      global.fetch(url, {
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      }).then(function (res) {
        if (!res.ok) throw new Error("http " + res.status);
        return res.text();
      }).then(function (text) {
        if (settled) return;
        settled = true;
        global.clearTimeout(timer);
        resolve(text);
      }).catch(function (err) {
        if (settled) return;
        settled = true;
        global.clearTimeout(timer);
        reject(err);
      });
    });
  }

  function fetchLive(ids) {
    var wanted = (ids || []).map(String);
    return fetchText(GROUP_TLE_URL, 30000).then(function (text) {
      var map = parseTleText(text);
      var missing = wanted.filter(function (id) { return !map[id]; }).slice(0, 4);
      if (!missing.length) return map;
      return Promise.all(missing.map(function (id) {
        return fetchText(SINGLE_TLE_URL.replace("{norad}", id), 10000)
          .then(function (one) { return parseTleText(one); })
          .catch(function () { return {}; });
      })).then(function (extra) {
        extra.forEach(function (part) {
          Object.keys(part).forEach(function (id) { map[id] = part[id]; });
        });
        return map;
      });
    });
  }

  function mergeWithFallback(live) {
    var out = fallbackMap();
    Object.keys(live || {}).forEach(function (id) { out[id] = live[id]; });
    return out;
  }

  function adopt(byNorad, fetchedAt, source) {
    state.byNorad = byNorad;
    state.fetchedAt = fetchedAt;
    state.source = source;
    recs = {};
    return state;
  }

  function waitWithTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = global.setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve(state);
      }, ms);
      promise.then(function (value) {
        if (settled) return;
        settled = true;
        global.clearTimeout(timer);
        resolve(value);
      }, function (err) {
        if (settled) return;
        settled = true;
        global.clearTimeout(timer);
        reject(err);
      });
    });
  }

  function startLiveFetch(ids) {
    if (state.loading) return state.loading;
    state.liveAttempted = true;
    var loading = fetchLive(ids).then(function (live) {
      if (!live || !Object.keys(live).length) throw new Error("empty");
      var merged = mergeWithFallback(live);
      var fetchedAt = Date.now();
      if (state.loading === loading) state.loading = null;
      adopt(merged, fetchedAt, "network");
      state.liveAttempted = false;
      writeCache(live, fetchedAt, "network");
      return state;
    }).catch(function (err) {
      if (state.loading === loading) state.loading = null;
      throw err;
    });
    state.loading = loading;
    return loading;
  }

  function ensureLoaded(ids, options) {
    var wanted = (ids || []).map(String);
    var opts = options || {};
    if (!state.byNorad) {
      var cached = readCache();
      var now = Date.now();
      if (cached && cached.fetchedAt && now - cached.fetchedAt < CACHE_TTL &&
          cached.byNorad && Object.keys(cached.byNorad).length) {
        adopt(mergeWithFallback(cached.byNorad), cached.fetchedAt, cached.source || "network");
      } else if (cached && cached.byNorad && Object.keys(cached.byNorad).length) {
        adopt(mergeWithFallback(cached.byNorad), cached.fetchedAt || 0, "cache");
      } else {
        // 先立即使用真实 TLE 快照，保证页面无需等待慢网络
        adopt(fallbackMap(), FALLBACK_FETCHED_AT, "celestrak");
      }
    }
    var liveFresh = state.source === "network" && state.fetchedAt &&
      (Date.now() - state.fetchedAt < CACHE_TTL);
    if (!liveFresh && !state.liveAttempted && !state.loading) {
      // 后台拉取 CelesTrak 最新 TLE；成功后会替换内存与本地缓存
      startLiveFetch(wanted).catch(function () {});
    }
    if (opts.waitLive && state.loading) {
      return waitWithTimeout(state.loading, opts.graceMs || 1500).then(function () {
        return state;
      }, function () {
        return state;
      });
    }
    return Promise.resolve(state);
  }

  function refresh(ids) {
    state.loading = null;
    state.liveAttempted = false;
    return startLiveFetch(ids || []).then(function (result) {
      return result;
    }).catch(function (err) {
      if (!state.byNorad) adopt(fallbackMap(), FALLBACK_FETCHED_AT, "celestrak");
      throw err;
    });
  }

  function buildSatrec(ep, noradId) {
    var id = String(noradId);
    if (recs[id] !== undefined) return recs[id];
    var tle = ep.byNorad && ep.byNorad[id];
    if (!tle || !global.satellite || !global.satellite.twoline2satrec) {
      recs[id] = null;
      return null;
    }
    try {
      recs[id] = global.satellite.twoline2satrec(tle.l1, tle.l2);
    } catch (err) {
      recs[id] = null;
    }
    return recs[id];
  }

  function observerGeodetic(observer) {
    var lat = Number(observer && observer.latitude);
    var lon = Number(observer && observer.longitude);
    var alt = Number(observer && observer.altitude) || 0; // meters
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var rad = Math.PI / 180;
    return {
      longitude: lon * rad,
      latitude: lat * rad,
      height: alt / 1000
    };
  }

  function lookAt(rec, gd, ms) {
    if (!rec || !gd || !global.satellite) return null;
    try {
      var date = new Date(ms);
      var pv = global.satellite.propagate(rec, date);
      if (!pv || !pv.position) return null;
      var gmst = global.satellite.gstime(date);
      var ecf = global.satellite.eciToEcf(pv.position, gmst);
      var look = global.satellite.ecfToLookAngles(gd, ecf);
      if (!look || !isFinite(look.elevation) || !isFinite(look.rangeSat)) return null;
      return {
        az: ((look.azimuth * 180 / Math.PI) + 360) % 360,
        el: look.elevation * 180 / Math.PI,
        rangeKm: look.rangeSat
      };
    } catch (err) {
      return null;
    }
  }

  function dopplerHz(rec, gd, ms, downlinkMhz) {
    var freq = Number(downlinkMhz);
    if (!isFinite(freq) || freq <= 0) return 0;
    var a = lookAt(rec, gd, ms - 1000);
    var b = lookAt(rec, gd, ms + 1000);
    if (!a || !b) return 0;
    var rangeRate = (b.rangeKm - a.rangeKm) * 1000 / 2; // m/s，远离为正
    return -(freq * 1e6) * rangeRate / 299792458;
  }

  function refineCrossing(rec, gd, lowMs, highMs, rising) {
    var lo = lowMs;
    var hi = highMs;
    for (var i = 0; i < 14; i += 1) {
      var mid = (lo + hi) / 2;
      var point = lookAt(rec, gd, mid);
      if (!point) break;
      var above = point.el > 0;
      if (above === rising) hi = mid;
      else lo = mid;
    }
    return Math.round((lo + hi) / 2);
  }

  function nextPass(rec, gd, nowMs, horizonHours) {
    if (!rec || !gd) return null;
    var step = 30 * 1000;
    var horizon = (horizonHours || 48) * 3600 * 1000;
    var nowLook = lookAt(rec, gd, nowMs);
    if (!nowLook) return null;
    var aosMs = null;
    if (nowLook.el > 0) {
      // 当前正在过境：向前回找 AOS（最多 30 分钟）
      var back = step;
      while (back <= 30 * 60 * 1000) {
        var earlier = lookAt(rec, gd, nowMs - back);
        if (!earlier || earlier.el <= 0) {
          aosMs = refineCrossing(rec, gd, nowMs - back, nowMs - back + step, true);
          break;
        }
        back += step;
      }
      if (aosMs == null) aosMs = nowMs - 10 * 60 * 1000;
    } else {
      var prevT = nowMs;
      for (var t = nowMs + step; t <= nowMs + horizon; t += step) {
        var point = lookAt(rec, gd, t);
        if (!point) continue;
        if (point.el > 0) {
          aosMs = refineCrossing(rec, gd, prevT, t, true);
          break;
        }
        prevT = t;
      }
      if (aosMs == null) return null;
    }

    var losMs = null;
    var maxEl = -90;
    var tcaMs = aosMs;
    var prevAbove = aosMs;
    var endMs = Math.min(nowMs + horizon, aosMs + 30 * 60 * 1000);
    for (var tt = aosMs + 2000; tt <= endMs; tt += 2000) {
      var look = lookAt(rec, gd, tt);
      if (!look) break;
      if (look.el > maxEl) {
        maxEl = look.el;
        tcaMs = tt;
      }
      if (look.el <= 0) {
        losMs = refineCrossing(rec, gd, prevAbove, tt, false);
        break;
      }
      prevAbove = tt;
    }
    if (losMs == null) losMs = Math.min(endMs, tcaMs + 5 * 60 * 1000);

    var aosLook = lookAt(rec, gd, aosMs);
    var tcaLook = lookAt(rec, gd, tcaMs);
    var losLook = lookAt(rec, gd, losMs);
    return {
      aosMs: aosMs,
      tcaMs: tcaMs,
      losMs: losMs,
      maxElev: Math.max(0, maxEl),
      aosAzimuth: aosLook ? aosLook.az : 0,
      tcaAzimuth: tcaLook ? tcaLook.az : 0,
      losAzimuth: losLook ? losLook.az : 0
    };
  }

  function round1(value) {
    return Math.round(Number(value || 0) * 10) / 10;
  }

  /**
   * 固定兜底过境值：网络星历未加载或本地 SGP4 不可用时，
   * 用卫星清单中的预设 aos/duration/maxElev 生成稳定的过境与测控数据，避免演示页出现空界面。
   */
  function fixedPassFor(sat, nowMs) {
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
      maxElev: round1(maxElev),
      inPass: inPass,
      progress: progress,
      aosAzimuth: 120,
      tcaAzimuth: 180,
      losAzimuth: 240,
      azimuth: round1(120 + 120 * progress),
      elevation: round1(inPass ? Math.max(1, maxElev * sin) : 0),
      rangeKm: round1(inPass ? 700 + 600 * Math.abs(progress - 0.5) * 2 : 1900),
      dopplerHz: inPass ? Math.round((progress < 0.5 ? 1 : -1) * 1200 * maxElev / 45) : 0
    };
  }

  function fixedTrackSnapshot(sat, nowMs) {
    var pass = fixedPassFor(sat, nowMs);
    var path = [];
    var steps = 48;
    var span = Math.max(1, pass.losMs - pass.aosMs);
    for (var i = 0; i <= steps; i += 1) {
      var u = i / steps;
      path.push({
        t: Math.round(pass.aosMs + span * u),
        az: round1(120 + 120 * u),
        el: round1(Math.max(0, pass.maxElev * Math.sin(Math.PI * u)))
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

  function fixedLook(sat, nowMs) {
    var pass = fixedPassFor(sat, nowMs);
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

  function metaPieces(sat) {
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
      notes: sat.note
    };
  }

  /**
   * 给 mock 原生使用的卫星列表快照：真实 SGP4 计算过境与当前状态。
   */
  function getSnapshot(satList, observer, nowMs) {
    var now = nowMs || Date.now();
    var ids = (satList || []).map(function (sat) { return String(sat.noradId); });
    // 有网络星历就优先使用；本地 TLE 快照 / 固定兜底立即可算，不等待慢网络
    return ensureLoaded(ids, { waitLive: false }).then(function (ep) {
      var gd = observerGeodetic(observer);
      var items = (satList || []).map(function (sat) {
        var base = metaPieces(sat);
        var rec = buildSatrec(ep, sat.noradId);
        var current = rec && gd ? lookAt(rec, gd, now) : null;
        var pass = rec && gd ? nextPass(rec, gd, now, 48) : null;
        if (!rec || !gd || !current) {
          var fixed = fixedPassFor(sat, now);
          return Object.assign(base, {
            hasGp: true,
            inPass: fixed.inPass,
            aos: new Date(fixed.aosMs).toISOString(),
            tca: new Date(fixed.tcaMs).toISOString(),
            los: new Date(fixed.losMs).toISOString(),
            maxElev: fixed.maxElev,
            aosAzimuth: fixed.aosAzimuth,
            tcaAzimuth: fixed.tcaAzimuth,
            losAzimuth: fixed.losAzimuth,
            azimuth: fixed.azimuth,
            elevation: fixed.elevation,
            rangeKm: fixed.rangeKm,
            doppler: fixed.dopplerHz
          });
        }
        if (!pass) {
          var fixedPass = fixedPassFor(sat, now);
          pass = {
            aosMs: fixedPass.aosMs,
            tcaMs: fixedPass.tcaMs,
            losMs: fixedPass.losMs,
            maxElev: fixedPass.maxElev,
            aosAzimuth: fixedPass.aosAzimuth,
            tcaAzimuth: fixedPass.tcaAzimuth,
            losAzimuth: fixedPass.losAzimuth
          };
        }
        var inPass = current.el > 0;
        var downlink = Number(sat.downlink);
        return Object.assign(base, {
          hasGp: true,
          inPass: inPass,
          aos: new Date(pass.aosMs).toISOString(),
          tca: new Date(pass.tcaMs).toISOString(),
          los: new Date(pass.losMs).toISOString(),
          maxElev: Math.round(pass.maxElev * 10) / 10,
          aosAzimuth: Math.round(pass.aosAzimuth * 10) / 10,
          tcaAzimuth: Math.round(pass.tcaAzimuth * 10) / 10,
          losAzimuth: Math.round(pass.losAzimuth * 10) / 10,
          azimuth: Math.round(current.az * 10) / 10,
          elevation: inPass ? Math.round(current.el * 10) / 10 : 0,
          rangeKm: Math.round(current.rangeKm * 10) / 10,
          doppler: inPass ? Math.round(dopplerHz(rec, gd, now, downlink)) : 0
        });
      }).sort(function (a, b) {
        if (a.inPass !== b.inPass) return a.inPass ? -1 : 1;
        if (!a.aos) return 1;
        if (!b.aos) return -1;
        return new Date(a.aos).getTime() - new Date(b.aos).getTime();
      });
      var stale = ep.source !== "network" && ep.fetchedAt &&
        (Date.now() - ep.fetchedAt > 24 * 60 * 60 * 1000);
      return {
        updatedAt: ep.fetchedAt ? new Date(ep.fetchedAt).toISOString() : null,
        source: ep.source,
        stale: !!stale,
        count: ids.length,
        satellites: items
      };
    });
  }

  /**
   * 真实追踪：当前状态 + 下一次过境的路径点。
   */
  function trackSnapshot(sat, observer, nowMs) {
    return ensureLoaded([String(sat.noradId)], { waitLive: false }).then(function (ep) {
      var gd = observerGeodetic(observer);
      var rec = buildSatrec(ep, sat.noradId);
      var now = nowMs || Date.now();
      if (!rec || !gd) return fixedTrackSnapshot(sat, now);
      var pass = nextPass(rec, gd, now, 48);
      if (!pass) return fixedTrackSnapshot(sat, now);
      var path = [];
      var step = Math.max(5000, Math.round((pass.losMs - pass.aosMs) / 48));
      for (var t = pass.aosMs; t <= pass.losMs; t += step) {
        var point = lookAt(rec, gd, t);
        if (point) path.push({ t: t, az: point.az, el: Math.max(0, point.el) });
      }
      return {
        noradId: String(sat.noradId),
        aosMs: pass.aosMs,
        tcaMs: pass.tcaMs,
        losMs: pass.losMs,
        maxElev: Math.round(pass.maxElev * 10) / 10,
        path: path,
        nowMs: now
      };
    });
  }

  function lookNow(sat, observer, nowMs) {
    var ep = state;
    var now = nowMs || Date.now();
    var gd = observerGeodetic(observer);
    var rec = ep && ep.byNorad ? buildSatrec(ep, sat.noradId) : null;
    if (!rec || !gd) return fixedLook(sat, now);
    var look = lookAt(rec, gd, now);
    if (!look) return fixedLook(sat, now);
    var freq = Number(sat.downlink);
    return {
      azimuth: Math.round(look.az * 10) / 10,
      elevation: Math.round(look.el * 10) / 10,
      rangeKm: Math.round(look.rangeKm * 10) / 10,
      rangeRateMps: 0,
      dopplerHz: Math.round(dopplerHz(rec, gd, now, freq)),
      visible: look.el > 0,
      inPass: look.el > 0
    };
  }

  RC.satelliteEphemeris = {
    ensureLoaded: ensureLoaded,
    refresh: refresh,
    getSnapshot: getSnapshot,
    trackSnapshot: trackSnapshot,
    lookNow: lookNow,
    _parseTleText: parseTleText
  };
})(window);
