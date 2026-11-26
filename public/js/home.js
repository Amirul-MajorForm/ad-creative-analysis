// Homepage: greeting, then the top 3 and bottom 3 ads in a market.
import { $, esc, fmt, mval, api, shortName, GOAL_LABEL, MARKET_NAMES, platformBadge, load, save, typeSeg } from "./util.js";
import { state, topbar, href, clientById } from "./core.js";
import { adMock, wireAdMocks } from "./admock.js";

let market = null;
let period = null;
let ctype = "";
let data = null;
let poll = null;
let typed = false;

export function mount(root, signal) {
  market = load("home.market", null);
  period = load("home.period", "30");
  ctype = load("home.type", "");
  if (!market || !state.markets.includes(market)) market = state.markets.includes("SG") ? "SG" : state.markets[0] || "SG";
  data = null;
  clearTimeout(poll);
  signal.addEventListener("abort", () => clearTimeout(poll));

  topbar({ title: "MajorCanvas", sub: "Home" });
  root.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;justify-content:space-between">
      <div style="display:flex;flex-direction:column;gap:10px">
        <h1 class="greeting" aria-label="Hello!"><span id="greet">${typed ? "Hello!" : ""}</span><span class="caret" aria-hidden="true">|</span></h1>
        <p style="margin:0;font-size:15px;color:var(--text-2)">The best and worst ads running right now. Pick a client in the sidebar for the full picture.</p>
      </div>
      <div class="controls" id="home-controls"></div>
    </div>
    <div id="home-body" style="display:flex;flex-direction:column;gap:20px"></div>`;
  typeGreeting();

  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-ctype]");
    if (t) {
      ctype = t.dataset.ctype;
      save("home.type", ctype);
      data = null;
      return refresh();
    }
    const m = e.target.closest("[data-market]");
    if (m) {
      market = m.dataset.market;
      save("home.market", market);
      refresh();
    }
  }, { signal });
  root.addEventListener("change", (e) => {
    if (e.target.id === "home-period") {
      period = e.target.value;
      save("home.period", period);
      refresh();
    }
  }, { signal });
  wireAdMocks(root, (key) => {
    const ad = [...(data?.top || []), ...(data?.bottom || [])].find((a) => `${a.platform}:${a.accountId}:${a.adId}` === key);
    if (ad?.previewUrl) window.open(ad.previewUrl, "_blank", "noopener");
  });
  refresh();
}

function typeGreeting() {
  const el = $("#greet");
  if (typed || !el) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const text = "Hello!";
  if (reduce) {
    el.textContent = text;
    typed = true;
    return;
  }
  let i = 0;
  const step = () => {
    if (!$("#greet")) return;
    $("#greet").textContent = text.slice(0, ++i);
    if (i < text.length) setTimeout(step, 110);
    else typed = true;
  };
  setTimeout(step, 200);
}

async function refresh() {
  clearTimeout(poll);
  paintControls();
  const body = $("#home-body");
  if (!body) return;
  if (!data || data.market !== market) body.innerHTML = skeleton("Ranking ads…");
  try {
    const q = period === "ytd" || period === "month" ? `period=${period}` : `days=${period}`;
    const res = await api(`/api/home?market=${encodeURIComponent(market)}&${q}${ctype ? `&type=${ctype}` : ""}`);
    if (!$("#home-body")) return;
    if (res.status === "loading") {
      $("#home-body").innerHTML = skeleton(
        res.total
          ? `Ranking ${MARKET_NAMES[market] || market} ads: ${res.done} of ${res.total} ad accounts checked. This runs in the background and is cached for the day, so you can open a client meanwhile.`
          : "Starting…"
      );
      poll = setTimeout(refresh, 3000);
      return;
    }
    data = res;
    paint();
  } catch (err) {
    body.innerHTML = `<div class="error-panel">Couldn't rank ads: ${esc(err.message)}. Try again in a minute.</div>`;
  }
}

