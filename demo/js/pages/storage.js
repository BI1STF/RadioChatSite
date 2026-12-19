/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/storage.js —— 存储管理页（环形总览 + 分类型清理）
 *
 * 边界：数据持久化由原生层独占，占用统计与清理都走 Bridge。
 * 页面只消费 `storage.overview` 返回的 provider 列表：环形取前 7 名 +
 * 「其他」，列表展示全部类型；清理方式由 provider 的 `purge` 声明决定。
 * ============================================================ */

(function (global) {
  var RC = global.RC;
  var U = RC.util;

  /** 环形最多 8 段：前 7 名各一段分类色，其余合并为「其他」 */
  var RING_SLOTS = 7;
  var RANGE_KEYS = ["1m", "3m", "6m", "all"];

  function bytesValue(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function sortByBytes(providers) {
    return providers.slice().sort(function (a, b) {
      return bytesValue(b.bytes) - bytesValue(a.bytes);
    });
  }

  function colorOf(index) {
    return index < RING_SLOTS ? "var(--rc-cat-" + (index + 1) + ")" : "var(--rc-cat-other)";
  }

  function titleOf(provider) {
    return provider.titleKey ? RC.i18n.t(provider.titleKey) : String(provider.id || "");
  }

  /** 前 7 名各一段，其余占比合并为「其他」段 */
  function buildSegments(providers, totalBytes) {
    var segments = [];
    providers.slice(0, RING_SLOTS).forEach(function (provider, index) {
      var bytes = bytesValue(provider.bytes);
      if (bytes > 0) {
        segments.push({ color: colorOf(index), ratio: bytes / totalBytes });
      }
    });
    var otherBytes = totalBytes - providers.slice(0, RING_SLOTS).reduce(function (sum, provider) {
      return sum + bytesValue(provider.bytes);
    }, 0);
    if (otherBytes > 0) {
      segments.push({ color: "var(--rc-cat-other)", ratio: otherBytes / totalBytes });
    }
    return segments;
  }

  function ringGradient(segments) {
    if (!segments.length) return "conic-gradient(var(--rc-surface-3) 0 100%)";
    var cursor = 0;
    var stops = segments.map(function (seg, index) {
      var start = cursor;
      cursor = index === segments.length - 1
        ? 100
        : Math.min(100, cursor + seg.ratio * 100);
      return seg.color + " " + start.toFixed(2) + "% " + cursor.toFixed(2) + "%";
    });
    return "conic-gradient(" + stops.join(", ") + ")";
  }

  /** 降级：原生未实现 storage.overview 时，用旧 storage.stats 拼出等价结构 */
  function legacyOverview(stats) {
    var source = stats || {};
    var totalBytes = source.fileAvailable
      ? Math.round((Number(source.fileSizeMB) || 0) * 1048576)
      : 0;
    var messageCount = source.messageCount || 0;
    var stationCount = source.stationCount || 0;
    var records = messageCount + stationCount;
    // 旧回包只有数据库总量，按记录数比例拆分，仅供降级展示
    var messageBytes = records ? Math.round(totalBytes * messageCount / records) : 0;
    var rangePurge = { style: "ranges", ranges: RANGE_KEYS };

    return {
      generatedAt: new Date().toISOString(),
      totalBytes: totalBytes,
      providers: [
        {
          id: "messages",
          titleKey: "storage.provider.messages",
          kind: "database",
          bytes: messageBytes,
          itemCount: messageCount,
          approximate: true,
          purge: rangePurge
        },
        {
          id: "stations",
          titleKey: "storage.provider.stations",
          kind: "database",
          bytes: totalBytes - messageBytes,
          itemCount: stationCount,
          approximate: true,
          purge: rangePurge
        }
      ]
    };
  }

  /** 页面是否已注册（自定义清理页缺失时按钮置灰，而不是报错） */
  function hasPage(pageId) {
    return RC.shell.pageList().some(function (page) {
      return page.id === pageId;
    });
  }

  RC.shell.register({
    id: "storage",
    icon: "layers",

    title: "storage.title",

    actions: function (ctx) {
      return [{
        icon: "refresh",
        title: RC.i18n.t("web.action.foreground"),
        onClick: function () { ctx.refresh(); }
      }];
    },

    mount: function (ctx) {
      var wrap = U.el("div", { class: "rc-scrollpad" });
      var heroHost = U.el("div", { class: "storage-hero" });
      var listSection = U.el("section", { class: "rc-section" });
      U.append(wrap, [heroHost, listSection]);

      function renderHero(providers, totalBytes) {
        heroHost.innerHTML = "";

        var segments = totalBytes > 0 ? buildSegments(providers, totalBytes) : [];
        var hasOther = segments.length > 0 &&
          segments[segments.length - 1].color === "var(--rc-cat-other)";

        var ring = U.el("div", { class: "storage-ring" });
        ring.style.background = ringGradient(segments);
        var inner = U.el("div", { class: "storage-ring-inner" });
        inner.innerHTML = "<b>" + U.esc(U.fmtBytes(totalBytes)) + "</b>" +
          "<span>" + U.esc(RC.i18n.t("storage.used")) + "</span>";
        ring.appendChild(inner);

        var legend = U.el("div", { class: "storage-legend" });
        var hint = hasOther
          ? RC.i18n.t("storage.ring.other_hint", { count: providers.length - RING_SLOTS })
          : "";
        legend.innerHTML =
          '<div class="storage-legend-title">' +
          U.esc(RC.i18n.t("storage.types_count", { count: providers.length })) + "</div>" +
          (hint ? '<div class="storage-legend-sub">' + U.esc(hint) + "</div>" : "");

        U.append(heroHost, [ring, legend]);
      }

      function providerRow(provider, index) {
        var row = U.el("button", { class: "rc-row storage-item" });
        row.innerHTML =
          '<span class="storage-dot" style="background:' + colorOf(index) + '"></span>' +
          '<span class="storage-item-name">' + U.esc(titleOf(provider)) + "</span>" +
          '<span class="rc-row-grow"></span>' +
          '<span class="storage-item-size">' + U.esc(U.fmtBytes(provider.bytes)) + "</span>" +
          '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
        row.addEventListener("click", function () {
          ctx.openSheet("storage-purge", {
            provider: provider,
            onDone: function (overview) { render(overview); }
          });
        });
        return row;
      }

      function renderEmpty() {
        listSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("storage.section.types")) + "</div>";
        listSection.appendChild(U.el("div", {
          class: "rc-empty",
          html: '<div class="rc-empty-icon">' + U.icon("layers", 30) + "</div>" +
            '<div class="rc-empty-title">' + U.esc(RC.i18n.t("storage.empty")) + "</div>"
        }));
      }

      function render(overview) {
        var providers = sortByBytes((overview && overview.providers) || []);
        var totalBytes = providers.reduce(function (sum, provider) {
          return sum + bytesValue(provider.bytes);
        }, 0);

        renderHero(providers, totalBytes);
        if (!providers.length) {
          renderEmpty();
          return;
        }

        listSection.innerHTML =
          '<div class="rc-section-title">' + U.esc(RC.i18n.t("storage.section.types")) + "</div>";
        var card = U.el("div", { class: "rc-card" });
        providers.forEach(function (provider, index) {
          card.appendChild(providerRow(provider, index));
        });
        listSection.appendChild(card);
        appendMapCacheRow();
        listSection.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("storage.footnote")
        }));
      }

      /** 地图缓存：按 provider 展示占用并跳转对应离线管理页，不串源 */
      function appendMapCacheRow() {
        if (!RC.bridge.supports("map.cache.list")) return;
        var listPromise = ctx.bridge.call("map.cache.list");
        var settingsPromise = RC.bridge.supports("map.settings.get")
          ? ctx.bridge.call("map.settings.get")
          : Promise.resolve(null);
        Promise.all([listPromise, settingsPromise]).then(function (results) {
          var res = results[0] || {};
          var settings = results[1] || null;
          var capacity = bytesValue(res.capacityBytes);
          var usedByProvider = {};
          (res.regions || []).forEach(function (region) {
            var id = region.provider || "tianditu";
            usedByProvider[id] = bytesValue(usedByProvider[id]) + bytesValue(region.bytes);
          });
          var rows = [];
          var tianditu = settings && settings.providers ? settings.providers.tianditu || {} : null;
          if (tianditu && tianditu.offlineEnabled) {
            rows.push({
              provider: "tianditu",
              label: RC.i18n.t("settings.map.offline.manage"),
              name: "",
              used: usedByProvider.tianditu || 0
            });
          }
          if (settings && settings.customSources) {
            settings.customSources.forEach(function (source) {
              if (!source.offlineEnabled) return;
              rows.push({
                provider: source.id,
                label: RC.i18n.t("settings.map.offline.manage_named", { name: source.name }),
                name: source.name,
                used: usedByProvider[source.id] || 0
              });
            });
          }
          if (!rows.length) return;
          var section = U.el("div", { class: "rc-section-title" });
          section.textContent = RC.i18n.t("storage.section.map");
          var card = U.el("div", { class: "rc-card" });
          rows.forEach(function (entry) {
            var item = U.el("div", { class: "rc-row", role: "button", tabindex: "0" });
            item.innerHTML = '<div class="rc-row-grow">' +
              '<div class="rc-row-label">' + U.esc(entry.label) + "</div>" +
              '<div class="rc-row-sub">' +
              U.esc(RC.i18n.t("storage.map_cache.detail", {
                used: U.fmtBytes(entry.used), capacity: U.fmtBytes(capacity)
              })) + "</div></div>" +
              '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>";
            function open() {
              var params = { provider: entry.provider };
              if (entry.name) params.providerName = entry.name;
              ctx.navigate("map-offline-regions", params);
            }
            item.addEventListener("click", open);
            item.addEventListener("keydown", function (event) {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                open();
              }
            });
            card.appendChild(item);
          });
          listSection.appendChild(section);
          listSection.appendChild(card);
        }).catch(function () { /* 未开启离线地图时不展示 */ });
      }

      function load() {
        var request = RC.bridge.supports("storage.overview")
          ? ctx.bridge.call("storage.overview")
          : ctx.bridge.call("storage.stats").then(legacyOverview);

        return request.then(render).catch(function (err) {
          renderEmpty();
          renderHero([], 0);
          ctx.toast(err.message || err.code);
        });
      }

      load();
      return {
        el: wrap,
        onResume: function () { load(); }
      };
    }
  });

  RC.shell.register({
    id: "storage-purge",
    kind: "sheet",

    mount: function (ctx) {
      var params = ctx.params || {};
      var provider = params.provider || {};
      var purge = provider.purge || null;
      var style = purge && purge.style ? purge.style : "none";

      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [
        ctx.sheetHead(titleOf(provider), function () { ctx.closeOverlay(); })
      ]);

      var summary = U.el("div", { class: "rc-card storage-purge-summary" });
      summary.innerHTML =
        '<div class="storage-row"><div class="rc-row-grow">' +
        U.esc(RC.i18n.t("storage.purge.size")) + "</div>" +
        '<div class="rc-row-value">' + U.esc(U.fmtBytes(provider.bytes)) + "</div></div>" +
        '<div class="storage-row"><div class="rc-row-grow">' +
        U.esc(RC.i18n.t("storage.purge.count")) + "</div>" +
        '<div class="rc-row-value">' + (provider.itemCount || 0) + "</div></div>";
      wrap.appendChild(summary);

      function purgeByRange(range) {
        ctx.confirm({
          title: RC.i18n.t("storage.confirm.title"),
          message: RC.i18n.t("storage.confirm.message", {
            target: titleOf(provider),
            range: RC.i18n.t("storage.range." + range)
          }),
          confirmText: RC.i18n.t("storage.confirm.ok"),
          cancelText: RC.i18n.t("storage.confirm.cancel"),
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          return ctx.bridge.call("storage.purge", {
            provider: provider.id,
            range: range
          }).then(function (res) {
            ctx.closeOverlay();
            if (params.onDone) params.onDone(res.overview);
            ctx.toast(RC.i18n.t("storage.purged", { count: res.purged }));
          });
        }).catch(function (err) {
          ctx.toast(err.message || err.code);
        });
      }

      function rangeButtons(ranges) {
        var box = U.el("div", {
          class: "purge-set" + (ranges.length === 1 ? " purge-set-single" : "")
        });
        ranges.forEach(function (range) {
          var button = U.el("button", {
            class: "rc-btn" + (range === "all" ? " rc-btn-danger" : ""),
            html: U.icon("trash", 15) + "<span>" +
              U.esc(RC.i18n.t("storage.range." + range)) + "</span>"
          });
          button.addEventListener("click", function () { purgeByRange(range); });
          box.appendChild(button);
        });
        return box;
      }

      if (style === "ranges") {
        wrap.appendChild(rangeButtons(purge.ranges || RANGE_KEYS));
      } else if (style === "all") {
        wrap.appendChild(rangeButtons(["all"]));
      } else if (style === "custom") {
        var page = purge.page;
        var available = !!page && hasPage(page);
        var open = U.el("button", {
          class: "rc-btn rc-btn-primary rc-btn-block",
          text: RC.i18n.t("storage.purge.custom")
        });
        wrap.appendChild(open);
        wrap.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("storage.purge.custom_hint")
        }));
        if (!available) {
          open.setAttribute("disabled", "disabled");
          wrap.appendChild(U.el("div", {
            class: "rc-section-footer",
            text: RC.i18n.t("storage.purge.page_missing")
          }));
        } else {
          open.addEventListener("click", function () {
            ctx.closeOverlay();
            ctx.navigate(page, purge.params || {});
          });
        }
      } else {
        wrap.appendChild(U.el("div", {
          class: "rc-section-footer",
          text: RC.i18n.t("storage.purge.none")
        }));
      }

      return { el: wrap };
    }
  });
})(window);
