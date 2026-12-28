import { test } from "node:test";
import assert from "node:assert/strict";
import {
  forgetUpstream,
  fromSearchHit,
  frontPage,
  isAlgoliaSearchResponse,
  isHNUser,
  parseAlgoliaObjectId,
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
  for (const bad of [
    null,
    undefined,
    "invalid",
    { hits: null, nbHits: 0, nbPages: 0 },
    { hits: [], nbHits: "0", nbPages: 0 },
    { hits: [], nbHits: NaN, nbPages: 0 },
    { hits: [], nbHits: 0, nbPages: Infinity },
    { hits: [], nbHits: 0 },
  ]) {
    assert.equal(isAlgoliaSearchResponse(bad), false);
  }
});

test("isHNUser accepts valid users with omitted optional fields and rejects invalid shapes", () => {
  const minimal: HNUser = { id: "newuser", created: 1700000000, karma: 1 };
  assert.equal(isHNUser(minimal), true);
  assert.equal(isHNUser({ id: "alice", created: 1700000000, karma: 42, about: "hi", submitted: [] }), true);
  for (const bad of [
    null,
    undefined,
    { id: "", created: 1, karma: 1 },
    { id: "alice", created: NaN, karma: 1 },
    { id: "alice", created: 1, karma: "10" },
    { id: "alice", karma: 1 },
    { id: "alice", created: 1 },
  ]) {
    assert.equal(isHNUser(bad), false);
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
