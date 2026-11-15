import { test } from "node:test";
import assert from "node:assert/strict";
import { cookie } from "../lib/session-cookie.ts";

test("session cookies always set Secure outside dev even when request URL is HTTP", () => {
  const value = cookie(new Request("http://hacx.example/login"), "abc", 60);
  assert.match(value, /; HttpOnly;/);
  assert.match(value, /; SameSite=Strict;/);
  assert.match(value, /; Path=\//);
  assert.match(value, /; Secure$/);
});
