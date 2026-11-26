// Builds the client list: which ad accounts belong to which client.
//
// 1. Clients set up in Two Minute Reports keep their accounts.
// 2. Remaining accounts are grouped by brand, read from the account name
//    ("OATSIDE_SG_CPAS_SHOPEE" and "OATSIDE Malaysia" -> "OATSIDE").
// 3. A clients file can limit which clients show, move accounts, pick
//    accents or hide accounts. The first that exists wins: CLIENTS_FILE,
//    then clients.json in the data folder, then config/clients.json here.
//    {
//      "include": ["OATSIDE", "Yoga Movement"],   // only these clients (a name, or its first word)
//      "clients": [{ "name": "OATSIDE", "accent": "green", "accounts": ["fads:act_123", "ttads:456"] }],
//      "hide": ["fads:act_674743694682068"]
//    }
//    Leave "include" out or empty to show every client.
import fs from "node:fs/promises";
import path from "node:path";
import { brandFromAccount, marketsIn, slug, ACCENTS, DEMO_ACCENT } from "./classify.js";
import { fileURLToPath } from "node:url";
import { PLATFORMS } from "./platforms.js";

const REPO_CONFIG = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "config", "clients.json");

const dataDir = () =>
  process.env.DATA_DIR || (process.env.RAILWAY_VOLUME_MOUNT_PATH ? process.env.RAILWAY_VOLUME_MOUNT_PATH : path.resolve("data"));

async function readOverrides() {
  const files = process.env.CLIENTS_FILE ? [process.env.CLIENTS_FILE] : [path.join(dataDir(), "clients.json"), REPO_CONFIG];
  for (const file of files) {
    try {
      return JSON.parse(await fs.readFile(file, "utf8"));
    } catch (err) {
      if (err.code !== "ENOENT") console.warn(`clients file ${file}: ${err.message}`);
    }
  }
  return { clients: [], hide: [] };
}

// "Strong" matches "Strong Pilates"; matching ignores case.
export function included(name, include) {
  if (!Array.isArray(include) || !include.length) return true;
  const n = name.trim().toLowerCase();
  return include.some((x) => {
    const m = String(x).trim().toLowerCase();
    return m && (n === m || n.startsWith(`${m} `));
  });
}

// Prefer "Strong Pilates" over "STRONG Pilates" when names differ only in case.
const shouting = (s) => (s.match(/[A-Z]/g) || []).length;

// accounts: [{ id, name, connectorId }], tmrClients: [{ id, name, accounts: [...] }]
// demoClient: accounts for an extra "Demo client" with sample data (live mode).
export async function buildClients(accounts, tmrClients = [], { demo = false, demoClient = null } = {}) {
  const overrides = await readOverrides();
  const hide = new Set(overrides.hide || []);
  const supported = accounts.filter((a) => PLATFORMS[a.connectorId] && !hide.has(`${a.connectorId}:${a.id}`));
  const byKey = new Map(supported.map((a) => [`${a.connectorId}:${a.id}`, { ...a, name: (a.name || "").trim() }]));
  const groups = new Map(); // client name (lower) -> { name, keys:Set, accent? }
  const owner = new Map(); // account key -> group key

  const assign = (clientName, key, accent) => {
    if (!byKey.has(key)) return;
    const gk = clientName.trim().toLowerCase();
    if (!groups.has(gk)) groups.set(gk, { name: clientName.trim(), keys: new Set(), accent });
    else if (shouting(clientName.trim()) < shouting(groups.get(gk).name)) groups.get(gk).name = clientName.trim();
    if (accent) groups.get(gk).accent = accent;
    const prev = owner.get(key);
    if (prev && prev !== gk) groups.get(prev)?.keys.delete(key);
    groups.get(gk).keys.add(key);
    owner.set(key, gk);
  };

  for (const c of tmrClients) for (const a of c.accounts || []) assign(c.name, `${a.connectorId}:${a.id}`);
  for (const [key, a] of byKey) if (!owner.has(key)) assign(brandFromAccount(a.name), key);
  for (const c of overrides.clients || []) {
    for (const key of c.accounts || []) assign(c.name, key, c.accent);
    if (c.accent && groups.has(c.name.toLowerCase())) groups.get(c.name.toLowerCase()).accent = c.accent;
  }

  const list = [...groups.values()]
    .filter((g) => g.keys.size && (demo || included(g.name, overrides.include)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const used = new Set();
  const real = list.map((g, i) => {
    let id = slug(g.name);
    while (used.has(id)) id += "-2";
    used.add(id);
    const accent = ACCENTS.find((x) => x.name === g.accent) || ACCENTS[i % ACCENTS.length];
    const accts = [...g.keys].map((k) => byKey.get(k)).sort((a, b) => a.name.localeCompare(b.name));
    return {
      id,
      name: g.name,
      ...(demo ? { demo: true } : {}),
      accent,
      accounts: accts.map((a) => ({ id: a.id, name: a.name, connectorId: a.connectorId, markets: marketsIn(a.name) })),
    };
  });
  if (!demoClient?.length) return real;
  return [
    ...real,
    {
      id: "demo",
      name: "Demo client",
      demo: true,
      accent: DEMO_ACCENT,
      accounts: demoClient.map((a) => ({ id: a.id, name: a.name, connectorId: a.connectorId, markets: marketsIn(a.name), demo: true })),
    },
  ];
}
