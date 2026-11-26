// Per-platform field definitions for Two Minute Reports, plus normalisation
// into one ad shape the dashboard understands.
//
// Field IDs were checked against the TMR query schema for Facebook Ads (fads)
// and TikTok Ads (ttads). Only additive metrics are requested; ratios such as
// CTR, CPM and ROAS are computed here so they stay correct when rows are
// merged (e.g. after a date range is split on timeout).
import { marketFor, marketsIn, goalFor, statusFor, MARKET_CURRENCY } from "./classify.js";

export const PLATFORMS = {
  fads: {
    label: "Meta",
    dimensions: [
      "ad_id",
      "ad_name",
      "campaign_name",
      "campaign_objective",
      "adset_name",
      "ad_effective_status",
      "ad_creative_page_name",
      "ad_creative_thumbnail_url",
      "ad_creative_image_url",
      "ad_creative_body",
      "ad_creative_title",
      "ad_creative_object_type",
      "ad_creative_call_to_action_type",
      "ad_creative_link_url",
      "ad_creative_video_permalink_url",
      "ad_preview_shareable_link",
      "ad_creative_video_url",
      "account_currency",
      "account_id",
    ],
    metrics: [
      "spend",
      "impressions",
      "clicks",
      "inline_link_clicks",
      "conversions",
      "conversion_values",
      "website_fb_landing_page_views",
      "video_views", // 3-second views
      "video_thruplay_watched_actions",
      "video_p100_watched_actions",
    ],
    normalize(r) {
      const objectType = (r.ad_creative_object_type || "").toUpperCase();
      // "SHARE" ads can be videos too: a video file URL is the reliable signal.
      const isVideo = objectType === "VIDEO" || !!r.ad_creative_video_url || !!r.ad_creative_video_permalink_url;
      return {
        adId: r.ad_id,
        adName: r.ad_name,
        campaignName: r.campaign_name,
        objective: r.campaign_objective || "",
        adGroupName: r.adset_name,
        rawStatus: r.ad_effective_status || "",
        brandName: r.ad_creative_page_name || "",
        format: isVideo ? "video" : objectType === "SHARE" || objectType === "PHOTO" ? "static" : objectType ? objectType.toLowerCase() : "static",
        // image_url is full size for image ads; thumbnail_url covers video ads
        thumbnailUrl: r.ad_creative_image_url || r.ad_creative_thumbnail_url || null,
        videoUrl: r.ad_creative_video_permalink_url || null,
        playableVideoUrl: r.ad_creative_video_url || null,
        nativeCurrency: r.account_currency || null,
        sourceAccountId: r.account_id ? (String(r.account_id).startsWith("act_") ? String(r.account_id) : `act_${r.account_id}`) : null,
        previewUrl: r.ad_preview_shareable_link || null,
        headline: r.ad_creative_title || "",
        body: r.ad_creative_body || "",
        cta: r.ad_creative_call_to_action_type || "",
        landingUrl: r.ad_creative_link_url || "",
        spend: num(r.spend),
        impressions: num(r.impressions),
        clicks: num(r.clicks),
        linkClicks: num(r.inline_link_clicks),
        conversions: num(r.conversions),
        conversionValue: num(r.conversion_values),
        landingPageViews: num(r.website_fb_landing_page_views),
        hookViews: num(r.video_views),
        holdViews: num(r.video_thruplay_watched_actions),
        completedViews: num(r.video_p100_watched_actions),
      };
    },
  },
  ttads: {
    label: "TikTok",
    dimensions: [
      "ad_id",
      "ad_name",
      "campaign_name",
      "campaign_objective_type",
      "adgroup_name",
      "ad_operation_status",
      "video_cover_url",
      "video_preview_url",
      "video_duration",
      "ad_text",
      "ad_landing_page_url",
      "advertiser_currency",
      "advertiser_id",
    ],
    metrics: [
      "spend",
      "impressions",
      "clicks",
      "conversion",
      "total_purchase_value",
      "total_landing_page_view",
      "video_watched_2s",
      "video_watched_6s",
      "video_views_p100",
    ],
    normalize(r) {
      const isVideo = !!(r.video_cover_url || r.video_preview_url);
      return {
        adId: r.ad_id,
        adName: r.ad_name,
        campaignName: r.campaign_name,
        objective: r.campaign_objective_type || "",
        adGroupName: r.adgroup_name,
        rawStatus: r.ad_operation_status || "",
        brandName: "",
        format: isVideo ? "video" : "static",
        thumbnailUrl: r.video_cover_url || null,
        videoUrl: r.video_preview_url || null,
        playableVideoUrl: r.video_preview_url || null,
        nativeCurrency: r.advertiser_currency || null,
        sourceAccountId: r.advertiser_id ? String(r.advertiser_id) : null,
        previewUrl: r.video_preview_url || null,
        videoDuration: num(r.video_duration) || null,
        headline: "",
        body: r.ad_text || "",
        cta: "",
        landingUrl: r.ad_landing_page_url || "",
        spend: num(r.spend),
        impressions: num(r.impressions),
        clicks: num(r.clicks),
        linkClicks: num(r.clicks),
        conversions: num(r.conversion),
        conversionValue: num(r.total_purchase_value),
        landingPageViews: num(r.total_landing_page_view),
        hookViews: num(r.video_watched_2s),
        holdViews: num(r.video_watched_6s),
        completedViews: num(r.video_views_p100),
      };
    },
  },
};

