import { test } from "node:test";
import assert from "node:assert/strict";
import { createBackClickTracker, createBackPopGuard, isRepeatBackClick, resolveBackTarget, type HacxEntry } from "../lib/history.ts";

const entry = (key: string, index: number): HacxEntry => ({ v: 1, key, index });

const home = entry("home", 0);
const post = entry("post", 1);
const profile = entry("profile", 2);
const backTargets = {
  post: { view: "home", entry: home },
  profile: { view: "post", entry: post },
};

// Models setTimeout 0: callbacks queue up and run only when the whole task
// (all click listeners, including React's delegated onClick) has finished.
function fakeMacrotask() {
  const queued: Array<() => void> = [];
  return {
    schedule: (fn: () => void) => { queued.push(fn); },
    flush() { queued.splice(0).forEach(fn => fn()); },
  };
}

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

test("back click detail is honoured only inside the click that recorded it", () => {
  const end: Array<() => void> = [];
  const tracker = createBackClickTracker(invalidate => end.push(invalidate));

  tracker.record(1); // first click of a double click on Go back
  assert.equal(tracker.consume(), 1);
  assert.equal(isRepeatBackClick(tracker.consume()), false); // consumed once

  tracker.record(2); // second click of that double click
  assert.equal(tracker.consume(), 2);
  assert.equal(isRepeatBackClick(2), true);

  // A later back with no click in front of it reads no detail at all.
  assert.equal(tracker.consume(), 0);
  end.forEach(invalidate => invalidate());
  assert.equal(tracker.consume(), 0);
});

test("a stale double-click detail from unrelated text never swallows a later back", () => {
  const end: Array<() => void> = [];
  const tracker = createBackClickTracker(invalidate => end.push(invalidate));

  // A double click on plain text records detail 2 but never calls goBack.
  tracker.record(2);
  // The click's task ends before any back is triggered (keyboard, swipe, or a
  // programmatic call), so its marker expires in a macrotask.
  end.forEach(invalidate => invalidate());
  const detail = tracker.consume();
  assert.equal(detail, 0);
  assert.equal(isRepeatBackClick(detail), false);
});

test("a microtask between the capture listener and React's onClick keeps the click detail", async () => {
  // Trusted input runs a microtask checkpoint after each listener callback, so
  // a queueMicrotask expiry would fire here — between the window capture
  // listener and the root's delegated onClick — and goBack would read 0.
  const task = fakeMacrotask();
  const tracker = createBackClickTracker(task.schedule);

  tracker.record(2); // window capture listener
  await Promise.resolve(); // microtask checkpoint before React's onClick
  assert.equal(tracker.consume(), 2); // goBack still sees the real detail
});

test("the macrotask boundary expires a stale double-click detail", () => {
  const task = fakeMacrotask();
  const tracker = createBackClickTracker(task.schedule);

  tracker.record(2); // double click on unrelated text, no goBack in this click
  task.flush(); // setTimeout 0 runs after the whole click dispatch task
  assert.equal(tracker.consume(), 0); // later keyboard/swipe/programmatic back reads 0
});

test("a newer click supersedes the invalidation of an older click", () => {
  const end: Array<() => void> = [];
  const tracker = createBackClickTracker(invalidate => end.push(invalidate));
  tracker.record(2);
  tracker.record(1);
  // A late invalidation from the older click must not clear the newer marker.
  end[0]();
  assert.equal(tracker.consume(), 1);
});

test("a double click on Go back pops once while an unrelated double click leaves later backs intact", () => {
  const end: Array<() => void> = [];
  const tracker = createBackClickTracker(invalidate => end.push(invalidate));
  let current: HacxEntry | undefined = profile;
  let view = "profile";
  let pops = 0;
  const goBack = () => {
    if (isRepeatBackClick(tracker.consume())) return;
    const target = resolveBackTarget(current, backTargets);
    if (!target) return;
    current = target.entry;
    view = target.view;
    pops++;
  };

  tracker.record(1); goBack(); // profile -> post
  tracker.record(2); goBack(); // repeat click suppressed
  assert.equal(pops, 1);
  assert.equal(view, "post");

  // Unrelated double click: its stale detail expires at the task boundary.
  tracker.record(2);
  end.forEach(invalidate => invalidate());

  goBack(); // a later back without a click must still pop
  assert.equal(pops, 2);
  assert.equal(view, "home");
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
