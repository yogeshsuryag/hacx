import { apiError, database, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { getItem, plain } from "@/lib/hn";
import { endNotes, getNote, joinNotes, listNotes, NotesError, noteText, replyToNote } from "@/lib/note-exchanges";
import { enforceRateLimit } from "@/lib/rate-limit";

const json = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
function failure(error: unknown) {
  if (error instanceof NotesError) return apiError(error, error.status);
  return apiError(new Error("Notes are unavailable. Please try again."), 503);
}
function storyId(id: unknown) {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) throw new NotesError("Invalid story.", 400);
  return id;
}
async function viewer(req: Request, owner: unknown) {
  const user = await session(req);
  if (!user) throw new NotesError("Sign in to compare notes.", 401);
  if (user.username !== owner) throw new NotesError("Your account changed. Reload Hacx.", 401);
  return user.username;
}

export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const query = new URL(req.url).searchParams;
    const owner = await viewer(req, query.get("owner"));
    if (query.has("story")) return json({ pair: await getNote(database(), owner, storyId(Number(query.get("story")))) });
    return json({ notes: await listNotes(database(), owner) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireOrigin(req); } catch { throw new NotesError("Refresh Hacx and try again.", 403); }
    const body = await readBody(req, 4096).catch(() => { throw new NotesError("Invalid note.", 400); });
    const owner = await viewer(req, body.owner);
    const { action, text, id, version } = body;
    const db = database();
    if (action === "join") {
      const story = storyId(body.story);
      const message = noteText(text);
      const item = await getItem(story);
      if (!item || item.id !== story || item.deleted || item.dead || item.type !== "story" || !item.title)
        throw new NotesError("This story is unavailable.", 404);
      return json({ pair: await joinNotes(db, owner, story, plain(item.title).slice(0, 300), message) });
    }
    if (typeof id !== "string" || id.length !== 36 || typeof version !== "number" || !Number.isSafeInteger(version) || version < 0)
      throw new NotesError("Invalid exchange.", 400);
    if (action === "reply") return json({ pair: await replyToNote(db, owner, { id, version }, noteText(text)) });
    if (action === "leave" || action === "block") {
      await endNotes(db, owner, { id, version }, action === "block");
      return json({ pair: null });
    }
    throw new NotesError("Invalid action.", 400);
  } catch (error) {
    return failure(error);
  } finally {
    await discardUnreadBody(req);
  }
}
