import handler from "vinext/server/fetch-handler";
import { database } from "../lib/account";
import { dispatchPushReplies, runScheduledDispatch } from "../lib/push-dispatch";
import { runWithConnectorBinding } from "../lib/connector-context";
import { configureHnFixture } from "../lib/hn";
import { withSecurityHeaders } from "../lib/security-headers";
import { canonicalRedirect } from "../lib/site";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

type AppEnv = Cloudflare.Env & { HACX_ORIGIN?: string; HACX_HN_FIXTURE_URL?: string; HACX_CANONICAL_REDIRECT?: string };
const worker = {
  async fetch(request: Request, env: AppEnv, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    configureHnFixture(env.HACX_HN_FIXTURE_URL, import.meta.env.DEV);
    // Off until hacx.tech nameservers are active. Set HACX_CANONICAL_REDIRECT=1 to 301 workers.dev → https://hacx.tech.
    const redirected = canonicalRedirect(request, env.HACX_CANONICAL_REDIRECT === "1");
    if (redirected) return redirected;
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    const response = await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    return withSecurityHeaders(response, import.meta.env.DEV, request);
  },
  async scheduled(_event: ScheduledEvent, env: AppEnv) {
    try {
      const result = await runScheduledDispatch(() => dispatchPushReplies(database(), env, env.HACX_ORIGIN || ""));
      console.log(JSON.stringify({ event: "hacx_reply_tick", ...result }));
    } catch {
      console.error(JSON.stringify({ event: "hacx_reply_tick_failed", error: "Reply dispatch could not finish." }));
      throw new Error("Hacx reply scheduler failed.");
    }
  },
};

export default worker;
