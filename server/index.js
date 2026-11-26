import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sumAds } from "./platforms.js";
import { GOALS } from "./classify.js";
import { DEMO, getClients, getClient, getAccountAds, getAccountsAds, getHome, knownMarkets, today, daysAgo, minSpendFor } from "./data.js";
import { createStore, newId } from "./store.js";
import { computeResults } from "./experiments.js";
import { analyzeCreatives, analyzeTest, claudeConfigured } from "./analysis.js";
import { runRoast, OBJECTIVES } from "./roast.js";
import { cannedRoast, cannedStrategy, cannedTestRead } from "./canned.js";
import { startJob, getJob, cancelJob, publicJob, listJobs } from "./jobs.js";
import { saveUpload, framesFromUpload, ffmpegWorks, makeDemoVideo } from "./media.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const CURRENCY = process.env.TMR_CURRENCY || null;
const store = createStore();

// Every ad the server has loaded, keyed "platform:accountId:adId". Analysis
// only accepts keys from here, so the browser can never make the server
// fetch arbitrary URLs.
const adIndex = new Map();
const adSource = new Map(); // adKey -> { account, range }, to refresh expired video links
const adKey = (a) => `${a.platform}:${a.accountId}:${a.adId}`;
const remember = (ads, account, range) =>
  ads.forEach((a) => {
    adIndex.set(adKey(a), a);
    if (account && range) adSource.set(adKey(a), { account, range });
  });

// Platform video links are signed and expire (TikTok's within hours). When
// one fails, re-fetch that account's ads from TMR for a fresh link.
const lastRefresh = new Map();
async function freshVideoUrl(key) {
  const src = adSource.get(key);
  if (!src) return null;
  const rk = `${src.account.connectorId}:${src.account.id}:${src.range.startDate}:${src.range.endDate}`;
  if (Date.now() - (lastRefresh.get(rk) || 0) > 120000) {
    lastRefresh.set(rk, Date.now());
    const { ads } = await getAccountAds(src.account, src.range, { refresh: true });
    remember(ads, src.account, src.range);
  }
  return adIndex.get(key)?.playableVideoUrl || null;
}

const VIDEO_HOSTS = /(^|\.)(fbcdn\.net|tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|byteoversea\.com|ibyteimg\.com|tiktokv\.com|akamaized\.net)$/;
function videoUrlAllowed(url) {
  if (url?.startsWith("/demo/")) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && VIDEO_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

const app = express();
app.use(/^(?!\/api\/uploads).*/, express.json({ limit: "1mb" }));

// Health check for Railway, before the password check so the platform can reach it.
app.get("/healthz", (_req, res) => res.json({ ok: true }));

// Optional shared-password protection for when the dashboard is deployed.
if (process.env.DASHBOARD_PASSWORD) {
  app.use((req, res, next) => {
    const [scheme, encoded] = (req.headers.authorization || "").split(" ");
    const pass = scheme === "Basic" ? Buffer.from(encoded || "", "base64").toString().split(":").slice(1).join(":") : "";
    if (pass === process.env.DASHBOARD_PASSWORD) return next();
    res.set("WWW-Authenticate", 'Basic realm="MajorCanvas"').status(401).send("Authentication required");
  });
}

app.use(express.static(path.join(here, "..", "public")));
// Sample clip for demo video ads (demo mode and the Demo client).
app.get("/demo/sample.mp4", async (_req, res) => {
  const file = await makeDemoVideo();
  file ? res.sendFile(file) : res.status(404).end();
});
app.get("/vendor/marked.min.js", (_req, res) => res.sendFile(path.join(here, "..", "node_modules/marked/marked.min.js")));
app.get("/vendor/purify.min.js", (_req, res) => res.sendFile(path.join(here, "..", "node_modules/dompurify/dist/purify.min.js")));

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
function rangeFrom(q) {
  const startDate = String(q.start || `${today().slice(0, 4)}-01-01`);
  let endDate = String(q.end || today());
  if (!isDate(startDate) || !isDate(endDate) || startDate > endDate) return null;
  if (endDate > today()) endDate = today();
  return { startDate, endDate };
}
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error(`${req.method} ${req.path}:`, err.message);
    if (!res.headersSent) res.status(502).json({ error: err.message });
    else res.end();
  });

