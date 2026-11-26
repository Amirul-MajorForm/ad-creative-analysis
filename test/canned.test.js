import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { demoAccountAds, DEMO_ACCOUNTS, CONCEPTS } from "../server/demo.js";
import { cannedRoast, cannedStrategy, cannedTestRead } from "../server/canned.js";
import { sumAds } from "../server/platforms.js";
import { computeResults } from "../server/experiments.js";

const range = { startDate: "2026-01-01", endDate: "2026-11-26" };
const ads = demoAccountAds(DEMO_ACCOUNTS[0], range);
const fakeJob = () => ({ text: "", result: null, controller: new AbortController(), append(t) { this.text += t; } });

test("demo mode has one brand with every concept", () => {
  assert.equal(new Set(DEMO_ACCOUNTS.map((a) => a.name.split(" ")[0])).size, 1);
  assert.equal(ads.length, CONCEPTS.length);
  assert.ok(ads.every((a) => a.demoConcept && a.thumbnailUrl.startsWith("data:image/svg+xml")));
});

test("pre-written text has no em or en dashes", () => {
  const src = fs.readFileSync(new URL("../server/canned.js", import.meta.url), "utf8");
  assert.ok(!/[–—]/.test(src));
});

test("a single pre-written ROAST has the full ROAST shape", async () => {
  const job = fakeJob();
  const r = await cannedRoast([ads[0]], { objective: "Purchase", focus: "" }, job);
  assert.equal(r.mode, "single");
  assert.equal(r.sample, true);
  const it = r.items[0];
  assert.ok(it.roast_score > 0 && it.roast_score <= 10);
  assert.ok(it.diagnosis.every((d) => d.score <= 7));
  assert.equal(it.recommendations.headlines.length, 3);
  assert.ok(it.quadrant.quadrant_name);
  assert.match(job.text, /Scoring Creative 1/);
});

test("a pre-written comparison picks the higher score as winner", async () => {
  const compare = ads.find((a) => a.demoConcept === "compare");
  const recipe = ads.find((a) => a.demoConcept === "recipe");
  const r = await cannedRoast([recipe, compare], { objective: "Traffic" }, fakeJob());
  assert.equal(r.mode, "compare");
  assert.equal(r.compare.winner, "Creative 2");
});

test("the pre-written strategy report names the market and cites creatives", async () => {
  const job = fakeJob();
  await cannedStrategy(ads.map((a) => sumAds([a])), { market: "SG" }, job);
  assert.match(job.text, /## Summary/);
  assert.match(job.text, /Singapore/);
  assert.match(job.text, /\[#\d+\]/);
  assert.match(job.text, /SGD/);
});

test("the pre-written test read follows the computed result", async () => {
  const byKey = new Map(ads.map((a) => [`${a.platform}:${a.accountId}:${a.adId}`, a]));
  const keys = [...byKey.keys()];
  const t = { name: "T", goal: "cpa", startDate: range.startDate, endDate: range.endDate, variants: [{ label: "A", adKeys: [keys[0]] }, { label: "B", adKeys: [keys[3]] }] };
  const results = computeResults(t, byKey, range.endDate);
  const job = fakeJob();
  await cannedTestRead(t, results, [], job);
  assert.match(job.text, new RegExp(`Variant ${results.leader} is ahead`));
});
