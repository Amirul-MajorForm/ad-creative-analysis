// Synthetic data for DEMO_MODE, so the dashboard can be tried without a
// Two Minute Reports API key. Nothing here is real client data.
import { toAd } from "./platforms.js";
import { MARKET_CURRENCY } from "./classify.js";

export const DEMO_ACCOUNTS = [
  { id: "act_1000000001", name: "Brightleaf Singapore", connectorId: "fads" },
  { id: "act_1000000002", name: "Brightleaf Malaysia", connectorId: "fads" },
  { id: "7000000000000000001", name: "Brightleaf SG", connectorId: "ttads" },
  { id: "act_2000000001", name: "Harbour & Co SG", connectorId: "fads" },
  { id: "act_3000000001", name: "Northwind MY", connectorId: "fads" },
  { id: "7000000000000000002", name: "Northwind Malaysia", connectorId: "ttads" },
];
// The Demo client shown next to real clients in live mode: Brightleaf's
// sample accounts (SG and MY, Meta and TikTok). Flagged so they are never
// sent to Two Minute Reports.
export const DEMO_CLIENT_ACCOUNTS = DEMO_ACCOUNTS.filter((a) => a.name.startsWith("Brightleaf")).map((a) => ({ ...a, demo: true }));

// One client "set up in TMR", to show both grouping routes.
export const DEMO_TMR_CLIENTS = [
  { id: "demo-harbour", name: "Harbour & Co", accounts: [{ id: "act_2000000001", connectorId: "fads" }] },
];

const CONCEPTS = [
  ["UGC_Review_MorningRoutine_9x16", "video", "Honestly didn't expect to like this. Two weeks in and it's part of my morning now.", "#c9b8a6", 24],
  ["Static_Offer_20OFF_1x1", "static", "20% off your first order. Ends Sunday.", "#264653"],
  ["Founder_Story_45s", "video", "We started in a tiny kitchen with one recipe. Here's what happened next.", "#2a9d8f", 45],
  ["Static_ProductHero_White", "static", "Clean ingredients. Nothing you can't pronounce.", "#8d99ae"],
  ["Unboxing_POV_15s", "video", "POV: your order just arrived.", "#f4a261", 15],
  ["Carousel_Bestsellers_Top5", "carousel", "Our top 5 bestsellers, picked by 10,000 customers.", "#6d597a"],
  ["Recipe_Hack_30s", "video", "3 ingredients, 5 minutes. Save this one for later.", "#e9c46a", 30],
  ["Static_Testimonial_Quote", "static", "\"The only one my kids actually ask for.\" Sarah, verified buyer", "#457b9d"],
  ["Comparison_vs_Regular_20s", "video", "We put it side by side with the regular one. Watch the difference.", "#bc4749", 20],
  ["Static_Lifestyle_Picnic", "static", "Made for slow weekends.", "#6a994e"],
  ["Creator_TasteTest_12s", "video", "Blind taste test. Can you guess which one?", "#9c6644", 12],
  ["Static_FreeShipping", "static", "Free shipping on every order this week.", "#3d5a80"],
];

function thumb(label, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="${color}"/><text x="200" y="200" font-family="sans-serif" font-size="20" fill="#fff" text-anchor="middle" dominant-baseline="middle">${label.replace(/_/g, " ").slice(0, 28)}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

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
  const brand = account.name.split(" ")[0];
  const market = /malaysia|\bMY\b/i.test(account.name) ? "MY" : "SG";
  const platformName = isTikTok ? "TikTok" : "Meta";
  const campaigns = [
    `${market}_${platformName}_${brand}_Conversion_CPA_Sales_2026`,
    `${market}_${platformName}_${brand}_Consideration_CPLV_Traffic_2026`,
    `${market}_${platformName}_${brand}_Awareness_CPM_Reach_2026`,
  ];
  // Demo amounts are generated in SGD; convert MY to MYR at a fixed demo rate.
  const fx = market === "MY" ? 3.2 : 1;
  return CONCEPTS.filter(([, f]) => !isTikTok || f === "video").map(([name, format, body, color, len], i) => {
    const q = 0.4 + rand() * 1.6; // creative quality
    const impressions = Math.round((60000 + rand() * 900000) * scale) + 500;
    const ctr = 0.005 * q + rand() * 0.006;
    const clicks = Math.round(impressions * ctr);
    const conversions = Math.round(clicks * 0.03 * q * (0.6 + rand() * 0.8));
    const spend = (Math.round(impressions * (3 + rand() * 4)) / 1000) * fx;
    const hookViews = format === "video" ? Math.round(impressions * (0.12 + 0.12 * q + rand() * 0.1)) : 0;
    const status = i % 7 === 3 ? "PAUSED" : i % 11 === 5 ? "ARCHIVED" : isTikTok ? "ENABLE" : "ACTIVE";
    return toAd(account.connectorId, account, {
      adId: `${account.id}-${i}`,
      // Agency naming: Format_Date_Length_Funnel_Concept.
      adName: `${format === "video" ? "Video" : format === "carousel" ? "Carousel" : "Static"}_1026_${len ? `${len}s` : "NA"}_${i % 3 === 1 ? "Retargeting" : "Prospecting"}_${name.replace(/_/g, " ")}`,
      campaignName: campaigns[i % 3],
      objective: ["OUTCOME_SALES", "OUTCOME_TRAFFIC", "OUTCOME_AWARENESS"][i % 3],
      adGroupName: i % 2 ? "Broad 25-44" : "Interest: coffee",
      rawStatus: status,
      brandName: brand,
      format,
      thumbnailUrl: thumb(name, color),
      videoUrl: null,
      playableVideoUrl: format === "video" ? "/demo/sample.mp4" : null,
      previewUrl: null,
      videoDuration: len || null,
      headline: format === "video" || isTikTok ? "" : "Shop the range",
      body,
      cta: isTikTok ? "" : "SHOP_NOW",
      landingUrl: `https://example.com/${brand.toLowerCase()}`,
      spend,
      impressions,
      clicks,
      linkClicks: Math.round(clicks * 0.75),
      conversions,
      conversionValue: Math.round(conversions * (25 + rand() * 30) * 100 * fx) / 100,
      currency: MARKET_CURRENCY[market],
      landingPageViews: Math.round(clicks * (0.5 + 0.2 * q)),
      hookViews,
      holdViews: Math.round(hookViews * (0.1 + 0.15 * q + rand() * 0.1)),
      completedViews: Math.round(hookViews * 0.08),
    });
  });
}