app.get("/api/config", wrap(async (_req, res) => {
  res.json({
    demo: DEMO,
    // Demo data always has pre-written results, even with no Claude key.
    claudeEnabled: claudeConfigured() || DEMO,
    currency: CURRENCY,
    storage: store.kind,
    today: today(),
    goals: GOALS,
    video: await ffmpegWorks(),
    roastObjectives: OBJECTIVES,
  });
}));

app.get("/api/clients", wrap(async (req, res) => {
  res.json({ clients: await getClients({ refresh: !!req.query.refresh }), markets: await knownMarkets() });
}));

// Streams NDJSON: one line per account as it loads, so the page can show
// progress while queries are paced to the TMR rate limit.
app.get("/api/ads", wrap(async (req, res) => {
  const client = await getClient(String(req.query.client || ""));
  if (!client) return res.status(404).json({ error: "Unknown client" });
  const range = rangeFrom(req.query);
  if (!range) return res.status(400).json({ error: "start and end must be YYYY-MM-DD" });

  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-store");
  const send = (obj) => res.write(JSON.stringify(obj) + "\n");
  let aborted = false;
  res.on("close", () => (aborted = true));

  send({ type: "start", total: client.accounts.length, range });
  await getAccountsAds(client.accounts, range, {
    refresh: !!req.query.refresh,
    onBatch: (batch) => {
      if (!aborted) send({ type: "progress", account: batch.length > 1 ? `${batch[0].name} and ${batch.length - 1} more` : batch[0].name, platform: batch[0].connectorId });
    },
    onAccount: (account, r) => {
      if (r.error) {
        console.error(`ads ${account.connectorId}:${account.id}:`, r.error);
        if (!aborted) send({ type: "error", account: account.name, platform: account.connectorId, error: r.error });
        return;
      }
      remember(r.ads, account, range);
      if (!aborted) send({ type: "ads", account: account.name, accountId: account.id, platform: account.connectorId, fetchedAt: r.fetchedAt, ads: r.ads });
    },
  });
  send({ type: "done" });
  res.end();
}));

app.get("/api/home", wrap(async (req, res) => {
  const market = String(req.query.market || "SG").toUpperCase();
  const days = Math.min(400, Math.max(1, Number(req.query.days) || 30));
  const range =
    req.query.period === "ytd" ? { startDate: `${today().slice(0, 4)}-01-01`, endDate: today() }
    : req.query.period === "month" ? { startDate: `${today().slice(0, 7)}-01`, endDate: today() }
    : { startDate: daysAgo(days - 1), endDate: today() };
  const type = ["brand", "ecom"].includes(req.query.type) ? req.query.type : "";
  const result = await getHome(market, range, type);
  if (result.status === "ready") {
    const clients = await getClients();
    for (const a of [...result.top, ...result.bottom]) {
      const account = clients.flatMap((c) => c.accounts).find((x) => x.connectorId === a.platform && x.id === a.accountId);
      remember([a], account, range);
    }
  }
  const min = minSpendFor(market);
  res.json({ market, type, range, minSpend: min.amount, currency: min.currency, ...result });
}));

// ---------- creative tests ----------
function cleanVariants(variants) {
  if (!Array.isArray(variants)) return null;
  const out = variants
    .map((v) => ({
      label: String(v.label || "").slice(0, 60).trim(),
      adKeys: Array.isArray(v.adKeys) ? v.adKeys.map(String).filter((k) => /^\w+:[\w-]+:[\w-]+$/.test(k)).slice(0, 50) : [],
      name: String(v.name || "").slice(0, 200),
      thumbnailUrl: typeof v.thumbnailUrl === "string" && /^https?:|^data:image\//.test(v.thumbnailUrl) ? v.thumbnailUrl.slice(0, 4000) : null,
      platform: String(v.platform || ""),
      format: String(v.format || ""),
    }))
    .filter((v) => v.label && v.adKeys.length);
  return out;
}

