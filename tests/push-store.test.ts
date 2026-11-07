import { test } from "node:test";
import assert from "node:assert/strict";
import { readPushState, setPushIdentity, enablePushState, seenPush, markPushSeen, unseenPushKeys, markPushesSeen } from "../public/push-store.js";

test("notification storage denial produces an actionable error for every operation", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {
    open() { throw new Error("Browser storage blocked"); },
  } });
  try {
    for (const operation of [readPushState, () => setPushIdentity("alice", null),
      () => seenPush("fixture", 1), () => markPushSeen("fixture", 1),
      () => unseenPushKeys(["fixture"], 1), () => markPushesSeen(["fixture"], 1)])
      await assert.rejects(operation(), /^Error: Device notification storage is unavailable\.$/);
  } finally {
    if (previous) Object.defineProperty(globalThis, "indexedDB", previous);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  }
});

test("malformed registration and owner inputs are rejected before touching storage", async () => {
  await assert.rejects(enablePushState("alice", "revision", "invalid-id", 1000), /Invalid device registration/);
  await assert.rejects(enablePushState("alice", "revision", "a".repeat(64), -1), /Invalid device registration/);
  await assert.rejects(setPushIdentity("../invalid", null), /Invalid notification account/);
});
