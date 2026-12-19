/* ============================================================
 * RadioChat · 共用 Web 页面 Demo
 * pages/map-offline-regions.js —— 「天地图离线地图」管理页
 *
 * 入口在设置 → 地图 → 天地图分组内；下载按行政区发起，
 * 不再依赖地图页当前视野。provider 由页面参数传入，便于后续扩展。
 * ============================================================ */

(function (global) {
  var RC = global.RC;

  RC.shell.register({
    id: "map-offline-regions",
    title: function () {
      return RC.__mapOfflineTitle || RC.i18n.t("settings.map.offline.manage");
    },
    mount: function (ctx) {
      var U = RC.util;
      var provider = (ctx.params && ctx.params.provider) || "tianditu";
      var providerName = (ctx.params && ctx.params.providerName) || "";
      var state = { list: null, budget: 5000 };
      var hasLabelLayer = provider === "tianditu";

      function providerLabel() {
        if (provider === "tianditu") return ctx.t("settings.map.offline.manage");
        return ctx.t("settings.map.offline.manage_named", { name: providerName || provider });
      }

      function currentNationLayers() {
        if (provider === "tianditu") return ["vec", "cva"];
        return hasLabelLayer ? ["tile", "label"] : ["tile"];
      }

      // 页面标题与移动端一致按 provider 区分（shell 在 mount 后重绘导航栏）
      RC.__mapOfflineTitle = providerLabel();

      var wrap = U.el("div", { class: "rc-scrollpad" });
      var navTitle = document.querySelector(".rc-nav-title");
      if (navTitle) navTitle.textContent = providerLabel();
      var providerTitle = U.el("div", { class: "rc-section-title" });
      providerTitle.textContent = providerLabel();
      wrap.appendChild(providerTitle);
      var card = U.el("div", { class: "rc-card" });
      wrap.appendChild(card);

      var addBtn = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block",
        text: ctx.t("settings.map.offline.add")
      });
      addBtn.style.marginTop = "12px";
      addBtn.addEventListener("click", function () {
        ctx.openSheet("map-offline-picker", { provider: provider });
      });
      wrap.appendChild(addBtn);

      // 已下载区域：放在「添加」按钮下方，先动作后结果
      var regionsTitle = U.el("div", { class: "rc-section-title" });
      regionsTitle.textContent = ctx.t("settings.map.offline.regions");
      regionsTitle.style.marginTop = "20px";
      var regionsCard = U.el("div", { class: "rc-card" });
      wrap.appendChild(regionsTitle);
      wrap.appendChild(regionsCard);

      var footer = U.el("div", { class: "rc-section-footer" });
      footer.style.whiteSpace = "normal";
      footer.textContent = ctx.t("settings.map.offline.note");
      wrap.appendChild(footer);

      /** 全国范围（含南海诸岛与台湾），z3–z7 即「全国基础层」 */
      var NATION_BBOX = { west: 73.5, south: 18.2, east: 135.1, north: 53.6 };
      var NATION_NAME = ctx.t("settings.map.offline.nationwide");
      var nationEstimate = null;

      /** 全国基础层：固定排在已下载区域列表第一位，未下载时显示「下载」 */
      function nationRow(region) {
        var sub = region
          ? statusText(region.status) + " · " +
            Math.round((region.done || 0) / (region.tiles || 1) * 100) + "% · " +
            (region.done || 0) + "/" + (region.tiles || 0) + " · " +
            U.fmtBytes(region.bytes || 0)
          : (nationEstimate
            ? ctx.t("map.offline.tiles", { count: nationEstimate.tiles }) + " · " +
              U.fmtBytes(nationEstimate.bytes)
            : "z3–z7");
        return '<div class="rc-row offline-nation" data-nation>' +
          '<div class="rc-row-grow">' +
          '<div class="rc-row-label">' + U.icon("layers", 18) + "<span>" +
          U.esc(NATION_NAME) + "</span></div>" +
          '<div class="rc-row-sub">' + U.esc(ctx.t("settings.map.offline.nationwide.hint")) +
          " · " + U.esc(sub) + "</div></div>" +
          (region
            ? '<button class="rc-iconbtn" data-nation-delete>' + U.icon("trash", 16) + "</button>"
            : '<button class="rc-btn" data-nation-download>' +
              U.esc(ctx.t("settings.map.offline.download")) + "</button>") +
          "</div>";
      }

      function bindNation(row, region) {
        var download = row.querySelector("[data-nation-download]");
        if (download) {
          download.addEventListener("click", function () {
            download.setAttribute("disabled", "disabled");
            startNationDownload().catch(function (err) {
              download.removeAttribute("disabled");
              ctx.toast(err && err.message ? err.message : String(err));
            });
          });
        }
        var remove = row.querySelector("[data-nation-delete]");
        if (remove && region) {
          remove.addEventListener("click", function () {
            ctx.confirm({
              title: ctx.t("settings.map.offline.delete_title"),
              message: ctx.t("settings.map.offline.delete_message"),
              confirmText: ctx.t("settings.map.offline.delete")
            }).then(function (ok) {
              if (!ok) return;
              return ctx.bridge.call("map.cache.delete", { regionId: region.id })
                .then(load).catch(function (err) { ctx.toast(err.message || err.code); });
            });
          });
        }
      }

      function startNationDownload() {
        return ctx.bridge.call("map.cache.download", {
          provider: provider,
          regionName: NATION_NAME,
          bbox: NATION_BBOX,
          minZoom: 3,
          maxZoom: 7,
          layers: currentNationLayers()
        }, { timeout: 60000 }).then(function () {
          ctx.toast(ctx.t("map.offline.queued_toast"));
          load();
        });
      }

      function loadNationEstimate() {
        ctx.bridge.call("map.cache.estimate", {
          provider: provider,
          bbox: NATION_BBOX,
          minZoom: 3,
          maxZoom: 7,
          layers: currentNationLayers()
        }, { timeout: 60000 }).then(function (res) {
          nationEstimate = res;
          if (state.list) paint();
        }).catch(function () { /* 估算失败时卡片仍可下载 */ });
      }

      function load() {
        ctx.bridge.call("map.cache.list", { provider: provider }).then(function (res) {
          state.list = res;
          state.budget = res.dailyBudget || 5000;
          paint();
        }).catch(function (err) {
          regionsCard.innerHTML = '<div class="rc-row"><div class="rc-row-grow"><div class="rc-row-sub">' +
            U.esc(err && err.message ? err.message : String(err)) + "</div></div></div>";
        });
      }

      function paint() {
        var res = state.list || {};
        var regions = (res.regions || []).filter(function (item) { return item.provider === provider; });
        var quota = (res.quota && res.quota.layers) || {};
        var budget = state.budget;
        var quotaKeys = Object.keys(quota);
        if (!quotaKeys.length) quotaKeys = provider === "tianditu" ? ["vec", "cva"] : ["tile"];
        var quotaHtml = quotaKeys.map(function (layer) {
          var labelKey = layer === "tile" ? "map.offline.layer.tile" : "map.offline.layer." + layer;
          return "<div>" + U.esc(ctx.t(labelKey)) + " " +
            ((quota[layer] || {}).used || 0) + " / " + budget + "</div>";
        }).join("");
        // 自定义图源离线下载不需要每日额度；仅天地图展示额度与档位
        var quotaBlock = provider === "tianditu"
          ? '<div class="rc-row offline-quota-row"><div class="rc-row-grow">' +
            '<div class="rc-row-label">' + U.esc(ctx.t("settings.map.offline.quota")) + "</div>" +
            '<div class="offline-quota-body">' +
            '<div class="rc-segmented offline-segmented" data-budget>' +
            '<button type="button" aria-pressed="' + String(budget === 5000) + '" data-value="5000">5,000</button>' +
            '<button type="button" aria-pressed="' + String(budget === 10000) + '" data-value="10000">10,000</button>' +
            '<button type="button" aria-pressed="' + String(budget === 3000000) + '" data-value="3000000">' +
            U.esc(ctx.t("settings.map.offline.budget.enterprise")) + "</button>" +
            "</div>" +
            '<div class="offline-quota-usage">' + quotaHtml + "</div>" +
            "</div></div></div>"
          : "";

        card.innerHTML =
          '<div class="rc-row"><div class="rc-row-grow">' +
          '<div class="offline-metrics offline-metrics-inline">' +
          "<span>" + U.esc(ctx.t("settings.map.offline.used")) + " " + U.fmtBytes(res.totalBytes || 0) + "</span>" +
          "<span>" + U.esc(ctx.t("settings.map.offline.free")) + " " + U.fmtBytes(res.freeBytes || 0) + "</span>" +
          "<span>" + U.esc(ctx.t("settings.map.offline.capacity")) + " " + U.fmtBytes(res.capacityBytes || 0) + "</span>" +
          "</div></div></div>" +
          quotaBlock;

        // 全国基础层按名称/层级区间识别历史记录，固定排第一
        var nationRegion = regions.filter(function (item) {
          return item.name === NATION_NAME || (item.minZoom === 3 && item.maxZoom === 7);
        })[0];
        // 历史数据里可能有多条全国层记录，全部从普通行里排除，避免重复展示
        var others = regions.filter(function (item) {
          return item.name !== NATION_NAME &&
            !(item.minZoom === 3 && item.maxZoom === 7);
        });

        regionsCard.innerHTML = nationRow(nationRegion) +
          others.map(regionRow).join("") +
          (regions.length > 0
            ? '<div class="rc-row"><div class="rc-row-grow"></div>' +
              '<button class="rc-btn" data-clear>' + U.esc(ctx.t("settings.map.offline.clear")) + "</button></div>"
            : "");

        bindNation(regionsCard.querySelector("[data-nation]"), nationRegion);

        var budgetBox = card.querySelector("[data-budget]");
        if (budgetBox) {
          Array.prototype.forEach.call(budgetBox.querySelectorAll("button"), function (btn) {
            btn.addEventListener("click", function () {
              ctx.bridge.call("map.cache.setQuota", { dailyBudget: Number(btn.getAttribute("data-value")) })
                .then(load).catch(function (err) { ctx.toast(err.message || err.code); });
            });
          });
        }

        Array.prototype.forEach.call(regionsCard.querySelectorAll("[data-region]"), function (row) {
          var id = row.getAttribute("data-region");
          var resume = row.querySelector("[data-resume]");
          if (resume) {
            resume.addEventListener("click", function () {
              ctx.bridge.call("map.cache.resume", { regionId: id })
                .then(load).catch(function (err) { ctx.toast(err.message || err.code); });
            });
          }
          var del = row.querySelector("[data-delete]");
          if (!del) return;
          del.addEventListener("click", function () {
            ctx.confirm({
              title: ctx.t("settings.map.offline.delete_title"),
              message: ctx.t("settings.map.offline.delete_message"),
              confirmText: ctx.t("settings.map.offline.delete")
            }).then(function (ok) {
              if (!ok) return;
              return ctx.bridge.call("map.cache.delete", { regionId: id })
                .then(load).catch(function (err) { ctx.toast(err.message || err.code); });
            });
          });
        });

        var clear = regionsCard.querySelector("[data-clear]");
        if (clear) {
          clear.addEventListener("click", function () {
            ctx.confirm({
              title: ctx.t("settings.map.offline.clear_title"),
              message: ctx.t("settings.map.offline.clear_message"),
              confirmText: ctx.t("settings.map.offline.clear")
            }).then(function (ok) {
              if (!ok) return;
              return ctx.bridge.call("map.cache.clear", { provider: provider })
                .then(load).catch(function (err) { ctx.toast(err.message || err.code); });
            });
          });
        }
      }

      /** 暂停/失败/取消后可继续；排队与下载中不需要入口 */
      var RESUMABLE = { paused: true, paused_quota: true, paused_space: true, cancelled: true, failed: true };

      function regionRow(region) {
        var percent = region.tiles ? Math.round(region.done / region.tiles * 100) : 0;
        var resume = RESUMABLE[region.status]
          ? '<button class="rc-iconbtn" data-resume aria-label="' + U.esc(ctx.t("settings.map.offline.resume")) + '">' +
            U.icon("play", 16) + "</button>"
          : "";
        return '<div class="rc-row" data-region="' + U.esc(region.id) + '">' +
          '<div class="rc-row-grow">' +
          '<div class="rc-row-label">' + U.esc(region.name || ("z" + region.minZoom + "–z" + region.maxZoom)) + "</div>" +
          '<div class="rc-row-sub">' + U.esc(statusText(region.status)) + " · " + percent + "% · " +
          region.done + "/" + region.tiles + " · " + U.fmtBytes(region.bytes) + "</div></div>" +
          resume +
          '<button class="rc-iconbtn" data-delete aria-label="' + U.esc(ctx.t("settings.map.offline.delete")) + '">' +
          U.icon("trash", 16) + "</button></div>";
      }

      function statusText(status) {
        var map = {
          running: "map.offline.status.running",
          paused: "map.offline.status.paused",
          queued: "map.offline.status.queued",
          completed: "map.offline.status.completed",
          cancelled: "map.offline.status.cancelled",
          failed: "map.offline.status.failed",
          paused_quota: "map.offline.paused_quota",
          paused_space: "map.offline.paused_space"
        };
        return ctx.t(map[status] || "map.offline.status.running");
      }

      // 下载进度：只刷新列表，不打断当前页面
      var off = ctx.bridge.on("map.cache.onProgress", function (payload) {
        if (payload && payload.provider && payload.provider !== provider) return;
        load();
      });
      ctx.onCleanup(off);

      var providerMeta = Promise.resolve();
      if (provider !== "tianditu") {
        providerMeta = ctx.bridge.call("map.settings.get").then(function (res) {
          var sources = (res && res.customSources) || [];
          var match = sources.filter(function (item) { return item.id === provider; })[0];
          if (match) {
            hasLabelLayer = !!match.labelUrlTemplate;
            if (!providerName || providerName === provider) {
              providerName = match.name;
            }
            RC.__mapOfflineTitle = providerLabel();
            providerTitle.textContent = providerLabel();
            var titleEl = document.querySelector(".rc-nav-title");
            if (titleEl) titleEl.textContent = providerLabel();
          }
        }).catch(function () {});
      }

      providerMeta.then(function () {
        load();
        loadNationEstimate();
      });
      return { el: wrap, onResume: function () { load(); loadNationEstimate(); } };
    }
  });

  // ============================================================
  // 行政区选择（省 → 市 → 区县），选中后确认层级并加入队列
  // ============================================================

  RC.shell.register({
    id: "map-offline-picker",
    kind: "sheet",
    mount: function (ctx) {
      var U = RC.util;
      var provider = (ctx.params && ctx.params.provider) || "tianditu";
      var isCustom = provider !== "tianditu";
      var path = [];
      var selected = null;
      var estimate = null;

      // 下载档位：与「范围」绑定，避免整市下 z15+ 这种不现实的组合
      var TIERS = [
        { id: "overview", minZoom: 8, maxZoom: 13 },
        { id: "standard", minZoom: 8, maxZoom: 14 },
        { id: "fine", minZoom: 15, maxZoom: 16 }
      ];
      var tierId = "standard";
      // 2.4e 图层开关：仅底图省配额，底图+注记信息更全
      var includeLabels = true;
      var minZoom = 8;
      var maxZoom = 14;

      var wrap = U.el("div", { class: "rc-scrollpad" });
      U.append(wrap, [U.sheetHead(ctx.t("settings.map.offline.add"), function () { ctx.closeOverlay(); })]);

      // 面包屑 + 返回上级（下钻后没有返回入口会让用户卡在空列表里）
      var crumbRow = U.el("div", { class: "offline-crumb-row" });
      var backBtn = U.el("button", {
        class: "rc-iconbtn offline-back is-hidden",
        type: "button",
        "aria-label": ctx.t("settings.map.offline.up")
      });
      backBtn.innerHTML = U.icon("chevron", 16);
      var crumb = U.el("div", { class: "rc-row-sub offline-crumb" });
      U.append(crumbRow, [backBtn, crumb]);

      var listEl = U.el("div", { class: "rc-card offline-picker-list" });

      // 吸底面板：区域名 + 档位 + 估算 + 按钮，始终在视野内（列表再长也不用滚）
      var dockHead = U.el("div", { class: "offline-dock-head is-hidden" });
      var dockLayers = U.el("div", { class: "offline-dock-layers is-hidden" });
      var dockEstimate = U.el("div", { class: "offline-dock-estimate is-hidden" });
      var dock = U.el("div", { class: "offline-dock" });
      var confirm = U.el("button", {
        class: "rc-btn rc-btn-primary rc-btn-block", text: ctx.t("settings.map.offline.pick_hint")
      });
      confirm.setAttribute("disabled", "disabled");
      U.append(dock, [dockHead, dockLayers, dockEstimate, confirm]);
      U.append(wrap, [crumbRow, listEl, dock]);

      backBtn.addEventListener("click", function () {
        if (!path.length) return;
        path.pop();
        loadLevel();
      });

      confirm.addEventListener("click", function () {
        if (!selected || !estimate) return;
        confirm.setAttribute("disabled", "disabled");
        ctx.bridge.call("map.cache.download", {
          provider: provider,
          regionCode: selected.code,
          regionName: selected.name,
          minZoom: minZoom,
          maxZoom: maxZoom,
          layers: currentLayers()
        }, { timeout: 60000 }).then(function () {
          ctx.closeOverlay();
          ctx.toast(ctx.t("map.offline.queued_toast"));
        }).catch(function (err) {
          confirm.removeAttribute("disabled");
          ctx.toast(err && err.message ? err.message : String(err));
        });
      });

      function loadLevel() {
        // 每次切换层级都重置选择状态，避免拿上一级的估算去下载
        selected = null;
        estimate = null;
        tierId = "standard";
        renderDock();
        backBtn.classList.toggle("is-hidden", !path.length);

        var parent = path.length ? path[path.length - 1].code : "";
        crumb.textContent = path.length
          ? path.map(function (item) { return item.name; }).join(" › ")
          : ctx.t("settings.map.offline.pick_province");
        var parentName = path.length ? path[path.length - 1].name : "";
        ctx.bridge.call("map.cache.regions", {
          provider: provider,
          parentCode: parent,
          parentName: parentName
        }, { timeout: 20000 })
          .then(function (res) { paintList(res.items || []); })
          .catch(function (err) {
            listEl.innerHTML = '<div class="rc-row"><div class="rc-row-grow"><div class="rc-row-sub">' +
              U.esc(err && err.message ? err.message : String(err)) + "</div></div></div>";
          });
      }

      function paintList(items) {
        if (!items.length) {
          // 没有下级时，当前区域本身就是可下载的最小单位
          if (path.length) {
            showLevel(path[path.length - 1]);
            return;
          }
          listEl.innerHTML = '<div class="rc-row"><div class="rc-row-grow"><div class="rc-row-sub">' +
            U.esc(ctx.t("settings.map.offline.no_child")) + "</div></div></div>";
          return;
        }
        // 首层只给直辖市「选此区域」（省=市，整省数据量过大且边界估算不可靠）；
        // 下钻后的市级一律可选
        var firstLevel = path.length === 0;
        listEl.innerHTML = items.map(function (item) {
          var isMunicipality = /^(11|12|31|50)0000$/.test(item.code || "");
          var canPick = firstLevel ? isMunicipality : true;
          var pick = canPick && item.hasChildren
            ? '<button type="button" class="offline-pick-btn" data-pick>' +
              U.esc(ctx.t("settings.map.offline.pick_this")) + "</button>"
            : "";
          return '<div class="rc-row offline-pick-row" data-code="' + U.esc(item.code)
            + '" data-name="' + U.esc(item.name) +
            '" data-child="' + String(!!item.hasChildren) + '">' +
            '<button type="button" class="rc-row-main" data-open>' +
            '<span class="rc-row-label">' + U.esc(item.name) + "</span>" +
            '<span class="rc-row-grow"></span>' +
            (item.hasChildren ? '<span class="rc-chevron">' + U.icon("chevron", 16) + "</span>" : "") +
            "</button>" +
            pick +
            "</div>";
        }).join("");

        Array.prototype.forEach.call(listEl.querySelectorAll("[data-code]"), function (row) {
          function itemOf() {
            return {
              code: row.getAttribute("data-code"),
              name: row.getAttribute("data-name"),
              hasChildren: row.getAttribute("data-child") === "true"
            };
          }
          var open = row.querySelector("[data-open]");
          if (open) {
            open.addEventListener("click", function () {
              var item = itemOf();
              if (item.hasChildren) {
                path.push(item);
                loadLevel();
                return;
              }
              selected = item;
              showLevel(item);
            });
          }
          var pick = row.querySelector("[data-pick]");
          if (pick) {
            pick.addEventListener("click", function () {
              selected = itemOf();
              showLevel(selected);
            });
          }
        });
      }

      /** 可下载档位：直辖市/省/市不给「精细」，避免整市下 z15+ */
      function availableTiers(region) {
        var isLargeArea = /00$/.test(region.code || "");
        return isLargeArea
          ? TIERS.filter(function (item) { return item.id !== "fine"; })
          : TIERS;
      }

      function renderDock() {
        if (!selected) {
          dockHead.classList.add("is-hidden");
          dockLayers.classList.add("is-hidden");
          dockEstimate.classList.add("is-hidden");
          confirm.textContent = ctx.t("settings.map.offline.pick_hint");
          confirm.setAttribute("disabled", "disabled");
          return;
        }

        var tiers = availableTiers(selected);
        if (!tiers.some(function (item) { return item.id === tierId; })) tierId = tiers[0].id;

        dockHead.classList.remove("is-hidden");
        dockEstimate.classList.remove("is-hidden");
        dockHead.innerHTML =
          '<div class="offline-dock-name">' + U.esc(selected.name) + "</div>" +
          '<div class="offline-tier">' + tiers.map(function (item) {
            return '<button type="button" class="offline-tier-btn" data-tier="' + item.id +
              '" aria-pressed="' + String(item.id === tierId) + '">' +
              U.esc(ctx.t("settings.map.offline.tier." + item.id)) + "</button>";
          }).join("") + "</div>";

        // 图层开关：天地图与配置了标注图层的自定义图源都提供底图 / 标注切换
        if (!hasLabelLayer) {
          dockLayers.classList.add("is-hidden");
          dockLayers.innerHTML = "";
        } else {
          dockLayers.classList.remove("is-hidden");
          dockLayers.innerHTML = '<div class="offline-layers">' +
            '<button type="button" class="offline-tier-btn" data-layers="vec" aria-pressed="' +
            String(!includeLabels) + '">' + U.esc(ctx.t("settings.map.offline.layers.vec")) + "</button>" +
            '<button type="button" class="offline-tier-btn" data-layers="all" aria-pressed="' +
            String(includeLabels) + '">' + U.esc(ctx.t("settings.map.offline.layers.all")) + "</button>" +
            "</div>";
          Array.prototype.forEach.call(dockLayers.querySelectorAll("[data-layers]"), function (btn) {
            btn.addEventListener("click", function () {
              includeLabels = btn.getAttribute("data-layers") === "all";
              renderDock();
            });
          });
        }

        Array.prototype.forEach.call(dockHead.querySelectorAll("[data-tier]"), function (btn) {
          btn.addEventListener("click", function () {
            tierId = btn.getAttribute("data-tier");
            applyTier();
            renderDock();
          });
        });

        confirm.textContent = ctx.t("settings.map.offline.add_to_queue");
        confirm.setAttribute("disabled", "disabled");
        refreshEstimate();
      }

      /** 当前图层选择：天地图用 vec/cva，双图层自定义图源用 tile/label */
      function currentLayers() {
        if (isCustom) return (hasLabelLayer && includeLabels) ? ["tile", "label"] : ["tile"];
        return includeLabels ? ["vec", "cva"] : ["vec"];
      }

      /** 档位 → 层级区间，并重新估算（边界已缓存，切换很快） */
      function applyTier() {
        var tier = TIERS.filter(function (item) { return item.id === tierId; })[0] || TIERS[1];
        minZoom = tier.minZoom;
        maxZoom = tier.maxZoom;
      }

      function refreshEstimate() {
        estimate = null;
        var box = dockEstimate;
        box.textContent = selected.name + " · " + ctx.t("settings.map.offline.estimating");

        ctx.bridge.call("map.cache.estimate", {
          provider: provider,
          regionCode: selected.code,
          regionName: selected.name,
          minZoom: minZoom,
          maxZoom: maxZoom,
          layers: currentLayers()
        }, { timeout: 60000 }).then(function (res) {
          estimate = res;
          // 用「额度」表述而不是「预计 N 天完成」，避免被误读成下载耗时；自定义图源不计额度
          var tail = "";
          if (!isCustom) {
            if (res.billable === 0) {
              tail = ctx.t("map.offline.already_cached");
            } else if ((res.remainingToday || 0) >= res.billable) {
              tail = ctx.t("map.offline.quota_enough");
            } else if ((res.remainingToday || 0) > 0) {
              tail = ctx.t("map.offline.quota_days_remaining", {
                days: res.days, remaining: res.remainingToday
              });
            } else {
              tail = ctx.t("map.offline.quota_days", { days: res.days });
            }
          }
          box.textContent = ctx.t("map.offline.tiles", { count: res.tiles }) + " · " +
            U.fmtBytes(res.bytes) + (tail ? " · " + tail : "");
          // 4.5：容量不足/超单任务上限要明确说明原因；接近剩余空间只提示不阻止
          if (res.blocked) {
            confirm.setAttribute("disabled", "disabled");
            confirm.textContent = res.reason === "space"
              ? ctx.t("settings.map.offline.blocked_space")
              : ctx.t("settings.map.offline.blocked_limit");
            box.textContent += " · " + (res.reason === "space"
              ? ctx.t("settings.map.offline.blocked_space")
              : ctx.t("settings.map.offline.blocked_limit"));
            return;
          }
          confirm.removeAttribute("disabled");
          confirm.textContent = ctx.t("settings.map.offline.add_to_queue");
          if (res.warn) box.textContent += " · " + ctx.t("settings.map.offline.space_warn");
        }).catch(function (err) {
          estimate = null;
          box.textContent = err && err.message
            ? err.message
            : ctx.t("settings.map.offline.estimate_failed");
          confirm.setAttribute("disabled", "disabled");
        });
      }

      /** 选中区域：写入档位面板（不再把层级控件放在长列表下方） */
      function showLevel(region) {
        selected = region;
        applyTier();
        renderDock();
      }

      loadLevel();
      return { el: wrap };
    }
  });
})(window);