function validTest(body, existing = {}) {
  const t = { ...existing };
  if (body.name !== undefined) t.name = String(body.name).slice(0, 160).trim();
  if (body.variable !== undefined) t.variable = String(body.variable).slice(0, 40);
  if (body.hypothesis !== undefined) t.hypothesis = String(body.hypothesis).slice(0, 2000);
  if (body.goal !== undefined) t.goal = GOALS[body.goal] ? body.goal : "cpa";
  if (body.startDate !== undefined) t.startDate = isDate(body.startDate) ? body.startDate : null;
  if (body.endDate !== undefined) t.endDate = isDate(body.endDate) ? body.endDate : null;
  if (body.budget !== undefined) t.budget = Number(body.budget) > 0 ? Number(body.budget) : null;
  if (body.status !== undefined) t.status = body.status === "ended" ? "ended" : "live";
  if (body.winner !== undefined) t.winner = body.winner ? String(body.winner).slice(0, 60) : null;
  if (body.variants !== undefined) t.variants = cleanVariants(body.variants);
  if (!t.name) return { error: "Give the test a name" };
  if (!t.startDate || !t.endDate || t.startDate > t.endDate) return { error: "Pick a start date before the end date" };
  if (!t.variants || t.variants.length < 2) return { error: "A test needs at least 2 variants" };
  return { test: t };
}

app.get("/api/tests", wrap(async (req, res) => {
  const tests = await store.list("tests", req.query.client ? String(req.query.client) : undefined);
  tests.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  res.json({ tests });
}));

app.post("/api/tests", wrap(async (req, res) => {
  const client = await getClient(String(req.body.clientId || ""));
  if (!client) return res.status(400).json({ error: "Unknown client" });
  const { test, error } = validTest(req.body);
  if (error) return res.status(400).json({ error });
  const now = new Date().toISOString();
  const saved = await store.put("tests", { ...test, id: newId(), clientId: client.id, status: test.status || "live", createdAt: now, updatedAt: now });
  res.status(201).json({ test: saved });
}));

app.patch("/api/tests/:id", wrap(async (req, res) => {
  const existing = await store.get("tests", req.params.id);
  if (!existing) return res.status(404).json({ error: "Test not found" });
  const { test, error } = validTest(req.body, existing);
  if (error) return res.status(400).json({ error });
  if (req.body.status === "ended" && !existing.endedAt) test.endedAt = new Date().toISOString();
  res.json({ test: await store.put("tests", { ...test, updatedAt: new Date().toISOString() }) });
}));

app.delete("/api/tests/:id", wrap(async (req, res) => {
  await store.remove("tests", req.params.id);
  res.json({ ok: true });
}));

// Loads the test's ads over the test dates and computes the result.
async function testResults(test, { refresh = false } = {}) {
  const client = await getClient(test.clientId);
  if (!client) throw new Error("This test's client no longer exists");
  const keys = test.variants.flatMap((v) => v.adKeys);
  const accountKeys = new Set(keys.map((k) => k.split(":").slice(0, 2).join(":")));
  const accounts = client.accounts.filter((a) => accountKeys.has(`${a.connectorId}:${a.id}`));
  const end = test.endDate < today() ? test.endDate : today();
  const adsByKey = new Map();
  if (test.startDate <= end) {
    for (const account of accounts) {
      const r = { startDate: test.startDate, endDate: end };
      const { ads } = await getAccountAds(account, r, { refresh });
      remember(ads, account, r);
      for (const a of ads) adsByKey.set(adKey(a), a);
    }
  }
  return { results: computeResults(test, adsByKey), adsByKey };
}

app.get("/api/tests/:id/results", wrap(async (req, res) => {
  const test = await store.get("tests", req.params.id);
  if (!test) return res.status(404).json({ error: "Test not found" });
  const { results } = await testResults(test, { refresh: !!req.query.refresh });
  res.json({ results });
}));

