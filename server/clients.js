// Builds the client list: which ad accounts belong to which client.
//
// 1. Clients set up in Two Minute Reports keep their accounts.
// 2. Remaining accounts are grouped by brand, read from the account name
//    ("OATSIDE_SG_CPAS_SHOPEE" and "OATSIDE Malaysia" -> "OATSIDE").
// 3. An optional overrides file (CLIENTS_FILE, default data/clients.json)
//    can rename clients, move accounts, pick accents or hide accounts:
//    {
//      "clients": [{ "name": "OATSIDE", "accent": "green", "accounts": ["fads:act_123", "ttads:456"] }],
//      "hide": ["fads:act_674743694682068"]
//    }
import fs from "node:fs/promises";
import path from "node:path";
import { brandFromAccount, marketsIn, slug, ACCENTS } from "./classify.js";
import { PLATFORMS } from "./platforms.js";

const dataDir = () =>
  process.env.DATA_DIR || (process.env.RAILWAY_VOLUME_MOUNT_PATH ? process.env.RAILWAY_VOLUME_MOUNT_PATH : path.resolve("data"));

async function readOverrides() {
  const file = process.env.CLIENTS_FILE || path.join(dataDir(), "clients.json");
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") console.warn(`clients file ${file}: ${err.message}`);
    return { clients: [], hide: [] };
  }
}

// accounts: [{ id, name, connectorId }], tmrClients: [{ id, name, accounts: [...] }]
export async function buildClients(accounts, tmrClients = []) {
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

  const list = [...groups.values()].filter((g) => g.keys.size).sort((a, b) => a.name.localeCompare(b.name));
  const used = new Set();
  return list.map((g, i) => {
    let id = slug(g.name);
    while (used.has(id)) id += "-2";
    used.add(id);
    const accent = ACCENTS.find((x) => x.name === g.accent) || ACCENTS[i % ACCENTS.length];
    const accts = [...g.keys].map((k) => byKey.get(k)).sort((a, b) => a.name.localeCompare(b.name));
    return {
      id,
      name: g.name,
      accent,
      accounts: accts.map((a) => ({ id: a.id, name: a.name, connectorId: a.connectorId, markets: marketsIn(a.name) })),
    };
  });
}
