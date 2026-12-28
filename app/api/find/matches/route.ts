import { apiError, database, session } from "@/lib/account";
import { readDailyMatches } from "@/lib/daily-matches-store";
import { FindError, validFindUsername } from "@/lib/find";
import { enforceRateLimit } from "@/lib/rate-limit";

const json = (data: unknown) =>
  Response.json(data, { headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const user = await session(req);
    if (!user) throw new FindError("Sign in to see daily matches.", 401);
    const owner = new URL(req.url).searchParams.get("owner");
    if (!validFindUsername(owner) || user.username !== owner)
      throw new FindError("Your account changed. Reload Hacx.", 401);
    return json({ matches: await readDailyMatches(database(), user.username) });
  } catch (error) {
    if (error instanceof FindError) return apiError(error, error.status);
    return apiError(new Error("Daily matches are unavailable. Please try again."), 503);
  }
}
