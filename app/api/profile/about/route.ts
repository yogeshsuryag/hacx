import { apiError, discardUnreadBody, hnFetch, readBody, requireOrigin, session } from "@/lib/account";
import { enforceRateLimit } from "@/lib/rate-limit";
import { forgetUpstream } from "@/lib/hn";
import { buildXuserBody, cleanAbout, parseXuserForm, profileWriteResult } from "@/lib/hn-profile-form";

async function loadForm(username: string, cookie: string) {
  const page = await hnFetch(`/user?id=${encodeURIComponent(username)}`, cookie);
  if (page.status !== 200) {
    await page.body?.cancel().catch(() => {});
    throw new Error("Hacker News could not load your profile. Try again shortly.");
  }
  const html = await page.text();
  if (!html.includes("logout?")) throw new Error("SESSION");
  return parseXuserForm(html);
}
const expired = () => apiError(new Error("Your Hacker News session expired. Please sign in again."), 401);

/** Signed in: the raw `about` text from your own Hacker News profile form. */
export async function GET(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to edit your bio."), 401);
    const { about } = await loadForm(s.username, s.hn_cookie);
    return Response.json({ about }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return (e as Error).message === "SESSION" ? expired() : apiError(e, 502);
  }
}

/** Signed in: writes `about` to Hacker News with your session. Every other HN setting is resubmitted unchanged. */
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    requireOrigin(req);
    const s = await session(req);
    if (!s) return apiError(new Error("Sign in to edit your bio."), 401);
    const about = cleanAbout((await readBody(req, 12000)).about);
    const { fields } = await loadForm(s.username, s.hn_cookie);
    const r = await hnFetch("/xuser", s.hn_cookie, buildXuserBody(fields, about));
    const location = r.headers.get("location");
    const body = r.status === 200 ? await r.text() : "";
    if (r.status !== 200) await r.body?.cancel().catch(() => {});
    const result = profileWriteResult(r.status, location, body, s.username);
    if (result === "session") throw new Error("SESSION");
    if (result !== "ok") throw new Error("Hacker News did not accept the change. Your bio was not saved.");
    forgetUpstream(`https://hacker-news.firebaseio.com/v0/user/${s.username}.json`);
    return Response.json({ ok: true, about }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return (e as Error).message === "SESSION" ? expired() : apiError(e, 502);
  } finally {
    await discardUnreadBody(req);
  }
}
