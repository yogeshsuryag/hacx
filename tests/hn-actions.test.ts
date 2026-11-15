import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { actionConfirmed, actionState, actionTarget } from "../lib/hn-actions.ts";
import { favoriteItemIds } from "../lib/hn-forms.ts";

const fixture = (name: string) => readFile(new URL(`./fixtures/hn-actions/${name}`, import.meta.url), "utf8");

test("parses only action links for the exact item and available HN paths", async () => {
  const html = await fixture("item-available.html");
  assert.deepEqual(Object.keys(actionState(html, 101)).sort(), ["downvote", "favorite", "flag", "hide", "vouch"]);
  assert.match(actionTarget(html, 101, "favorite", true), /\/fave\?id=101/);
  assert.match(actionTarget(html, 101, "hide", true), /\/hide\?id=101/);
  assert.match(actionTarget(html, 101, "flag", true), /\/flag\?id=101/);
  assert.match(actionTarget(html, 101, "vouch"), /\/vouch\?id=101/);
  assert.match(actionTarget(html, 101, "downvote"), /how=down/);
  assert.throws(() => actionTarget(html, 102, "downvote"));
});

test("only available inverse links are offered and confirmed transitions require the new state", async () => {
  const html = await fixture("item-unfavorite.html");
  assert.deepEqual(Object.keys(actionState(html, 101)).sort(), ["favorite", "flag", "hide"]);
  assert.match(actionTarget(html, 101, "favorite", false), /\/unfave/);
  assert.equal(actionConfirmed(html, 101, "favorite", true), true);
  assert.equal(actionConfirmed(await fixture("item-available.html"), 101, "favorite", true), false);
  assert.throws(() => actionTarget(html, 101, "vouch"));
  assert.throws(() => actionTarget(html, 101, "downvote"));
  assert.equal(actionConfirmed(html, 101, "vouch"), true);
});

test("favorite profile fixture extracts unique public item ids and rejects malformed links", async () => {
  assert.deepEqual(favoriteItemIds(await fixture("favorites.html")), [101, 202]);
});

test("ambiguous upstream action state is not reported as success", async () => {
  const before = await fixture("item-available.html");
  assert.equal(actionConfirmed(before, 101, "favorite", true), false);
  assert.equal(actionConfirmed(before, 101, "hide", true), false);
  assert.equal(actionConfirmed(before, 101, "flag", true), false);
  assert.equal(actionConfirmed(before, 101, "downvote"), false);
});
