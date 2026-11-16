import { test } from "node:test";
import assert from "node:assert/strict";
import { createBackPopGuard, isRepeatBackClick, resolveBackTarget, type HacxEntry } from "../lib/history.ts";

const entry = (key: string, index: number): HacxEntry => ({ v: 1, key, index });

const home = entry("home", 0);
const post = entry("post", 1);
const profile = entry("profile", 2);
const backTargets = {
  post: { view: "home", entry: home },
  profile: { view: "post", entry: post },
};

test("a second back resolves from the app's current entry, not stale browser history.state", () => {
  // WebKit can leave history.state on the profile after the first back has
  // already applied the post view. Reading it would target the post again and
  // look like a no-op; the app's own current entry targets Home.
  assert.equal(resolveBackTarget(profile, backTargets)?.view, "post");
  assert.equal(resolveBackTarget(post, backTargets)?.view, "home");
  assert.equal(resolveBackTarget(home, backTargets), undefined);
});

test("an optimistic pop guard consumes each late popstate by key, in any order", () => {
  const guard = createBackPopGuard();
  guard.arm("post");
  guard.arm("home");
  assert.equal(guard.pending, 2);
  // WebKit delivers the second back's pop first, then the first back's late pop.
  assert.equal(guard.consumePop("home"), true);
  assert.equal(guard.consumePop("post"), true);
  assert.equal(guard.pending, 0);
  // A genuine Forward to the post is not suppressed.
  assert.equal(guard.consumePop("post"), false);
});

test("an in-order pop and a fresh navigation both release the guard", () => {
  const guard = createBackPopGuard();
  guard.arm("post");
  assert.equal(guard.consumePop("post"), true);
  assert.equal(guard.consumePop("post"), false);
  guard.arm("home");
  assert.equal(guard.pending, 1);
  guard.clear();
  assert.equal(guard.pending, 0);
  assert.equal(guard.consumePop("home"), false);
});

test("only the repeat click of a double click is suppressed", () => {
  assert.equal(isRepeatBackClick(0), false); // keyboard activation
  assert.equal(isRepeatBackClick(1), false); // deliberate click / second separate back
  assert.equal(isRepeatBackClick(2), true);  // second click of a double click
});

test("two backs then Forward survive WebKit-style late popstates", () => {
  let current: HacxEntry | undefined = profile;
  let view = "profile";
  const guard = createBackPopGuard();
  const back = () => {
    if (isRepeatBackClick(1)) return;
    const target = resolveBackTarget(current, backTargets);
    if (!target) return;
    guard.arm(target.entry?.key);
    current = target.entry;
    view = target.view;
  };
  const onPop = (key: string) => {
    if (guard.consumePop(key)) return; // already applied synchronously
    // A real traversal restores the view named by the URL.
    if (key === "post") { current = post; view = "post"; }
    else if (key === "home") { current = home; view = "home"; }
  };

  back(); // profile -> post
  assert.equal(view, "post");
  back(); // post -> home (uses current entry, not stale history.state)
  assert.equal(view, "home");

  // The first back's popstate arrives only after the second click, and out of
  // order. Neither may re-apply the post screen over Home.
  onPop("post");
  onPop("home");
  assert.equal(view, "home");
  assert.equal(current?.key, "home");

  // Forward is a genuine traversal and restores the post.
  onPop("post");
  assert.equal(view, "post");
});
