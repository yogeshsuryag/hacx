import { draftKey, normalizeDraft, restoreEditDraft } from "../lib/drafts.ts";
import { defaultPreferences, normalizePreferences } from "../lib/preferences.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  postIdFromLocation,
  decode,
  attributes,
  formFields,
  voteLink,
  voteState,
  scoreFromPage,
} from "../lib/hn-forms.ts";
import { seal, unseal, unsealWithRotation } from "../lib/session-crypto.ts";
import { safeUrl, plain, domain, age } from "../lib/hn.ts";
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
  assert.match(one, /^v1:[a-f0-9]{64}:/);
  assert.ok(!one.includes("test"));
  await assert.rejects(unseal(one.slice(0, -2) + "ff", key));
  await assert.rejects(unseal(one, "b2".repeat(32)));
  await assert.rejects(seal(value, ""));
});

test("session encryption rotates current, previous, and legacy ciphertext", async () => {
  const current = "a1".repeat(32), previous = "b2".repeat(32), value = "legacy session";
  const oldKey = await crypto.subtle.importKey("raw", Uint8Array.from(previous.match(/../g)!, x => parseInt(x, 16)), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, oldKey, new TextEncoder().encode(value));
  const legacy = [...iv, ...new Uint8Array(encrypted)].map(x => x.toString(16).padStart(2, "0")).join("");
  const oldSealed = await seal(value, previous);
  assert.equal(await unseal(oldSealed, current, previous), value);
  assert.equal((await unsealWithRotation(oldSealed, { current, previous })).needsReseal, true);
  assert.equal((await unsealWithRotation(oldSealed, { current: previous })).needsReseal, false);
  const legacyCurrent = await unsealWithRotation(legacy, { current: previous });
  assert.equal(legacyCurrent.value, value);
  assert.equal(legacyCurrent.needsReseal, true);
  assert.equal(await unseal(legacy, previous), value);
  assert.equal(await unseal(legacy, current, previous), value);
  assert.equal((await unsealWithRotation(legacy, { current: current, previous })).needsReseal, true);
  await assert.rejects(unseal(legacy, current));
  await assert.rejects(unseal(oldSealed, current));
  await assert.rejects(unsealWithRotation(oldSealed, { current }));
});

test("vote parsing ignores malformed and ambiguous permission links", () => {
  for (const href of [
    "http://[",
    "https://other:secret@news.ycombinator.com/vote?id=12&how=up&auth=token",
    "vote?id=12&id=13&how=up&auth=token",
    "vote?id=012&how=up&auth=token",
    "vote?id=12&how=up&how=un&auth=token",
    "vote?id=12&how=up&auth=token&auth=other",
    "vote?id=12&how=up&auth=",
  ]) {
    const html = `<a href="${href}">up</a>`;
    assert.deepEqual(voteState(html), {}, href);
    assert.throws(() => voteLink(html, 12, "up"), /not available/, href);
  }
  const html = '<a href="http://[">broken</a><a href="vote?id=12&how=up&auth=ok">up</a>';
  assert.equal(voteState(html)[12].liked, false);
  assert.equal(new URL(voteLink(html, 12, "up")).searchParams.get("auth"), "ok");
});

test("vote state comes from HN permissions and scores", () => {
  const html =
    '<a href="vote?id=12&amp;how=un&amp;auth=abc">unvote</a><span class="score" id="score_12">123 points</span><a href="vote?id=13&amp;how=up&amp;auth=def">up</a>';
  assert.deepEqual(voteState(html)[12], {
    liked: true,
    canVote: true,
    score: 123,
  });
  assert.equal(voteState(html)[13].liked, false);
  assert.equal(scoreFromPage(html, 99), undefined);
});
test("malformed or stale preferences cannot break the application", () => {
  assert.deepEqual(normalizePreferences(null), {
    theme: "system",
    interests: [],
    compact: true,
    hideRead: false,
    notifications: false,
    openLinksInHacx: true,
  });
  assert.deepEqual(
    normalizePreferences({
      theme: "evil",
      interests: ["Science", "Science", "not-a-topic", {}],
      compact: "yes",
      hideRead: true,
    }).interests,
    ["Science"],
  );
  assert.equal(normalizePreferences({ theme: "dark" }).theme, "dark");
  assert.equal(normalizePreferences({ theme: "light" }).theme, "light");
  assert.equal(normalizePreferences({ theme: "invalid" }).theme, "system");
  assert.equal(normalizePreferences({}).openLinksInHacx, true);
  assert.equal(normalizePreferences({ openLinksInHacx: false }).openLinksInHacx, false);
  assert.equal(normalizePreferences({ openLinksInHacx: "no" }).openLinksInHacx, true);
});

