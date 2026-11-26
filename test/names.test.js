import { test } from "node:test";
import assert from "node:assert/strict";
import { shortName } from "../public/js/util.js";

test("creative names show the part after Prospecting_ or Retargeting_", () => {
  assert.equal(shortName("Video_1026_61s_Prospecting_Crazy Rich Flavour 741640"), "Crazy Rich Flavour 741640");
  assert.equal(shortName("Video_1026_NA_Prospecting_pooootia_EN_1028"), "pooootia_EN_1028");
  assert.equal(shortName("Static_0901_NA_retargeting_20OFF_Offer"), "20OFF_Offer");
  assert.equal(shortName("Video_1026_6s_RTG-Custom Audiences_Interview_EN"), "Interview_EN");
  assert.equal(shortName("Video_1026_6s_RTG_Interview_EN"), "Interview_EN");
  assert.equal(shortName("Static_STRTG_Offer"), "Static_STRTG_Offer");
  assert.equal(shortName("Prospecting_"), "Prospecting_");
  assert.equal(shortName("UGC_Review"), "UGC_Review");
});
