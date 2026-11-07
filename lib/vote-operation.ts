export type VoteSession = { owner: string; epoch: number };

/** Apply a vote read/write only while the exact owner session is still current. */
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
