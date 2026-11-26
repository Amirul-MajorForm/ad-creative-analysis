import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreLayers, quadrantFor, weightsFor, objectiveForGoal } from "../server/roast.js";
import { fetchAccountAds } from "../server/platforms.js";
import { TmrClient } from "../server/tmr.js";

test("ROAST layer scores and funnel weighting", () => {
  const raw = { hook_strength: 8, emotional_pull: 7, brand_linkage: 7, message_clarity: 6, audience_fit: 5, cta_logic: 7 };
  const purchase = scoreLayers(raw, "Purchase");
  assert.equal(purchase.l1, 7.3);
  assert.equal(purchase.l2, 6);
  assert.equal(purchase.overall, 6.5); // 7.33*0.4 + 6*0.6
  assert.equal(scoreLayers(raw, "Reach").overall, 6.9); // 7.33*0.65 + 6*0.35
  assert.equal(scoreLayers(raw, "").overall, 6.7); // not set: 50/50
  assert.deepEqual(weightsFor("Traffic"), [0.5, 0.5]);
});

test("ROAST clamps scores to 1-10 integers", () => {
  const r = scoreLayers({ hook_strength: 12, emotional_pull: 0, brand_linkage: 7.6, message_clarity: 5, audience_fit: 5, cta_logic: 5 }, "");
  assert.deepEqual([r.scores.hook_strength, r.scores.emotional_pull, r.scores.brand_linkage], [10, 1, 8]);
});

test("quadrants and objectives", () => {
  assert.equal(quadrantFor(8, 8), "High Impact");
  assert.equal(quadrantFor(5, 8), "Emotionally Rich Low Clarity");
  assert.equal(quadrantFor(8, 4), "Strong Message Low Emotion");
  assert.equal(quadrantFor(3, 3), "Needs Work");
  assert.equal(objectiveForGoal("cplv"), "Traffic");
  assert.equal(objectiveForGoal("cpm"), "Reach");
});

test("money is converted to each ad's market currency", async () => {
  const tmr = new TmrClient({ apiKey: "k", teamId: "t" });
  const calls = [];
  tmr.runQuery = async (body) => {
    calls.push(body.dataOptions?.currency || "native");
    const fx = body.dataOptions?.currency === "MYR" ? 3.2 : 1;
    return [
      { ad_id: "1", campaign_name: "SG_TikTok_Brand_Consideration_CPLV_Traffic", spend: 100 * fx, impressions: 1000, advertiser_currency: "SGD" },
      { ad_id: "2", campaign_name: "MY_TikTok_Brand_Consideration_CPLV_Traffic", spend: 50 * fx, impressions: 1000, advertiser_currency: "SGD" },
    ];
  };
  const ads = await fetchAccountAds(tmr, { connectorId: "ttads", account: { id: "9", name: "Brand" }, dateRange: { startDate: "2026-01-01", endDate: "2026-01-31" } });
  assert.deepEqual(calls, ["native", "MYR"]);
  const sg = ads.find((a) => a.adId === "1");
  const my = ads.find((a) => a.adId === "2");
  assert.equal(sg.currency, "SGD");
  assert.equal(sg.spend, 100);
  assert.equal(my.currency, "MYR");
  assert.equal(my.spend, 160);
});

test("a single-market account is fetched straight in its market currency", async () => {
  const tmr = new TmrClient({ apiKey: "k", teamId: "t" });
  const calls = [];
  tmr.runQuery = async (body) => {
    calls.push(body.dataOptions?.currency);
    return [{ ad_id: "1", campaign_name: "Always on", spend: 10, impressions: 100, account_currency: "USD" }];
  };
  const ads = await fetchAccountAds(tmr, { connectorId: "fads", account: { id: "act_1", name: "Brand Malaysia" }, dateRange: { startDate: "2026-01-01", endDate: "2026-01-31" } });
  assert.deepEqual(calls, ["MYR"]);
  assert.equal(ads[0].currency, "MYR");
  assert.equal(ads[0].market, "MY");
});
