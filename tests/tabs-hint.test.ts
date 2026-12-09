import { test } from "node:test";
import assert from "node:assert/strict";
import { countSession, tabsHintEligible } from "../lib/tabs-hint.ts";

const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as unknown as Storage; };

test("sessions are counted once per browser session", () => {
  const local = store(), session = store();
  assert.equal(countSession(local, session), 1);
  assert.equal(countSession(local, session), 1);
  assert.equal(countSession(local, store()), 2);
});

test("tabs hint: 2nd session, not dismissed, no ask/show/job tab, not webdriver unless forced", () => {
  const base = { sessions: 2, done: false, tabs: ["foryou", "new", "top"], webdriver: false, forced: false };
  assert.equal(tabsHintEligible(base), true);
  assert.equal(tabsHintEligible({ ...base, sessions: 1 }), false);
  assert.equal(tabsHintEligible({ ...base, done: true }), false);
  assert.equal(tabsHintEligible({ ...base, tabs: ["foryou", "show"] }), false);
  assert.equal(tabsHintEligible({ ...base, webdriver: true }), false);
  assert.equal(tabsHintEligible({ ...base, webdriver: true, sessions: 1, forced: true }), true);
  assert.equal(tabsHintEligible({ ...base, forced: true, done: true }), false);
});
