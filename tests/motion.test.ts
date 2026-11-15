import test from "node:test";
import assert from "node:assert/strict";
import { screenDirection } from "../lib/motion.ts";

test("screen navigation pushes new screens and pops to retained screens", () => {
  assert.equal(screenDirection("home", "post:1", ["home"]), "push");
  assert.equal(screenDirection("post:1", "home", ["home", "post:1"]), "pop");
  assert.equal(screenDirection("home", "home", ["home"]), "push");
});