const ADDITIVE = new Set(Object.values(PLATFORMS).flatMap((p) => p.metrics));

function num(v) {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

// Strip a "<connector>_" prefix from row keys, in case the API echoes
// prefixed field IDs.
function unprefixRow(row, connectorId) {
  const out = {};
  const p = `${connectorId}_`;
  for (const [k, v] of Object.entries(row)) out[k.startsWith(p) ? k.slice(p.length) : k] = v;
  return out;
}

// Merge raw rows (possibly from several date-range chunks) by ad_id, summing
// additive metrics and keeping the first non-empty value of each dimension.
export function mergeRows(rowSets, connectorId) {
  const byAd = new Map();
  for (const rows of rowSets) {
    for (const raw of rows) {
      const row = unprefixRow(raw, connectorId);
      const key = row.ad_id;
      if (!key) continue;
      const existing = byAd.get(key);
      if (!existing) {
        byAd.set(key, { ...row });
        continue;
      }
      for (const [k, v] of Object.entries(row)) {
        if (ADDITIVE.has(k)) existing[k] = num(existing[k]) + num(v);
        else if (!existing[k] && v) existing[k] = v;
      }
    }
  }
  return [...byAd.values()];
}

export const SUM_KEYS = [
  "spend", "impressions", "clicks", "linkClicks", "conversions", "conversionValue",
  "landingPageViews", "hookViews", "holdViews", "completedViews",
];

// Adds computed ratios. Kept separate so it can be re-run after ads are
// grouped into creatives or variants.
export function withRatios(ad) {
  const div = (a, b) => (b > 0 ? a / b : null);
  const isVideo = ad.format === "video";
  return {
    ...ad,
    ctr: div(ad.clicks, ad.impressions),
    linkCtr: div(ad.linkClicks, ad.impressions),
    cpm: ad.impressions > 0 ? (ad.spend / ad.impressions) * 1000 : null,
    cpc: div(ad.spend, ad.clicks),
    cpa: div(ad.spend, ad.conversions),
    cplv: div(ad.spend, ad.landingPageViews),
    cpv: isVideo ? div(ad.spend, ad.holdViews) : null,
    roas: ad.conversionValue > 0 ? div(ad.conversionValue, ad.spend) : null,
    hookRate: isVideo ? div(ad.hookViews, ad.impressions) : null,
    holdRate: isVideo ? div(ad.holdViews, ad.hookViews) : null,
  };
}

export function sumAds(ads) {
  const lead = ads.reduce((best, a) => (a.spend > best.spend ? a : best), ads[0]);
  const out = { ...lead, adCount: ads.length };
  for (const k of SUM_KEYS) out[k] = ads.reduce((s, a) => s + (a[k] || 0), 0);
  return withRatios(out);
}

const isTimeout = (err) => err.status === 504 || err.code === "UPSTREAM_JOB_TIMEOUT";

// One ads query for several accounts of one platform, optionally converting
// money to `currency`. On a timeout, splits the accounts in half and retries;
// a single account splits its date range instead.
async function queryAccounts(tmr, connectorId, accounts, dateRange, priority, currency) {
  const platform = PLATFORMS[connectorId];
  const body = {
    // The data endpoint expects connector-prefixed account IDs.
    accounts: accounts.map((a) => `${connectorId}_${a.id}`),
    dimensions: platform.dimensions,
    metrics: platform.metrics,
    filters: [{ fieldId: "impressions", operator: "greaterThan", value: "0" }],
    sort: [{ fieldId: "spend", direction: "desc" }],
  };
  if (currency) body.dataOptions = { currency };
  // Include paused and finished ads, not just active ones.
  if (connectorId === "fads") body.connectorReportOptions = { fads: { includeAllItems: true } };

  const run = async (b) => {
    if (accounts.length > 1) return [await tmr.runQuery({ ...b, dateRange }, { priority })];
    return tmr.runQuerySplitting(b, dateRange, { priority });
  };
  let rowSets;
  try {
    try {
      rowSets = await run(body);
    } catch (err) {
      // Fallback: if the API wants connector-prefixed field IDs, retry once
      // with them. mergeRows strips the prefix again.
      if (err.code !== "VALIDATION_FAILED") throw err;
      const pre = (ids) => ids.map((id) => `${connectorId}_${id}`);
      rowSets = await run({
        ...body,
        dimensions: pre(body.dimensions),
        metrics: pre(body.metrics),
        filters: [{ ...body.filters[0], fieldId: `${connectorId}_impressions` }],
        sort: [{ ...body.sort[0], fieldId: `${connectorId}_spend` }],
      });
    }
  } catch (err) {
    if (!isTimeout(err) || accounts.length < 2) throw err;
    const mid = Math.ceil(accounts.length / 2);
    const left = await queryAccounts(tmr, connectorId, accounts.slice(0, mid), dateRange, priority, currency);
    const right = await queryAccounts(tmr, connectorId, accounts.slice(mid), dateRange, priority, currency);
    return [...left, ...right];
  }
  const only = accounts.length === 1 ? accounts[0].id : null;
  return mergeRows(rowSets, connectorId).map((row) => {
    const n = platform.normalize(row);
    return { ...n, sourceAccountId: n.sourceAccountId || only };
  });
}

// The currency an account is fetched in: TMR_CURRENCY if forced, else the
// local currency of the one market in its name, else its own currency.
function baseCurrency(account) {
  if (process.env.TMR_CURRENCY) return process.env.TMR_CURRENCY;
  const m = marketsIn(account.name);
  return m.length === 1 ? MARKET_CURRENCY[m[0]] || null : null;
}

// Fetch every ad that delivered in the date range for several accounts of
// one platform, batched into as few queries as possible. Money ends up in
// each ad's market currency (MY ads in MYR, SG ads in SGD) even when the
// account bills in another currency. Returns Map(accountId -> ads).
export async function fetchAccountsAds(tmr, { connectorId, accounts, dateRange, priority = "high" }) {
  if (!PLATFORMS[connectorId]) throw new Error(`Unsupported connector: ${connectorId}`);
  const byId = new Map(accounts.map((a) => [String(a.id), a]));
  const result = new Map(accounts.map((a) => [String(a.id), []]));

  // Accounts fetched in the same currency go in one query.
  const groups = new Map();
  for (const a of accounts) {
    const cur = baseCurrency(a);
    if (!groups.has(cur)) groups.set(cur, []);
    groups.get(cur).push(a);
  }
  for (const [cur, accts] of groups) {
    const rows = await queryAccounts(tmr, connectorId, accts, dateRange, priority, cur);
    for (const n of rows) {
      const account = byId.get(String(n.sourceAccountId));
      if (!account) continue;
      result.get(String(account.id)).push(toAd(connectorId, account, { ...n, currency: cur || n.nativeCurrency || null }));
    }
  }
  if (process.env.TMR_CURRENCY) return result;

  // Ads whose market currency differs from what we fetched in (e.g. MY
  // campaigns in an SGD-billed regional account): fetch again converted.
  const needed = new Map(); // currency -> Set(accountId)
  for (const [id, ads] of result) {
    for (const ad of ads) {
      const want = MARKET_CURRENCY[ad.market];
      if (!want || want === ad.currency) continue;
      if (!needed.has(want)) needed.set(want, new Set());
      needed.get(want).add(id);
    }
  }
  for (const [cur, ids] of needed) {
    const accts = [...ids].map((id) => byId.get(id));
    const converted = new Map((await queryAccounts(tmr, connectorId, accts, dateRange, priority, cur)).map((n) => [n.adId, n]));
    for (const id of ids) {
      result.set(id, result.get(id).map((ad) => {
        if (MARKET_CURRENCY[ad.market] !== cur || ad.currency === cur) return ad;
        const c = converted.get(ad.adId);
        return c ? withRatios({ ...ad, spend: c.spend, conversionValue: c.conversionValue, currency: cur }) : ad;
      }));
    }
  }
  return result;
}

// One account (kept for callers and tests that need a single account).
export async function fetchAccountAds(tmr, { connectorId, account, dateRange, priority = "high" }) {
  const map = await fetchAccountsAds(tmr, { connectorId, accounts: [account], dateRange, priority });
  return map.get(String(account.id)) || [];
}

export function toAd(connectorId, account, normalized) {
  const accountName = (account.name || "").trim();
  const market = marketFor(normalized.campaignName, accountName);
  return withRatios({
    platform: connectorId,
    platformLabel: PLATFORMS[connectorId].label,
    accountId: account.id,
    accountName,
    ...normalized,
    currency: normalized.currency || normalized.nativeCurrency || null,
    market,
    goal: goalFor(normalized.campaignName, normalized.objective),
    status: statusFor(normalized.rawStatus),
  });
}
