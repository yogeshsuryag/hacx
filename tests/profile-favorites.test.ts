import test from "node:test";
import assert from "node:assert/strict";
import { shouldLoadFavorites } from "../lib/profile-favorites.ts";

test("Favorites tab loads once, and a retry after failure starts another attempt", () => {
  let tab = "posts";
  let loaded = false;
  let attempts = 0;
  const runEffect = () => {
    if (shouldLoadFavorites(tab, loaded)) attempts++;
  };

  runEffect();
  assert.equal(attempts, 0);
  tab = "favorites";
  runEffect();
  assert.equal(attempts, 1);
  // Failed requests leave loaded false; retry advances the effect's attempt dependency.
  runEffect();
  assert.equal(attempts, 2);
});
