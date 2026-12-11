import assert from "node:assert/strict";
import test from "node:test";
import { aboutToHtml, buildXuserBody, cleanAbout, decodeEntities, parseXuserForm, profileWriteResult } from "../lib/hn-profile-form.ts";

const html = `<html><body><a href="logout?auth=x">logout</a>
<form action="xuser" method="post"><input type="hidden" name="id" value="ada"><input type="hidden" name="hmac" value="abc123">
<table><tr><td>about:</td><td><textarea cols="60" rows="5" wrap="virtual" name="about">Line one &amp; more\r\n\r\nhttps://ada.dev &lt;3</textarea></td></tr>
<tr><td>email:</td><td><input type="text" name="email" value="ada@example.com" size="60"></td></tr>
<tr><td>showdead:</td><td><select name="showd"><option value="no">no</option><option value="yes" selected>yes</option></select></td></tr>
<tr><td>noprocrast:</td><td><select name="nopro"><option>no</option><option>yes</option></select></td></tr>
<tr><td>maxvisit:</td><td><input type="text" name="maxv" value="20"></td></tr>
<tr><td><input type="submit" value="update"></td></tr></table></form></body></html>`;

test("parses every field of the HN profile form with its current value", () => {
  const { fields, about } = parseXuserForm(html);
  assert.deepEqual(fields.map(([n]) => n), ["id", "hmac", "about", "email", "showd", "nopro", "maxv"]);
  assert.equal(about, "Line one & more\n\nhttps://ada.dev <3");
  assert.deepEqual(fields.find(([n]) => n === "showd"), ["showd", "yes"]);
  assert.deepEqual(fields.find(([n]) => n === "nopro"), ["nopro", "no"]);
  assert.deepEqual(fields.find(([n]) => n === "hmac"), ["hmac", "abc123"]);
});

test("accepts the live HN form action \"/xuser\" and selected=\"t\" options", () => {
  const { fields, about } = parseXuserForm(html.replace('action="xuser"', 'class="profileform" action="/xuser"').replace('<option value="yes" selected>', '<option selected="t">yes</option>'));
  assert.equal(about, "Line one & more\n\nhttps://ada.dev <3");
  assert.deepEqual(fields.find(([n]) => n === "showd"), ["showd", "yes"]);
});

test("rebuilding the form body changes only about and keeps hmac and every other value", () => {
  const { fields } = parseXuserForm(html);
  const body = buildXuserBody(fields, "New bio\nsecond line");
  const out = Object.fromEntries(body.entries());
  assert.equal(out.about, "New bio\r\nsecond line");
  for (const [n, v] of fields) if (n !== "about") assert.equal(out[n], v);
  assert.deepEqual([...body.keys()], fields.map(([n]) => n));
});

test("refuses a page without the xuser form, hmac, or id", () => {
  assert.throws(() => parseXuserForm("<html>login</html>"), /profile form/);
  assert.throws(() => parseXuserForm('<form action="xuser"><textarea name="about"></textarea></form>'), /changed/);
});

test("a profile save is accepted only when Hacker News sends you back to your page", () => {
  assert.equal(profileWriteResult(302, "https://news.ycombinator.com/user?id=ada", "", "ada"), "ok");
  assert.equal(profileWriteResult(303, "user?id=ada", "", "ada"), "ok");
  assert.equal(profileWriteResult(200, null, "<a href='logout?'>logout</a>", "ada"), "ok");
  assert.equal(profileWriteResult(302, "https://news.ycombinator.com/login", "", "ada"), "session");
  assert.equal(profileWriteResult(200, null, "<form method='post'><input name='acct'></form>", "ada"), "session");
  assert.equal(profileWriteResult(302, "https://news.ycombinator.com/user?id=other", "", "ada"), "rejected");
  assert.equal(profileWriteResult(403, null, "", "ada"), "rejected");
  assert.equal(profileWriteResult(302, "https://evil.example/user?id=ada", "", "ada"), "rejected");
});

test("about is cleaned and length limited, and previewed as escaped paragraphs", () => {
  assert.equal(cleanAbout("  hi\r\nthere\u0000 "), "hi\nthere");
  assert.throws(() => cleanAbout("x".repeat(5001)), /5000/);
  assert.throws(() => cleanAbout(5 as never), /text/);
  assert.equal(decodeEntities("a &#x27;b&#39; &lt;c&gt;"), "a 'b' <c>");
  const out = aboutToHtml("a <b>\n\nsee https://x.dev/y");
  assert.ok(out.includes("<p>a &lt;b&gt;</p>") && out.includes('<a href="https://x.dev/y"'));
});
