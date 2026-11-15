import { apiError, discardUnreadBody, hnFetch, requireOrigin, session, readBody } from "@/lib/account";
import { getItems } from "@/lib/hn";
import { favoriteItemIds } from "@/lib/hn-forms";
import { actionConfirmed, actionState, actionTarget } from "@/lib/hn-actions";
import { scoreFromPage, type HNItemAction } from "@/lib/hn-forms";
import { enforceRateLimit } from "@/lib/rate-limit";

const actions = new Set<HNItemAction>(["favorite", "hide", "flag", "vouch", "downvote"]);
function validId(value: string | null) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid post.");
  return id;
}
async function ownedPage(id: number, hnCookie: string) {
  const response = await hnFetch(`/item?id=${id}`, hnCookie);
  if (response.status !== 200) throw new Error("Hacker News could not load action permissions.");
  const html = await response.text();
  if (!html.includes("logout?")) return apiError(new Error("Your Hacker News session expired. Please sign in again."), 401);
  return html;
}
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const params = new URL(req.url).searchParams;
    if (params.get("action") === "favorites") {
      const name = params.get("name") || "";
      if (!/^[\w-]{1,32}$/.test(name)) throw new Error("Invalid username.");
      const response = await fetch(`https://news.ycombinator.com/favorites?id=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("Hacker News could not load this user's favorites.");
      const ids = favoriteItemIds(await response.text()), page = Math.max(0, Math.min(1000, Number(params.get("page")) || 0));
      return Response.json({ items: await getItems(ids.slice(page * 24, (page + 1) * 24)), more: ids.length > (page + 1) * 24 }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } });
    }
    const owner = params.get("owner"), id = validId(params.get("id"));
    const account = await session(req);
    if (!account || owner !== account.username) return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
    const html = await ownedPage(id, account.hn_cookie);
    if (html instanceof Response) return html;
    return Response.json({ actions: actionState(html, id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error, 503); }
}
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    requireOrigin(req);
    const body = await readBody(req, 4000);
    const account = await session(req);
    if (!account) return apiError(new Error("Sign in to your Hacker News account to continue."), 401);
    if (body.owner !== account.username) return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
    const id = Number(body.id), action = body.action as HNItemAction;
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid post.");
    if (!actions.has(action)) throw new Error("Unknown account action.");
    const needsDesired = action === "favorite" || action === "hide" || action === "flag";
    const desired = needsDesired ? body.desired as boolean : undefined;
    if (needsDesired && typeof desired !== "boolean") throw new Error("Invalid action state.");
    const before = await ownedPage(id, account.hn_cookie);
    if (before instanceof Response) return before;
    const target = actionTarget(before, id, action, desired);
    const response = await hnFetch(target, account.hn_cookie);
    const answer = await response.text();
    if (response.status < 300 || response.status >= 400 || !response.headers.get("location") || answer.trim())
      throw new Error("Hacker News did not confirm this action. Refresh the thread before trying again.");
    const after = await ownedPage(id, account.hn_cookie);
    if (after instanceof Response) return after;
    const confirmed = action === "downvote"
      ? scoreFromPage(before, id) !== undefined && scoreFromPage(after, id) === scoreFromPage(before, id)! - 1
      : actionConfirmed(after, id, action, desired);
    if (!confirmed) throw new Error("Hacker News did not confirm the updated action. Refresh the discussion before trying again.");
    return Response.json({ ok: true, action, desired, score: scoreFromPage(after, id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
  finally { await discardUnreadBody(req); }
}
