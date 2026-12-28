import { env } from "cloudflare:workers";
import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { PushRevisionConflict, registerPushDevice, revokePushDevice, sessionPushDevice, sessionPushRevision } from "@/lib/push-devices";
import { upstream } from "@/lib/hn";
import { enforceRateLimit } from "@/lib/rate-limit";

const configured = () => Boolean(env.PUSH_ENABLED === "true" && env.VAPID_PUBLIC_KEY &&
  env.VAPID_PRIVATE_KEY && env.PUSH_DISPATCH_KEY && env.HN_SESSION_KEY);
const json = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to manage reply alerts."), 401);
    if (new URL(req.url).searchParams.get("owner") !== s.username)
      return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
    const heartbeat = await database().prepare("SELECT checked FROM push_state WHERE id = 'replies'").first<{ checked: number }>();
    const enabled = configured() && Boolean(heartbeat && heartbeat.checked > Date.now() - 300000);
    const owner = { username: s.username, sessionHash: s.token_hash };
    const registration = await sessionPushDevice(database(), owner);
    const revision = await sessionPushRevision(database(), owner);
    return json({ configured: enabled, publicKey: enabled ? env.VAPID_PUBLIC_KEY : null,
      device: registration?.id || null, registered: registration?.registered ?? null, issue: registration?.issue ?? null, revision });
  } catch { return apiError(new Error("Reply alert settings are unavailable. Try again."), 503); }
}

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    requireOrigin(req);
    const body = await readBody(req, 10000);
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to manage reply alerts."), 401);
    if (body.owner !== s.username)
      return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
    const owner = { username: s.username, sessionHash: s.token_hash };
    if (body.action !== "disable" && body.action !== "enable") return apiError(new Error("Unknown reply alert action."));
    const suppliedRevision = body.revision;
    if (!(suppliedRevision === null || (typeof suppliedRevision === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(suppliedRevision))))
      return apiError(new Error("Refresh reply alert settings and try again."));
    const revision = typeof suppliedRevision === "string" ? suppliedRevision.toLowerCase() : null;
    if (body.action === "disable") {
      const registered = body.registered;
      const empty = body.device === null && registered === null;
      if (!empty && (typeof body.device !== "string" || !/^[a-f0-9]{64}$/.test(body.device) ||
        typeof registered !== "number" || !Number.isSafeInteger(registered) || registered <= 0))
        return apiError(new Error("Invalid device registration."));
      await revokePushDevice(database(), owner, empty ? undefined : { id: body.device, registered }, revision);
      return json({ ok: true });
    }
    if (!configured()) return apiError(new Error("Closed-app reply alerts are not available yet."), 503);
    const heartbeat = await database().prepare("SELECT checked FROM push_state WHERE id = 'replies'").first<{ checked: number }>();
    if (!heartbeat || heartbeat.checked <= Date.now() - 300000)
      return apiError(new Error("Reply delivery is temporarily unavailable. Try again shortly."), 503);
    const baseline = await upstream<number | null>("https://hacker-news.firebaseio.com/v0/maxitem.json", 0, true);
    if (typeof baseline !== "number" || !Number.isSafeInteger(baseline) || baseline < 1)
      return apiError(new Error("Reply delivery is temporarily unavailable. Try again shortly."), 503);
    const device = await registerPushDevice(database(), owner, body.subscription, baseline, env.HN_SESSION_KEY!, Date.now(), revision);
    const registration = await sessionPushDevice(database(), owner);
    if (registration?.id !== device) throw new Error("Account registration changed.");
    return json({ ok: true, device, registered: registration.registered });
  } catch (error) {
    if (error instanceof PushRevisionConflict)
      return apiError(new Error("Reply alert settings changed. Refresh settings and try again."), 409);
    return apiError(new Error("Could not update reply alerts. Reload Hacx and try again."));
  }
  finally { await discardUnreadBody(req); }
}
