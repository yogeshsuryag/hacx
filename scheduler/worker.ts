type SchedulerEnv = { HACX_DISPATCH_KEY: string; HACX_SITE_ACCESS: string; HACX_ORIGIN: string };

export async function runReplySchedule(env: SchedulerEnv, fetcher: typeof fetch = fetch) {
  if (!/^[a-f0-9]{64}$/.test(env.HACX_DISPATCH_KEY || "") || !env.HACX_SITE_ACCESS || !env.HACX_ORIGIN)
    throw new Error("Legacy Hacx reply scheduler configuration is missing.");
  const target = new URL("/api/push/dispatch", env.HACX_ORIGIN).href;
  let scanned = 0, accepted = 0, more = false, busy = false, dispatches = 0;
  for (let i = 0; i < 8; i++) {
    let response: Response;
    try {
      response = await fetcher(target, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(90000), headers: {
        Authorization: `Bearer ${env.HACX_DISPATCH_KEY}`,
        "OAI-Sites-Authorization": `Bearer ${env.HACX_SITE_ACCESS}`,
      } });
    } catch { throw new Error("Hacx reply dispatch could not be reached."); }
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Hacx reply dispatch returned an unavailable response (${response.status}).`);
    }
    let result: { busy: boolean; more: boolean; scanned: number; accepted: number };
    try { result = await response.json(); }
    catch { throw new Error("Hacx reply dispatch returned an invalid response."); }
    if (!result || typeof result.busy !== "boolean" || typeof result.more !== "boolean" ||
      !Number.isInteger(result.scanned) || result.scanned < 0 || result.scanned > 12 ||
      !Number.isInteger(result.accepted) || result.accepted < 0 || result.accepted > 4)
      throw new Error("Hacx reply dispatch returned an invalid response.");
    dispatches++; scanned += result.scanned; accepted += result.accepted; more = result.more; busy = result.busy;
    if (busy || !more) break;
  }
  return { dispatches, scanned, accepted, more, busy };
}

export default {
  async scheduled(_event: ScheduledEvent, env: SchedulerEnv) {
    try { console.log(JSON.stringify({ event: "hacx_reply_tick", ...await runReplySchedule(env) })); }
    catch (error) {
      console.error(JSON.stringify({ event: "hacx_reply_tick_failed", error: error instanceof Error ? error.message : "Dispatch failed." }));
      throw new Error("Hacx reply scheduler failed.");
    }
  },
};
