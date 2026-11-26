// Synthetic data for the demo: one generic brand, Brightleaf (plant-based
// oat drinks), so the dashboard can be shown without any real client data.
// Used by DEMO_MODE (the pitch deployment) and by the "Demo client" in the
// live app. Nothing here comes from Two Minute Reports.
import { toAd } from "./platforms.js";
import { MARKET_CURRENCY } from "./classify.js";

export const DEMO_BRAND = "Brightleaf";

export const DEMO_ACCOUNTS = [
  { id: "act_1000000001", name: "Brightleaf Singapore", connectorId: "fads" },
  { id: "act_1000000002", name: "Brightleaf Malaysia", connectorId: "fads" },
  { id: "7000000000000000001", name: "Brightleaf SG", connectorId: "ttads" },
];
// In the live app the same accounts make up the "Demo client"; flagged so
// they are never sent to Two Minute Reports.
export const DEMO_CLIENT_ACCOUNTS = DEMO_ACCOUNTS.map((a) => ({ ...a, demo: true }));
export const DEMO_TMR_CLIENTS = [];

// Each concept: id, name, format, copy, headline, colours, video length,
// layout of its mock ad, and how strong it is (drives its performance, so
// the numbers agree with the pre-written analysis).
export const CONCEPTS = [
  { id: "ugc", name: "UGC Review Morning Routine", format: "video", len: 24, layout: "ugc", strength: 1.6, colors: ["#c9b8a6", "#8a6f57"],
    body: "Honestly didn't expect to like this. Two weeks in and it's part of my morning now.", headline: "Froths like the café", overlay: "2 weeks in…" },
  { id: "offer", name: "Offer 20OFF", format: "static", layout: "offer", strength: 1.3, colors: ["#264653", "#1b3440"],
    body: "20% off your first order. Ends Sunday.", headline: "20% off your first order", overlay: "20% OFF" },
  { id: "founder", name: "Founder Story", format: "video", len: 45, layout: "founder", strength: 0.9, colors: ["#2a9d8f", "#1d6f66"],
    body: "We started in a tiny kitchen with one recipe. Here's what happened next.", headline: "From one kitchen to your cup", overlay: "Where it started" },
  { id: "product", name: "ProductHero White", format: "static", layout: "product", strength: 0.6, colors: ["#f1f5f9", "#dbe3ea"],
    body: "Clean ingredients. Nothing you can't pronounce.", headline: "Clean ingredients", overlay: "Clean ingredients" },
  { id: "unboxing", name: "Unboxing POV", format: "video", len: 15, layout: "unboxing", strength: 1.1, colors: ["#f4a261", "#d9822b"],
    body: "POV: your order just arrived.", headline: "Your order is here", overlay: "POV: it arrived" },
  { id: "carousel", name: "Bestsellers Top5", format: "carousel", layout: "carousel", strength: 1.0, colors: ["#6d597a", "#4f3f59"],
    body: "Our top 5 bestsellers, picked by 10,000 customers.", headline: "Our top 5, picked by you", overlay: "Top 5" },
  { id: "recipe", name: "Recipe Hack", format: "video", len: 30, layout: "recipe", strength: 0.5, colors: ["#e9c46a", "#d4a73a"],
    body: "3 ingredients, 5 minutes. Save this one for later.", headline: "3 ingredients, 5 minutes", overlay: "Save for later" },
  { id: "quote", name: "Testimonial Quote", format: "static", layout: "quote", strength: 0.6, colors: ["#457b9d", "#2f5a75"],
    body: "\"The only one my kids actually ask for.\" Sarah, verified buyer", headline: "Loved by families", overlay: "The only one my kids ask for" },
  { id: "compare", name: "Comparison vs Regular", format: "video", len: 20, layout: "compare", strength: 1.8, colors: ["#bc4749", "#8f2f31"],
    body: "We put it side by side with the regular one. Watch the difference.", headline: "See the difference", overlay: "Regular vs Brightleaf" },
  { id: "picnic", name: "Lifestyle Picnic", format: "static", layout: "picnic", strength: 0.7, colors: ["#6a994e", "#4c7337"],
    body: "Made for slow weekends.", headline: "Made for slow weekends", overlay: "Slow weekends" },
  { id: "taste", name: "Creator TasteTest", format: "video", len: 12, layout: "taste", strength: 1.5, colors: ["#9c6644", "#6f452c"],
    body: "Blind taste test. Can you guess which one?", headline: "Can you tell?", overlay: "Which one is oat?" },
  { id: "shipping", name: "FreeShipping", format: "static", layout: "shipping", strength: 0.9, colors: ["#3d5a80", "#2a4060"],
    body: "Free shipping on every order this week.", headline: "Free shipping this week", overlay: "FREE SHIPPING" },
];
export const conceptById = (id) => CONCEPTS.find((c) => c.id === id) || null;

