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

test("several accounts load in one query and rows map back to their accounts", async () => {
  const { fetchAccountsAds } = await import("../server/platforms.js");
  const tmr = new TmrClient({ apiKey: "k", teamId: "t" });
  const calls = [];
  tmr.runQuery = async (body) => {
    calls.push(body.accounts);
    return [
      { account_id: "111", ad_id: "a", campaign_name: "SG_Meta_X_Conversion_CPA_Sales", spend: 5, impressions: 10, account_currency: "SGD" },
      { account_id: "222", ad_id: "b", campaign_name: "SG_Meta_X_Conversion_CPA_Sales", spend: 7, impressions: 10, account_currency: "SGD" },
    ];
  };
  const map = await fetchAccountsAds(tmr, {
    connectorId: "fads",
    accounts: [{ id: "act_111", name: "Brand Singapore" }, { id: "act_222", name: "Brand SG" }],
    dateRange: { startDate: "2026-01-01", endDate: "2026-01-31" },
  });
  assert.deepEqual(calls, [["fads_act_111", "fads_act_222"]]);
  assert.equal(map.get("act_111")[0].adId, "a");
  assert.equal(map.get("act_222")[0].adId, "b");
  assert.equal(map.get("act_222")[0].accountName, "Brand SG");
});

test("a batch that times out is split in half", async () => {
  const { fetchAccountsAds } = await import("../server/platforms.js");
  const { TmrError } = await import("../server/tmr.js");
  const tmr = new TmrClient({ apiKey: "k", teamId: "t" });
  const sizes = [];
  tmr.runQuery = async (body) => {
    sizes.push(body.accounts.length);
    if (body.accounts.length > 2) throw new TmrError("timeout", { status: 504 });
    return body.accounts.map((a) => ({ advertiser_id: a.replace("ttads_", ""), ad_id: `ad-${a}`, campaign_name: "SG_TikTok_X_Awareness_CPM_Reach", spend: 1, impressions: 10 }));
  };
  const accounts = ["1", "2", "3", "4"].map((id) => ({ id, name: `Brand SG ${id}` }));
  const map = await fetchAccountsAds(tmr, { connectorId: "ttads", accounts, dateRange: { startDate: "2026-01-01", endDate: "2026-01-31" } });
  assert.deepEqual(sizes, [4, 2, 2]);
  assert.equal([...map.values()].flat().length, 4);
});
