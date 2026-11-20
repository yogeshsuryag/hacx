import { test } from "node:test";
import assert from "node:assert/strict";
import { inAppBrowserContext, shouldOpenInApp } from "../lib/external-link.ts";

const mobile = { width: 412, matches: (query: string) => query === "(max-width: 600px)" };
const desktop = { width: 1280, matches: (query: string) => query === "(pointer: fine)" };
const installed = { width: 1280, standalone: true, matches: () => false };

test("the in-app browser applies to phones and installed PWAs, not desktop browsers", () => {
  assert.equal(inAppBrowserContext(mobile), true);
  assert.equal(inAppBrowserContext(desktop), false);
  assert.equal(inAppBrowserContext(installed), true);
  assert.equal(inAppBrowserContext({ width: 1280, matches: q => q === "(display-mode: standalone)" }), true);
});

test("plain clicks open in-app; modified, middle and setting-off clicks do not", () => {
  const context = () => true;
  assert.equal(shouldOpenInApp({ button: 0 }, true, context), true);
  assert.equal(shouldOpenInApp({}, true, context), true);
  assert.equal(shouldOpenInApp({ button: 1 }, true, context), false);
  for (const modifier of ["metaKey", "ctrlKey", "shiftKey", "altKey"] as const)
    assert.equal(shouldOpenInApp({ button: 0, [modifier]: true }, true, context), false, modifier);
  assert.equal(shouldOpenInApp({ button: 0 }, false, context), false);
  assert.equal(shouldOpenInApp({ button: 0 }, true, () => false), false);
});