// ---------- mock ad artwork (SVG) ----------
const escXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function lines(text, max) {
  const words = String(text).split(/\s+/);
  const out = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out.slice(0, 3);
}
const textBlock = (text, x, y, size, color, max, weight = 700, anchor = "start") =>
  `<text x="${x}" y="${y}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${lines(text, max)
    .map((l, i) => `<tspan x="${x}" dy="${i ? size * 1.15 : 0}">${escXml(l)}</tspan>`)
    .join("")}</text>`;
const carton = (x, y, s = 1) => `
  <g transform="translate(${x} ${y}) scale(${s})">
    <path d="M10 22 L30 4 L70 4 L90 22 Z" fill="#e8efe3"/>
    <rect x="10" y="22" width="80" height="138" rx="8" fill="#ffffff"/>
    <rect x="10" y="70" width="80" height="44" fill="#6a994e"/>
    <path d="M50 48 C38 40 38 28 50 22 C62 28 62 40 50 48 Z" fill="#6a994e"/>
    <text x="50" y="97" font-family="Arial" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">brightleaf</text>
    <text x="50" y="140" font-family="Arial" font-size="10" fill="#4c7337" text-anchor="middle">OAT · BARISTA</text>
  </g>`;
const person = (x, y, tone = "#e0b494") => `
  <g transform="translate(${x} ${y})">
    <circle cx="0" cy="0" r="46" fill="${tone}"/>
    <path d="M-46 -6 C-46 -52 46 -52 46 -6 C40 -34 -40 -34 -46 -6 Z" fill="#3b2a20"/>
    <circle cx="-15" cy="4" r="4" fill="#2b1d14"/><circle cx="15" cy="4" r="4" fill="#2b1d14"/>
    <path d="M-14 22 Q0 32 14 22" stroke="#7a3e2a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M-80 140 C-74 74 74 74 80 140 Z" fill="#f4f1ea"/>
  </g>`;
const logo = (dark) =>
  `<g transform="translate(270 372)"><path d="M10 14 C2 8 2 0 10 -4 C18 0 18 8 10 14 Z" fill="${dark ? "#6a994e" : "#ffffff"}"/><text x="24" y="10" font-family="Arial" font-size="16" font-weight="700" fill="${dark ? "#1f2d1a" : "#ffffff"}">brightleaf</text></g>`;
const cta = (label, dark) =>
  `<g transform="translate(22 350)"><rect width="128" height="32" rx="16" fill="${dark ? "#1f2d1a" : "#ffffff"}"/><text x="64" y="21" font-family="Arial" font-size="14" font-weight="700" fill="${dark ? "#ffffff" : "#1f2d1a"}" text-anchor="middle">${escXml(label)}</text></g>`;

