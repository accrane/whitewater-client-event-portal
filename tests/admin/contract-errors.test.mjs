import assert from "node:assert/strict";
import test from "node:test";

import {
  explainContractError,
  PANDADOC_TEST_MODE_MESSAGE,
} from "../../src/lib/contracts/shared.ts";

test("the sandbox key's outside-the-organization 403 reads in plain words", () => {
  const raw =
    'PandaDoc refused this action (403): {"type":"permission_error","detail":"You are not allowed to send documents outside of your organization"}';
  assert.equal(explainContractError(raw), PANDADOC_TEST_MODE_MESSAGE);
});

test("other errors pass through unchanged", () => {
  assert.equal(explainContractError("PandaDoc responded 500: boom"), "PandaDoc responded 500: boom");
  assert.equal(explainContractError(null), null);
  assert.equal(explainContractError(""), null);
});
