import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  acceptWarmIntro,
  declineWarmIntro,
  dismissWarmIntro,
  listWarmIntros,
  proposeWarmIntro,
  WarmIntroError,
  withdrawWarmIntro,
} from "@/lib/warm-intros";

const json = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "private, no-store" } });

function failure(error: unknown) {
  if (error instanceof WarmIntroError) return apiError(error, error.status);
  return apiError(new Error("Introductions are unavailable. Please try again."), 503);
}

async function viewer(req: Request, owner: unknown) {
  const user = await session(req);
  if (!user) throw new WarmIntroError("Sign in to manage introductions.", 401);
  if (user.username !== owner) throw new WarmIntroError("Your account changed. Reload Hacx.", 401);
  return user.username;
}

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const owner = await viewer(req, new URL(req.url).searchParams.get("owner"));
    return json({ introductions: await listWarmIntros(database(), owner) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try {
      requireOrigin(req);
    } catch {
      throw new WarmIntroError("Refresh Hacx and try again.", 403);
    }
    const body = await readBody(req, 4096).catch(() => {
      throw new WarmIntroError("Invalid request.", 400);
    });
    const owner = await viewer(req, body.owner);
    const db = database();
    const { action, first, second, text, id } = body;
    if (action === "propose")
      return json({ introductions: await proposeWarmIntro(db, owner, first, second, text) });
    if (action === "accept")
      return json({ introductions: await acceptWarmIntro(db, owner, id) });
    if (action === "decline")
      return json({ introductions: await declineWarmIntro(db, owner, id) });
    if (action === "withdraw")
      return json({ introductions: await withdrawWarmIntro(db, owner, id) });
    if (action === "dismiss")
      return json({ introductions: await dismissWarmIntro(db, owner, id) });
    throw new WarmIntroError("Invalid action.", 400);
  } catch (error) {
    return failure(error);
  } finally {
    await discardUnreadBody(req);
  }
}
