import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { FindError } from "@/lib/find";
import { readFind, writeFind } from "@/lib/find-store";
import { enforceRateLimit } from "@/lib/rate-limit";

const json = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "no-store" } });
function failure(error: unknown) {
  if (error instanceof FindError) return apiError(error, error.status);
  return apiError(new Error("Find is unavailable. Please try again."), 503);
}

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "read");
    if (limited) return limited;
    return json(await readFind(database(), new URL(req.url).searchParams));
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
      throw new FindError("Refresh Hacx and try again.", 403);
    }
    const body = await readBody(req, 4096).catch(() => {
      throw new FindError("Invalid listing.", 400);
    });
    const user = await session(req);
    if (!user) throw new FindError("Sign in to publish a Find listing.", 401);
    return json(await writeFind(database(), user.username, body));
  } catch (error) {
    return failure(error);
  } finally {
    await discardUnreadBody(req);
  }
}
