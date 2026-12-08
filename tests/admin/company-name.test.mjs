import assert from "node:assert/strict";
import test from "node:test";

import { companyNameKey, ghlCompanyKeyFromId } from "../../src/lib/admin/company-name.ts";

test("the same company written differently gets one key", () => {
  const key = companyNameKey("Bank of America");
  assert.equal(key, "bank of america");
  for (const variant of [
    "Bank of America Corp.",
    "bank of america, inc",
    "BANK OF AMERICA",
    "  Bank   of America  ",
    "The Bank of America Company",
    "Bank of America Co. Inc.",
  ]) {
    assert.equal(companyNameKey(variant), key, variant);
  }
});

test("& and 'and' match; periods and apostrophes vanish", () => {
  assert.equal(companyNameKey("Wells Fargo & Co"), "wells fargo");
  assert.equal(companyNameKey("Johnson and Johnson"), companyNameKey("Johnson & Johnson"));
  assert.equal(companyNameKey("U.S. Bank"), companyNameKey("US Bank"));
  assert.equal(companyNameKey("Lowe's"), "lowes");
  assert.equal(companyNameKey("Lowe’s Companies"), "lowes companies");
});

test("legal words only come off the end, and a name that is only one survives", () => {
  assert.equal(companyNameKey("Company Picnic Planners"), "company picnic planners");
  assert.equal(companyNameKey("Inc"), "inc");
  assert.equal(companyNameKey("Theater Group"), "theater group");
});

test("blank names have no key", () => {
  assert.equal(companyNameKey(""), null);
  assert.equal(companyNameKey("  "), null);
  assert.equal(companyNameKey(null), null);
  assert.equal(companyNameKey("..."), null);
});

test("GHL-only company ids carry the key", () => {
  assert.equal(ghlCompanyKeyFromId("ghl:bank of america"), "bank of america");
  assert.equal(ghlCompanyKeyFromId("001Hp00002abcDE"), null);
  assert.equal(ghlCompanyKeyFromId("ghl:"), null);
});
