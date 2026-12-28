import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { ConnectionError } from "@/lib/connections";
import { REPORT_BODY_MAX_BYTES, submitConnectionReport } from "@/lib/connection-reports";
import { enforceRateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireOrigin(req); } catch { throw new ConnectionError("Refresh Hacx and try again.", 403); }
    const user = await session(req);
    if (!user) throw new ConnectionError("Sign in to report a connection.", 401);
    const body = await readBody(req, REPORT_BODY_MAX_BYTES).catch(() => { throw new ConnectionError("Invalid request.", 400); });
    if (user.username !== body.owner) throw new ConnectionError("Your account changed. Reload Hacx.", 401);
    const { id, reason, details, includeMessage, includeIntro, messageId, requestId } = body;
    const report = await submitConnectionReport(database(), user.username, {
      id, reason, details, includeMessage, includeIntro, messageId, requestId,
    });
    return Response.json({ report }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return error instanceof ConnectionError
      ? apiError(error, error.status)
      : apiError(new Error("Reports are unavailable. Please try again."), 503);
  } finally {
    await discardUnreadBody(req);
  }
}
