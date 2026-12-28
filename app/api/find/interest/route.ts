import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { expressInterest, getInterest, listInterests, MutualInterestError, revokeInterest } from "@/lib/mutual-interest";
import { enforceRateLimit } from "@/lib/rate-limit";

const json = (data: unknown) =>
  Response.json(data, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
function failure(error: unknown) {
  if (error instanceof MutualInterestError) return apiError(error, error.status);
  return apiError(new Error("Mutual interest is unavailable. Please try again."), 503);
}
async function viewer(req: Request, owner: unknown) {
  const user = await session(req);
  if (!user) throw new MutualInterestError("Sign in to manage Find interest.", 401);
  if (user.username !== owner) throw new MutualInterestError("Your account changed. Reload Hacx.", 401);
  return user.username;
}

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const query = new URL(req.url).searchParams;
    if (query.getAll("owner").length > 1 || query.getAll("peer").length > 1) {
      throw new MutualInterestError("Invalid request.", 400);
    }
    const owner = await viewer(req, query.get("owner"));
    const db = database();
    if (query.has("peer")) return json(await getInterest(db, owner, query.get("peer")));
    return json({ interests: await listInterests(db, owner) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireOrigin(req); } catch { throw new MutualInterestError("Refresh Hacx and try again.", 403); }
    const body = await readBody(req, 4096).catch(() => { throw new MutualInterestError("Invalid request.", 400); });
    const owner = await viewer(req, body.owner);
    const db = database();
    if (body.action === "express") return json(await expressInterest(db, owner, body.peer, body.requestId));
    if (body.action === "revoke") return json(await revokeInterest(db, owner, body.peer));
    throw new MutualInterestError("Invalid action.", 400);
  } catch (error) {
    return failure(error);
  } finally {
    await discardUnreadBody(req);
  }
}
