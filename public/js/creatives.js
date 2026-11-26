// Creatives view: headline callouts, KPI tiles, gallery and table.
import { $, esc, fmt, mval, api, videoTag, shortName, tipAttr, METRICS, GOAL_LABEL, MARKET_NAMES, lowerIsBetter, median, platformBadge, icon, load, save, DASH, typeSeg } from "./util.js";
import { roastPill } from "./roastview.js";
import { onJobsChange, jobsList } from "./jobs.js";
import { state, loadAds, loadTests, testMarkers, topbar, rangeControls, rangeFor, getRangeSel, setRangeSel, href } from "./core.js";
import { ctaText } from "./admock.js";
import { openAddToTest } from "./tests.js";
import { openAnalysis } from "./analysis.js";

const PAGE = 48;
let ui = null;
let client = null;
let current = { list: [], all: [], market: null, currencies: [] };
let roastScores = {};
const loadRoastScores = () =>
  api(`/api/roast-scores?client=${encodeURIComponent(client.id)}`).then((j) => {
    roastScores = j.scores;
    paint();
  }).catch(() => {});

const adKey = (a) => `${a.platform}:${a.accountId}:${a.adId}`;
const SUM = ["spend", "impressions", "clicks", "linkClicks", "conversions", "conversionValue", "landingPageViews", "hookViews", "holdViews", "completedViews"];

function ratios(c) {
  const div = (a, b) => (b > 0 ? a / b : null);
  const video = c.format === "video";
  return {
    ...c,
    ctr: div(c.clicks, c.impressions),
    cpm: c.impressions > 0 ? (c.spend / c.impressions) * 1000 : null,
    cpc: div(c.spend, c.clicks),
    cpa: div(c.spend, c.conversions),
    cplv: div(c.spend, c.landingPageViews),
    cpv: video ? div(c.spend, c.holdViews) : null,
    roas: c.conversionValue > 0 ? div(c.conversionValue, c.spend) : null,
    hookRate: video ? div(c.hookViews, c.impressions) : null,
    holdRate: video ? div(c.holdViews, c.hookViews) : null,
  };
}

// Same creative run as several ads: group on platform + account + name + image.
function groupKey(a) {
  let img = "";
  try {
    img = a.thumbnailUrl && !a.thumbnailUrl.startsWith("data:") ? new URL(a.thumbnailUrl).pathname : "";
  } catch {
    /* ignore */
  }
  return `${a.platform}|${a.accountId}|${(a.adName || "").trim().toLowerCase()}|${img}`;
}

