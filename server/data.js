// Data access shared by the routes: clients, ads per account (cached), and
// the homepage's top and bottom ads per market (built in the background).
import { TmrClient } from "./tmr.js";
import { fetchAccountsAds } from "./platforms.js";
import { buildClients } from "./clients.js";
import { getCached, setCached } from "./cache.js";
import { GOALS, MARKET_CURRENCY, MIN_SPEND, campaignTypeFor } from "./classify.js";
import { DEMO_ACCOUNTS, DEMO_TMR_CLIENTS, DEMO_CLIENT_ACCOUNTS, demoAccountAds } from "./demo.js";

export const DEMO = process.env.DEMO_MODE === "1" || !process.env.TMR_API_KEY;
const tmr = DEMO ? null : new TmrClient({ apiKey: process.env.TMR_API_KEY, teamId: process.env.TMR_TEAM_ID });

export const today = () => new Date().toISOString().slice(0, 10);
export const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

// ---------- clients ----------
let clientsMemo = null;
export async function getClients({ refresh = false } = {}) {
  if (clientsMemo && !refresh && Date.now() - clientsMemo.at < 3600_000) return clientsMemo.value;
  let accounts, tmrClients;
  if (DEMO) {
    accounts = DEMO_ACCOUNTS;
    tmrClients = DEMO_TMR_CLIENTS;
  } else {
    const cached = refresh ? null : await getCached("tmr:accounts-clients");
    if (cached) ({ accounts, tmrClients } = cached.value);
    else {
      accounts = await tmr.listAllAccounts();
      const list = await tmr.listClients().catch((err) => {
        console.warn("TMR clients:", err.message);
        return [];
      });
      tmrClients = [];
      for (const c of list.filter((c) => c.status !== "archived")) {
        const accts = await tmr.listClientAccounts(c.id).catch(() => []);
        tmrClients.push({ id: c.id, name: c.name, accounts: accts });
      }
      await setCached("tmr:accounts-clients", { accounts, tmrClients });
    }
  }
  // In live mode, a "Demo client" with sample data sits after the real ones
  // (SHOW_DEMO_CLIENT=0 hides it).
  const demoClient = !DEMO && process.env.SHOW_DEMO_CLIENT !== "0" ? DEMO_CLIENT_ACCOUNTS : null;
  const value = await buildClients(accounts, tmrClients, { demo: DEMO, demoClient });
  clientsMemo = { at: Date.now(), value };
  return value;
}

export async function getClient(id) {
  return (await getClients()).find((c) => c.id === id) || null;
}

// ---------- ads ----------
// Accounts per TMR query. Bigger batches mean fewer queries (TMR allows 15 a
// minute); a batch that times out is split in half automatically.
const BATCH = Number(process.env.TMR_BATCH_ACCOUNTS) || 8;
const adsKey = (account, range) => `ads:v3:${account.connectorId}:${account.id}:${range.startDate}:${range.endDate}`;

// Loads ads for many accounts: cached ones straight away, the rest in
// batches per platform. Calls onAccount(account, { ads, fetchedAt }) or
// onAccount(account, { error }) as each account is ready, and onBatch(accounts)
// before each TMR query.
const inflight = new Map(); // adsKey -> Promise of { ads, fetchedAt } or { error }

export async function getAccountsAds(accounts, range, { refresh = false, priority = "high", onAccount: emit = () => {}, onBatch = () => {} } = {}) {
  // Campaign type is worked out on the way out, so cached ads pick up rule changes.
  const onAccount = (a, r) => emit(a, r.ads ? { ...r, ads: r.ads.map(withCampaignType) } : r);
  const todo = [];
  const waiting = [];
  for (const account of accounts) {
    const key = adsKey(account, range);
    // Another request is already fetching this account: wait for it.
    if (inflight.has(key)) {
      waiting.push(inflight.get(key).then((r) => onAccount(account, r)));
      continue;
    }
    const cached = refresh ? null : await getCached(key);
    if (cached) onAccount(account, { ads: cached.value, fetchedAt: cached.savedAt });
    else todo.push(account);
  }
  const settle = new Map();
  for (const a of todo) {
    let resolve;
    inflight.set(adsKey(a, range), new Promise((r) => (resolve = r)));
    settle.set(a, (r) => {
      inflight.delete(adsKey(a, range));
      resolve(r);
      onAccount(a, r);
    });
  }
  const byPlatform = new Map();
  for (const a of todo) {
    // Sample-data accounts are never mixed into a real TMR query.
    const k = `${a.connectorId}${a.demo ? ":demo" : ""}`;
    if (!byPlatform.has(k)) byPlatform.set(k, []);
    byPlatform.get(k).push(a);
  }
  for (const [k, list] of byPlatform) {
    const connectorId = k.split(":")[0];
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = list.slice(i, i + BATCH);
      onBatch(batch);
      try {
        const map = DEMO || batch[0].demo
          ? new Map(batch.map((a) => [String(a.id), demoAccountAds(a, range)]))
          : await fetchAccountsAds(tmr, { connectorId, accounts: batch, dateRange: range, priority });
        for (const account of batch) {
          const entry = await setCached(adsKey(account, range), map.get(String(account.id)) || []);
          settle.get(account)({ ads: entry.value, fetchedAt: entry.savedAt });
        }
      } catch (err) {
        for (const account of batch) settle.get(account)({ error: err.message });
      }
    }
  }
  await Promise.all(waiting);
}

