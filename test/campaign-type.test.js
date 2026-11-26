import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignTypeFor } from "../server/classify.js";

test("marketplace, CPAS and catalog campaigns are e-commerce", () => {
  assert.equal(campaignTypeFor("SG_Meta_OATSIDE_Conversion_ROAS_Sales_2026_Shopee", "OATSIDE SG"), "ecom");
  assert.equal(campaignTypeFor("MY_Meta_OATSIDE_Conversion_CPA_Sales_2026_X", "OATSIDE_MY_CPAS_LAZADA"), "ecom");
  assert.equal(campaignTypeFor("SG+MY_Meta_X_Conversion_CPA_Sales_2026", "X", "OUTCOME_SALES_PRODUCT_CATALOG_SALES"), "ecom");
  assert.equal(campaignTypeFor("SG_TikTok_X_Conversion_ROAS_GMVMax_2026", "X SG"), "ecom");
  assert.equal(campaignTypeFor("SG_Meta_X_Conversion_ROAS_Sales_2026_Ecom", "X"), "ecom");
});

test("everything else is brand", () => {
  assert.equal(campaignTypeFor("SG_Meta_OATSIDE_Awareness_CPM_Reach_2026_Coffee", "OATSIDE SG"), "brand");
  assert.equal(campaignTypeFor("SG_Meta_Strong_Conversion_CPA_Leads_2026_Trial", "Strong Pilates SG", "OUTCOME_LEADS"), "brand");
  // "shop" alone (Shop now, Shopfront) is not a marketplace.
  assert.equal(campaignTypeFor("SG_Meta_X_Consideration_CPLV_Traffic_2026_ShopNow", "X"), "brand");
});