function paintControls() {
  const el = $("#home-controls");
  if (!el) return;
  el.innerHTML = `
    ${state.markets.length ? `<div class="seg" role="group" aria-label="Market">${state.markets
      .map((m) => `<button type="button" data-market="${m}" aria-pressed="${m === market}" title="${esc(MARKET_NAMES[m] || m)}">${m}</button>`)
      .join("")}</div>` : ""}
    ${typeSeg(ctype, (v) => `data-ctype="${v}"`)}
    <label class="sr-only" for="home-period">Period</label>
    <select id="home-period" class="select">
      ${[["7", "Last 7 days"], ["14", "Last 14 days"], ["30", "Last 30 days"], ["month", "This month"], ["90", "Last 90 days"], ["ytd", "Year to date"]].map(([v, l]) => `<option value="${v}" ${period === v ? "selected" : ""}>${l}</option>`).join("")}
    </select>`;
}

const skeleton = (msg) => `
  <p class="progress-line">${esc(msg)}</p>
  <section class="card"><div class="ads-row">${'<div class="skel" style="height:460px"></div>'.repeat(3)}</div></section>`;

function slot(ad, i, good) {
  const client = clientById(ad.clientId);
  const goal = GOAL_LABEL[ad.goal];
  const v = ad[ad.goal];
  const value = mval(ad.goal, v, ad.currency);
  const delta = Math.abs(ad.delta);
  const lowGood = ad.goal !== "roas";
  const dir = ad.delta < 0 ? (lowGood ? "below" : "below") : "above";
  const key = `${ad.platform}:${ad.accountId}:${ad.adId}`;
  return `<div class="ad-slot" data-key="${esc(key)}">
    <div class="ad-slot-head">
      <span class="rank ${good ? "rank-good" : "rank-bad"}">${good ? "Top" : "Bottom"} ${i + 1}</span>
      <span class="pill pill-accent">${esc(ad.clientName)}</span>
      ${platformBadge(ad.platform, ad.platformLabel)}
    </div>
    ${adMock({ ...ad, _key: key }, ad.brandName || ad.clientName)}
    <div class="ad-stats">
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">
        <span class="big num">${goal} ${value}</span>
        <span class="pill ${good ? "pill-good" : "pill-bad"}">${fmt.share(delta)} ${dir} median</span>
      </div>
      <span class="note" title="${esc(ad.adName)}" style="color:var(--text-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(shortName(ad.adName))}</span>
      <span class="note">${fmt.money(ad.spend, ad.currency)} spent · ${ad.goal === "roas" || ad.goal === "cpa" ? `${fmt.count(ad.conversions)} conversions` : ad.goal === "cplv" ? `${fmt.count(ad.landingPageViews)} landing page views` : `${fmt.count(ad.impressions)} impressions`} · ${esc(ad.accountName)}</span>
      ${client ? `<a class="btn-link" style="font-size:12.5px;text-decoration:none" href="${href(client.id)}?market=${encodeURIComponent(market)}">${good ? "Scale it → open in Creatives" : "Review → pause or recut"}</a>` : ""}
    </div>
  </div>`;
}

function paint() {
  const body = $("#home-body");
  if (!body || !data) return;
  const name = MARKET_NAMES[market] || market;
  const section = (title, list, good, sub) => `
    <section class="card ${good ? "top-good" : "top-bad"}" aria-label="${esc(title)}">
      <div class="card-head"><h2 class="card-title">${esc(title)}</h2><span class="note">${esc(sub)}</span></div>
      ${list.length ? `<div class="ads-row">${list.map((a, i) => slot(a, i, good)).join("")}</div>` : `<div class="empty" style="border:0;padding:12px">Not enough ${esc(name)} ads with ${fmt.money(data.minSpend, data.currency)} or more spend in this period to rank.</div>`}
    </section>`;
  body.innerHTML = `
    ${section(`Top 3 ads · ${market}`, data.top, true, "Best on their goal metric against their own account's median")}
    ${section(`Bottom 3 ads · ${market}`, data.bottom, false, `Worst on their goal metric, among ads that spent ${fmt.money(data.minSpend, data.currency)} or more`)}
    <p class="note">Ranked on each ad's goal metric (from its campaign name or objective) against the median of its own account, so clients with different goals compare fairly. Money is in ${esc(data.currency)}. Ads under ${fmt.money(data.minSpend, data.currency)} spend and accounts with fewer than 3 such ads are left out. ${fmt.date(data.range.startDate)} – ${fmt.date(data.range.endDate)}, from Two Minute Reports, ${fmt.ago(data.asOf)}. Videos play in place.</p>`;
}