function withCampaignType(ad) {
  return { ...ad, campaignType: campaignTypeFor(ad.campaignName, ad.accountName, ad.objective) };
}

// Returns { ads, fetchedAt } for one account and date range.
export async function getAccountAds(account, range, opts = {}) {
  let out = null;
  await getAccountsAds([account], range, { ...opts, onAccount: (_a, r) => (out = r) });
  if (out?.error) throw new Error(out.error);
  return out;
}

// ---------- homepage: top and bottom ads per market ----------
const median = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

export function minSpendFor(market) {
  const cur = MARKET_CURRENCY[market] || "SGD";
  if (cur === "SGD" && Number(process.env.HOME_MIN_SPEND)) return { currency: cur, amount: Number(process.env.HOME_MIN_SPEND) };
  return { currency: cur, amount: MIN_SPEND[cur] ?? 200 };
}

export function rankAds(ads, market) {
  const min = minSpendFor(market).amount;
  // Compare each ad with the median of its own account and goal metric, so
  // clients with different goals compare fairly.
  const pool = ads.filter((a) => a.market === market && a.spend >= (a.currency === minSpendFor(market).currency ? min : MIN_SPEND[a.currency] ?? min) && a[a.goal] != null);
  const groups = new Map();
  for (const a of pool) {
    const k = `${a.platform}:${a.accountId}:${a.goal}:${a.currency}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const scored = [];
  for (const group of groups.values()) {
    if (group.length < 3) continue; // too few ads to say what "normal" is
    const med = median(group.map((a) => a[a.goal]));
    if (!med) continue;
    for (const a of group) {
      const v = a[a.goal];
      const lower = GOALS[a.goal].lowerIsBetter;
      if (!v && lower) continue;
      const score = lower ? med / v : v / med; // >1 = better than median
      scored.push({ ...a, median: med, score, delta: lower ? (v - med) / med : (v - med) / med });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 3);
  const bottom = scored.slice(-3).reverse().filter((a) => !top.includes(a));
  return { top, bottom, considered: scored.length };
}

const homeJobs = new Map();

// Returns { status: "ready", ... } or { status: "loading", done, total }.
export async function getHome(market, range, type = "") {
  const key = `home:v4:${market}:${type || "all"}:${range.startDate}:${range.endDate}`;
  const cached = await getCached(key);
  if (cached) return { status: "ready", asOf: cached.savedAt, ...cached.value };
  let job = homeJobs.get(key);
  if (!job) {
    job = { done: 0, total: 0, error: null };
    homeJobs.set(key, job);
    buildHome(market, range, key, job, type).finally(() => homeJobs.delete(key));
  }
  return { status: "loading", done: job.done, total: job.total };
}

async function buildHome(market, range, key, job, type) {
  try {
    const clients = await getClients();
    // Accounts named for this market, plus ones with no market in their name
    // (multi-market accounts whose campaigns may target it).
    const accounts = clients.filter((c) => DEMO || !c.demo).flatMap((c) =>
      c.accounts.filter((a) => !a.markets.length || a.markets.includes(market)).map((a) => ({ ...a, clientName: c.name, clientId: c.id, accent: c.accent }))
    );
    job.total = accounts.length;
    const all = [];
    await getAccountsAds(accounts, range, {
      priority: "low",
      onAccount: (account, r) => {
        if (r.error) console.warn(`home ${account.name}: ${r.error}`);
        else all.push(...r.ads.map((a) => ({ ...a, clientName: account.clientName, clientId: account.clientId })));
        job.done++;
      },
    });
    const ranked = rankAds(type ? all.filter((a) => a.campaignType === type) : all, market);
    await setCached(key, { ...ranked, accounts: accounts.length });
  } catch (err) {
    console.error("home:", err.message);
  }
}

// Markets that appear across all clients' account names.
export async function knownMarkets() {
  const clients = await getClients();
  const set = new Set(clients.filter((c) => DEMO || !c.demo).flatMap((c) => c.accounts.flatMap((a) => a.markets)));
  return [...set].sort();
}
