// Shared helpers: escaping, formatting, storage, API calls, icons.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function load(key, fallback) {
  try {
    const v = localStorage.getItem(`mc.${key}`);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(`mc.${key}`, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

// ---------- formatting (blank or unknown is a long dash, never 0) ----------
export const DASH = "—";
const WHOLE = new Set(["JPY", "VND", "IDR", "KRW"]);
const withCur = (cur, n) => (cur ? `${cur} ${n}` : n);

export const fmt = {
  // Money with its currency: "SGD 1,234.56" (whole numbers for JPY, VND, IDR, KRW).
  money(v, cur, { compact = false } = {}) {
    if (v == null || !Number.isFinite(v)) return DASH;
    const whole = cur && WHOLE.has(cur);
    // Compact (cards): "SGD 4.6K", "MYR 1.2M".
    const n = compact && Math.abs(v) >= 1000
      ? Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${(v / 1e3).toFixed(1)}K`
      : v.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    return withCur(cur, n);
  },
  // Unit costs: 2 decimals under 100, whole above.
  cost(v, cur) {
    if (v == null || !Number.isFinite(v)) return DASH;
    const whole = (cur && WHOLE.has(cur)) || v >= 100;
    return withCur(cur, v.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }));
  },
  count(v) {
    if (v == null || !Number.isFinite(v)) return DASH;
    if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (Math.abs(v) >= 1e4) return `${(v / 1e3).toFixed(1)}K`;
    return Math.round(v).toLocaleString("en-US");
  },
  pct: (v, d = 2) => (v == null || !Number.isFinite(v) ? DASH : `${(v * 100).toFixed(d)}%`),
  share: (v) => (v == null || !Number.isFinite(v) ? DASH : `${Math.round(v * 100)}%`),
  x: (v) => (v == null || !Number.isFinite(v) ? DASH : `${v.toFixed(2)}x`),
  date(iso) {
    if (!iso) return DASH;
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  },
  ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 2) return "just now";
    if (m < 120) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
  },
};

// Formats a metric value; money metrics get the currency.
export function mval(key, v, cur, { compact = false, noCur = false } = {}) {
  const m = METRICS[key];
  if (!m) return v ?? DASH;
  const c = noCur ? null : cur;
  if (key === "spend" || key === "conversionValue") return fmt.money(v, c, { compact });
  if (m.money) return fmt.cost(v, c);
  return m.f(v);
}

// Metric registry: label, formatter, whether lower is better, tooltip.
export const METRICS = {
  spend: { label: "Spend", money: true, f: (v) => fmt.money(v), tip: "Amount spent in the date range, in the market's currency." },
  conversionValue: { label: "Conv. value", money: true, f: (v) => fmt.money(v), tip: "Conversion value, in the market's currency." },
  impressions: { label: "Impr.", f: fmt.count, tip: "Times the ad was shown." },
  clicks: { label: "Clicks", f: fmt.count, tip: "All clicks on the ad." },
  ctr: { label: "CTR", f: (v) => fmt.pct(v), up: true, tip: "Clicks divided by impressions." },
  cpm: { label: "CPM", money: true, f: fmt.cost, low: true, tip: "Cost per 1,000 impressions." },
  cpc: { label: "CPC", money: true, f: fmt.cost, low: true, tip: "Cost per click." },
  landingPageViews: { label: "LPV", f: fmt.count, tip: "Landing page views." },
  cplv: { label: "CPLV", money: true, f: fmt.cost, low: true, tip: "Cost per landing page view." },
  conversions: { label: "Conv.", f: fmt.count, tip: "Conversions, using each ad account's own conversion setup." },
  cpa: { label: "CPA", money: true, f: fmt.cost, low: true, tip: "Cost per conversion." },
  roas: { label: "ROAS", f: fmt.x, up: true, tip: "Conversion value divided by spend." },
  cpv: { label: "CPV", money: true, f: fmt.cost, low: true, tip: "Cost per ThruPlay (Meta) or 6-second view (TikTok)." },
  hookRate: {
    label: "Hook",
    f: (v) => fmt.pct(v, 1),
    up: true,
    tip: "Hook rate: how well the opening stops the scroll. The share of people shown the video who kept watching past the first seconds: 3-second views on Meta, 2-second views on TikTok, divided by impressions. Low hook rate means the first frames need work.",
  },
  holdRate: {
    label: "Hold",
    f: (v) => fmt.pct(v, 1),
    up: true,
    tip: "Hold rate: how well the video keeps attention after the hook. Of the people who got past the opening, the share who kept watching: ThruPlays on Meta (15 seconds, or the whole video if shorter), 6-second views on TikTok. Good hook but low hold means the middle loses people.",
  },
};
export const GOAL_LABEL = { cpa: "CPA", roas: "ROAS", cplv: "CPLV", cpc: "CPC", cpv: "CPV", cpm: "CPM" };
export const lowerIsBetter = (k) => !!METRICS[k]?.low;

export const MARKET_NAMES = {
  SG: "Singapore", MY: "Malaysia", ID: "Indonesia", TH: "Thailand", PH: "Philippines", VN: "Vietnam",
  HK: "Hong Kong", TW: "Taiwan", JP: "Japan", KR: "Korea", AU: "Australia", REG: "Regional", OTHER: "Other",
};

export const median = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

// ---------- tooltips ----------
// Any element with data-tip shows a styled tooltip on hover or keyboard focus.
export const tipAttr = (text) => (text ? `data-tip="${esc(text)}"` : "");
export function installTooltips() {
  const box = document.createElement("div");
  box.className = "tooltip";
  box.setAttribute("role", "tooltip");
  box.id = "mc-tooltip";
  box.hidden = true;
  document.body.append(box);
  let current = null;
  const show = (el) => {
    current = el;
    box.textContent = el.dataset.tip;
    box.hidden = false;
    el.setAttribute("aria-describedby", "mc-tooltip");
    const r = el.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    let top = r.top - h - 8;
    if (top < 8) top = r.bottom + 8;
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  };
  const hide = () => {
    current?.removeAttribute("aria-describedby");
    current = null;
    box.hidden = true;
  };
  const onPointer = (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (el && el !== current) show(el);
    else if (!el && current) hide();
  };
  document.addEventListener("mouseover", onPointer);
  document.addEventListener("mousemove", onPointer, { passive: true });
  // Touch: tap a metric label to see its explanation, tap anywhere else to hide it.
  document.addEventListener("touchstart", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (el) show(el);
    else if (current) hide();
  }, { passive: true });
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest?.("[data-tip]");
    el ? show(el) : hide();
  });
  // Keep the tooltip on its element while the page scrolls.
  document.addEventListener("scroll", () => current && (current.isConnected ? show(current) : hide()), { capture: true, passive: true });
  document.addEventListener("keydown", (e) => e.key === "Escape" && hide());
}

// ---------- creative names ----------
// Show the part after "Prospecting_" or "Retargeting_":
// "Video_1026_61s_Prospecting_Crazy Rich Flavour 741640" -> "Crazy Rich Flavour 741640".
// "RTG" also means retargeting; an audience after "RTG-" is skipped:
// "Video_1026_6s_RTG-Custom Audiences_Interview_EN" -> "Interview_EN".
// Other names are shown in full. The full name stays in tooltips and details.
export function shortName(name) {
  const full = String(name ?? "").trim();
  const m =
    full.match(/(?:^|[_\s-])(?:prospecting|retargeting)[_\s-]+(.+)$/i) ||
    full.match(/(?:^|[_\s-])rtg(?:-[^_]*)?_(.+)$/i);
  return m && m[1].trim() ? m[1].trim() : full;
}

// ---------- video ----------
// Videos stream through the server (/api/video), which handles expired links.
export const videoSrc = (key) => `/api/video?k=${encodeURIComponent(key)}`;
export function videoTag(key, { poster = "", fallback = "", autoplay = false, style = "" } = {}) {
  return `<video src="${esc(videoSrc(key))}" ${poster && !poster.startsWith("data:") ? `poster="${esc(poster)}"` : ""} controls playsinline preload="metadata" ${autoplay ? "autoplay" : ""} data-mc-video data-fallback-url="${esc(fallback)}" style="${esc(style)}"></video>`;
}

// ---------- API ----------
export async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    body: opts.body && typeof opts.body !== "string" ? JSON.stringify(opts.body) : opts.body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// Reads a streamed text response, calling onChunk with the text so far.
export async function streamText(path, body, { onChunk, signal }) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onChunk(text);
  }
  return text;
}

export function renderMarkdown(md) {
  const html = window.marked ? window.marked.parse(md) : `<pre>${esc(md)}</pre>`;
  return window.DOMPurify ? window.DOMPurify.sanitize(html) : esc(md);
}

// ---------- icons (17px line icons) ----------
const svg = (body, size = 17, sw = 1.8) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const icon = {
  grid: (s) => svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>', s),
  logo: (s) => svg('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>', s, 2),
  flask: (s, sw = 1.8) => svg('<path d="M9 3h6"/><path d="M10 3v6L4.6 18.4A1.8 1.8 0 0 0 6.2 21h11.6a1.8 1.8 0 0 0 1.6-2.6L14 9V3"/><path d="M7.5 14h9"/>', s, sw),
  sparkle: (s) => svg('<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>', s),
  doc: (s) => svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>', s),
  refresh: (s = 16) => svg('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/>', s, 2),
  menu: (s = 18) => svg('<path d="M4 6h16M4 12h16M4 18h16"/>', s, 2),
  play: (s = 20) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="#ffffff"><path d="M8 5.5v13l11-6.5z"/></svg>`,
  image: (s = 30) => svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 9"/>', s, 1.6),
  video: (s = 30) => svg('<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5.5 3.5-5.5 3.5z"/>', s, 1.6),
};

export const platformBadge = (platform, label) =>
  `<span class="badge plat-${platform === "ttads" ? "tiktok" : "meta"}">${esc(label || (platform === "ttads" ? "TikTok" : "Meta"))}</span>`;

export function toast(message, isError = false) {
  const el = document.createElement("div");
  el.className = `toast${isError ? " toast-error" : ""}`;
  el.setAttribute("role", "status");
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}

// Brand vs e-commerce campaigns (the server sets ad.campaignType).
export const CAMPAIGN_TYPES = [["", "All campaigns"], ["brand", "Brand"], ["ecom", "E-commerce"]];
export const CAMPAIGN_TYPE_TIP = "E-commerce: accounts or campaigns that name a marketplace (Shopee, Lazada, Tokopedia, Redmart, Amazon, TikTok Shop), CPAS, e-commerce, DPA or a catalog, or that run a catalog sales objective. Brand: everything else.";
// attr(v) gives each button's data attribute, e.g. (v) => `data-ctype="${v}"`.
export function typeSeg(value, attr) {
  return `<div class="seg" role="group" aria-label="Campaign type" title="${esc(CAMPAIGN_TYPE_TIP)}">${CAMPAIGN_TYPES
    .map(([v, l]) => `<button type="button" ${attr(v)} aria-pressed="${(value || "") === v}">${v ? l : "All"}</button>`).join("")}</div>`;
}