// ---------- video playback ----------
// Streams an ad's video through this server: no third-party Referer for the
// platform CDN to reject, byte ranges for seeking, and a fresh link from TMR
// when the old one has expired. Only videos of loaded ads can be streamed.
async function fetchVideo(url, range) {
  const abs = url.startsWith("/") ? `http://127.0.0.1:${PORT}${url}` : url;
  return fetch(abs, {
    headers: { ...(range ? { Range: range } : {}), "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", Accept: "video/*,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(30000),
  });
}

app.get("/api/video", async (req, res) => {
  const key = String(req.query.k || "");
  const ad = adIndex.get(key);
  if (!ad?.playableVideoUrl) return res.status(404).json({ error: "Video not found. Reload the page to load it again." });
  let url = ad.playableVideoUrl;
  if (!videoUrlAllowed(url)) return res.status(400).json({ error: "Unsupported video host" });
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  try {
    let up = await fetchVideo(url, req.headers.range);
    if ([401, 403, 404, 410].includes(up.status)) {
      console.warn(`video ${key}: platform returned ${up.status}, fetching a fresh link`);
      const fresh = await freshVideoUrl(key);
      if (fresh && fresh !== url && videoUrlAllowed(fresh)) {
        url = fresh;
        up = await fetchVideo(url, req.headers.range);
      }
    }
    if (!up.ok && up.status !== 206) {
      console.warn(`video ${key}: platform returned ${up.status}`);
      return res.status(502).json({ error: `The platform refused the video (HTTP ${up.status}). Try Refresh.` });
    }
    res.status(up.status);
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"]) {
      const v = up.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!up.headers.get("content-type")?.startsWith("video/")) res.setHeader("Content-Type", "video/mp4");
    if (!up.headers.get("accept-ranges")) res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=600");
    const { Readable } = await import("node:stream");
    Readable.fromWeb(up.body).on("error", () => res.end()).pipe(res);
  } catch (err) {
    if (controller.signal.aborted) return;
    console.warn(`video ${key}: ${err.message}`);
    if (!res.headersSent) res.status(502).json({ error: "Couldn't load the video from the platform. Try Refresh." });
    else res.end();
  }
});

// ---------- Claude work (runs as background jobs) ----------
async function saveReport(fields) {
  return store.put("reports", { id: newId(), createdAt: new Date().toISOString(), ...fields });
}
const needClaude = (res) => {
  if (claudeConfigured()) return false;
  res.status(400).json({ error: "Set ANTHROPIC_API_KEY to turn on Claude analysis" });
  return true;
};
// Demo clients get pre-written results (no Claude calls) unless
// DEMO_LIVE_CLAUDE=1 asks for live Claude on demo data.
const useCanned = (client) => !!client?.demo && !(process.env.DEMO_LIVE_CLAUDE === "1" && claudeConfigured());
const marketOf = (m) => (typeof m === "string" && /^[A-Z]{2,5}$/.test(m) ? m : null);
const resolveGroup = (keys) => (Array.isArray(keys) ? keys.map((k) => adIndex.get(String(k))).filter(Boolean) : []);

