// App state, routing helpers, client theming, shared data loading.
import { api, load, save, esc, icon, fmt, $ } from "./util.js";

export const state = {
  config: null,
  clients: [],
  markets: [],
  client: null,
  route: { view: "home" },
  ads: new Map(), // key -> { ads, fetchedAt, loading, done, total, errors, range }
  tests: new Map(), // clientId -> tests[]
  rerender: () => {},
};

export const clientById = (id) => state.clients.find((c) => c.id === id) || null;

// ---------- routing: #/ , #/c/:id , #/c/:id/tests[/:testId] , #/c/:id/reports[/:id] ----------
export function parseRoute() {
  const [pathPart, query = ""] = location.hash.replace(/^#/, "").split("?");
  const parts = pathPart.split("/").filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(query));
  if (parts[0] === "c" && parts[1]) {
    const view = parts[2] === "tests" ? "tests" : parts[2] === "reports" ? "reports" : "creatives";
    return { view, clientId: parts[1], itemId: parts[3] || null, params };
  }
  return { view: "home", params };
}
export const href = (clientId, view = "creatives", itemId = null) =>
  `#/c/${encodeURIComponent(clientId)}${view === "creatives" ? "" : `/${view}`}${itemId ? `/${encodeURIComponent(itemId)}` : ""}`;
export const go = (hash) => (location.hash = hash);

// ---------- theming ----------
const DEFAULT_ACCENT = { accent: "#4f46e5", accentLight: "#e0e7ff", accentDark: "#818cf8", gradient: ["#4f46e5", "#db2777"], sidebar: "#1b1640" };
export function applyAccent(client) {
  const a = client?.accent || DEFAULT_ACCENT;
  const r = document.documentElement.style;
  r.setProperty("--accent", a.accent);
  r.setProperty("--accent-text", a.accent);
  r.setProperty("--accent-light", a.accentLight);
  r.setProperty("--accent-dark", a.accentDark);
  r.setProperty("--grad-a", client ? a.gradient[0] : DEFAULT_ACCENT.gradient[0]);
  r.setProperty("--grad-b", client ? a.gradient[1] : DEFAULT_ACCENT.gradient[1]);
  r.setProperty("--sidebar", a.sidebar);
  // Dark mode reads the lighter accent for text on dark surfaces.
  if (document.documentElement.dataset.theme === "dark") {
    r.setProperty("--accent-text", a.accentDark);
    r.removeProperty("--accent-light");
  }
}
export function setTheme(dark) {
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  save("theme", dark ? "dark" : "light");
  applyAccent(state.client);
}

// ---------- date ranges ----------
export const PRESETS = [
  ["ytd", "Year to date"],
  ["thismonth", "This month"],
  ["lastmonth", "Last month"],
  ["90", "Last 90 days"],
  ["30", "Last 30 days"],
  ["14", "Last 14 days"],
  ["7", "Last 7 days"],
  ["custom", "Custom range"],
];
const iso = (d) => d.toISOString().slice(0, 10);
export function rangeFor(sel) {
  const today = new Date(`${state.config.today}T00:00:00Z`);
  let start, end = new Date(today);
  if (sel.preset === "custom" && sel.start && sel.end) return { start: sel.start, end: sel.end };
  if (sel.preset === "thismonth") {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  } else if (sel.preset === "lastmonth") {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
  } else if (/^\d+$/.test(sel.preset)) {
    start = new Date(today.getTime() - (Number(sel.preset) - 1) * 86400000);
  } else {
    start = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  }
  return { start: iso(start), end: iso(end) };
}
export const rangeLabel = (r) => `${fmt.date(r.start)} – ${fmt.date(r.end)}`;
export function getRangeSel() {
  return load("range", { preset: "ytd" });
}
export function setRangeSel(sel) {
  save("range", sel);
}

