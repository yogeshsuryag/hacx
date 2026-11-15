import { test } from "node:test";
import assert from "node:assert/strict";
import { createToastTimer, runToastUndo } from "../lib/toast.ts";

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
test("auto-dismisses after duration", async () => { let count = 0; createToastTimer(() => count++, 10).start(); await wait(20); assert.equal(count, 1); });
test("pause and resume preserves remaining duration", async () => { let count = 0; const timer = createToastTimer(() => count++, 30); timer.start(); await wait(10); timer.pause(); await wait(30); assert.equal(count, 0); timer.resume(); await wait(30); assert.equal(count, 1); });
test("restarting a repeated message creates a fresh timer", async () => { let count = 0; createToastTimer(() => count++, 10).start(); await wait(3); createToastTimer(() => count++, 20).start(); await wait(12); assert.equal(count, 1); });
test("undo calls once then dismisses", () => { let undone = 0, dismissed = 0; runToastUndo(() => undone++, () => dismissed++); assert.equal(undone, 1); assert.equal(dismissed, 1); });
