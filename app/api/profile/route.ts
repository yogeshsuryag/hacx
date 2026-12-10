import { apiError, database, readBody, requireOrigin, session } from "@/lib/account";
import { enforceRateLimit } from "@/lib/rate-limit";
import { normalizeProfileInput, publicProfile } from "@/lib/profile";

const NAME = /^[\w-]{1,32}$/;
const COLUMNS = "display_name,building,x_handle,github_handle,linkedin_handle,email,phone,website";

/** Public: ?user=name returns that user's public profile fields; ?users=a,b returns which of them use hacx. */
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "read");
    if (limited) return limited;
    const p = new URL(req.url).searchParams, db = database();
    if (p.has("users")) {
      const names = [...new Set((p.get("users") || "").split(",").filter(Boolean))];
      if (!names.length || names.length > 100 || names.some((n) => !NAME.test(n))) throw new Error("Invalid user list.");
      const rows = await db
        .prepare(
          `SELECT username, (SELECT updated_at FROM profile_media WHERE username = profiles.username AND kind = 'avatar') AS avatar_v
           FROM profiles WHERE username IN (${names.map(() => "?").join(",")})`,
        )
        .bind(...names)
        .all<{ username: string; avatar_v: number | null }>();
      return Response.json(
        {
          hacx: rows.results.map((r) => r.username),
          avatars: Object.fromEntries(rows.results.filter((r) => r.avatar_v).map((r) => [r.username, r.avatar_v])),
        }, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
    }
    const name = p.get("user") || "";
    if (!NAME.test(name)) throw new Error("Invalid user.");
    const row = await db
      .prepare(
        `SELECT ${COLUMNS},
          (SELECT updated_at FROM profile_media WHERE username = profiles.username AND kind = 'avatar') AS avatar_v,
          (SELECT updated_at FROM profile_media WHERE username = profiles.username AND kind = 'banner') AS banner_v
         FROM profiles WHERE username = ?`,
      )
      .bind(name)
      .first();
    return Response.json({ profile: publicProfile(row as never) }, { headers: { "Cache-Control": "public, max-age=20, s-maxage=60" } });
  } catch (e) {
    return apiError(e, 400);
  }
}

/** Signed in: saves the session user's own public profile fields. */
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    requireOrigin(req);
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to edit your profile."), 401);
    const b = await readBody(req, 10000);
    const v = normalizeProfileInput(b.profile);
    await database()
      .prepare(
        `INSERT INTO profiles (username,preferences,updated,${COLUMNS}) VALUES (?,'{}',?,?,?,?,?,?,?,?,?)
         ON CONFLICT(username) DO UPDATE SET updated=excluded.updated,display_name=excluded.display_name,building=excluded.building,x_handle=excluded.x_handle,github_handle=excluded.github_handle,linkedin_handle=excluded.linkedin_handle,email=excluded.email,phone=excluded.phone,website=excluded.website`,
      )
      .bind(s.username, Date.now(), v.display_name, v.building, v.x, v.github, v.linkedin, v.email, v.phone, v.website)
      .run();
    const media = await database()
      .prepare("SELECT kind, updated_at FROM profile_media WHERE username = ?")
      .bind(s.username)
      .all<{ kind: string; updated_at: number }>();
    const version = (kind: string) => media.results.find((m) => m.kind === kind)?.updated_at || 0;
    return Response.json(
      { profile: { is_hacx: true, ...v, avatar_v: version("avatar"), banner_v: version("banner") } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return apiError(e, 400);
  }
}
