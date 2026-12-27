import { test } from "node:test";
import assert from "node:assert/strict";
import { findState, findTab, findTabs, homeFeed, homeFeeds, legacyFeedRedirect, viewFromURL, viewFromSearchParams, viewURL, rememberHomeFeed, rememberedHomeFeed } from "../lib/navigation.ts";

test("every Home feed has a canonical reloadable URL", () => {
  for (const feed of homeFeeds) {
    const url = viewURL({ screen: "home", feed });
    const restored = viewFromURL(url);
    assert.equal(restored.screen, "home");
    assert.equal(restored.feed || "foryou", feed);
    assert.equal(url, `/feed?feed=${feed}`);
  }
});

test("only supported feeds can come from a cookie or URL", () => {
  for (const value of [undefined, null, "latest", "https://evil.test", "../admin", ["top"], "TOP"])
    assert.equal(homeFeed(value), undefined);
  assert.equal(viewFromURL("?feed=unrecognized").feed, undefined);
  assert.equal(viewFromURL("?feed=top&feed=new").feed, "top");
});

test("feed selection does not alter post, profile, or search destinations", () => {
  assert.equal(viewURL({ screen: "post", id: 123, feed: "new" }), "/feed?post=123");
  assert.equal(viewURL({ screen: "profile", name: "alice", feed: "new" }), "/feed?user=alice");
  const query = "C++ / Rust & Go";
  const url = viewURL({ screen: "explore", q: query, feed: "new" });
  assert.equal(viewFromURL(url).q, query);
  assert.equal(viewFromURL(url).feed, undefined);
});

test("Explore search state round-trips canonical query and filters in stable order", () => {
  const query = "C++ / Rust & Go";
  const view = { screen: "explore", q: query, type: "comment" as const, sort: "new" as const, period: "week" as const };
  const url = viewURL(view);
  assert.equal(url, "/feed?view=explore&q=C%2B%2B+%2F+Rust+%26+Go&type=comment&sort=new&period=week");
  assert.deepEqual(viewFromURL(url), { ...view, feed: undefined });
});

test("Explore tab round-trips in the URL and rejects invalid tabs", () => {
  const url = viewURL({ screen: "explore", tab: "ai-ml" });
  assert.equal(url, "/feed?view=explore&tab=ai-ml");
  assert.equal(viewFromURL(url).tab, "ai-ml");
  assert.equal(viewFromURL("?view=explore&tab=../admin").tab, undefined);
  assert.equal(viewFromURL("?view=explore").tab, undefined);
  assert.equal(viewURL({ screen: "home", tab: "ai-ml" }), "/feed");
});

test("Find preserves q and only accepts the saved and inbox tabs", () => {
  assert.deepEqual(findTabs, ["saved", "inbox"]);
  assert.equal(findTab("saved"), "saved");
  assert.equal(findTab("inbox"), "inbox");
  assert.equal(findTab("everything"), undefined);
  const query = "C++ / Rust & Go";
  for (const tab of findTabs) {
    const view = { screen: "find", q: query, tab };
    const url = viewURL(view);
    assert.equal(url, `/feed?view=find&q=C%2B%2B+%2F+Rust+%26+Go&tab=${tab}`);
    assert.deepEqual(viewFromURL(url), { screen: "find", q: query, feed: undefined, tab });
    assert.deepEqual(viewFromSearchParams({ view: "find", q: query, tab }), { screen: "find", q: query, feed: undefined, tab });
  }
  assert.equal(viewURL({ screen: "find", q: query }), "/feed?view=find&q=C%2B%2B+%2F+Rust+%26+Go");
  assert.deepEqual(viewFromURL("/feed?view=find&q=sqlite"), { screen: "find", q: "sqlite", feed: undefined });
  assert.deepEqual(viewFromURL("?view=find&tab=../admin"), { screen: "find", q: "", feed: undefined });
  assert.deepEqual(viewFromURL("?view=find&tab=all"), { screen: "find", q: "", feed: undefined });
  assert.equal(viewURL({ screen: "find", tab: "all" }), "/feed?view=find");
  assert.equal(viewURL({ screen: "explore", tab: "inbox" }), "/feed?view=explore&tab=inbox");
  assert.equal(viewURL({ screen: "home", tab: "inbox" }), "/feed");
});

test("Find state retains q and validates the tab", () => {
  assert.deepEqual(findState(), { q: "" });
  assert.deepEqual(findState({ q: "sqlite", tab: "inbox" }), { q: "sqlite", tab: "inbox" });
  assert.deepEqual(findState({ q: "sqlite", tab: "bad" }), { q: "sqlite" });
});

