import { test } from "node:test";
import assert from "node:assert/strict";
import {
  forgetUpstream,
  fromSearchHit,
  frontPage,
  getItem,
  isAlgoliaSearchResponse,
  isHNUser,
  parseAlgoliaObjectId,
  upstream,
  type HNUser,
} from "../lib/hn.ts";

test("parseAlgoliaObjectId accepts positive safe integer strings and rejects malformed values", () => {
  assert.equal(parseAlgoliaObjectId("1"), 1);
  assert.equal(parseAlgoliaObjectId("9007199254740991"), 9007199254740991);
  for (const bad of ["", "0", "-1", "1.5", " 1 ", "abc", "9007199254740992", 123, null, undefined]) {
    assert.equal(parseAlgoliaObjectId(bad), null, `expected null for ${String(bad)}`);
  }
});

test("isAlgoliaSearchResponse validates required fields and allows optional metadata", () => {
  assert.equal(isAlgoliaSearchResponse({ hits: [], nbHits: 0, nbPages: 0 }), true);
  assert.equal(isAlgoliaSearchResponse({ hits: [{}], nbHits: 1, nbPages: 1, page: 0, hitsPerPage: 24 }), true);
  assert.equal(isAlgoliaSearchResponse({ hits: [], nbHits: 0, nbPages: 0, page: 0, hitsPerPage: 0 }), true);
  for (const bad of [
    null,
    undefined,
    "invalid",
    { hits: null, nbHits: 0, nbPages: 0 },
    { hits: [], nbHits: "0", nbPages: 0 },
    { hits: [], nbHits: NaN, nbPages: 0 },
    { hits: [], nbHits: -1, nbPages: 0 },
    { hits: [], nbHits: 1.5, nbPages: 0 },
    { hits: [], nbHits: 0, nbPages: Infinity },
    { hits: [], nbHits: 0, nbPages: -1 },
    { hits: [], nbHits: 0, nbPages: 0.5 },
    { hits: [], nbHits: 0, nbPages: 1, page: -1 },
    { hits: [], nbHits: 0, nbPages: 1, page: 1.2 },
    { hits: [], nbHits: 0, nbPages: 1, page: "0" },
    { hits: [], nbHits: 0, nbPages: 1, hitsPerPage: -1 },
    { hits: [], nbHits: 0, nbPages: 1, hitsPerPage: 24.5 },
    { hits: [], nbHits: 0, nbPages: 1, hitsPerPage: null },
    { hits: [], nbHits: 0 },
  ]) {
    assert.equal(isAlgoliaSearchResponse(bad), false);
  }
});

test("isHNUser accepts valid users with omitted optional fields and rejects invalid shapes", () => {
  const minimal: HNUser = { id: "newuser", created: 1700000000, karma: 1 };
  assert.equal(isHNUser(minimal), true);
  assert.equal(isHNUser({ id: "negkarma", created: 1700000000, karma: -5 }), true);
  assert.equal(
    isHNUser({ id: "alice", created: 1700000000, karma: 42, about: "hi", submitted: [1, 2], delay: 0 }),
    true,
  );
  assert.equal(
    isHNUser({ id: "alice", created: 1700000000, karma: 42, about: "", submitted: [], delay: 10 }),
    true,
  );
  for (const bad of [
    null,
    undefined,
    { id: "", created: 1, karma: 1 },
    { id: "alice", created: NaN, karma: 1 },
    { id: "alice", created: 1, karma: "10" },
    { id: "alice", karma: 1 },
    { id: "alice", created: 1 },
    { id: "alice", created: 1, karma: 1, about: 123 },
    { id: "alice", created: 1, karma: 1, about: null },
    { id: "alice", created: 1, karma: 1, submitted: "123" },
    { id: "alice", created: 1, karma: 1, submitted: null },
    { id: "alice", created: 1, karma: 1, submitted: [0] },
    { id: "alice", created: 1, karma: 1, submitted: [-1] },
    { id: "alice", created: 1, karma: 1, submitted: [1.5] },
    { id: "alice", created: 1, karma: 1, submitted: ["12"] },
    { id: "alice", created: 1, karma: 1, submitted: [NaN] },
    { id: "alice", created: 1, karma: 1, submitted: [9007199254740992] },
    { id: "alice", created: 1, karma: 1, delay: -1 },
    { id: "alice", created: 1, karma: 1, delay: 1.5 },
    { id: "alice", created: 1, karma: 1, delay: NaN },
    { id: "alice", created: 1, karma: 1, delay: Infinity },
    { id: "alice", created: 1, karma: 1, delay: "5" },
    { id: "alice", created: 1, karma: 1, delay: null },
  ]) {
    assert.equal(isHNUser(bad), false);
  }
});

