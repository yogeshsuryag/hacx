import { normalizePreferences } from "@/lib/preferences";
import {
  apiError,
  database,
  discardUnreadBody,
  readBody,
  requireOrigin,
  session,
} from "@/lib/account";
import { getItems } from "@/lib/hn";
import { enforceRateLimit } from "@/lib/rate-limit";
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const p = new URL(req.url).searchParams;
    if (p.has("profile") || p.has("authors")) {
      const names = [
        ...new Set((p.get("profile") || p.get("authors") || "").split(",")),
      ];
      if (
        !names.length ||
        names.length > 100 ||
        names.some((name) => !/^[\w-]{1,32}$/.test(name))
      )
        throw new Error("Invalid profile list.");
      const page = Math.max(0, Math.min(100, Number(p.get("page")) || 0));
      const posts = await database()
        .prepare(
          `SELECT * FROM posts WHERE username IN (${names.map(() => "?").join(",")}) ORDER BY created DESC LIMIT 25 OFFSET ?`,
        )
        .bind(...names, page * 25)
        .all<{
          id: string;
          username: string;
          item_id: number;
          body: string;
          created: number;
        }>();
      const items = await getItems([
        ...new Set(posts.results.map((p) => p.item_id)),
      ]);
      return Response.json(
        {
          posts: posts.results.map((p) => ({
            ...p,
            item: items.find((i) => i.id === p.item_id),
          })),
          more: posts.results.length === 25,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const s = await session(req);
    if (!s)
      return apiError(new Error("Sign in to sync your Hacx library."), 401);
    if (p.has("owner") && p.get("owner") !== s.username)
      return apiError(
        new Error("The signed-in account has changed. Please reload Hacx."),
        401,
      );
    const db = database(),
      rows = await db
        .prepare(
          "SELECT kind,target,data,created FROM saved WHERE username = ? ORDER BY created DESC LIMIT 2000",
        )
        .bind(s.username)
        .all<{ kind: string; target: string; data: string; created: number }>();
    const profile = await db
      .prepare("SELECT preferences FROM profiles WHERE username = ?")
      .bind(s.username)
      .first<{ preferences: string }>();
    const posts = await db
      .prepare(
        "SELECT * FROM posts WHERE username = ? ORDER BY created DESC LIMIT 100",
      )
      .bind(s.username)
      .all();
    return Response.json(
      {
        saved: rows.results.map((row) => ({
          ...row,
          data: JSON.parse(row.data),
        })),
        preferences: JSON.parse(profile?.preferences || "{}"),
        posts: posts.results,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return apiError(e, 503);
  }
}
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    requireOrigin(req);
    const s = await session(req);
    if (!s)
      return apiError(new Error("Sign in to sync your Hacx library."), 401);
    const b = await readBody(req, 200000),
      db = database();
    if (b.owner && b.owner !== s.username)
      return apiError(
        new Error("The signed-in account has changed. Please reload Hacx."),
        401,
      );
    if (b.action === "preferences") {
      if (!b.preferences || typeof b.preferences !== "object")
        throw new Error("Invalid preferences.");
      await db
        .prepare(
          "INSERT INTO profiles (username,preferences,updated) VALUES (?,?,?) ON CONFLICT(username) DO UPDATE SET preferences=excluded.preferences,updated=excluded.updated",
        )
        .bind(
          s.username,
          JSON.stringify(normalizePreferences(b.preferences)),
          Date.now(),
        )
        .run();
    } else if (b.action === "quote" || b.action === "repost") {
      if (
        typeof b.id !== "number" || !Number.isSafeInteger(b.id) ||
        b.id < 1 ||
        typeof b.text !== "string" ||
        b.text.length > 5000
      )
        throw new Error("Invalid post.");
      await db
        .prepare(
          "INSERT INTO posts (id,username,item_id,body,created) VALUES (?,?,?,?,?)",
        )
        .bind(crypto.randomUUID(), s.username, b.id, b.text, Date.now())
        .run();
    } else if (b.action === "deletePost") {
      if (typeof b.id !== "string") throw new Error("Invalid post.");
      await db
        .prepare("DELETE FROM posts WHERE id=? AND username=?")
        .bind(b.id, s.username)
        .run();
    } else {
      if (
        typeof b.kind !== "string" || !["bookmark", "follow", "read", "hidden", "search", "person"].includes(b.kind) ||
        typeof b.target !== "string" ||
        b.target.length > 300
      )
        throw new Error("Invalid library entry.");
      if (b.kind === "person") {
        if (!/^[\w-]{1,32}$/.test(b.target) || b.target === s.username) throw new Error("Invalid person.");
        b.data = {};
      }
      if (b.kind === "search") {
        b.target = b.target.trim();
        if (!b.target) throw new Error("Invalid search.");
      }
      if (b.remove)
        await db
          .prepare("DELETE FROM saved WHERE username=? AND kind=? AND target=?")
          .bind(s.username, b.kind, b.target)
          .run();
      else
        await db
          .prepare(
            "INSERT INTO saved (username,kind,target,data,created) VALUES (?,?,?,?,?) ON CONFLICT(username,kind,target) DO UPDATE SET data=excluded.data,created=excluded.created",
          )
          .bind(
            s.username,
            b.kind,
            b.target,
            JSON.stringify(b.data || {}),
            Date.now(),
          )
          .run();
    }
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  } finally {
    await discardUnreadBody(req);
  }
}
