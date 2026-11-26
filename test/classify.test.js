import { test } from "node:test";
import assert from "node:assert/strict";
import { marketFor, goalFor, statusFor, brandFromAccount } from "../server/classify.js";
import { buildClients } from "../server/clients.js";
import { computeResults, twoProportion } from "../server/experiments.js";
import { rankAds } from "../server/data.js";
import { withRatios } from "../server/platforms.js";

test("market comes from the campaign prefix, then the account name", () => {
  assert.equal(marketFor("MY_Meta_OATSIDE_Consideration_CPLV_Traffic_2026", "OATSIDE"), "MY");
  assert.equal(marketFor("HK+ID+MY+TH+PH+SG_Meta_TLC_Awareness_CPM_Reach_2026", "MajorForm SG"), "REG");
  assert.equal(marketFor("Always on prospecting", "NOBO Singapore"), "SG");
  assert.equal(marketFor("Brand push", "Yoga Movement Hong Kong"), "HK");
  assert.equal(marketFor("Brand push", "BlueSG"), "OTHER");
});

test("goal metric comes from the campaign model token, then the objective", () => {
  assert.equal(goalFor("SG_TikTok_OATSIDE_Consideration_CPLV_Traffic_2026", "TRAFFIC"), "cplv");
  assert.equal(goalFor("SG_Meta_Brand_Conversion_ROAS_Sales", "OUTCOME_SALES"), "roas");
  assert.equal(goalFor("Q4 launch", "OUTCOME_AWARENESS"), "cpm");
  assert.equal(goalFor("Q4 launch", "VIDEO_VIEWS"), "cpv");
  assert.equal(goalFor("Q4 launch", "OUTCOME_SALES"), "cpa");
});

test("status maps both platforms' values", () => {
  assert.equal(statusFor("ACTIVE"), "live");
  assert.equal(statusFor("ENABLE"), "live");
  assert.equal(statusFor("ADSET_PAUSED"), "paused");
  assert.equal(statusFor("DISABLE"), "paused");
  assert.equal(statusFor("ARCHIVED"), "ended");
});

test("brand grouping strips markets and retailer suffixes", () => {
  assert.equal(brandFromAccount("OATSIDE_SG_CPAS_SHOPEE"), "OATSIDE");
  assert.equal(brandFromAccount("OATSIDE Malaysia"), "OATSIDE");
  assert.equal(brandFromAccount("OATSIDE ID - Regional Team"), "OATSIDE");
  assert.equal(brandFromAccount("Yoga Movement Hong Kong "), "Yoga Movement");
  assert.equal(brandFromAccount("Blackmores - Majorform"), "Blackmores");
});

test("buildClients keeps TMR clients and groups the rest by brand", async () => {
  process.env.CLIENTS_FILE = "/nonexistent/clients.json";
  const clients = await buildClients(
    [
      { id: "act_1", name: "OATSIDE Malaysia", connectorId: "fads" },
      { id: "2", name: "OATSIDE", connectorId: "ttads" },
      { id: "act_3", name: "Tako8 - Singapore Cat Festival", connectorId: "fads" },
      { id: "x", name: "Search", connectorId: "gadw" },
    ],
    [{ name: "Singapore Cat Festival", accounts: [{ id: "act_3", connectorId: "fads" }] }]
  );
  assert.deepEqual(clients.map((c) => [c.name, c.accounts.length]), [["OATSIDE", 2], ["Singapore Cat Festival", 1]]);
});

test("two-proportion confidence", () => {
  assert.ok(twoProportion(200, 1000, 100, 1000) > 0.99);
  assert.ok(twoProportion(51, 1000, 50, 1000) < 0.6);
  assert.equal(twoProportion(1, 0, 1, 10), null);
});

test("computeResults picks the leader on the goal metric", () => {
  const ad = (id, spend, clicks, conv) => withRatios({ platform: "fads", accountId: "a", adId: id, format: "static", spend, impressions: 10000, clicks, conversions: conv, conversionValue: 0, landingPageViews: 0, hookViews: 0, holdViews: 0 });
  const ads = new Map([["fads:a:1", ad("1", 100, 1000, 50)], ["fads:a:2", ad("2", 100, 1000, 20)]]);
  const r = computeResults(
    { goal: "cpa", startDate: "2026-11-01", endDate: "2026-11-30", variants: [{ label: "A", adKeys: ["fads:a:1"] }, { label: "B", adKeys: ["fads:a:2"] }] },
    ads,
    "2026-11-15"
  );
  assert.equal(r.leader, "A");
  assert.equal(r.conclusive, true);
  assert.equal(r.elapsedDays, 15);
  assert.equal(r.totalDays, 30);
});

test("rankAds compares each ad with its own account's median", () => {
  const mk = (id, cpaSpend) => withRatios({ platform: "fads", accountId: "a", adId: id, market: "SG", goal: "cpa", format: "static", spend: cpaSpend * 10, impressions: 1000, clicks: 100, conversions: 10, conversionValue: 0, landingPageViews: 0, hookViews: 0, holdViews: 0 });
  const ads = [mk("1", 30), mk("2", 40), mk("3", 50), mk("4", 200), mk("5", 25)];
  const { top, bottom } = rankAds(ads, "SG");
  assert.equal(top[0].adId, "5");
  assert.equal(bottom[0].adId, "4");
});

test("client allowlist matches names and first words, ignoring case", async () => {
  const { included } = await import("../server/clients.js");
  const list = ["OATSIDE", "Yoga Movement", "Blackmores", "Strong", "NOBO"];
  assert.ok(included("OATSIDE", list));
  assert.ok(included("Strong Pilates", list));
  assert.ok(included("yoga movement", list));
  assert.ok(!included("BlueSG", list));
  assert.ok(!included("Stronghold", list));
  assert.ok(!included("Singapore Cat Festival", list));
  assert.ok(included("Anything", []));
});

test("the shipped config limits clients to the five agreed ones", async () => {
  process.env.CLIENTS_FILE = new URL("../config/clients.json", import.meta.url).pathname;
  const clients = await buildClients([
    { id: "act_1", name: "OATSIDE Malaysia", connectorId: "fads" },
    { id: "act_2", name: "STRONG Pilates Singapore", connectorId: "fads" },
    { id: "act_3", name: "Strong Pilates Singapore", connectorId: "fads" },
    { id: "act_4", name: "BlueSG", connectorId: "fads" },
    { id: "act_5", name: "Blackmores - Majorform", connectorId: "fads" },
  ]);
  delete process.env.CLIENTS_FILE;
  assert.deepEqual(clients.map((c) => [c.name, c.accounts.length]), [["Blackmores", 1], ["OATSIDE", 1], ["Strong Pilates", 2]]);
});