export function buildCreatives(ads, group = true) {
  const groups = new Map();
  for (const a of ads) {
    const k = group ? groupKey(a) : adKey(a);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  return [...groups.values()].map((list) => {
    const lead = list.reduce((b, a) => (a.spend > b.spend ? a : b));
    const c = { ...lead, key: adKey(lead), adKeys: list.map(adKey), adCount: list.length, children: list.length > 1 ? [...list].sort((a, b) => b.spend - a.spend) : [] };
    for (const k of SUM) c[k] = list.reduce((s, a) => s + (a[k] || 0), 0);
    c.status = list.some((a) => a.status === "live") ? "live" : list.every((a) => a.status === "ended") ? "ended" : list.some((a) => a.status === "paused") ? "paused" : "unknown";
    c.campaigns = [...new Set(list.map((a) => a.campaignName))];
    return ratios(c);
  });
}

// Compare each creative with the median of creatives sharing its goal metric.
// Costs only compare within one currency, so medians are kept per currency.
export function analyse(list) {
  const byCur = new Map();
  for (const c of list) {
    if (!byCur.has(c.currency)) byCur.set(c.currency, []);
    byCur.get(c.currency).push(c);
  }
  const goalMed = {};
  const metricMed = {};
  const totals = {};
  for (const [cur, group] of byCur) {
    totals[cur] = group.reduce((s, c) => s + c.spend, 0);
    goalMed[cur] = {};
    for (const g of Object.keys(GOAL_LABEL)) goalMed[cur][g] = median(group.filter((c) => c.goal === g && c.spend > 0).map((c) => c[g]));
    metricMed[cur] = {};
    for (const m of Object.keys(METRICS)) metricMed[cur][m] = median(group.filter((c) => c.spend > 0).map((c) => c[m]));
  }
  const total = Object.values(totals).reduce((a, b) => a + b, 0);

  for (const c of list) {
    const v = c[c.goal];
    const med = goalMed[c.currency][c.goal];
    const minSpend = totals[c.currency] * 0.01;
    c.flag = null;
    if (v != null && med && c.spend >= minSpend) {
      const low = lowerIsBetter(c.goal);
      if (low ? v > 2 * med : v < 0.5 * med) c.flag = "bad";
      else if (low ? v <= 0.75 * med : v >= 1.25 * med) c.flag = "good";
    }
    c.badge = null;
  }
  // Winner and loser per goal group, among creatives with real spend.
  for (const [cur, group] of byCur) for (const g of Object.keys(GOAL_LABEL)) {
    const pool = group.filter((c) => c.goal === g && c[g] != null && c.spend > 0);
    if (pool.length < 4) continue;
    const ms = median(pool.map((c) => c.spend));
    const big = pool.filter((c) => c.spend >= ms);
    if (big.length < 2) continue;
    big.sort((a, b) => (lowerIsBetter(g) ? a[g] - b[g] : b[g] - a[g]));
    big[0].badge = "winner";
    big[big.length - 1].badge = "loser";
  }
  return { total, totals, goalMed, metricMed, currencies: [...byCur.keys()] };
}

function tone(metric, value, c, meds) {
  if (value == null) return "";
  const med = metric === c.goal ? meds.goalMed[c.currency]?.[metric] : meds.metricMed[c.currency]?.[metric];
  if (!med) return "";
  const def = METRICS[metric];
  if (!def.low && !def.up) return "";
  const r = value / med;
  const better = def.low ? r <= 0.8 : r >= 1.25;
  const worse = def.low ? r >= 1.25 : r <= 0.8;
  return better ? "good" : worse ? "bad" : "";
}

function cardMetrics(c) {
  const keys = ["spend", c.goal, "ctr"];
  const extra = c.format === "video" ? ["hookRate", "holdRate", "cpm", "cpv", "conversions"] : ["cpm", "cpc", "conversions", "cplv"];
  for (const k of extra) if (keys.length < 6 && !keys.includes(k)) keys.push(k);
  return keys;
}

// ---------- mount / paint ----------
export function mount(root, signal, cl, params) {
  client = cl;
  const saved = load(`ui.${client.id}`, {});
  ui = {
    market: params.market || saved.market || null, // null: pick the biggest market
    platform: saved.platform || "",
    ctype: saved.ctype || "",
    chip: "all",
    search: "",
    sort: saved.sort || "spend",
    group: saved.group ?? true,
    view: saved.view || "gallery",
    tableSort: null,
    expanded: new Set(),
    shown: PAGE,
    selected: new Set(),
  };
  loadTests(client.id).then(() => paint()).catch(() => {});
  roastScores = {};
  loadRoastScores();
  // Refresh ROAST badges when a ROAST finishes.
  let doneCount = 0;
  const off = onJobsChange(() => {
    const n = jobsList().filter((j) => j.kind === "roast" && j.status === "done").length;
    if (n !== doneCount) loadRoastScores();
    doneCount = n;
  });
  signal.addEventListener("abort", off);
  if (params.analysis) setTimeout(() => openAnalysis(client, () => current), 0);

  const persist = () => save(`ui.${client.id}`, { market: ui.market, platform: ui.platform, ctype: ui.ctype, sort: ui.sort, group: ui.group, view: ui.view });

  root.addEventListener("click", (e) => {
    const t = e.target;
    const seg = t.closest("[data-set]");
    if (seg) {
      const [k, v] = seg.dataset.set.split("=");
      ui[k] = k === "group" ? v === "1" : v;
      if (k !== "chip") ui.selected.clear();
      ui.shown = PAGE;
      persist();
      return paint();
    }
    if (t.closest("[data-more]")) {
      ui.shown += PAGE;
      return paint();
    }
    if (t.closest("[data-clear]")) {
      ui.selected.clear();
      return paint();
    }
    if (t.closest("[data-add-test]")) {
      const picked = current.list.filter((c) => ui.selected.has(c.key));
      return openAddToTest(client, picked, () => {
        ui.selected.clear();
        paint();
      });
    }
    if (t.closest("[data-analyse-selected]")) return openAnalysis(client, () => current, { mode: "checked", selected: ui.selected });
    if (t.closest("[data-roast-selected]")) return openAnalysis(client, () => current, { tab: "roast", selected: ui.selected });
    const chev = t.closest("[data-expand]");
    if (chev) {
      const k = chev.dataset.expand;
      ui.expanded.has(k) ? ui.expanded.delete(k) : ui.expanded.add(k);
      return paint();
    }
    const th = !t.closest("input, label") && t.closest("th[data-sort]");
    if (th) {
      const key = th.dataset.sort;
      ui.tableSort = { key, dir: ui.tableSort?.key === key ? -ui.tableSort.dir : lowerIsBetter(key) || key === "adName" ? 1 : -1 };
      return paint();
    }
    if (t.closest("a, input, label, select")) return;
    const open = t.closest("[data-open]");
    if (open) openDetail(open.dataset.open);
  }, { signal });

  root.addEventListener("change", (e) => {
    const all = e.target.closest("[data-pick-all]");
    if (all) {
      for (const k of all.dataset.pickAll.split(" ")) all.checked ? ui.selected.add(k) : ui.selected.delete(k);
      return paint();
    }
    const pick = e.target.closest("[data-pick]");
    if (pick) {
      pick.checked ? ui.selected.add(pick.dataset.pick) : ui.selected.delete(pick.dataset.pick);
      return paint();
    }
    if (e.target.id === "sort") {
      ui.sort = e.target.value;
      persist();
      paint();
    }
  }, { signal });

  root.addEventListener("input", (e) => {
    if (e.target.id === "search") {
      ui.search = e.target.value;
      ui.shown = PAGE;
      paint({ keepFocus: "search" });
    }
  }, { signal });

  // Crosshair: tint the hovered cell's column.
  root.addEventListener("mouseover", (e) => {
    const td = e.target.closest("table.data td, table.data th.name");
    root.querySelectorAll(".col-hover").forEach((x) => x.classList.remove("col-hover"));
    if (!td || td.classList.contains("name")) return;
    const idx = td.cellIndex;
    root.querySelectorAll("table.data tbody tr").forEach((tr) => tr.cells[idx]?.classList.add("col-hover"));
  }, { signal });

  // Header controls live outside the content root.
  const top = $("#topbar");
  top.addEventListener("click", (e) => {
    const seg = e.target.closest("[data-set]");
    if (seg) {
      const [k, v] = seg.dataset.set.split("=");
      ui[k] = v;
      ui.selected.clear();
      ui.shown = PAGE;
      persist();
      paint();
    }
    if (e.target.closest("#refresh")) {
      const sel = getRangeSel();
      loadAds(client, rangeFor(sel), { refresh: true });
      paint();
    }
    if (e.target.closest("#analyse")) openAnalysis(client, () => current);
  }, { signal });
  top.addEventListener("change", (e) => {
    if (!["range-preset", "range-start", "range-end"].includes(e.target.id)) return;
    const sel = { ...getRangeSel(), preset: $("#range-preset").value };
    if (sel.preset === "custom") {
      sel.start = $("#range-start")?.value || rangeFor(getRangeSel()).start;
      sel.end = $("#range-end")?.value || rangeFor(getRangeSel()).end;
    }
    setRangeSel(sel);
    ui.selected.clear();
    paint();
  }, { signal });

  paint();
}

export function paint({ keepFocus } = {}) {
  if (!client) return;
  const sel = getRangeSel();
  const range = rangeFor(sel);
  const entry = loadAds(client, range);
  const markers = testMarkers(client.id);

  // Markets and platforms that have data.
  const allAds = entry.ads;
  // Until ads arrive, offer the markets named in the client's account names.
  const marketSource = allAds.length ? allAds.map((a) => a.market) : client.accounts.flatMap((a) => a.markets);
  const markets = [...new Set(marketSource)].sort((a, b) => (a === "REG") - (b === "REG") || (a === "OTHER") - (b === "OTHER") || a.localeCompare(b));
  if (allAds.length && ui.market !== "ALL" && !markets.includes(ui.market)) {
    // Default to the market with the most spend.
    const spendBy = {};
    for (const a of allAds) spendBy[a.market] = (spendBy[a.market] || 0) + a.spend;
    ui.market = markets.slice().sort((a, b) => (spendBy[b] || 0) - (spendBy[a] || 0))[0] || "ALL";
  }
  const mk = ui.market === "ALL" ? null : ui.market;
  const platforms = [...new Set(allAds.map((a) => a.platform))];
  if (ui.platform && allAds.length && !platforms.includes(ui.platform)) ui.platform = "";

  const types = [...new Set(allAds.map((a) => a.campaignType).filter(Boolean))];
  if (ui.ctype && allAds.length && !types.includes(ui.ctype)) ui.ctype = "";
  const scoped = allAds.filter((a) => (!mk || a.market === mk) && (!ui.platform || a.platform === ui.platform) && (!ui.ctype || a.campaignType === ui.ctype));
  const creatives = buildCreatives(scoped, ui.group);
  const meds = analyse(creatives);
  for (const c of creatives) c.test = c.adKeys.map((k) => markers.get(k)).find(Boolean) || null;

  const counts = {
    all: creatives.length,
    video: creatives.filter((c) => c.format === "video").length,
    static: creatives.filter((c) => c.format === "static").length,
    carousel: creatives.filter((c) => c.format === "carousel").length,
    flagged: creatives.filter((c) => c.flag === "bad").length,
    winners: creatives.filter((c) => c.flag === "good").length,
    tests: creatives.filter((c) => c.test).length,
  };
  const q = ui.search.trim().toLowerCase();
  let list = creatives.filter((c) => {
    if (ui.chip === "video" && c.format !== "video") return false;
    if (ui.chip === "static" && c.format !== "static") return false;
    if (ui.chip === "carousel" && c.format !== "carousel") return false;
    if (ui.chip === "flagged" && c.flag !== "bad") return false;
    if (ui.chip === "winners" && c.flag !== "good") return false;
    if (ui.chip === "tests" && !c.test) return false;
    return !q || `${c.adName} ${c.campaignName} ${c.body} ${c.headline}`.toLowerCase().includes(q);
  });
  const sortKey = ui.sort;
  const dir = sortKey === "goal" ? 0 : lowerIsBetter(sortKey) ? 1 : -1;
  list.sort((a, b) => {
    if (sortKey === "goal") {
      // Best first on each creative's own goal metric, relative to its group median.
      const s = (c) => {
        const v = c[c.goal], m = meds.goalMed[c.currency]?.[c.goal];
        if (v == null || !m) return -Infinity;
        return lowerIsBetter(c.goal) ? m / v : v / m;
      };
      return s(b) - s(a);
    }
    const av = a[sortKey], bv = b[sortKey];
    if (av == null && bv == null) return b.spend - a.spend;
    if (av == null) return 1;
    if (bv == null) return -1;
    return dir * (av - bv);
  });
  current = { list, all: creatives, meds, market: mk, currencies: meds.currencies.filter(Boolean) };

  const title = `${client.name}${mk ? ` ${mk === "REG" ? "· Regional" : mk === "OTHER" ? "· Other" : mk}` : " · All markets"}`;
  topbar({
    title,
    sub: client.demo ? "Creative performance · sample data" : "Creative performance",
    controls: `
      ${markets.length ? `<span class="label" aria-hidden="true">Market</span><div class="seg" role="group" aria-label="Market">
        ${markets.map((m) => `<button type="button" data-set="market=${m}" aria-pressed="${ui.market === m}" title="${esc(MARKET_NAMES[m] || m)}">${m === "REG" ? "Regional" : m === "OTHER" ? "Other" : m}</button>`).join("")}
        ${markets.length > 1 ? `<button type="button" data-set="market=ALL" aria-pressed="${ui.market === "ALL"}" title="All markets. Costs compare within one currency only.">All</button>` : ""}
      </div>` : ""}
      ${platforms.length > 1 ? `<div class="seg" role="group" aria-label="Platform">
        <button type="button" data-set="platform=" aria-pressed="${!ui.platform}">All</button>
        ${platforms.map((p) => `<button type="button" data-set="platform=${p}" aria-pressed="${ui.platform === p}">${p === "ttads" ? "TikTok" : "Meta"}</button>`).join("")}
      </div>` : ""}
      ${types.length > 1 ? typeSeg(ui.ctype, (v) => `data-set="ctype=${v}"`) : ""}
      ${rangeControls(sel, range)}`,
    actions: `
      <button type="button" class="btn btn-primary" id="analyse" ${state.config.claudeEnabled ? "" : 'title="Set ANTHROPIC_API_KEY on the server to turn this on"'}>${icon.sparkle(15)} Claude<span class="hide-sm" style="margin-left:-2px">analysis</span></button>
      <button type="button" class="btn btn-icon" id="refresh" aria-label="Refresh data from Two Minute Reports" title="Refresh data">${icon.refresh()}</button>`,
  });

  const root = $("#content");
  const focusPos = keepFocus ? $(`#${keepFocus}`)?.selectionStart : null;

  if (!allAds.length && entry.loading) {
    root.innerHTML = `
      <p class="progress-line">Loading ${esc(client.name)}: ${entry.done} of ${entry.total} ad accounts done${entry.current ? `, now ${esc(entry.current)}` : ""}. Accounts are fetched in batches; ads appear here as soon as the first ones arrive, and later visits load from cache.</p>
      <div class="kpis">${'<div class="skel skel-kpi"></div>'.repeat(6)}</div>
      <div class="gallery">${'<div class="skel skel-tile"></div>'.repeat(8)}</div>`;
    return;
  }
  if (!allAds.length) {
    root.innerHTML = entry.errors.length
      ? `<div class="error-panel">Couldn't load ads: ${esc(entry.errors.join(" · "))}. Try Refresh.</div>`
      : `<div class="empty">No ads delivered in this date range for ${esc(client.name)}.</div>`;
    return;
  }

  const shown = list.slice(0, ui.shown);
  root.innerHTML = `
    ${statusLine(entry)}
    ${callouts(creatives, meds)}
    ${kpis(creatives)}
    <section class="card" aria-label="Creatives">
      <div class="card-head">
        <div class="chips" role="group" aria-label="Filter">
          ${chip("all", `All formats (${counts.all})`)}
          ${counts.video ? chip("video", `Video (${counts.video})`) : ""}
          ${counts.static ? chip("static", `Static (${counts.static})`) : ""}
          ${counts.carousel ? chip("carousel", `Carousel (${counts.carousel})`) : ""}
          ${chip("flagged", `Flagged (${counts.flagged})`)}
          ${chip("winners", `Winners (${counts.winners})`)}
          ${counts.tests ? chip("tests", `In a test (${counts.tests})`) : ""}
        </div>
        <div class="controls">
          <label class="sr-only" for="search">Search creatives</label>
          <input id="search" class="input" type="search" placeholder="Search name, campaign or copy" value="${esc(ui.search)}" style="width:220px">
          <label class="sr-only" for="sort">Sort by</label>
          <select id="sort" class="select">
            ${[["spend", "Spend"], ["goal", "Goal metric (best first)"], ["impressions", "Impressions"], ["ctr", "CTR"], ["cpa", "CPA"], ["roas", "ROAS"], ["cplv", "CPLV"], ["cpm", "CPM"], ["hookRate", "Hook rate"], ["holdRate", "Hold rate"]]
              .map(([v, l]) => `<option value="${v}" ${ui.sort === v ? "selected" : ""}>Sort: ${l}</option>`).join("")}
          </select>
          <div class="seg" role="group" aria-label="View">
            <button type="button" data-set="view=gallery" aria-pressed="${ui.view === "gallery"}">Gallery</button>
            <button type="button" data-set="view=table" aria-pressed="${ui.view === "table"}">Table</button>
          </div>
        </div>
      </div>
      <div class="legend">
        <span class="key legend-note"><span class="swatch"></span>Goal metric, from each campaign's name or objective</span>
        <span class="legend-note">Green or red: 25% better or worse than the median of creatives shown</span>
        <span class="key"><span style="color:var(--test);display:inline-flex">${icon.flask(13, 2)}</span>Part of a creative test</span>
        <button type="button" class="check" style="border:0;background:none;cursor:pointer;padding:0" data-set="group=${ui.group ? "0" : "1"}" aria-pressed="${ui.group}">
          <input type="checkbox" tabindex="-1" ${ui.group ? "checked" : ""} style="pointer-events:none"> Group duplicate creatives
        </button>
      </div>
      ${ui.selected.size ? `
      <div class="selection-bar" role="region" aria-label="Selection">
        <strong>${ui.selected.size} creative${ui.selected.size > 1 ? "s" : ""} selected</strong>
        <div class="controls">
          <button type="button" class="btn btn-test" data-add-test>${icon.flask(14, 2)} Add to creative test</button>
          <button type="button" class="btn" data-roast-selected ${ui.selected.size > 5 ? 'disabled title="ROAST takes up to 5 creatives"' : ""}>ROAST${ui.selected.size > 1 && ui.selected.size <= 3 ? " (compare)" : ""}</button>
          <button type="button" class="btn" data-analyse-selected>Analyse with Claude</button>
          <button type="button" class="btn-link" data-clear>Clear</button>
        </div>
      </div>` : ""}
      ${list.length ? (ui.view === "table" ? table(shown, list, meds) : gallery(shown, meds)) : `<div class="empty">No creatives match these filters.</div>`}
      ${list.length > ui.shown ? `<div class="more"><button type="button" class="btn btn-alt" data-more>Show more (${list.length - ui.shown} left)</button></div>` : ""}
    </section>
    <p class="note">Source: Two Minute Reports${entry.fetchedAt ? `, fetched ${fmt.ago(entry.fetchedAt)}` : ""}. Conversions use each ad account's own conversion setup. Video thumbnails are the cover frame. ${state.config.currency ? `Money in ${esc(state.config.currency)}.` : "Money is in each market's currency, converted by Two Minute Reports where an account bills in another currency."}</p>`;

  if (keepFocus) {
    const el = $(`#${keepFocus}`);
    el?.focus();
    if (focusPos != null) el?.setSelectionRange(focusPos, focusPos);
  }
}

function statusLine(entry) {
  if (entry.loading) return `<p class="progress-line">Refreshing ${esc(entry.current || "")} (${entry.done} of ${entry.total}). Showing the last loaded data meanwhile.</p>`;
  if (entry.errors.length) return `<p class="note">Not loaded this time: ${esc(entry.errors.join(" · "))}. Try Refresh.</p>`;
  return "";
}

const chip = (v, label) => `<button type="button" class="chip" data-set="chip=${v}" aria-pressed="${ui.chip === v}">${esc(label)}</button>`;

function goalsIn(list) {
  return [...new Set(list.map((c) => GOAL_LABEL[c.goal]))].join(" / ");
}

// Sums money per currency, e.g. "SGD 1,234.56 · MYR 5,678.90".
function moneyByCurrency(items, key = "spend", opts = {}) {
  const by = {};
  for (const c of items) by[c.currency] = (by[c.currency] || 0) + (c[key] || 0);
  return Object.entries(by)
    .sort((a, b) => b[1] - a[1])
    .map(([cur, v]) => fmt.money(v, cur === "null" || cur === "undefined" ? null : cur, opts))
    .join(" · ");
}

function callouts(creatives, meds) {
  const bad = creatives.filter((c) => c.flag === "bad");
  const good = creatives.filter((c) => c.flag === "good");
  if (!bad.length && !good.length) return "";
  // Shares of spend are only meaningful within one currency.
  const single = meds.currencies.length === 1;
  const share = (xs) => (single && meds.total ? xs.reduce((s, c) => s + c.spend, 0) / meds.total : null);
  const shareText = (xs) => (single ? `${fmt.share(share(xs))} of spend` : "spend");
  const conv = creatives.reduce((s, c) => s + c.conversions, 0);
  const goodConv = good.reduce((s, c) => s + c.conversions, 0);
  return `<section class="callouts" aria-label="Headlines">
    ${bad.length ? `<div class="callout edge-bad">
      <span class="label">Underperforming spend</span>
      <span class="big num">${moneyByCurrency(bad)}</span>
      <p>${single ? `${fmt.share(share(bad))} of spend` : "This"} went to ${bad.length} creative${bad.length > 1 ? "s" : ""} with a ${esc(goalsIn(bad))} more than 2x worse than the median.</p>
      <button type="button" class="btn-link" data-set="chip=flagged">→ Review ${bad.length > 1 ? `these ${bad.length}` : "it"}</button>
    </div>` : ""}
    ${good.length ? `<div class="callout edge-good">
      <span class="label">Ready to scale</span>
      <span class="big">${goodConv && conv ? `${fmt.share(goodConv / conv)} of conversions` : `${good.length} creative${good.length > 1 ? "s" : ""}`}</span>
      <p>${goodConv && conv ? `come from ${good.length} creative${good.length > 1 ? "s" : ""}` : "are"} at least 25% better than the median on ${esc(goalsIn(good))}${single ? `, using ${fmt.share(share(good))} of spend` : ""}.</p>
      <button type="button" class="btn-link" data-set="chip=winners">→ See the winners</button>
    </div>` : ""}
  </section>`;
}

const KPI_TIPS = {
  Creatives: "Unique creatives shown, after grouping ads that use the same creative.",
  Spend: "Total spent in the date range, in the market's currency.",
  Impressions: "Times the ads were shown. CPM is the cost per 1,000 impressions.",
  CTR: "Clicks divided by impressions, across all creatives shown.",
  "Landing page views": "Visits that loaded the landing page after a click. CPLV is the cost per landing page view.",
  Conversions: "Conversions, using each ad account's own conversion setup. CPA is the cost per conversion.",
  ROAS: "Conversion value divided by spend.",
  "Video hook rate": METRICS.hookRate.tip + " " + METRICS.holdRate.tip,
};

function kpis(creatives) {
  const curs = [...new Set(creatives.map((c) => c.currency))];
  const cur = curs.length === 1 ? curs[0] : null;
  const mixed = curs.length > 1;
  const cost = (v) => (mixed ? DASH : fmt.cost(v, cur));
  const sum = (k) => creatives.reduce((s, c) => s + (c[k] || 0), 0);
  const t = ratios({ format: "", spend: sum("spend"), impressions: sum("impressions"), clicks: sum("clicks"), conversions: sum("conversions"), conversionValue: sum("conversionValue"), landingPageViews: sum("landingPageViews"), hookViews: 0, holdViews: 0 });
  const vids = creatives.filter((c) => c.format === "video");
  const vi = vids.reduce((s, c) => s + c.impressions, 0);
  const vh = vids.reduce((s, c) => s + c.hookViews, 0);
  const vho = vids.reduce((s, c) => s + c.holdViews, 0);
  const meta = creatives.filter((c) => c.platform === "fads");
  const metaSpend = meta.reduce((s, c) => s + c.spend, 0);
  const tiles = [
    ["Creatives", creatives.length.toLocaleString(), `Meta ${meta.length} · TikTok ${creatives.length - meta.length}`],
    mixed
      ? ["Spend", `<span style="font-size:15px">${moneyByCurrency(creatives)}</span>`, "Mixed currencies: pick one market to compare costs"]
      : ["Spend", fmt.money(t.spend, cur), t.spend ? `Meta ${fmt.share(metaSpend / t.spend)} · TikTok ${fmt.share(1 - metaSpend / t.spend)}` : ""],
    ["Impressions", fmt.count(t.impressions), `CPM ${cost(t.cpm)}`],
    ["CTR", fmt.pct(t.ctr), `${fmt.count(t.clicks)} clicks`],
    ["Landing page views", fmt.count(t.landingPageViews), `CPLV ${cost(t.cplv)}`],
    ["Conversions", fmt.count(t.conversions), `CPA ${cost(t.cpa)}`],
    ["ROAS", mixed ? DASH : fmt.x(t.roas), mixed ? "Mixed currencies" : t.conversionValue ? `${fmt.money(t.conversionValue, cur, { compact: true })} value` : "No conversion value tracked"],
    ["Video hook rate", fmt.pct(vi ? vh / vi : null, 1), `Hold rate ${fmt.pct(vh ? vho / vh : null, 1)}`],
  ];
  return `<section class="kpis" aria-label="Key metrics">${tiles
    .map(([l, v, s]) => `<div class="kpi" ${tipAttr(KPI_TIPS[l])} ${KPI_TIPS[l] ? 'tabindex="0"' : ""}><span class="label">${l}</span><span class="value">${v}</span><span class="sub">${s}</span></div>`)
    .join("")}</section>`;
}

function thumbHtml(c) {
  if (!c.thumbnailUrl) return `<span class="noimg">${c.format === "video" ? icon.video() : icon.image()}No preview</span>`;
  return `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(c.thumbnailUrl)}" alt="" data-thumb>`;
}

function testPill(c) {
  if (!c.test) return "";
  const label = `${c.test.test.name} · ${c.test.variant.label}`;
  return `<a class="pill pill-test" href="${href(client.id, "tests", c.test.test.id)}" title="${esc(label)}">${icon.flask(12, 2.2)}<span style="overflow:hidden;text-overflow:ellipsis">${esc(label)}</span></a>`;
}

function roastBadge(c) {
  const r = c.adKeys.map((k) => roastScores[k]).find(Boolean);
  return r ? `<a href="${href(client.id, "reports", r.reportId)}" style="text-decoration:none;align-self:flex-start">${roastPill(r.score)}</a>` : "";
}

function statusPill(c) {
  if (c.status === "paused") return `<span class="pill pill-neutral">paused</span>`;
  if (c.status === "ended") return `<span class="pill pill-neutral">ended</span>`;
  return "";
}

function gallery(list, meds) {
  return `<div class="gallery">${list
    .map((c) => `
      <article class="tile ${c.flag === "good" ? "flag-good" : c.flag === "bad" ? "flag-bad" : ""} ${c.status === "ended" ? "ended" : ""}">
        <div style="position:relative">
          <button type="button" class="thumb" data-open="${esc(c.key)}" aria-label="Open ${esc(c.adName)}">
            ${thumbHtml(c)}
            ${c.format === "video" && c.thumbnailUrl ? `<span class="play"><span>${icon.play(18)}</span></span>` : ""}
          </button>
          <div class="thumb-tags" style="position:absolute;top:8px;left:8px;display:flex;gap:4px;flex-wrap:wrap;max-width:calc(100% - 52px);pointer-events:none">
            ${platformBadge(c.platform, c.platformLabel)}<span class="badge badge-soft">${esc(c.format)}</span>${c.adCount > 1 ? `<span class="badge badge-soft">${c.adCount} ads</span>` : ""}
          </div>
          <label class="pick" title="Select"><span class="sr-only">Select ${esc(c.adName)}</span><input type="checkbox" data-pick="${esc(c.key)}" ${ui.selected.has(c.key) ? "checked" : ""}></label>
        </div>
        <div class="tile-info">
          <div class="tile-name">
            <span title="${esc(c.adName)}">${esc(shortName(c.adName))}</span>
            ${c.badge === "winner" ? '<span class="pill pill-good">winner</span>' : c.badge === "loser" ? '<span class="pill pill-bad">loser</span>' : ""}
            ${statusPill(c)}
          </div>
          ${roastBadge(c)}
          <span class="tile-sub" title="${esc(c.campaigns.join(", "))}">${esc(c.campaignName)}</span>
          ${testPill(c)}
          <div class="metrics">${cardMetrics(c)
            .map((k) => `<div class="metric ${k === c.goal ? "goal" : ""}" ${tipAttr(METRICS[k].tip + (k === c.goal ? " This is the goal metric for this campaign." : ""))}><span class="l">${METRICS[k].label}</span><span class="v ${tone(k, c[k], c, meds)}">${mval(k, c[k], c.currency, { compact: true })}</span></div>`)
            .join("")}</div>
        </div>
      </article>`)
    .join("")}</div>`;
}

const COLS = ["spend", "impressions", "cpm", "ctr", "cpc", "landingPageViews", "cplv", "conversions", "cpa", "roas", "cpv", "hookRate", "holdRate"];

function table(shown, all, meds) {
  const curs = [...new Set(all.map((c) => c.currency))];
  const one = curs.length === 1 ? curs[0] : null;
  let rows = shown;
  if (ui.tableSort) {
    const { key, dir } = ui.tableSort;
    rows = [...all]
      .sort((a, b) => {
        const av = a[key], bv = b[key];
        if (typeof av === "string" || typeof bv === "string") return dir * String(av || "").localeCompare(String(bv || ""));
        if (av == null) return 1;
        if (bv == null) return -1;
        return dir * (av - bv);
      })
      .slice(0, ui.shown);
  }
  const sortAttr = (k) => (ui.tableSort?.key === k ? (ui.tableSort.dir > 0 ? "ascending" : "descending") : "none");
  const arrow = (k) => (ui.tableSort?.key === k ? (ui.tableSort.dir > 0 ? " ↑" : " ↓") : "");
  const cell = (k, c, child) => {
    const v = c[k];
    const goal = k === c.goal;
    const t = child ? "" : tone(k, v, c, meds);
    return `<td class="${goal ? "goal" : ""} ${t}" ${goal ? 'title="Goal metric"' : ""}>${mval(k, v, c.currency, { noCur: !!one })}</td>`;
  };
  const sum = (k) => all.reduce((s, c) => s + (c[k] || 0), 0);
  const tot = ratios({ format: "", ...Object.fromEntries(SUM.map((k) => [k, sum(k)])) });
  const vids = all.filter((c) => c.format === "video");
  const vh = vids.reduce((s, c) => s + c.hookViews, 0);
  tot.hookRate = vids.length ? vh / Math.max(1, vids.reduce((s, c) => s + c.impressions, 0)) : null;
  tot.holdRate = vh ? vids.reduce((s, c) => s + c.holdViews, 0) / vh : null;
  tot.cpv = vids.length ? vids.reduce((s, c) => s + c.spend, 0) / Math.max(1, vids.reduce((s, c) => s + c.holdViews, 0)) : null;

  return `<div class="table-wrap"><table class="data">
    <thead><tr>
      <th class="name" data-sort="adName" aria-sort="${sortAttr("adName")}" scope="col">
        <span class="name-inner">
          <label class="row-pick" title="Select all shown"><span class="sr-only">Select all shown creatives</span><input type="checkbox" data-pick-all="${esc(rows.map((c) => c.key).join(" "))}" ${rows.length && rows.every((c) => ui.selected.has(c.key)) ? "checked" : ""}></label>
          <span>Creative${arrow("adName")}</span>
        </span>
      </th>
      <th class="left" data-sort="platformLabel" aria-sort="${sortAttr("platformLabel")}" scope="col">Platform${arrow("platformLabel")}</th>
      <th class="left" scope="col" data-sort="goal" aria-sort="${sortAttr("goal")}">Goal${arrow("goal")}</th>
      ${COLS.map((k) => `<th data-sort="${k}" aria-sort="${sortAttr(k)}" scope="col" ${tipAttr(METRICS[k].tip)}>${METRICS[k].label}${one && METRICS[k].money ? ` <span style="font-weight:500">(${esc(one)})</span>` : ""}${arrow(k)}</th>`).join("")}
    </tr></thead>
    <tbody>${rows
      .map((c) => {
        const open = ui.expanded.has(c.key);
        const kids = open
          ? c.children.map((a) => `<tr class="child ${a.status === "ended" ? "ended" : ""}" data-open="${esc(c.key)}">
              <th class="name" scope="row"><div class="name-text"><span class="t"><span title="${esc(a.adName)}">${esc(a.adGroupName || a.adName)}</span>${a.status !== "live" && a.status !== "unknown" ? `<span class="pill pill-neutral">${a.status}</span>` : ""}</span><span class="s">${esc(a.campaignName)}</span></div></th>
              <td class="left">${esc(a.platformLabel)}</td><td class="left">${GOAL_LABEL[a.goal]}</td>
              ${COLS.map((k) => cell(k, a, true)).join("")}</tr>`).join("")
          : "";
        return `<tr class="${c.status === "ended" ? "ended" : ""}" data-open="${esc(c.key)}">
          <th class="name" scope="row"><div class="name-inner">
            <label class="row-pick" title="Select"><span class="sr-only">Select ${esc(shortName(c.adName))}</span><input type="checkbox" data-pick="${esc(c.key)}" ${ui.selected.has(c.key) ? "checked" : ""}></label>
            ${c.adCount > 1 ? `<button type="button" class="chev" data-expand="${esc(c.key)}" aria-expanded="${open}" aria-label="Show the ${c.adCount} ads">${open ? "▾" : "▸"}</button>` : '<span style="width:20px;flex:none"></span>'}
            ${c.thumbnailUrl ? `<img src="${esc(c.thumbnailUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
            <span class="name-text"><span class="t"><span title="${esc(c.adName)}">${esc(shortName(c.adName))}</span>
              ${c.badge === "winner" ? '<span class="pill pill-good">winner</span>' : c.badge === "loser" ? '<span class="pill pill-bad">loser</span>' : ""}
              ${statusPill(c)}${(() => { const r = c.adKeys.map((k) => roastScores[k]).find(Boolean); return r ? roastPill(r.score) : ""; })()}${c.test ? `<a class="pill pill-test" href="${href(client.id, "tests", c.test.test.id)}" title="${esc(c.test.test.name)}">${icon.flask(11, 2.2)}${esc(c.test.variant.label)}</a>` : ""}
            </span><span class="s">${esc(c.format)}${c.adCount > 1 ? ` · ${c.adCount} ads` : ""} · ${esc(c.campaignName)}</span></span>
          </div></th>
          <td class="left">${esc(c.platformLabel)}</td><td class="left">${GOAL_LABEL[c.goal]}</td>
          ${COLS.map((k) => cell(k, c)).join("")}
        </tr>${kids}`;
      })
      .join("")}</tbody>
    <tfoot><tr><th class="name" scope="row">Total · ${all.length} creatives</th><td class="left"></td><td class="left"></td>${COLS.map((k) => `<td>${one || !METRICS[k].money ? mval(k, tot[k], one, { noCur: true }) : k === "spend" ? moneyByCurrency(all) : DASH}</td>`).join("")}</tr></tfoot>
  </table></div>`;
}

// ---------- detail dialog ----------
function openDetail(key) {
  const c = current.all.find((x) => x.key === key) || current.all.find((x) => x.adKeys.includes(key));
  if (!c) return;
  const meds = current.meds;
  const playable = c.playableVideoUrl;
  const media = playable
    ? videoTag(c.key, { poster: c.thumbnailUrl, fallback: c.previewUrl || c.videoUrl || "", autoplay: true })
    : c.thumbnailUrl
      ? `<img src="${esc(c.thumbnailUrl)}" alt="${esc(c.adName)}" referrerpolicy="no-referrer">`
      : `<span class="muted">No preview</span>`;
  const links = [
    c.platform === "fads" && c.previewUrl ? `<a href="${esc(c.previewUrl)}" target="_blank" rel="noopener">Open Meta's ad preview</a>` : "",
    c.platform === "fads" && c.videoUrl ? `<a href="${esc(c.videoUrl)}" target="_blank" rel="noopener">Open the video on Facebook</a>` : "",
    c.landingUrl ? `<a href="${esc(c.landingUrl)}" target="_blank" rel="noopener">Landing page</a>` : "",
  ].filter(Boolean).join("");
  const keys = ["spend", "impressions", "cpm", "clicks", "ctr", "cpc", "landingPageViews", "cplv", "conversions", "cpa", "roas", ...(c.format === "video" ? ["hookRate", "holdRate", "cpv"] : [])];
  const dlg = $("#dialog");
  dlg.innerHTML = `
    <div class="detail">
      <div class="detail-media">${media}</div>
      <div class="detail-body">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
          <div class="chips">${platformBadge(c.platform, c.platformLabel)}<span class="badge badge-soft">${esc(c.format)}</span><span class="badge badge-soft">${esc(MARKET_NAMES[c.market] || c.market)}</span>${statusPill(c)}</div>
          <button type="button" class="btn btn-close" data-close aria-label="Close">×</button>
        </div>
        <h2 style="font-family:var(--display);font-size:20px;word-break:break-word">${esc(shortName(c.adName))}</h2>
        ${shortName(c.adName) !== c.adName ? `<div class="note" style="word-break:break-word">Full name: ${esc(c.adName)}</div>` : ""}
        <div class="muted" style="font-size:12.5px">${esc(c.accountName)}<br>${esc(c.campaigns.join(", "))}${c.adGroupName ? ` · ${esc(c.adGroupName)}` : ""}</div>
        ${c.adCount > 1 ? `<div class="note">Combined across ${c.adCount} ads with this creative.</div>` : ""}
        ${testPill(c)}
        ${c.headline ? `<b>${esc(c.headline)}</b>` : ""}
        ${c.body ? `<div class="copy">${esc(c.body)}</div>` : ""}
        ${c.cta ? `<div class="note">Call to action: ${esc(ctaText(c.cta))}</div>` : ""}
        <div class="metrics">${keys
          .map((k) => `<div class="metric ${k === c.goal ? "goal" : ""}" ${tipAttr(METRICS[k].tip)}><span class="l">${METRICS[k].label}</span><span class="v ${tone(k, c[k], c, meds)}">${mval(k, c[k], c.currency)}</span></div>`)
          .join("")}</div>
        <div class="controls">
          <button type="button" class="btn btn-primary" data-roast-one>ROAST this creative</button>
          ${roastBadge(c)}
        </div>
        ${links ? `<div class="links">${links}</div>` : ""}
        <p class="note">Goal metric: ${GOAL_LABEL[c.goal]}, highlighted. Green or red means at least 25% better or worse than the median of creatives shown. Blank is ${DASH}.</p>
      </div>
    </div>`;
  dlg.showModal();
  dlg.querySelector("[data-roast-one]").onclick = () => {
    dlg.close();
    openAnalysis(client, () => current, { tab: "roast", selected: new Set([c.key]) });
  };
}
