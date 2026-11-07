import { env } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import { database, discardUnreadBody } from "@/lib/account";
import { dispatchReplies } from "@/lib/push-dispatch";
import { sendWebPush } from "@/lib/web-push";
import type { Item } from "@/lib/hn";

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
async function readHN<T>(path: string): Promise<T> {
  const response = await fetch(`https://hacker-news.firebaseio.com/v0/${path}.json`, {
    cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Reply stream is unavailable.");
  }
  return response.json();
}

export async function POST(req: Request) {
  try {
    const expected = env.PUSH_DISPATCH_KEY || "";
    const supplied = req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || "";
    if (!/^[a-f0-9]{64}$/.test(expected) || !supplied ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return json({ error: "Unauthorized." }, 401);
    if (env.PUSH_ENABLED !== "true" || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.HN_SESSION_KEY)
      return json({ error: "Reply dispatch is not configured." }, 503);
    return json(await dispatchReplies(database(), env.HN_SESSION_KEY, {
      maxItem: () => readHN<number>("maxitem"),
      item: id => readHN<Item | null>(`item/${id}`),
      deliver: (subscription, payload) => sendWebPush(subscription, payload, {
        subject: new URL(req.url).origin, publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY!,
      }),
    }));
  } catch { return json({ error: "Reply dispatch could not finish. Retry later." }, 503); }
  finally { await discardUnreadBody(req); }
}
