import { test } from "node:test";
import assert from "node:assert/strict";
import { managementForm, managementLinks } from "../lib/hn-manage.ts";

test("management links are bound to the exact HN host, path, and authoring id", () => {
  const html = [
    '<a href="https://news.ycombinator.com/edit?id=12&amp;v=1">edit</a>',
    '<a href="https://news.ycombinator.com/delete-confirm?id=12&amp;auth=x">delete</a>',
    '<a href="https://evil.example/edit?id=12">wrong host</a>',
    '<a href="http://news.ycombinator.com/edit?id=12">wrong scheme</a>',
    '<a href="https://news.ycombinator.com/edit?id=13">wrong id</a>',
    '<a href="https://news.ycombinator.com.evil/edit?id=12">lookalike</a>',
    '<a href="https://news.ycombinator.com/edit?id=12&amp;id=12">ambiguous id</a>',
    '<a href="http://[bad/edit?id=12">malformed</a>',
  ].join("");
  assert.deepEqual(managementLinks(html, 12), {
    edit: "https://news.ycombinator.com/edit?id=12&v=1",
    delete: "https://news.ycombinator.com/delete-confirm?id=12&auth=x",
  });
});

test("edit management form retains hidden HMAC and raw escaped markup", () => {
  const html = '<form method="post" action="/xedit"><input type="hidden" name="id" value="42"><input name="hmac" type="hidden" value="a&amp;b"><input name="title" value="A &amp; B"><input type="text" name="url" value="https://example.com/?a=1&amp;b=2"><textarea name="text">&lt;p&gt;A &amp; B&lt;/p&gt;</textarea></form>';
  assert.deepEqual(managementForm(html, 42, "edit"), {
    action: "https://news.ycombinator.com/xedit",
    fields: { id: "42", hmac: "a&b" },
    editable: { title: "A & B", url: "https://example.com/?a=1&b=2", text: "<p>A & B</p>" },
  });
});

test("management forms fail closed on login, hostile, wrong-action, and read-only forms", () => {
  for (const html of [
    '<form method=post action="https://evil.example/xedit"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title></form>',
    '<form method=post action="/login"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title></form>',
    '<form method=get action="/xedit"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title></form>',
    '<form method=post action="/xdelete"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title></form>',
    '<form method=post action="/xedit"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title readonly></form>',
    '<form method=post action="/xedit"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title disabled></form>',
    '<form method=post action="/xedit"><input type=hidden name=id value=1><input type=hidden name=hmac value=x><input name=title><input name=title></form>',
  ]) assert.throws(() => managementForm(html, 1, "edit"));
});

test("delete form includes only the explicit affirmative submit control", () => {
  const html = '<form method=post action="/xdelete"><input type=hidden name=id value=9><input type=hidden name=hmac value="token&amp;part"><input type=submit name=cancel value="No"><button type=submit name=do value="Delete">Delete</button></form>';
  assert.deepEqual(managementForm(html, 9, "delete"), {
    action: "https://news.ycombinator.com/xdelete",
    fields: { id: "9", hmac: "token&part", do: "Delete" },
    editable: {},
  });
  assert.throws(() => managementForm('<form method=post action="/xdelete"><input type=hidden name=id value=9><input type=hidden name=hmac value=x><input type=submit name=do value="No"></form>', 9, "delete"));
});


test("relative HN links and unnamed confirmation buttons work without posting the cancel control", () => {
  assert.equal(managementLinks('<a href="edit?id=12">edit</a>',12).edit, "https://news.ycombinator.com/edit?id=12");
  const form = '<form method=post action=xdelete><input type=hidden name=id value=12><input type=hidden name=hmac value=secret><input type=submit value=Yes><input type=submit name=cancel value=No></form>';
  assert.deepEqual(managementForm(form,12,"delete").fields, { id:"12", hmac:"secret" });
});