test("server search params initialize direct Explore links and reload state", () => {
  const query = "C++ / Rust & Go";
  assert.deepEqual(viewFromSearchParams({
    view: "explore", q: query, type: "comment", sort: "new", period: "week",
  }), {
    screen: "explore", q: query, feed: undefined,
    type: "comment", sort: "new", period: "week",
  });
  assert.deepEqual(viewFromSearchParams({ view: "explore", type: ["comment", "story"], sort: "new", period: "day" }), {
    screen: "explore", q: "", feed: undefined,
    type: "comment", sort: "new", period: "day",
  });
  assert.deepEqual(viewFromSearchParams({ post: "not-an-id", user: "alice", view: "explore", q: "saved" }), {
    screen: "profile", name: "alice",
  });
  assert.deepEqual(viewFromSearchParams({ post: "9007199254740992", view: "explore", q: "saved" }), {
    screen: "explore", q: "saved", feed: undefined,
    type: "story", sort: "relevance", period: "all",
  });
});

test("Explore defaults, invalid fields and old query-only URLs remain safe", () => {
  assert.deepEqual(viewFromURL("?view=explore"), { screen: "explore", q: "", feed: undefined, type: "story", sort: "relevance", period: "all" });
  assert.deepEqual(viewFromURL("?view=explore&q=old+link"), { screen: "explore", q: "old link", feed: undefined, type: "story", sort: "relevance", period: "all" });
  assert.deepEqual(viewFromURL("?view=explore&type=unknown&sort=hot&period=forever"), { screen: "explore", q: "", feed: undefined, type: "story", sort: "relevance", period: "all" });
  assert.equal(viewURL({ screen: "explore", q: "", type: "story", sort: "relevance", period: "all" }), "/feed?view=explore");
});

test("feed preference uses a secure same-site cookie and tolerates disabled storage", () => {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, "location");
  const documentMock = { cookie: "" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: documentMock });
  Object.defineProperty(globalThis, "location", { configurable: true, value: { protocol: "https:" } });
  try {
    rememberHomeFeed("top");
    assert.match(documentMock.cookie, /^hacx_home_feed=top;/);
    assert.match(documentMock.cookie, /SameSite=Lax/);
    assert.match(documentMock.cookie, /; Secure$/);
    Object.defineProperty(documentMock, "cookie", { configurable: true, set() { throw new Error("Storage disabled"); } });
    assert.doesNotThrow(() => rememberHomeFeed("new"));
  } finally {
    if (documentDescriptor) Object.defineProperty(globalThis, "document", documentDescriptor);
    else Reflect.deleteProperty(globalThis, "document");
    if (locationDescriptor) Object.defineProperty(globalThis, "location", locationDescriptor);
    else Reflect.deleteProperty(globalThis, "location");
  }
});


test("a cached shell reads the current feed preference without trusting other cookies", () => {
  assert.equal(rememberedHomeFeed("other=top; hacx_home_feed=new; session=not-a-real-token"), "new");
  assert.equal(rememberedHomeFeed("hacx_home_feed=invalid; other=top"), undefined);
  assert.equal(viewURL({ screen: "home" }), "/feed");
});

test("Article URLs keep the story id across a round trip and a bare popstate", () => {
  const url = viewURL({ screen: "reader", id: 1987 });
  assert.equal(url, "/feed?view=reader&article=1987");
  assert.deepEqual(viewFromURL(url), { screen: "reader", id: 1987 });
  assert.deepEqual(viewFromURL("?article=1987"), { screen: "reader", id: 1987 });
  assert.deepEqual(viewFromURL("?view=reader&post=1987"), { screen: "reader", id: 1987 });
  assert.deepEqual(viewFromURL("?view=reader"), { screen: "reader" });
  assert.equal(viewURL({ screen: "post", id: 1987 }), "/feed?post=1987");
  assert.deepEqual(viewFromURL("?post=1987"), { screen: "post", id: 1987 });
});

test("legacy root app query params resolve to /feed redirect targets", () => {
  assert.equal(legacyFeedRedirect({}), null);
  assert.equal(legacyFeedRedirect({ utm_source: "hn" }), null);
  assert.equal(legacyFeedRedirect({ post: "123", utm_source: "hn" }), "/feed?post=123&utm_source=hn");
  assert.equal(legacyFeedRedirect({ user: "alice" }), "/feed?user=alice");
  assert.equal(legacyFeedRedirect({ feed: "top" }), "/feed?feed=top");
  assert.equal(legacyFeedRedirect({ view: "explore", q: "sqlite" }), "/feed?view=explore&q=sqlite");
  assert.equal(legacyFeedRedirect({ share: "1", title: "Hi", url: "https://example.com" }), "/feed?share=1&title=Hi&url=https%3A%2F%2Fexample.com");
});
