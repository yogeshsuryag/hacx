import { test } from "node:test";
import assert from "node:assert/strict";
import { createVoteOrdering, runOwnedVoteOperation, type VoteSession } from "../lib/vote-operation.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("delayed vote reads and writes cannot apply or announce across session transitions", async () => {
  for (const transition of ["logout", "account change", "same-owner new session"] as const) {
    for (const outcome of ["success", "failure"] as const) {
      for (const operation of ["read", "write"] as const) {
        let session: VoteSession = { owner: "alice", epoch: 4 };
        const pending = deferred<{ votes: Record<number, { liked: boolean }> }>();
        const applied: unknown[] = [];
        const announced: unknown[] = [];
        const task = runOwnedVoteOperation({
          session: { ...session },
          isCurrent: (expected) => session.owner === expected.owner && session.epoch === expected.epoch,
          run: () => pending.promise,
          onSuccess: (result) => applied.push(result),
          onFailure: (error) => announced.push(error),
        });
        session = transition === "logout"
          ? { owner: "alice", epoch: 5 }
          : transition === "account change"
            ? { owner: "bob", epoch: 5 }
            : { owner: "alice", epoch: 5 };
        if (outcome === "success") pending.resolve({ votes: { 99: { liked: true } } });
        else pending.reject(new Error("old request failed"));
        const success = await task;
        assert.equal(success, false, `${transition}: ${operation} ${outcome} must be stale`);
        assert.deepEqual(applied, []);
        assert.deepEqual(announced, []);
      }
    }
  }
});

test("vote ordering protects acknowledged rows while retaining unrelated read rows", async () => {
  const ordering = createVoteOrdering();
  const session: VoteSession = { owner: "alice", epoch: 1 };
  const current = () => true;
  let votes: Record<number, { liked: boolean }> = {};
  const read = deferred<{ votes: Record<number, { liked: boolean }> }>();
  const oldRead = ordering.runRead({ session, isCurrent: current, run: () => read.promise, onSuccess: (r) => { votes = { ...votes, ...r.votes }; } });
  await ordering.runWrite({ session, item: 10, isCurrent: current, run: async () => ({ voted: true }), onSuccess: () => { votes[10] = { liked: true }; } });
  read.resolve({ votes: { 10: { liked: false }, 20: { liked: true } } });
  await oldRead;
  assert.deepEqual(votes, { 10: { liked: true }, 20: { liked: true } });

  const duringWrite = deferred<{ voted: boolean }>();
  const pendingWrite = ordering.runWrite({ session, item: 30, isCurrent: current, run: () => duringWrite.promise, onSuccess: (r) => { votes[30] = { liked: r.voted }; } });
  const lateRead = deferred<{ votes: Record<number, { liked: boolean }> }>();
  const readDuringWrite = ordering.runRead({ session, isCurrent: current, run: () => lateRead.promise, onSuccess: (r) => { votes = { ...votes, ...r.votes }; } });
  duringWrite.resolve({ voted: true });
  await pendingWrite;
  lateRead.resolve({ votes: { 30: { liked: false }, 40: { liked: true } } });
  await readDuringWrite;
  assert.deepEqual(votes, { 10: { liked: true }, 20: { liked: true }, 30: { liked: true }, 40: { liked: true } });

  await ordering.runRead({
    session, isCurrent: current,
    run: async () => ({ votes: { 30: { liked: false }, 50: { liked: true } } }),
    onSuccess: (r) => { votes = { ...votes, ...r.votes }; },
  });
  assert.deepEqual(votes[30], { liked: false }, "a fresh read started after settlement remains authoritative");
  assert.deepEqual((votes as Record<number, { liked: boolean }>)[50], { liked: true });
});

test("same-item overlapping writes are suppressed and a failed write releases its guard", async () => {
  const ordering = createVoteOrdering();
  const session: VoteSession = { owner: "alice", epoch: 2 };
  const write = deferred<{ voted: boolean }>();
  let sends = 0;
  const first = ordering.runWrite({ session, item: 5, isCurrent: () => true, run: () => { sends++; return write.promise; }, onSuccess: () => {} });
  assert.equal(await ordering.runWrite({ session, item: 5, isCurrent: () => true, run: async () => { sends++; return { voted: true }; }, onSuccess: () => {} }), false);
  assert.equal(sends, 1);
  write.reject(new Error("failed"));
  await first;
  assert.equal(await ordering.runWrite({ session, item: 5, isCurrent: () => true, run: async () => { sends++; return { voted: true }; }, onSuccess: () => {} }), true);
  assert.equal(sends, 2);
});

test("same-owner newer session fences the actual ordered read and write helpers", async () => {
  const ordering = createVoteOrdering();
  let session: VoteSession = { owner: "alice", epoch: 3 };
  const pending = deferred<{ voted: boolean }>();
  let applied = false;
  const task = ordering.runWrite({
    session: { ...session }, item: 6,
    isCurrent: (expected) => session.owner === expected.owner && session.epoch === expected.epoch,
    run: () => pending.promise,
    onSuccess: () => { applied = true; },
  });
  session = { owner: "alice", epoch: 4 };
  pending.resolve({ voted: true });
  assert.equal(await task, false);
  assert.equal(applied, false);
});

test("current vote results apply truthfully and current failures remain actionable", async () => {
  let session: VoteSession = { owner: "alice", epoch: 7 };
  const applied: unknown[] = [];
  const announced: unknown[] = [];
  assert.equal(await runOwnedVoteOperation({
    session: { ...session },
    isCurrent: (expected) => session.owner === expected.owner && session.epoch === expected.epoch,
    run: async () => ({ voted: true }),
    onSuccess: (result) => applied.push(result),
    onFailure: (error) => announced.push(error),
  }), true);
  assert.deepEqual(applied, [{ voted: true }]);
  assert.equal(await runOwnedVoteOperation({
    session: { ...session },
    isCurrent: (expected) => session.owner === expected.owner && session.epoch === expected.epoch,
    run: async () => { throw new Error("upstream refused vote"); },
    onSuccess: (result) => applied.push(result),
    onFailure: (error) => announced.push((error as Error).message),
  }), false);
  assert.deepEqual(announced, ["upstream refused vote"]);
});