function artwork(c) {
  const [a, b] = c.colors;
  const light = c.layout === "product";
  const ink = light ? "#1f2d1a" : "#ffffff";
  let body = "";
  switch (c.layout) {
    case "ugc":
    case "taste":
    case "founder":
      body = `${person(130, 175, c.layout === "founder" ? "#c68b63" : "#e0b494")}${carton(255, 140, 1.05)}
        <rect x="22" y="272" width="356" height="56" rx="10" fill="rgba(0,0,0,0.45)"/>${textBlock(c.overlay, 200, 307, 22, "#fff", 30, 700, "middle")}`;
      break;
    case "offer":
    case "shipping":
      body = `<circle cx="300" cy="140" r="78" fill="#e9c46a"/>${textBlock(c.overlay, 300, c.layout === "offer" ? 138 : 128, c.layout === "offer" ? 34 : 20, "#1b3440", 9, 800, "middle")}
        ${carton(40, 110, 1.1)}${textBlock(c.headline, 200, 300, 20, ink, 26, 700, "start")}`;
      break;
    case "product":
      body = `${carton(150, 70, 1.4)}${textBlock(c.headline, 200, 325, 22, ink, 26, 700, "middle")}`;
      break;
    case "unboxing":
      body = `<rect x="80" y="170" width="240" height="130" rx="6" fill="#c08a52"/><path d="M80 170 L130 120 L270 120 L320 170 Z" fill="#d9a56c"/>${carton(165, 75, 0.9)}
        ${textBlock(c.overlay, 200, 330, 22, ink, 26, 700, "middle")}`;
      break;
    case "carousel":
      body = `<rect x="60" y="80" width="280" height="230" rx="16" fill="rgba(255,255,255,0.14)"/>${carton(150, 100, 1.05)}
        <text x="320" y="100" font-family="Arial" font-size="14" fill="#fff" text-anchor="end">1/5</text>${textBlock(c.headline, 200, 335, 20, ink, 30, 700, "middle")}`;
      break;
    case "recipe":
      body = [["Oat", 90], ["Coffee", 200], ["Ice", 310]]
        .map(([t, x]) => `<circle cx="${x}" cy="150" r="46" fill="rgba(255,255,255,0.85)"/><text x="${x}" y="156" font-family="Arial" font-size="16" font-weight="700" fill="#7a5a1c" text-anchor="middle">${t}</text>`)
        .join("") + textBlock(c.headline, 200, 260, 26, "#3d2c0b", 22, 800, "middle");
      break;
    case "quote":
      body = `<text x="40" y="150" font-family="Georgia, serif" font-size="110" fill="rgba(255,255,255,0.35)">“</text>${textBlock(c.overlay, 60, 170, 26, "#fff", 22, 700)}
        <text x="60" y="300" font-family="Arial" font-size="20" fill="#e9c46a">★★★★★</text><text x="60" y="324" font-family="Arial" font-size="13" fill="#fff">Sarah, verified buyer</text>`;
      break;
    case "compare":
      body = `<rect x="0" y="60" width="200" height="270" fill="#8a8a8a"/><text x="100" y="95" font-family="Arial" font-size="16" font-weight="700" fill="#fff" text-anchor="middle">Regular</text>
        <path d="M60 140 L140 140 L130 290 L70 290 Z" fill="#d9d4c7"/><rect x="70" y="150" width="60" height="18" fill="#efe9da"/>
        <text x="300" y="95" font-family="Arial" font-size="16" font-weight="700" fill="#fff" text-anchor="middle">Brightleaf</text>
        <path d="M260 140 L340 140 L330 290 L270 290 Z" fill="#e9dcc3"/><rect x="262" y="140" width="76" height="46" rx="6" fill="#fffaf0"/>`;
      break;
    case "picnic":
      body = `<rect x="0" y="230" width="400" height="170" fill="#e9c46a"/><path d="M0 230 L400 230 L400 260 L0 260 Z" fill="#d4a73a"/>${carton(250, 90, 0.95)}
        <circle cx="120" cy="200" r="40" fill="#bc4749"/>${textBlock(c.headline, 30, 300, 24, "#3d2c0b", 18, 800)}`;
      break;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <rect width="400" height="400" fill="url(#g)"/>${logo(light)}${body}${c.layout === "ugc" || c.layout === "taste" || c.layout === "founder" || c.layout === "compare" ? "" : cta("Shop now", light)}
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

// ---------- ads ----------
function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const hash = (str) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function demoAccountAds(account, range) {
  const days = Math.max(1, Math.round((Date.parse(range.endDate) - Date.parse(range.startDate)) / 86400000) + 1);
  const scale = Math.min(1, days / 330);
  const rand = rng(hash(account.id));
  const isTikTok = account.connectorId === "ttads";
  const market = /malaysia|\bMY\b/i.test(account.name) ? "MY" : "SG";
  const platformName = isTikTok ? "TikTok" : "Meta";
  const campaigns = [
    `${market}_${platformName}_${DEMO_BRAND}_Conversion_CPA_Sales_2026_Shopee`,
    `${market}_${platformName}_${DEMO_BRAND}_Consideration_CPLV_Traffic_2026`,
    `${market}_${platformName}_${DEMO_BRAND}_Awareness_CPM_Reach_2026`,
  ];
  // Demo amounts are generated in SGD; convert MY to MYR at a fixed demo rate.
  const fx = market === "MY" ? 3.2 : 1;
  return CONCEPTS.filter((c) => !isTikTok || c.format === "video").map((c, i) => {
    const q = c.strength * (0.85 + rand() * 0.3); // concept strength, with a little noise
    const impressions = Math.round((120000 + rand() * 700000) * scale) + 500;
    const ctr = 0.004 + 0.006 * q + rand() * 0.002;
    const clicks = Math.round(impressions * ctr);
    const conversions = Math.round(clicks * 0.028 * q * (0.85 + rand() * 0.3));
    const spend = (Math.round(impressions * (4 + rand() * 2.5)) / 1000) * fx;
    const hookViews = c.format === "video" ? Math.round(impressions * (0.12 + 0.11 * q + rand() * 0.04)) : 0;
    const status = i % 7 === 3 ? "PAUSED" : i % 11 === 5 ? "ARCHIVED" : isTikTok ? "ENABLE" : "ACTIVE";
    const funnel = i % 3 === 1 ? "Retargeting" : "Prospecting";
    return toAd(account.connectorId, account, {
      adId: `${account.id}-${i}`,
      // Agency naming: Format_Date_Length_Funnel_Concept.
      adName: `${c.format === "video" ? "Video" : c.format === "carousel" ? "Carousel" : "Static"}_1026_${c.len ? `${c.len}s` : "NA"}_${funnel}_${c.name}`,
      campaignName: campaigns[i % 3],
      objective: ["OUTCOME_SALES", "OUTCOME_TRAFFIC", "OUTCOME_AWARENESS"][i % 3],
      adGroupName: i % 2 ? "Broad 25-44" : "Interest: coffee",
      rawStatus: status,
      brandName: DEMO_BRAND,
      demoConcept: c.id,
      format: c.format,
      thumbnailUrl: artwork(c),
      videoUrl: null,
      playableVideoUrl: c.format === "video" ? "/demo/sample.mp4" : null,
      previewUrl: null,
      videoDuration: c.len || null,
      headline: c.format === "video" || isTikTok ? "" : c.headline,
      body: c.body,
      cta: isTikTok ? "" : "SHOP_NOW",
      landingUrl: "https://example.com/brightleaf",
      spend,
      impressions,
      clicks,
      linkClicks: Math.round(clicks * 0.75),
      conversions,
      conversionValue: Math.round(conversions * (32 + rand() * 14) * 100 * fx) / 100,
      currency: MARKET_CURRENCY[market],
      landingPageViews: Math.round(clicks * (0.5 + 0.12 * q)),
      hookViews,
      holdViews: Math.round(hookViews * (0.12 + 0.12 * q + rand() * 0.04)),
      completedViews: Math.round(hookViews * 0.08),
    });
  });
}
