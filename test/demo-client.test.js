// Runs in live mode (a fake TMR key) to check the Demo client never reaches TMR.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.TMR_API_KEY = "fake-key-for-tests";
process.env.TMR_TEAM_ID = "fake-team";
delete process.env.DEMO_MODE;
process.env.DATA_DIR = (await import("node:os")).tmpdir() + "/mc-test-" + process.pid;

const { getAccountsAds, DEMO } = await import("../server/data.js");
const { DEMO_CLIENT_ACCOUNTS } = await import("../server/demo.js");
const { buildClients } = await import("../server/clients.js");

test("runs in live mode", () => assert.equal(DEMO, false));

test("Demo client accounts load sample data without calling TMR", async () => {
  const realFetch = globalThis.fetch;
  let tmrCalls = 0;
  globalThis.fetch = async (...args) => {
    tmrCalls++;
    return realFetch(...args);
  };
  const got = new Map();
  await getAccountsAds(DEMO_CLIENT_ACCOUNTS, { startDate: "2026-01-01", endDate: "2026-11-26" }, { onAccount: (a, r) => got.set(a.id, r) });
  globalThis.fetch = realFetch;
  assert.equal(tmrCalls, 0);
  assert.equal(got.size, DEMO_CLIENT_ACCOUNTS.length);
  for (const r of got.values()) assert.ok(r.ads.length > 0 && !r.error);
  const markets = new Set([...got.values()].flatMap((r) => r.ads.map((a) => a.market)));
  assert.deepEqual([...markets].sort(), ["MY", "SG"]);
});

test("the Demo client is listed after the real clients", async () => {
  process.env.CLIENTS_FILE = new URL("../config/clients.json", import.meta.url).pathname;
  const clients = await buildClients([{ id: "act_1", name: "OATSIDE Malaysia", connectorId: "fads" }], [], { demoClient: DEMO_CLIENT_ACCOUNTS });
  delete process.env.CLIENTS_FILE;
  assert.deepEqual(clients.map((c) => c.name), ["OATSIDE", "Demo client"]);
  const demo = clients.at(-1);
  assert.equal(demo.demo, true);
  assert.ok(demo.accounts.every((a) => a.demo));
});