// Body: { clientId, creatives: [[adKey, ...], ...], notes?, market? }
app.post("/api/analyze", wrap(async (req, res) => {
  const client = await getClient(String(req.body?.clientId || ""));
  const canned = useCanned(client);
  if (!canned && needClaude(res)) return;
  const market = marketOf(req.body?.market);
  const groups = Array.isArray(req.body?.creatives) ? req.body.creatives.slice(0, 60) : [];
  const creatives = groups
    .map(resolveGroup)
    .filter((g) => g.length)
    .map((g) => {
      const c = sumAds(g);
      const k = adKey(g.reduce((b, a) => (a.spend > b.spend ? a : b)));
      return { ...c, refreshVideoUrl: () => freshVideoUrl(k) };
    })
    .filter((c) => !market || c.market === market)
    .sort((a, b) => b.spend - a.spend);
  if (!creatives.length) return res.status(400).json({ error: "No loaded creatives selected. Reload the ads and try again." });
  const notes = typeof req.body.notes === "string" ? req.body.notes.slice(0, 4000) : "";
  const title = `${client?.name || "Creatives"}${market ? ` ${market}` : ""}: ${creatives.length} creatives`;
  const job = startJob({
    kind: "strategy",
    clientId: client?.id || "",
    market,
    title,
    run: async (j) => {
      const meta = canned
        ? await cannedStrategy(creatives, { market, notes }, j)
        : await analyzeCreatives(creatives, { notes, market, signal: j.controller.signal, onText: (t) => j.append(t) });
      j.model = meta.model;
    },
    onDone: async (j) => {
      const r = await saveReport({
        clientId: j.clientId, kind: "strategy", market, title, notes, model: j.model, markdown: j.text,
        creativeCount: creatives.length, spend: creatives.reduce((s, c) => s + c.spend, 0),
        currency: [...new Set(creatives.map((c) => c.currency))].length === 1 ? creatives[0].currency : null,
      });
      j.reportId = r.id;
    },
  });
  res.status(202).json({ job: publicJob(job) });
}));

app.post("/api/tests/:id/analyze", wrap(async (req, res) => {
  const test = await store.get("tests", req.params.id);
  if (!test) return res.status(404).json({ error: "Test not found" });
  const canned = useCanned(await getClient(test.clientId));
  if (!canned && needClaude(res)) return;
  const { results } = await testResults(test);
  const variantAds = results.variants.filter((v) => v.total).map((v) => ({ ...v.total, variantLabel: v.label, goal: results.goal }));
  if (variantAds.length < 2) return res.status(400).json({ error: "Not enough data in the test dates yet" });
  const notes = typeof req.body?.notes === "string" ? req.body.notes.slice(0, 4000) : "";
  const title = `Test read: ${test.name}`;
  const job = startJob({
    kind: "test",
    clientId: test.clientId,
    title,
    run: async (j) => {
      const meta = canned ? await cannedTestRead(test, results, variantAds, j) : await analyzeTest(test, results, variantAds, { notes, signal: j.controller.signal, onText: (t) => j.append(t) });
      j.model = meta.model;
    },
    onDone: async (j) => {
      const r = await saveReport({ clientId: test.clientId, kind: "test", testId: test.id, title, model: j.model, markdown: j.text });
      j.reportId = r.id;
    },
  });
  res.status(202).json({ job: publicJob(job) });
}));

// ROAST. Body: { clientId, market?, creatives: [{ adKeys: [...], uploadId? }], objective, audience, brand, focus }
app.post("/api/roast", wrap(async (req, res) => {
  const roastClient = await getClient(String(req.body?.clientId || ""));
  const canned = useCanned(roastClient);
  if (!canned && needClaude(res)) return;
  const list = Array.isArray(req.body?.creatives) ? req.body.creatives.slice(0, 5) : [];
  const creatives = list
    .map((c) => {
      const ads = resolveGroup(c?.adKeys);
      if (!ads.length) return null;
      const lead = ads.reduce((b, a) => (a.spend > b.spend ? a : b));
      const sum = sumAds(ads);
      const uploadId = typeof c.uploadId === "string" ? c.uploadId : null;
      const leadKey = adKey(lead);
      return { ...sum, playableVideoUrl: lead.playableVideoUrl, thumbnailUrl: lead.thumbnailUrl, _key: leadKey, adKeys: ads.map(adKey), uploadId, refreshVideoUrl: () => freshVideoUrl(leadKey) };
    })
    .filter(Boolean);
  if (!creatives.length) return res.status(400).json({ error: "Pick 1 to 5 loaded creatives." });
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n).trim() : "");
  const client = await getClient(String(req.body.clientId || ""));
  const market = marketOf(req.body.market) || (new Set(creatives.map((c) => c.market)).size === 1 ? creatives[0].market : null);
  const ctx = {
    objective: OBJECTIVES.includes(req.body.objective) ? req.body.objective : "",
    audience: str(req.body.audience, 600),
    brand: str(req.body.brand, 120) || client?.name || "",
    focus: str(req.body.focus, 600),
    market,
    platforms: [...new Set(creatives.map((c) => c.platformLabel))],
  };
  const title = creatives.length === 1 ? `ROAST: ${creatives[0].adName}` : `ROAST ${creatives.length >= 2 && creatives.length <= 3 ? "comparison" : "batch"}: ${creatives.length} creatives`;
  const job = startJob({
    kind: "roast",
    clientId: client?.id || "",
    market,
    title,
    run: (j) => (canned ? cannedRoast(creatives, ctx, j) : runRoast(creatives, ctx, j)),
    onDone: async (j) => {
      const r = await saveReport({ clientId: j.clientId, kind: "roast", market, title, roast: j.result, creativeKeys: creatives.map((c) => c._key) });
      j.reportId = r.id;
    },
  });
  res.status(202).json({ job: publicJob(job) });
}));

