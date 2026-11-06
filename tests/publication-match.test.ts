import test from "node:test";
import assert from "node:assert/strict";
import { normalizePublication, publicationMatches, sameArticle } from "../lib/publication-match.ts";
import type { Item } from "../lib/hn.ts";

const story = (values: Partial<Item> = {}): Item => ({ id: 10, type: "story", time: 1, title: "A title", ...values });

test("normalizes reply and submission fields in canonical order", () => {
  const reply = normalizePublication({ action: "reply", id: 3, text: "  hello\r\nworld  " });
  assert.deepEqual(reply, { action: "reply", id: 3, text: "hello\nworld" });
  assert.deepEqual(Object.keys(reply), ["action", "id", "text"]);
  const submit = normalizePublication({ action: "submit", title: " Title ", text: " body\r\ntext " });
  assert.deepEqual(submit, { action: "submit", title: "Title", url: "", text: "body\ntext" });
  assert.deepEqual(Object.keys(submit), ["action", "title", "url", "text"]);
});

test("validates publication input limits and URL safety", () => {
  for (const input of [
    { action: "other" }, { action: "reply", id: 0, text: "x" },
    { action: "reply", id: Number.MAX_SAFE_INTEGER + 1, text: "x" },
    { action: "reply", id: 1, text: "  " }, { action: "reply", id: 1, text: "x\0" },
    { action: "reply", id: 1, text: "x".repeat(10001) },
    { action: "submit", title: "  " }, { action: "submit", title: "x".repeat(81) },
    { action: "submit", title: "x", url: "javascript:alert(1)" },
    { action: "submit", title: "x", url: "https://user:pass@example.com/" },
    { action: "submit", title: "x", url: "https://example.com/", text: "body" },
    { action: "submit", title: "x", text: "x\0" },
  ]) assert.throws(() => normalizePublication(input));
  assert.throws(() => normalizePublication({ action: "submit", title: "x", url: "https://example.com/".padEnd(2049, "a") }));
});

test("compares exact normalized article hrefs, including query and scheme", () => {
  assert.equal(sameArticle("https://example.com/a", "https://example.com/a"), true);
  assert.equal(sameArticle("https://example.com/a?x=1", "https://example.com/a?x=2"), false);
  assert.equal(sameArticle("http://example.com/a", "https://example.com/a"), false);
  assert.equal(sameArticle("https://user@example.com/", "https://user@example.com/"), false);
});

test("reply matching requires the correct comment parent and exact text", () => {
  const input = normalizePublication({ action: "reply", id: 7, text: "reply" });
  assert.equal(publicationMatches(input, { id: 9, type: "comment", parent: 7, text: " reply\r\n", time: 1 }), true);
  assert.equal(publicationMatches(input, { id: 9, type: "comment", parent: 8, text: "reply", time: 1 }), false);
  assert.equal(publicationMatches(input, story()), false);
});

test("link submission matching checks story type, title, and exact article URL", () => {
  const input = normalizePublication({ action: "submit", title: "A title", url: "https://example.com/a?x=1" });
  assert.equal(publicationMatches(input, story({ url: "https://example.com/a?x=1" })), true);
  assert.equal(publicationMatches(input, story({ url: "https://example.com/a?x=2" })), false);
  assert.equal(publicationMatches(input, story({ title: "Other", url: "https://example.com/a?x=1" })), false);
  assert.ok(input.action === "submit");
  assert.equal(publicationMatches(input, { ...story({ url: input.url }), type: "comment" }), false);
  assert.equal(publicationMatches(input, story({ url: input.url, deleted: true })), false);
  assert.equal(publicationMatches(input, story({ url: input.url, dead: true })), true);
});

test("text matching decodes entities once and preserves paragraph boundaries", () => {
  const input = normalizePublication({ action: "submit", title: "A title", text: "Literal &amp; entity\n\nsecond   paragraph" });
  assert.equal(publicationMatches(input, story({ text: "<p>Literal &amp;amp; entity</p><p>second   paragraph</p>" })), true);
  assert.equal(publicationMatches(input, story({ text: "<p>Literal &amp; entity</p><p>second paragraph</p>" })), false);
  const literal = normalizePublication({ action: "submit", title: "A title", text: "Literal &amp; entity" });
  assert.equal(publicationMatches(literal, story({ text: "<p>Literal &amp;amp; entity</p>" })), true);
});

test("refuses ambiguous public formatting but accepts authenticated original markup", () => {
  const input = normalizePublication({ action: "submit", title: "A title", text: "a *marked* phrase" });
  const item = story({ text: "a <i>marked</i> phrase" });
  assert.equal(publicationMatches(input, item), false);
  assert.equal(publicationMatches(input, item, { text: "a *marked* phrase" }), true);
});

test("only strips an anchor when its complete visible URL matches", () => {
  const input = normalizePublication({ action: "submit", title: "A title", text: "Visit https://example.com/page" });
  assert.equal(publicationMatches(input, story({ text: 'Visit <a href="https://example.com/page">https://example.com/page</a>' })), true);
  assert.equal(publicationMatches(input, story({ text: 'Visit <a href="https://example.com/page">https://example.com/…</a>' })), false);
});

test("empty text and deleted items are handled conservatively", () => {
  const input = normalizePublication({ action: "submit", title: "A title" });
  assert.equal(publicationMatches(input, story({ text: "" })), true);
  assert.equal(publicationMatches(input, story({ text: "<p>body</p>" })), false);
  assert.equal(publicationMatches(input, story({ text: "", deleted: true })), false);
});


test("replies use rendered paragraphs or authenticated markup, and title-only posts omit body", () => {
  const input = normalizePublication({action:"reply",id:7,text:"One\nline\n\nSecond paragraph"});
  assert.equal(publicationMatches(input,{id:8,type:"comment",parent:7,time:1,text:"One line<p>Second paragraph"}),true);
  const marked = normalizePublication({action:"reply",id:7,text:"A *marked* reply"});
  const item = {id:8,type:"comment",parent:7,time:1,text:"A <i>marked</i> reply"};
  assert.equal(publicationMatches(marked,item),false);
  assert.equal(publicationMatches(marked,item,{text:"A *marked* reply"}),true);
  assert.equal(publicationMatches(normalizePublication({action:"submit",title:"A title"}),story()),true);
});
