import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import {
  acceptConnection, ConnectionError, endConnection, getConversation,
  listConnections, readConnection, requestConnection, sendMessage, validId,
} from "@/lib/connections";
import { enforceRateLimit } from "@/lib/rate-limit";

const json = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
function failure(error: unknown) {
  if (error instanceof ConnectionError) return apiError(error, error.status);
  return apiError(new Error("Connections are unavailable. Please try again."), 503);
}
async function viewer(req: Request, owner: unknown) {
  const user = await session(req);
  if (!user) throw new ConnectionError("Sign in to connect with people.", 401);
  if (user.username !== owner) throw new ConnectionError("Your account changed. Reload Hacx.", 401);
  return user.username;
}

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const query = new URL(req.url).searchParams;
    const owner = await viewer(req, query.get("owner"));
    const db = database();
    if (query.has("id")) {
      const id = query.get("id");
      if (!validId(id)) throw new ConnectionError("Invalid connection.", 400);
      let before: number | undefined;
      if (query.has("before")) {
        const raw = query.get("before") ?? "";
        before = /^\d+$/.test(raw) ? Number(raw) : NaN;
        if (!Number.isSafeInteger(before) || before < 1)
          throw new ConnectionError("Invalid message cursor.", 400);
      }
      return json(await getConversation(db, owner, id, before));
    }
    return json({ connections: await listConnections(db, owner) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireOrigin(req); } catch { throw new ConnectionError("Refresh Hacx and try again.", 403); }
    const body = await readBody(req, 16384).catch(() => { throw new ConnectionError("Invalid request.", 400); });
    const owner = await viewer(req, body.owner);
    const db = database();
    const { action, id, peer, text, requestId, through } = body;
    if (action === "request") {
      if (!validId(requestId)) throw new ConnectionError("Invalid request.", 400);
      return json({ connection: await requestConnection(db, owner, peer, text, requestId) });
    }
    if (!validId(id)) throw new ConnectionError("Invalid connection.", 400);
    if (action === "accept") return json({ connection: await acceptConnection(db, owner, id) });
    if (action === "decline" || action === "withdraw" || action === "disconnect" || action === "block") {
      await endConnection(db, owner, id, action);
      return json({ connection: null });
    }
    if (action === "send") {
      if (!validId(requestId)) throw new ConnectionError("Invalid message request.", 400);
      return json({ connection: await sendMessage(db, owner, id, text, requestId) });
    }
    if (action === "read") {
      if (typeof through !== "number") throw new ConnectionError("Invalid read position.", 400);
      return json({ connection: await readConnection(db, owner, id, through) });
    }
    throw new ConnectionError("Invalid action.", 400);
  } catch (error) {
    return failure(error);
  } finally {
    await discardUnreadBody(req);
  }
}