test("getItem validates Firebase item payloads, allows null and tombstones, and rejects malformed responses", async () => {
  const original = globalThis.fetch;
  const itemUrl = (id: number) => `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
  const mockJson = (payload: unknown) => {
    globalThis.fetch = async () =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => payload,
      }) as Response;
  };
  try {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return Response.json(null);
    };
    for (const invalidId of [0, -1, 1.5, NaN, Infinity, 9007199254740992]) {
      assert.equal(await getItem(invalidId), null);
    }
    assert.equal(calls, 0);

    forgetUpstream(itemUrl(1));
    mockJson(null);
    assert.equal(await getItem(1), null);

    const story = {
      id: 10,
      type: "story",
      by: "alice",
      title: "Hello",
      text: "Body",
      url: "https://example.com",
      time: 1700000000,
      score: 12,
      descendants: 3,
      kids: [11, 12],
      deleted: false,
      dead: false,
    };
    forgetUpstream(itemUrl(10));
    mockJson(story);
    assert.deepEqual(await getItem(10), story);

    const deletedComment = {
      id: 11,
      type: "comment",
      parent: 10,
      kids: [13],
      time: 1700000001,
      deleted: true,
    };
    forgetUpstream(itemUrl(11));
    mockJson(deletedComment);
    assert.deepEqual(await getItem(11), deletedComment);

    const deadStory = {
      id: 12,
      type: "story",
      time: 1700000002,
      dead: true,
    };
    forgetUpstream(itemUrl(12));
    mockJson(deadStory);
    assert.deepEqual(await getItem(12), deadStory);

    const pollopt = {
      id: 13,
      type: "pollopt",
      poll: 10,
      score: 5,
      text: "Option A",
      time: 1700000003,
    };
    forgetUpstream(itemUrl(13));
    mockJson(pollopt);
    assert.deepEqual(await getItem(13), pollopt);

    for (const bad of [
      "invalid",
      [],
      { id: 99, type: "story", time: 1700000000 },
      { id: 20, type: "unknown", time: 1700000000 },
      { id: 20, time: 1700000000 },
      { id: 20, type: "story", time: NaN },
      { id: 20, type: "story", time: Infinity },
      { id: 20, type: "story", time: "1700000000" },
      { id: 20, type: "story" },
      { id: 20, type: "story", time: 1700000000, by: 123 },
      { id: 20, type: "story", time: 1700000000, title: null },
      { id: 20, type: "story", time: 1700000000, text: {} },
      { id: 20, type: "story", time: 1700000000, url: [] },
      { id: 20, type: "story", time: 1700000000, score: "5" },
      { id: 20, type: "story", time: 1700000000, descendants: NaN },
      { id: 20, type: "story", time: 1700000000, kids: null },
      { id: 20, type: "story", time: 1700000000, kids: [0] },
      { id: 20, type: "story", time: 1700000000, kids: [-1] },
      { id: 20, type: "story", time: 1700000000, kids: [1.5] },
      { id: 20, type: "story", time: 1700000000, kids: ["21"] },
      { id: 20, type: "story", time: 1700000000, parent: 0 },
      { id: 20, type: "story", time: 1700000000, parts: [-2] },
      { id: 20, type: "story", time: 1700000000, poll: 1.5 },
      { id: 20, type: "story", time: 1700000000, deleted: "true" },
      { id: 20, type: "story", time: 1700000000, dead: 1 },
    ]) {
      forgetUpstream(itemUrl(20));
      mockJson(bad);
      await assert.rejects(() => getItem(20), /temporarily unavailable/);
    }

    // Rejected payload was evicted so a subsequent valid read succeeds without fresh=true.
    mockJson({ id: 20, type: "job", time: 1700000004 });
    assert.deepEqual(await getItem(20), { id: 20, type: "job", time: 1700000004 });
  } finally {
    for (const id of [1, 10, 11, 12, 13, 20]) forgetUpstream(itemUrl(id));
    globalThis.fetch = original;
  }
});

test("getItem normalizes deleted and dead records missing time to 0 without mutating cache", async () => {
  const original = globalThis.fetch;
  const itemUrl = (id: number) => `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
  const mockJson = (payload: unknown) => {
    globalThis.fetch = async () =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => payload,
      }) as Response;
  };
  try {
    const rawDeleted = Object.freeze({ id: 30, type: "comment", deleted: true, kids: [31] });
    forgetUpstream(itemUrl(30));
    mockJson(rawDeleted);
    assert.deepEqual(await getItem(30), { id: 30, type: "comment", deleted: true, kids: [31], time: 0 });
    assert.equal("time" in rawDeleted, false);
    const cachedDeleted = await upstream<Record<string, unknown>>(itemUrl(30));
    assert.equal(cachedDeleted, rawDeleted);
    assert.equal("time" in cachedDeleted, false);
    assert.deepEqual(await getItem(30), { id: 30, type: "comment", deleted: true, kids: [31], time: 0 });

    const rawDead = Object.freeze({ id: 31, type: "comment", dead: true, kids: [32] });
    forgetUpstream(itemUrl(31));
    mockJson(rawDead);
    assert.deepEqual(await getItem(31), { id: 31, type: "comment", dead: true, kids: [32], time: 0 });
    assert.equal("time" in (await upstream<Record<string, unknown>>(itemUrl(31))), false);

    const rawDeletedStory = Object.freeze({ id: 32, type: "story", deleted: true });
    forgetUpstream(itemUrl(32));
    mockJson(rawDeletedStory);
    assert.deepEqual(await getItem(32), { id: 32, type: "story", deleted: true, time: 0 });

    for (const bad of [
      { id: 33, type: "comment" },
      { id: 33, type: "comment", deleted: false },
      { id: 33, type: "comment", dead: false },
      { id: 33, type: "comment", deleted: true, time: null },
      { id: 33, type: "comment", deleted: true, time: "1700000000" },
      { id: 33, type: "comment", dead: true, time: NaN },
      { id: 33, type: "comment", dead: true, time: Infinity },
    ]) {
      forgetUpstream(itemUrl(33));
      mockJson(bad);
      await assert.rejects(() => getItem(33), /temporarily unavailable/);
    }
  } finally {
    for (const id of [30, 31, 32, 33]) forgetUpstream(itemUrl(id));
    globalThis.fetch = original;
  }
});