// ---------- data loading ----------
// Streams the client's ads account by account; keeps the last good data
// on screen while refreshing.
export function loadAds(client, range, { refresh = false } = {}) {
  const key = `${client.id}|${range.start}|${range.end}`;
  const existing = state.ads.get(key);
  if (existing && (existing.loading || !refresh)) return existing;
  const entry = { key, range, ads: existing?.ads || [], fetchedAt: existing?.fetchedAt || null, loading: true, done: 0, total: client.accounts.length, errors: [], current: "" };
  state.ads.set(key, entry);
  (async () => {
    const fresh = [];
    let oldest = Infinity;
    try {
      const params = new URLSearchParams({ client: client.id, start: range.start, end: range.end });
      if (refresh) params.set("refresh", "1");
      const res = await fetch(`/api/ads?${params}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          if (msg.type === "progress") entry.current = msg.account;
          if (msg.type === "ads") {
            entry.done++;
            fresh.push(...msg.ads);
            oldest = Math.min(oldest, msg.fetchedAt);
            if (!existing?.ads?.length || !refresh) entry.ads = fresh.slice();
          }
          if (msg.type === "error") {
            entry.done++;
            entry.errors.push(`${msg.account}: ${msg.error}`);
          }
          state.rerender("ads");
        }
      }
      entry.ads = fresh;
      entry.fetchedAt = Number.isFinite(oldest) ? oldest : Date.now();
    } catch (err) {
      entry.errors.push(err.message);
    } finally {
      entry.loading = false;
      state.rerender("ads");
    }
  })();
  return entry;
}

export async function loadTests(clientId, { force = false } = {}) {
  if (!force && state.tests.has(clientId)) return state.tests.get(clientId);
  const { tests } = await api(`/api/tests?client=${encodeURIComponent(clientId)}`);
  state.tests.set(clientId, tests);
  return tests;
}

// Map of adKey -> { test, variant } for markers on creatives.
export function testMarkers(clientId) {
  const map = new Map();
  for (const t of state.tests.get(clientId) || []) {
    for (const v of t.variants) for (const k of v.adKeys) map.set(k, { test: t, variant: v });
  }
  return map;
}

// ---------- shared chrome ----------
export function renderSidebar() {
  const r = state.route;
  const c = state.client;
  const tests = c ? state.tests.get(c.id) : null;
  const live = tests ? tests.filter((t) => t.status !== "ended").length : 0;
  const nav = [
    ["creatives", "Creatives", icon.grid()],
    ["tests", "Creative tests", icon.flask(), live ? `${live} live` : ""],
    ["analysis", "Claude analysis", icon.sparkle()],
    ["reports", "Saved reports", icon.doc()],
  ];
  const dark = document.documentElement.dataset.theme === "dark";
  $("#sidebar").innerHTML = `
    <a class="logo" href="#/"><span class="logo-mark">${icon.logo(18)}</span><span class="logo-word">MajorCanvas</span></a>
    <div class="field">
      <label class="side-label" for="client-select">Client</label>
      <select id="client-select" class="client-select">
        <option value="">Select a client</option>
        ${state.clients.map((cl) => `<option value="${esc(cl.id)}" ${c?.id === cl.id ? "selected" : ""}>${esc(cl.name)}</option>`).join("")}
      </select>
    </div>
    <nav class="nav" aria-label="Main menu">
      <span class="side-label" style="padding-bottom:6px">Main menu</span>
      ${nav
        .map(([view, label, ic, count]) => {
          const current = view === "analysis" ? false : c && r.view === view;
          const target = !c ? "#/" : view === "analysis" ? `${href(c.id)}?analysis=1` : href(c.id, view);
          return `<a href="${target}" ${current ? 'aria-current="page"' : ""} ${!c ? 'aria-disabled="true" tabindex="-1"' : ""}>${ic}<span>${label}</span>${count ? `<span class="count">${count}</span>` : ""}</a>`;
        })
        .join("")}
    </nav>
    <div class="side-bottom">
      <span style="font-size:13px;color:#cbd5e1">Dark mode</span>
      <button type="button" class="switch" id="theme-toggle" aria-pressed="${dark}" aria-label="Dark mode"><span></span></button>
    </div>`;
}

// actions sit beside the title on phones (controls scroll sideways below it).
export function topbar({ title, sub, controls = "", actions = "" }) {
  $("#topbar").innerHTML = `
    <div class="title-block">
      <button type="button" class="btn btn-icon menu-btn" id="menu-btn" aria-label="Open menu">${icon.menu()}</button>
      <div><h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div>
    </div>
    <div class="controls">${controls}</div>
    ${actions ? `<div class="actions">${actions}</div>` : ""}`;
}

export function rangeControls(sel, range) {
  return `
    <label class="sr-only" for="range-preset">Date range</label>
    <select id="range-preset" class="select">
      ${PRESETS.map(([v, l]) => `<option value="${v}" ${sel.preset === v ? "selected" : ""}>${l}</option>`).join("")}
    </select>
    ${sel.preset === "custom" ? `
      <label class="sr-only" for="range-start">Start date</label><input type="date" id="range-start" class="input" value="${esc(sel.start || range.start)}" max="${state.config.today}">
      <label class="sr-only" for="range-end">End date</label><input type="date" id="range-end" class="input" value="${esc(sel.end || range.end)}" max="${state.config.today}">` : ""}
    <span class="muted" style="font-size:12.5px">${rangeLabel(range)}</span>`;
}
