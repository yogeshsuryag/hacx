import { test } from "node:test";
import assert from "node:assert/strict";
import { e2eAuthEnabled } from "../lib/e2e-auth.ts";

test("mock authentication requires the development-only e2e binding", () => {
  assert.equal(e2eAuthEnabled("1", true), true);
  assert.equal(e2eAuthEnabled(undefined, true), false);
  assert.equal(e2eAuthEnabled("0", true), false);
  assert.equal(e2eAuthEnabled("1", false), false, "production builds cannot enable mock authentication");
});
