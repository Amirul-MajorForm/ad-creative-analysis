// Works out each ad's market, goal metric and client from names, following
// the agency naming convention, e.g.
//   MY_Meta_OATSIDE_Consideration_CPLV_Traffic_2026_Coffee
//   HK+ID+MY+TH+PH+SG_Meta_TLC_Awareness_CPM_Reach_2026_MasterChef

export const MARKETS = {
  SG: ["sg", "singapore"],
  MY: ["my", "malaysia"],
  ID: ["id", "indonesia"],
  TH: ["th", "thailand"],
  PH: ["ph", "philippines"],
  VN: ["vn", "vietnam"],
  HK: ["hk", "hong kong", "hongkong"],
  TW: ["tw", "taiwan"],
  JP: ["jp", "japan"],
  KR: ["kr", "korea"],
  AU: ["au", "australia"],
};
export const MARKET_NAMES = {
  SG: "Singapore", MY: "Malaysia", ID: "Indonesia", TH: "Thailand", PH: "Philippines", VN: "Vietnam",
  HK: "Hong Kong", TW: "Taiwan", JP: "Japan", KR: "Korea", AU: "Australia", REG: "Regional", OTHER: "Other",
};
// Each market's local currency. Money is shown in the market's currency
// (TMR converts at its own daily rates) unless TMR_CURRENCY forces one.
export const MARKET_CURRENCY = {
  SG: "SGD", MY: "MYR", ID: "IDR", TH: "THB", PH: "PHP", VN: "VND",
  HK: "HKD", TW: "TWD", JP: "JPY", KR: "KRW", AU: "AUD",
};
// Smallest spend for an ad to count in the homepage ranking, per currency
// (about SGD 200 each). HOME_MIN_SPEND overrides it for SGD-priced markets.
export const MIN_SPEND = {
  SGD: 200, MYR: 650, IDR: 2400000, THB: 5200, PHP: 8700, VND: 3800000,
  HKD: 1150, TWD: 4800, JPY: 23000, KRW: 210000, AUD: 230, USD: 150,
};
const CODE_BY_WORD = new Map(Object.entries(MARKETS).flatMap(([code, words]) => words.map((w) => [w, code])));

function tokens(s) {
  return String(s || "")
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .filter(Boolean);
}

// Market codes named in a string (account or campaign name).
export function marketsIn(name) {
  const lower = String(name || "").toLowerCase();
  const found = new Set();
  for (const t of tokens(lower)) {
    for (const part of t.split("+")) if (CODE_BY_WORD.has(part)) found.add(CODE_BY_WORD.get(part));
  }
  if (/hong\s*kong/.test(lower)) found.add("HK");
  return [...found];
}

// Campaign prefix wins ("SG_..." or "HK+ID+MY_..."); otherwise the account's market.
export function marketFor(campaignName, accountName) {
  const prefix = String(campaignName || "").split(/[_\s|-]/)[0] || "";
  const fromPrefix = prefix
    .split("+")
    .map((p) => CODE_BY_WORD.get(p.toLowerCase()))
    .filter(Boolean);
  if (fromPrefix.length > 1) return "REG";
  if (fromPrefix.length === 1) return fromPrefix[0];
  const acct = marketsIn(accountName);
  if (acct.length === 1) return acct[0];
  return acct.length > 1 ? "REG" : "OTHER";
}

// Goal metrics. lowerIsBetter drives colour and ranking.
export const GOALS = {
  cpa: { label: "CPA", name: "Cost per conversion", lowerIsBetter: true, money: true },
  roas: { label: "ROAS", name: "Return on ad spend", lowerIsBetter: false },
  cplv: { label: "CPLV", name: "Cost per landing page view", lowerIsBetter: true, money: true },
  cpc: { label: "CPC", name: "Cost per click", lowerIsBetter: true, money: true },
  cpv: { label: "CPV", name: "Cost per view (ThruPlay on Meta, 6s view on TikTok)", lowerIsBetter: true, money: true },
  cpm: { label: "CPM", name: "Cost per 1,000 impressions", lowerIsBetter: true, money: true },
};
const MODEL_TOKENS = { cpa: "cpa", cpl: "cpa", cpp: "cpa", cpi: "cpa", cpo: "cpa", roas: "roas", cplv: "cplv", lpv: "cplv", cpc: "cpc", cpv: "cpv", cpcv: "cpv", cpm: "cpm" };

