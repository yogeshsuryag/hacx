import { apiError, discardUnreadBody, hnFetch, readBody, requireOrigin, session } from "@/lib/account";
import { getItem } from "@/lib/hn";
import { managementState, updateOwnItem, ManagementError, type ManagementCommand } from "@/lib/hn-management";
import { enforceRateLimit } from "@/lib/rate-limit";

async function account(req: Request, owner: unknown) {
  const current = await session(req);
  if (!current) throw new ManagementError("Sign in to Hacker News to continue.", 401);
  if (owner !== current.username)
    throw new ManagementError("The signed-in account has changed. Please reload Hacx.", 401);
  return { owner: current.username, deps: {
    item: (id: number) => getItem(id, true),
    page: (url: string, fields?: URLSearchParams) => hnFetch(url, current.hn_cookie, fields),
  } };
}
function identifier(value: unknown) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new ManagementError("Invalid post.");
  return id;
}
function failure(error: unknown) {
  return apiError(error, error instanceof ManagementError ? error.status : 503);
}
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const query = new URL(req.url).searchParams;
    const { owner, deps } = await account(req, query.get("owner"));
    const result = await managementState(owner, identifier(query.get("id")), query.get("mode") === "edit", deps);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireOrigin(req); } catch (error) { return apiError(error, 403); }
    let body;
    try { body = await readBody(req, 100000); } catch (error) { return apiError(error); }
    const { owner, deps } = await account(req, body.owner);
    if (body.action !== "edit" && body.action !== "delete") throw new ManagementError("Invalid author action.");
    const command: ManagementCommand<unknown> = body.action === "delete"
      ? { action: "delete", confirmed: body.confirmed === true }
      : { action: "edit", fields: body.fields, original: body.original };
    const item = await updateOwnItem(owner, identifier(body.id), command, deps);
    return Response.json({ ok: true, item }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
  finally { await discardUnreadBody(req); }
}
