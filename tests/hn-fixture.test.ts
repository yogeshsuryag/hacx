import { test } from "node:test";
import assert from "node:assert/strict";
import { hnFixtureUrl } from "../lib/hn.ts";

test("HN fixture routing is development-only", () => {
  const hnUrl = "https://hacker-news.firebaseio.com/v0/topstories.json";
  assert.equal(
    hnFixtureUrl(hnUrl, "http://127.0.0.1:4179", false),
    hnUrl,
    "production/runtime calls must retain the real URL even if a fixture value exists",
  );
  assert.equal(
    hnFixtureUrl(hnUrl, "http://127.0.0.1:4179", true),
    "http://127.0.0.1:4179/v0/topstories.json",
  );
  assert.throws(() => hnFixtureUrl(hnUrl, "https://example.com", true), /loopback/);
});