export function goalFor(campaignName, objective) {
  for (const t of tokens(campaignName)) if (MODEL_TOKENS[t]) return MODEL_TOKENS[t];
  const o = String(objective || "").toUpperCase();
  if (/AWARENESS|REACH|BRAND/.test(o)) return "cpm";
  if (/VIDEO_VIEW|ENGAGEMENT/.test(o)) return "cpv";
  if (/TRAFFIC/.test(o)) return "cplv";
  if (/SALES|CONVERSION|PRODUCT|SHOP|CATALOG/.test(o)) return "cpa";
  if (/LEAD|APP/.test(o)) return "cpa";
  return "cpa";
}

// Ad status → live / paused / ended.
export function statusFor(raw) {
  const s = String(raw || "").toUpperCase();
  if (!s) return "unknown";
  if (s === "ACTIVE" || s === "ENABLE" || s.includes("DELIVERY_OK")) return "live";
  if (s.includes("DELETED") || s.includes("ARCHIVED") || s.includes("DONE") || s.includes("COMPLETED")) return "ended";
  return "paused";
}

// Brand from an account name, for grouping accounts into clients:
// "OATSIDE_SG_CPAS_SHOPEE" and "OATSIDE Malaysia" both become "OATSIDE".
const NOISE = new Set([
  "cpas", "shopee", "lazada", "tokopedia", "redmart", "regional", "team", "dnu", "majorform", "ads", "ad", "account",
  "meta", "facebook", "fb", "tiktok", "tt", "google", "amazon", "the",
]);
export function brandFromAccount(name) {
  const words = String(name || "")
    .replace(/hong\s*kong/gi, " ")
    .split(/[\s_\-|·]+/)
    .filter(Boolean)
    .filter((w) => !CODE_BY_WORD.has(w.toLowerCase()) && !NOISE.has(w.toLowerCase()));
  const brand = words.join(" ").trim();
  return brand || String(name || "").trim() || "Unassigned";
}

export const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "client";

// Per-client accent palette (light, light tint, sidebar).
export const ACCENTS = [
  { name: "indigo", accent: "#4f46e5", accentLight: "#e0e7ff", accentDark: "#818cf8", gradient: ["#4f46e5", "#db2777"], sidebar: "#1b1640" },
  { name: "plum", accent: "#7c3aed", accentLight: "#ede9fe", accentDark: "#a78bfa", gradient: ["#7c3aed", "#c026d3"], sidebar: "#23123a" },
  { name: "green", accent: "#059669", accentLight: "#d1fae5", accentDark: "#34d399", gradient: ["#059669", "#0d9488"], sidebar: "#0f2618" },
  { name: "blue", accent: "#2563eb", accentLight: "#dbeafe", accentDark: "#60a5fa", gradient: ["#2563eb", "#0891b2"], sidebar: "#0d1f35" },
];
// MajorView's demo teal, used only for the Demo client.
export const DEMO_ACCENT = { name: "teal", accent: "#0d9488", accentLight: "#ccfbf1", accentDark: "#2dd4bf", gradient: ["#0d9488", "#0891b2"], sidebar: "#0b2729" };

// Campaign type: "ecom" (sales on a marketplace or shop) or "brand"
// (everything else). An ad is e-commerce when its account or campaign name
// names a marketplace, CPAS (collaborative ads) or e-commerce, or when it
// runs a catalog / product-sales objective. Change ECOM_WORDS to adjust.
export const CAMPAIGN_TYPES = { brand: "Brand", ecom: "E-commerce" };
const ECOM_WORDS = [
  "cpas", "shopee", "lazada", "tokopedia", "redmart", "amazon", "zalora", "tiktokshop", "tts",
  "ecom", "ecomm", "ecommerce", "marketplace", "dpa", "catalog", "catalogue", "gmv", "gmvmax",
];
const ECOM_SET = new Set(ECOM_WORDS);
export function campaignTypeFor(campaignName, accountName, objective) {
  const text = `${campaignName || ""} ${accountName || ""}`;
  const lower = text.toLowerCase();
  if (tokens(lower).some((t) => t.split("+").some((p) => ECOM_SET.has(p)))) return "ecom";
  if (/e-?commerce|tiktok\s*shop|collaborative\s*ads|product\s*sales/.test(lower)) return "ecom";
  const o = String(objective || "").toUpperCase();
  if (/PRODUCT_CATALOG|CATALOG_SALES|PRODUCT_SALES|SHOP_PURCHASE|GMV/.test(o)) return "ecom";
  return "brand";
}
