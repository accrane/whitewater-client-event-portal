import assert from "node:assert/strict";
import test from "node:test";

import {
  flattenGhlCustomData,
  standardDataOpportunityId,
} from "../../src/lib/ghl/webhook-body.ts";
import { parseGhlInquiryPayload } from "../../src/lib/ghl/types.ts";

// The shape GHL's Webhook action sent from 2026-11-19 on: standard data at the
// top level (the opportunity's own `id`, `contact_id`, pipeline fields) and the
// action's Custom Data nested under `customData`.
const nestedDelivery = {
  id: "opp_standard_1",
  contact_id: "contact_1",
  full_name: "Test Person",
  pipeline_id: "pipe_1",
  pipeline_name: "Event Sales",
  pipleline_stage: "New Inquiry",
  opportunity_name: "Test Person",
  status: "open",
  contact: { attributionSource: {} },
  customData: {
    ghl_opportunity_id: "opp_custom_1",
    ghl_location_id: "loc_1",
    ghl_contact_id: "contact_1",
  },
};

test("nested customData is lifted to the top level", () => {
  const body = flattenGhlCustomData(nestedDelivery);

  assert.equal(body.ghl_opportunity_id, "opp_custom_1");
  assert.equal(body.ghl_location_id, "loc_1");
  assert.equal(body.ghl_contact_id, "contact_1");
  assert.equal(parseGhlInquiryPayload(body).ok, true);
});

test("the older flat shape passes through unchanged", () => {
  const flat = { ghl_opportunity_id: "opp_1", ghl_location_id: "loc_1" };

  assert.deepEqual(flattenGhlCustomData(flat), flat);
});

test("a filled top-level value wins over the nested one", () => {
  const body = flattenGhlCustomData({
    ghl_opportunity_id: "opp_top",
    customData: { ghl_opportunity_id: "opp_nested" },
  });

  assert.equal(body.ghl_opportunity_id, "opp_top");
});

test("an empty top-level value is filled from customData", () => {
  const body = flattenGhlCustomData({
    ghl_opportunity_id: "  ",
    customData: { ghl_opportunity_id: "opp_nested" },
  });

  assert.equal(body.ghl_opportunity_id, "opp_nested");
});

test("empty nested values never overwrite anything", () => {
  const body = flattenGhlCustomData({
    ghl_location_id: "loc_top",
    customData: { ghl_opportunity_id: "", ghl_location_id: "" },
  });

  assert.equal(body.ghl_opportunity_id, undefined);
  assert.equal(body.ghl_location_id, "loc_top");
});

test("an unfilled merge field in customData falls back to the standard-data id", () => {
  const body = flattenGhlCustomData({
    ...nestedDelivery,
    customData: { ...nestedDelivery.customData, ghl_opportunity_id: "" },
  });

  assert.equal(body.ghl_opportunity_id, undefined);
  assert.equal(standardDataOpportunityId(body), "opp_standard_1");
});

test("standard-data id is used only when the delivery describes an opportunity", () => {
  assert.equal(
    standardDataOpportunityId({ id: "contact_1", contact_id: "contact_1" }),
    undefined,
  );
  assert.equal(standardDataOpportunityId({ id: "x_1", full_name: "A" }), undefined);
  assert.equal(
    standardDataOpportunityId({ id: "opp_1", opportunity_name: "A" }),
    "opp_1",
  );
});

test("standard-data id is never the contact's id", () => {
  assert.equal(
    standardDataOpportunityId({
      id: "contact_1",
      contact_id: "contact_1",
      pipeline_id: "pipe_1",
    }),
    undefined,
  );
});
