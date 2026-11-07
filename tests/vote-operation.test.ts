import { test } from "node:test";
import assert from "node:assert/strict";
import { runOwnedVoteOperation, type VoteSession } from "../lib/vote-operation.ts";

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
