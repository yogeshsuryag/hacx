import {
  apiError,
  cookie,
  database,
  discardUnreadBody,
  encryptCookie,
  hash,
  hnFetch,
  readBody,
  requireOrigin,
  session,
  sessionTokenHash,
} from "@/lib/account";
import { voteLink, voteState } from "@/lib/hn-forms";
import { enforceRateLimit } from "@/lib/rate-limit";
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const url = new URL(req.url);
    const s = await session(req);
    const id = Number(url.searchParams.get("item"));
    if (url.searchParams.has("item")) {
      const owner = url.searchParams.get("owner");
      if (!owner || !s || owner !== s.username)
        return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
      if (!Number.isSafeInteger(id) || id < 1)
        throw new Error("Invalid post.");
      const r = await hnFetch(`/item?id=${id}`, s.hn_cookie);
      if (r.status !== 200)
        throw new Error("Hacker News could not load your voting state.");
      const html = await r.text();
      if (!html.includes("logout?"))
        return apiError(
          new Error("Your HN session expired. Please sign in again."),
          401,
        );
      return Response.json(
        { votes: voteState(html) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(
      { user: s ? { id: s.username } : null },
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
    const b = await readBody(req, 20000);
    if (b.action === "login") {
      if (
        typeof b.username !== "string" ||
        !/^[\w-]{1,32}$/.test(b.username) ||
        typeof b.password !== "string" ||
        !b.password ||
        b.password.length > 256
      )
        throw new Error("Enter your Hacker News username and password.");
      const key = await hash(
          `${req.headers.get("cf-connecting-ip") || "local"}:${b.username.toLowerCase()}`,
        ),
        db = database();
      const recent = await db
        .prepare("SELECT count FROM attempts WHERE key = ? AND expires > ?")
        .bind(key, Date.now())
        .first<{ count: number }>();
      if (recent && recent.count >= 6)
        return apiError(
          new Error("Too many login attempts. Please wait 15 minutes."),
          429,
        );
      await db
        .prepare(
          "INSERT INTO attempts (key,count,expires) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires < ? THEN 1 ELSE count+1 END, expires=CASE WHEN expires < ? THEN excluded.expires ELSE expires END",
        )
        .bind(key, Date.now() + 900000, Date.now(), Date.now())
        .run();
      const r = await hnFetch(
        "/login",
        undefined,
        new URLSearchParams({ acct: b.username, pw: b.password, goto: "news" }),
      );
      const hnCookie = r.headers
        .get("set-cookie")
        ?.match(/(?:^|,\s*)(user=[^;\s,]+)/)?.[1];
      if (!hnCookie) {
        if (r.status === 403 || r.status === 429)
          throw new Error(
            "Hacker News is temporarily refusing sign-ins from this server. Your password has not been stored.",
          );
        throw new Error(
          "Hacker News did not accept this login. Check your username and password.",
        );
      }
      const username = decodeURIComponent(hnCookie.slice(5)).split("&")[0];
      if (!/^[\w-]{1,32}$/.test(username))
        throw new Error("Unexpected Hacker News session.");
      const token = Array.from(
        crypto.getRandomValues(new Uint8Array(32)),
        (x) => x.toString(16).padStart(2, "0"),
      ).join("");
      const previousHash = await sessionTokenHash(req);
      const nextSession = db.prepare(
          "INSERT INTO sessions (token_hash,username,hn_cookie,expires) VALUES (?,?,?,?)",
        )
        .bind(
          await hash(token),
          username,
          await encryptCookie(hnCookie),
          Date.now() + 604800000,
        );
      await db.batch([
        nextSession,
        ...(previousHash ? [db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(previousHash)] : []),
      ]);
      await db
        .prepare("DELETE FROM sessions WHERE expires < ?")
        .bind(Date.now())
        .run();
      return Response.json(
        { user: { id: username } },
        {
          headers: {
            "Set-Cookie": cookie(req, token, 604800),
            "Cache-Control": "no-store",
          },
        },
      );
    }
    const s = await session(req);
    if (!s)
      return apiError(
        new Error("Sign in to your Hacker News account to continue."),
        401,
      );
    if (b.owner && b.owner !== s.username)
      return apiError(
        new Error("The signed-in account has changed. Please reload Hacx."),
        401,
      );
    if (b.action === "logout") {
      await database()
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(s.token_hash)
        .run();
      return Response.json(
        { ok: true },
        { headers: { "Set-Cookie": cookie(req, "", 0) } },
      );
    }
    const id = Number(b.id);
    if (b.action !== "submit" && (!Number.isSafeInteger(id) || id < 1))
      throw new Error("Invalid post.");
    if (b.action === "vote" || b.action === "unvote") {
      const page = await hnFetch(`/item?id=${id}`, s.hn_cookie);
      if (page.status !== 200)
        throw new Error("Hacker News could not load voting permissions.");
      const html = await page.text();
      if (!html.includes("logout?"))
        return apiError(
          new Error("Your Hacker News session expired. Please sign in again."),
          401,
        );
      const before = voteState(html)[id];
      const desired = b.action === "vote";
      if (before?.liked === desired)
        return Response.json({
          ok: true,
          voted: desired,
          changed: false,
          score: before.score,
        });
      const r = await hnFetch(
        voteLink(html, id, b.action === "vote" ? "up" : "un"),
        s.hn_cookie,
      );
      const answer = await r.text();
      if (r.status >= 400 || (answer.trim() && !r.headers.get("location")))
        throw new Error(
          "Hacker News did not confirm the vote. Refresh the thread before trying again.",
        );
      const afterPage = await hnFetch(`/item?id=${id}`, s.hn_cookie);
      const after =
        afterPage.status === 200
          ? voteState(await afterPage.text())[id]
          : undefined;
      if (!after || after.liked !== desired)
        throw new Error(
          "HN did not confirm the updated vote. Refresh the discussion before trying again.",
        );
      return Response.json({
        ok: true,
        voted: desired,
        changed: true,
        score: after.score,
      });
    }
    if (b.action === "reply" || b.action === "submit")
      return apiError(new Error("Reload Hacx before publishing. This version needs a durable publication attempt."), 409);
    throw new Error("Unknown account action.");
  } catch (e) {
    return apiError(e);
  } finally {
    await discardUnreadBody(req);
  }
}