// Latest ROAST score per creative, for the badges on cards.
app.get("/api/roast-scores", wrap(async (req, res) => {
  const reports = await store.list("reports", req.query.client ? String(req.query.client) : undefined);
  const scores = {};
  for (const r of reports.filter((x) => x.kind === "roast" && x.roast).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const { mode, creatives, items, compare } = r.roast;
    creatives.forEach((c, i) => {
      const score = mode === "compare" ? compare.creatives[i]?.overall_score : items[i]?.roast_score;
      if (score == null) return;
      for (const k of c.adKeys || [c.key]) scores[k] = { score, reportId: r.id, at: r.createdAt };
    });
  }
  res.json({ scores });
}));

// Video upload for creatives without a downloadable file (max 200MB).
app.post("/api/uploads", express.raw({ type: () => true, limit: "200mb" }), wrap(async (req, res) => {
  if (!req.body?.length) return res.status(400).json({ error: "Empty upload" });
  const uploadId = await saveUpload(req.body);
  const { frames, duration } = await framesFromUpload(uploadId, 1).catch(() => ({ frames: null }));
  if (!frames) return res.status(400).json({ error: "That file isn't a video ffmpeg can read." });
  res.json({ uploadId, duration });
}));

app.get("/api/jobs", wrap(async (req, res) => {
  res.json({ jobs: listJobs(req.query.client ? String(req.query.client) : undefined).map((j) => publicJob(j, j.text.length)) });
}));
app.get("/api/jobs/:id", (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "This analysis is no longer running. Finished ones are in Saved reports." });
  res.json({ job: publicJob(job, Math.max(0, Number(req.query.offset) || 0)) });
});
app.post("/api/jobs/:id/cancel", (req, res) => {
  res.json({ cancelled: cancelJob(req.params.id) });
});

app.get("/api/reports", wrap(async (req, res) => {
  const reports = await store.list("reports", req.query.client ? String(req.query.client) : undefined);
  reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ reports });
}));

app.delete("/api/reports/:id", wrap(async (req, res) => {
  await store.remove("reports", req.params.id);
  res.json({ ok: true });
}));

app.listen(PORT, () => {
  console.log(`MajorCanvas on http://localhost:${PORT}${DEMO ? " (demo data: set TMR_API_KEY for live data)" : ""}`);
  console.log(`Saved tests and reports: ${store.kind === "postgres" ? "Postgres" : "JSON file"}`);
  if (DEMO) console.log("Demo mode: Claude features show pre-written sample results; no Claude or TMR calls are made");
  else if (!claudeConfigured()) console.log("Claude analysis is off: set ANTHROPIC_API_KEY to turn it on");
  if (process.env.RAILWAY_ENVIRONMENT_NAME && !process.env.DASHBOARD_PASSWORD) {
    console.warn("WARNING: running on Railway without DASHBOARD_PASSWORD. Anyone with the URL can see ad data and run Claude analyses.");
  }
});