test("compact feed defaults on without overriding explicit preferences", () => {
  assert.equal(defaultPreferences.compact, true);
  for (const input of [null, {}, { compact: true }, { compact: "yes" }, { compact: null }]) {
    assert.equal(normalizePreferences(input).compact, true);
  }
  assert.equal(normalizePreferences({ compact: false }).compact, false);
});

test("composer drafts retain all fields and separate users and quote targets", () => {
  const draft = {
    title: "A useful article",
    url: "https://example.com/article",
    text: "Some context.",
  };
  assert.deepEqual(normalizeDraft(draft), draft);
  assert.equal(normalizeDraft("older text draft").text, "older text draft");
  assert.deepEqual(normalizeDraft(null), { title: "", url: "", text: "" });
  assert.notEqual(draftKey("alice", 123, true), draftKey("bob", 123, true));
  assert.notEqual(draftKey("alice", 123, true), draftKey("alice", 456, true));
  assert.notEqual(draftKey("alice", 123, true), draftKey("alice", 123, false));
});


test("archive dates switch to the viewer's timezone only once the clock is local", () => {
  // Apr 4 2007 19:16 UTC is already Apr 5 in Asia/Kolkata (UTC+5:30).
  const posted = Date.parse("2007-04-04T19:16:00Z") / 1000;
  const later = Date.parse("2026-11-20T00:00:00Z");
  const priorZone = process.env.TZ;
  try {
    process.env.TZ = "Asia/Kolkata";
    assert.equal(age(posted, later), "Apr 4, 2007");
    assert.equal(age(posted, later, false), "Apr 4, 2007");
    assert.equal(age(posted, later, true), "Apr 5, 2007");
    process.env.TZ = "America/Los_Angeles";
    assert.equal(age(posted, later, true), "Apr 4, 2007");
  } finally {
    if (priorZone === undefined) delete process.env.TZ;
    else process.env.TZ = priorZone;
  }
});

test("timestamps use the serialized clock and a stable archive date across timezones", () => {
  const posted = Date.parse("2026-10-01T00:15:00Z") / 1000;
  const clock = (posted + 3599) * 1000;
  assert.equal(age(posted, clock), "59m");
  assert.equal(age(posted, clock + 1000), "1h");
  const priorZone = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles";
    const west = age(posted, (posted + 86400 * 10) * 1000);
    process.env.TZ = "Asia/Kolkata";
    assert.equal(age(posted, (posted + 86400 * 10) * 1000), west);
    assert.equal(west, "Oct 1");
  } finally {
    if (priorZone === undefined) delete process.env.TZ;
    else process.env.TZ = priorZone;
  }
});


test("publication destinations only open real HN item URLs", () => {
  assert.equal(postIdFromLocation("https://news.ycombinator.com/item?id=123#456"), 123);
  assert.equal(postIdFromLocation("item?id=123"), 123);
  for (const location of [undefined, "/newest", "/item?id=-1", "/item?id=no", "https://evil.test/item?id=123", "javascript:alert(1)"])
    assert.equal(postIdFromLocation(location), undefined);
});


test("form text decodes entities once without changing literal HN markup", () => {
  assert.equal(decode("&amp;lt; &#x1F680; &#8217; &lt;code&gt;"), "&lt; 🚀 ’ <code>");
  assert.equal(decode("&#0; &#xD800;"), "� �");
});


test("reopened edit drafts show concurrent HN changes before offering restoration", () => {
  const draft = { fields: { text: "my draft" }, original: { text: "before" } };
  assert.deepEqual(restoreEditDraft({text:"before"},draft), { fields:{text:"my draft"},conflict:null });
  assert.deepEqual(restoreEditDraft({text:"changed elsewhere"},draft), {
    fields:{text:"changed elsewhere"},conflict:{text:"my draft"},
  });
  assert.deepEqual(restoreEditDraft({text:"latest"},null),{fields:{text:"latest"},conflict:null});
});


test("unchanged edit drafts follow the latest HN version and restore only modified fields", () => {
  const latest={title:"New title",text:"before"};
  assert.deepEqual(restoreEditDraft(latest,{fields:{title:"Old title",text:"before"},original:{title:"Old title",text:"before"}}),{fields:latest,conflict:null});
  const restored=restoreEditDraft(latest,{fields:{title:"Old title",text:"my draft"},original:{title:"Old title",text:"before"}});
  assert.deepEqual(restored.conflict,{title:"New title",text:"my draft"});
});
