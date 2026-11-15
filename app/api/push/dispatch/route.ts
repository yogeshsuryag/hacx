import { env } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import { database, discardUnreadBody } from "@/lib/account";
import { dispatchPushReplies } from "@/lib/push-dispatch";

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  try {
    const expected = env.PUSH_DISPATCH_KEY || "";
    const supplied = req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || "";
    if (!/^[a-f0-9]{64}$/.test(expected) || !supplied ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return json({ error: "Unauthorized." }, 401);
    const config = env as typeof env & { HACX_ORIGIN?: string };
    return json(await dispatchPushReplies(database(), config, config.HACX_ORIGIN || new URL(req.url).origin));
  } catch { return json({ error: "Reply dispatch could not finish. Retry later." }, 503); }
  finally { await discardUnreadBody(req); }
}
