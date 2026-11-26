// Saved data: creative tests and Claude reports.
// Uses Postgres when DATABASE_URL is set (Railway's Postgres add-on sets it),
// otherwise a JSON file in the data directory (put it on a Railway volume).
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const KINDS = ["tests", "reports"];

class FileStore {
  constructor(file) {
    this.file = file;
    this.data = null;
    this.writing = Promise.resolve();
  }
  async load() {
    if (this.data) return this.data;
    try {
      this.data = JSON.parse(await fs.readFile(this.file, "utf8"));
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
      this.data = {};
    }
    for (const k of KINDS) this.data[k] ||= {};
    return this.data;
  }
  async persist() {
    // Write via a temp file so a crash never leaves half a file.
    this.writing = this.writing.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(this.data, null, 1));
      await fs.rename(tmp, this.file);
    });
    return this.writing;
  }
  async list(kind, clientId) {
    const d = await this.load();
    return Object.values(d[kind]).filter((x) => !clientId || x.clientId === clientId);
  }
  async get(kind, id) {
    return (await this.load())[kind][id] || null;
  }
  async put(kind, item) {
    (await this.load())[kind][item.id] = item;
    await this.persist();
    return item;
  }
  async remove(kind, id) {
    delete (await this.load())[kind][id];
    await this.persist();
  }
}

class PgStore {
  constructor(url) {
    this.url = url;
    this.ready = null;
  }
  async init() {
    this.ready ??= (async () => {
      const { default: pg } = await import("pg");
      const ssl = /sslmode=disable|localhost|\.railway\.internal/.test(this.url) ? false : { rejectUnauthorized: false };
      this.pool = new pg.Pool({ connectionString: this.url, ssl, max: 5 });
      for (const k of KINDS) {
        await this.pool.query(
          `CREATE TABLE IF NOT EXISTS mc_${k} (id TEXT PRIMARY KEY, client_id TEXT, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`
        );
      }
    })();
    return this.ready;
  }
  async list(kind, clientId) {
    await this.init();
    const { rows } = clientId
      ? await this.pool.query(`SELECT data FROM mc_${kind} WHERE client_id = $1`, [clientId])
      : await this.pool.query(`SELECT data FROM mc_${kind}`);
    return rows.map((r) => r.data);
  }
  async get(kind, id) {
    await this.init();
    const { rows } = await this.pool.query(`SELECT data FROM mc_${kind} WHERE id = $1`, [id]);
    return rows[0]?.data || null;
  }
  async put(kind, item) {
    await this.init();
    await this.pool.query(
      `INSERT INTO mc_${kind} (id, client_id, data, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (id) DO UPDATE SET client_id = $2, data = $3, updated_at = now()`,
      [item.id, item.clientId || null, item]
    );
    return item;
  }
  async remove(kind, id) {
    await this.init();
    await this.pool.query(`DELETE FROM mc_${kind} WHERE id = $1`, [id]);
  }
}

export function createStore() {
  if (process.env.DATABASE_URL) return Object.assign(new PgStore(process.env.DATABASE_URL), { kind: "postgres" });
  const dir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.resolve("data");
  return Object.assign(new FileStore(path.join(dir, "store.json")), { kind: "file" });
}

export const newId = () => crypto.randomUUID();
