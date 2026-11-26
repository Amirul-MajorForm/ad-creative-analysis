// Creative test results: totals per variant, the leader on the test's goal
// metric, and how confident we can be that the leader is really better.
import { GOALS } from "./classify.js";
import { sumAds } from "./platforms.js";

// The rate each goal metric is tested on: successes out of trials.
// Cost metrics also depend on price, so this is the closest standard test
// (two-proportion z-test), and the UI says so.
const RATE = {
  cpa: { success: "conversions", trials: "clicks", label: "conversion rate per click" },
  roas: { success: "conversions", trials: "clicks", label: "conversion rate per click" },
  cplv: { success: "landingPageViews", trials: "clicks", label: "landing page views per click" },
  cpc: { success: "clicks", trials: "impressions", label: "click-through rate" },
  cpv: { success: "holdViews", trials: "impressions", label: "view rate" },
  cpm: null,
};

// Standard normal CDF (Abramowitz and Stegun 7.1.26).
export function normCdf(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Confidence that the higher rate is really higher (one-sided).
export function twoProportion(s1, n1, s2, n2) {
  if (n1 <= 0 || n2 <= 0) return null;
  const p1 = s1 / n1;
  const p2 = s2 / n2;
  const p = (s1 + s2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return null;
  return normCdf(Math.abs(p1 - p2) / se);
}

// Trials per variant needed for 95% one-sided confidence at the observed gap.
function trialsNeeded(p1, p2) {
  const d = Math.abs(p1 - p2);
  if (!d) return Infinity;
  return Math.ceil((1.645 ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / (d * d));
}

const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

// test: { goal, startDate, endDate, variants: [{ label, adKeys }] }
// adsByKey: Map of "platform:account:adId" -> ad within the test dates
export function computeResults(test, adsByKey, today = new Date().toISOString().slice(0, 10)) {
  const goal = GOALS[test.goal] ? test.goal : "cpa";
  const meta = GOALS[goal];
  const variants = test.variants.map((v) => {
    const ads = v.adKeys.map((k) => adsByKey.get(k)).filter(Boolean);
    const total = ads.length ? sumAds(ads) : null;
    return { label: v.label, adKeys: v.adKeys, found: ads.length, total, value: total ? total[goal] : null };
  });

  const scored = variants.filter((v) => v.value != null && v.total.spend > 0);
  let leader = null;
  let runnerUp = null;
  if (scored.length >= 2) {
    const sorted = [...scored].sort((a, b) => (meta.lowerIsBetter ? a.value - b.value : b.value - a.value));
    [leader, runnerUp] = sorted;
  }

  let confidence = null;
  let daysMore = null;
  const rate = RATE[goal];
  if (leader && rate) {
    const s1 = leader.total[rate.success], n1 = leader.total[rate.trials];
    const s2 = runnerUp.total[rate.success], n2 = runnerUp.total[rate.trials];
    confidence = twoProportion(s1, n1, s2, n2);
    const end = test.endDate < today ? test.endDate : today;
    const elapsed = Math.max(1, days(test.startDate, end));
    if (confidence != null && confidence < 0.95 && n1 > 0 && n2 > 0) {
      const need = trialsNeeded(s1 / n1, s2 / n2);
      const perDay = Math.min(n1, n2) / elapsed;
      if (Number.isFinite(need) && perDay > 0) daysMore = Math.max(1, Math.ceil((need - Math.min(n1, n2)) / perDay));
    }
  }

  const gap = leader && runnerUp && runnerUp.value
    ? Math.abs(leader.value - runnerUp.value) / runnerUp.value
    : null;
  const totalDays = days(test.startDate, test.endDate);
  const elapsedDays = Math.min(totalDays, Math.max(0, days(test.startDate, today < test.endDate ? today : test.endDate)));
  const spent = variants.reduce((s, v) => s + (v.total?.spend || 0), 0);

  return {
    goal,
    variants,
    leader: leader?.label || null,
    gap,
    confidence,
    conclusive: confidence != null && confidence >= 0.95,
    daysMore,
    rateLabel: rate?.label || null,
    elapsedDays,
    totalDays,
    spent,
  };
}