test("fromSearchHit handles Algolia null fields without coercing missing IDs or times to zero", () => {
  const story = fromSearchHit({
    objectID: "42",
    title: null,
    story_title: "Fallback title",
    url: null,
    author: null,
    story_text: "Body text",
    comment_text: null,
    points: null,
    num_comments: null,
    parent_id: null,
    created_at_i: 1700000000,
  });
  assert.equal(story.id, 42);
  assert.equal(story.type, "story");
  assert.equal(story.title, "Fallback title");
  assert.equal(story.text, "Body text");
  assert.equal(story.by, undefined);
  assert.equal(story.url, undefined);
  assert.equal(story.score, undefined);
  assert.equal(story.descendants, undefined);
  assert.equal(story.parent, undefined);
  assert.equal(story.time, 1700000000);

  const malformed = fromSearchHit({ objectID: "", created_at_i: null, comment_text: "hi" });
  assert.equal(malformed.type, "comment");
  assert.equal(Number.isNaN(malformed.id), true);
  assert.equal(Number.isNaN(malformed.time), true);
});

test("frontPage tolerates null upstream payloads and skips malformed Algolia hits", async () => {
  const original = globalThis.fetch;
  const algoliaUrl = "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=50";
  const topUrl = "https://hacker-news.firebaseio.com/v0/topstories.json";
  try {
    forgetUpstream(algoliaUrl);
    forgetUpstream(topUrl);
    globalThis.fetch = async () => Response.json(null);
    assert.deepEqual(await frontPage(), []);

    forgetUpstream(algoliaUrl);
    forgetUpstream(topUrl);
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("hn.algolia.com")) {
        return Response.json({
          hits: [
            { objectID: "", title: "Bad id", created_at_i: 100 },
            { objectID: "101", title: "Bad time", created_at_i: null },
            { objectID: "102", title: "Valid", created_at_i: 1700000000 },
          ],
          nbHits: 3,
          nbPages: 1,
        });
      }
      return Response.json([101, 102]);
    };
    const items = await frontPage();
    assert.deepEqual(items.map((item) => item.id), [102]);
  } finally {
    forgetUpstream(algoliaUrl);
    forgetUpstream(topUrl);
    globalThis.fetch = original;
  }
});
