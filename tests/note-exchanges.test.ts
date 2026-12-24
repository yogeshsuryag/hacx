import assert from "node:assert/strict";
import test from "node:test";
import { endNotes, getNote, joinNotes, listNotes, MAX_TURNS, noteText, replyToNote } from "../lib/note-exchanges.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

function setup() {
  const { db } = sqliteD1();
  const join = (user: string, story = 42, message = "from " + user) =>
    joinNotes(db, user, story, "A story", message);
  return { db, join };
}

test("a note stays private until a second reader independently contributes to the same story", async () => {
  const { db, join } = setup();
  const alice = await join("alice");
  assert.equal(alice.theirs, null);
  assert.equal(alice.peer, null);
  assert.equal(await getNote(db, "bob", 42), null);
  assert.deepEqual(await listNotes(db, "bob"), []);
  assert.equal((await join("bob", 11)).peer, null);
  assert.deepEqual(await join("alice"), alice);
  await assert.rejects(join("alice", 42, "replacement"), /already/);
  const bob = await join("bob");
  assert.equal(bob.id, alice.id);
  assert.equal(bob.mine, "from bob");
  assert.equal(bob.theirs, "from alice");
  assert.equal((await getNote(db, "alice", 42))?.theirs, "from bob");
  const [summary] = await listNotes(db, "alice");
  assert.equal(summary.peer, "bob");
  assert.ok(!JSON.stringify(summary).includes("from "));
  const third = await join("third");
  assert.equal(third.peer, null);
  assert.notEqual(third.id, alice.id);
  assert.equal((await join("fourth")).peer, "third");
  await assert.rejects(endNotes(db, "alice", alice, false), /changed/, "a stale cancellation cannot erase a match");
});

test("private replies check membership, version and turn on each write", async () => {
  const { db, join } = setup();
  const pending = await join("a");
  await assert.rejects(replyToNote(db, "a", pending, "before reveal"), /changed/);
  await assert.rejects(endNotes(db, "a", pending, true), /changed/);
  const pair = await join("b");
  await assert.rejects(replyToNote(db, "outside", pair, "bad"), /changed/);
  await assert.rejects(endNotes(db, "outside", pair, true), /changed/);
  await assert.rejects(endNotes(db, "outside", pair, false), /changed/);
  const reply = await replyToNote(db, "a", pair, "first");
  assert.equal(reply.lastBy, "a");
  assert.equal(reply.replies[0].text, "first");
  await assert.rejects(replyToNote(db, "a", reply, "double"), /changed/);
  await assert.rejects(replyToNote(db, "b", pair, "stale"), /changed/);
  let latest = reply;
  for (let i = 1; i < MAX_TURNS; i++) latest = await replyToNote(db, i % 2 ? "b" : "a", latest, "next");
  await assert.rejects(replyToNote(db, "a", latest, "beyond cap"), /changed/);
  assert.equal((await getNote(db, "b", 42))?.replies.length, MAX_TURNS);
  await endNotes(db, "b", latest, false);
  assert.equal(await getNote(db, "a", 42), null);
  assert.deepEqual(await listNotes(db, "b"), []);
  assert.notEqual((await join("a")).id, pair.id);
});

test("blocking ends every exchange with that peer alone and works in either direction", async () => {
  const { db, join } = setup();
  await join("a");
  const matched = await join("b");
  await join("b", 17);
  await join("a", 17);
  await join("c", 9);
  await join("a", 9);
  await endNotes(db, "a", matched, true);
  assert.deepEqual(await listNotes(db, "b"), []);
  assert.equal((await listNotes(db, "a"))[0].peer, "c");
  await join("b");
  assert.equal((await join("a")).peer, null);
  await join("a", 13);
  assert.equal((await join("b", 13)).peer, null);
  assert.ok((await join("c", 13)).peer);
});

test("a waiting reader can withdraw and empty or oversized notes cannot be sent", async () => {
  const { db, join } = setup();
  for (const bad of [null, 13, " ", "a".repeat(501)]) assert.throws(() => noteText(bad));
  assert.equal(noteText("  a\nb  "), "a\nb");
  await endNotes(db, "a", await join("a"), false);
  assert.equal((await join("b")).peer, null);
});
