import { test } from "node:test";
import assert from "node:assert/strict";
import { attributes, formFields, voteLink } from "../lib/hn-forms.ts";
import { seal, unseal } from "../lib/session-crypto.ts";
import { safeUrl, plain, domain } from "../lib/hn.ts";
test("only http(s) source URLs are navigable", () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "//evil.example",
    "",
  ])
    assert.equal(safeUrl(url), undefined);
  assert.equal(
    safeUrl("https://example.com/a?b=1"),
    "https://example.com/a?b=1",
  );
  assert.equal(domain("not a url"), "news.ycombinator.com");
  assert.equal(plain("a <i>b</i> &amp; c"), "a b & c");
});
test("HN form parser handles attribute ordering, quoting and entities", () => {
  assert.deepEqual(
    attributes('<input value="a&amp;b" type=hidden name=fnid>'),
    { value: "a&b", type: "hidden", name: "fnid" },
  );
  const html =
    '<form action="comment" method=post><input value="123" name="parent" type="hidden"><input type=hidden name=hmac value="abc&amp;def"><textarea name=text></textarea></form>';
  assert.deepEqual(formFields(html, "parent"), {
    action: "https://news.ycombinator.com/comment",
    fields: { parent: "123", hmac: "abc&def" },
  });
  assert.throws(
    () =>
      formFields(
        '<form action="https://evil.example"><input type=hidden name=parent value=1></form>',
        "parent",
      ),
    /Unexpected/,
  );
  assert.throws(
    () => formFields("<p>thread closed</p>", "parent"),
    /not available/,
  );
});
test("vote tokens are tied to exact item, host and action", () => {
  const html =
    '<a href="vote?id=12&amp;how=up&amp;auth=token&amp;goto=item%3Fid%3D12">up</a><a href="https://evil.example/vote?id=99&how=up&auth=x">bad</a>';
  assert.equal(
    new URL(voteLink(html, 12, "up")).searchParams.get("auth"),
    "token",
  );
  assert.throws(() => voteLink(html, 99, "up"), /not available/);
  assert.throws(() => voteLink(html, 12, "un"), /no active/);
  assert.throws(
    () => voteLink('<a href="vote?id=12&how=up">up</a>', 12, "up"),
    /not available/,
  );
});
test("session encryption is authenticated, randomized, and requires a key", async () => {
  const key = "a1".repeat(32),
    value = "user=test&secret";
  const one = await seal(value, key),
    two = await seal(value, key);
  assert.notEqual(one, two);
  assert.equal(await unseal(one, key), value);
  assert.ok(!one.includes("test"));
  await assert.rejects(unseal(one.slice(0, -2) + "ff", key));
  await assert.rejects(unseal(one, "b2".repeat(32)));
  await assert.rejects(seal(value, ""));
});
