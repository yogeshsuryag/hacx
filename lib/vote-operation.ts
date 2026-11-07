export type VoteSession = { owner: string; epoch: number };
type VoteState = { pending: Set<number>; revisions: Map<number, number> };

/** Apply vote operations only while the exact owner session is still current. */
export async function runOwnedVoteOperation<T>(options: {
  session: VoteSession;
  isCurrent: (session: VoteSession) => boolean;
  run: () => Promise<T>;
  onSuccess: (result: T) => void;
  onFailure?: (error: unknown) => void;
}): Promise<boolean> {
  try {
    const result = await options.run();
    if (!options.isCurrent(options.session)) return false;
    options.onSuccess(result);
    return true;
  } catch (error) {
    if (options.isCurrent(options.session)) options.onFailure?.(error);
    return false;
  }
}

/** Small per-item ordering/duplicate guard shared by the client and its tests. */
export function createVoteOrdering() {
  const sessions = new Map<string, VoteState>();
  const stateFor = (session: VoteSession) => {
    const key = `${session.owner}\u0000${session.epoch}`;
    let state = sessions.get(key);
    if (!state) {
      state = { pending: new Set(), revisions: new Map() };
      sessions.set(key, state);
    }
    return state;
  };

  return {
    runWrite<T>(options: {
      session: VoteSession;
      item: number;
      isCurrent: (session: VoteSession) => boolean;
      run: () => Promise<T>;
      onSuccess: (result: T) => void;
      onFailure?: (error: unknown) => void;
    }): Promise<boolean> {
      const state = stateFor(options.session);
      if (state.pending.has(options.item)) return Promise.resolve(false);
      state.pending.add(options.item);
      return runOwnedVoteOperation({
        ...options,
        onSuccess: (result) => {
          state.revisions.set(options.item, (state.revisions.get(options.item) || 0) + 1);
          options.onSuccess(result);
        },
      }).finally(() => state.pending.delete(options.item));
    },

    runRead<T extends { votes: Record<number, unknown> }>(options: {
      session: VoteSession;
      isCurrent: (session: VoteSession) => boolean;
      run: () => Promise<T>;
      onSuccess: (result: T) => void;
      onFailure?: (error: unknown) => void;
    }): Promise<boolean> {
      const state = stateFor(options.session);
      const revisions = new Map(state.revisions);
      return runOwnedVoteOperation({
        ...options,
        onSuccess: (result) => {
          const votes = Object.fromEntries(Object.entries(result.votes).filter(([id]) =>
            (state.revisions.get(Number(id)) || 0) === (revisions.get(Number(id)) || 0),
          ));
          options.onSuccess({ ...result, votes });
        },
      });
    },
  };
}
