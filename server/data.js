// Data access shared by the routes: clients, ads per account (cached), and
// the homepage's top and bottom ads per market (built in the background).
import { TmrClient } from "./tmr.js";
import { fetchAccountAds } from "./platforms.js";
import { buildClients } from "./clients.js";
import { getCached, setCached } from "./cache.js";
import { GOALS, MARKET_CURRENCY, MIN_SPEND } from "./classify.js";
import { DEMO_ACCOUNTS, DEMO_TMR_CLIENTS, demoAccountAds } from "./demo.js";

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
  const value = await buildClients(accounts, tmrClients, { demo: DEMO });
  clientsMemo = { at: Date.now(), value };
  return value;
}

export async function getClient(id) {
  return (await getClients()).find((c) => c.id === id) || null;
}

// ---------- ads ----------
// Returns { ads, fetchedAt } for one account and date range.
export async function getAccountAds(account, range, { refresh = false, priority = "high" } = {}) {
  const key = `ads:v3:${account.connectorId}:${account.id}:${range.startDate}:${range.endDate}`;
  const cached = refresh ? null : await getCached(key);
  if (cached) return { ads: cached.value, fetchedAt: cached.savedAt };
  const ads = DEMO
    ? demoAccountAds(account, range)
    : await fetchAccountAds(tmr, { connectorId: account.connectorId, account, dateRange: range, priority });
  const entry = await setCached(key, ads);
  return { ads, fetchedAt: entry.savedAt };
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
export async function getHome(market, range) {
  const key = `home:v3:${market}:${range.startDate}:${range.endDate}`;
  const cached = await getCached(key);
  if (cached) return { status: "ready", asOf: cached.savedAt, ...cached.value };
  let job = homeJobs.get(key);
  if (!job) {
    job = { done: 0, total: 0, error: null };
    homeJobs.set(key, job);
    buildHome(market, range, key, job).finally(() => homeJobs.delete(key));
  }
  return { status: "loading", done: job.done, total: job.total };
}

async function buildHome(market, range, key, job) {
  try {
    const clients = await getClients();
    // Accounts named for this market, plus ones with no market in their name
    // (multi-market accounts whose campaigns may target it).
    const accounts = clients.flatMap((c) =>
      c.accounts.filter((a) => !a.markets.length || a.markets.includes(market)).map((a) => ({ ...a, clientName: c.name, clientId: c.id, accent: c.accent }))
    );
    job.total = accounts.length;
    const all = [];
    for (const account of accounts) {
      try {
        const { ads } = await getAccountAds(account, range, { priority: "low" });
        all.push(...ads.map((a) => ({ ...a, clientName: account.clientName, clientId: account.clientId })));
      } catch (err) {
        console.warn(`home ${account.name}: ${err.message}`);
      }
      job.done++;
    }
    const ranked = rankAds(all, market);
    await setCached(key, { ...ranked, accounts: accounts.length });
  } catch (err) {
    console.error("home:", err.message);
  }
}

// Markets that appear across all clients' account names.
export async function knownMarkets() {
  const clients = await getClients();
  const set = new Set(clients.flatMap((c) => c.accounts.flatMap((a) => a.markets)));
  return [...set].sort();
}
