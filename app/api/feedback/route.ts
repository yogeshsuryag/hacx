import { env } from "cloudflare:workers";
import { apiError, discardUnreadBody, readBody, requireOrigin, session } from "@/lib/account";
import { FEEDBACK_MAX_BYTES, parseFeedbackBody } from "@/lib/feedback";
import { FeedbackHttpError, submitFeedback } from "@/lib/feedback-server";
import { enforceRateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    requireOrigin(req);
    const body = await readBody(req, FEEDBACK_MAX_BYTES);
    const submission = parseFeedbackBody(body);
    const currentSession = await session(req).catch(() => null);
    const result = await submitFeedback(submission, {
      db: env.DB,
      username: currentSession?.username ?? null,
      clientIp: req.headers.get("cf-connecting-ip") || "unknown",
      githubToken: env.GITHUB_FEEDBACK_TOKEN,
      githubRepo: env.GITHUB_FEEDBACK_REPO,
    });
    return Response.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof FeedbackHttpError) {
      return apiError(err, err.status);
    }
    return apiError(err, 400);
  } finally {
    await discardUnreadBody(req);
  }
}
