import test from "node:test";
import assert from "node:assert/strict";
import { screenDirection } from "../lib/motion.ts";

test("screen navigation pushes new screens and pops to retained screens", () => {
  assert.equal(screenDirection("home", "post:1", ["home"]), "push");
  assert.equal(screenDirection("post:1", "home", ["home", "post:1"]), "pop");
  assert.equal(screenDirection("post:1", "post:2", ["home", "post:1"]), "push");
  assert.equal(screenDirection("post:2", "post:1", ["home", "post:1", "post:2"]), "pop");
  assert.equal(screenDirection("home", "explore", ["home"]), "neutral");
  assert.equal(screenDirection("profile:alice", "post:1", ["profile:alice"]), "push");
  assert.equal(screenDirection("post:1", "profile:alice", ["profile:alice", "post:1"]), "pop");
  assert.equal(screenDirection("home", "home", ["home"]), "neutral");
});
