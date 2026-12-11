declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    HN_SESSION_KEY?: string;
    HN_SESSION_KEY_PREVIOUS?: string;
    HACX_RATE_LIMIT?: RateLimit;
    HACX_E2E_AUTH?: string;
    HACX_HN_FIXTURE_URL?: string;
    PUSH_ENABLED?: string;
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    PUSH_DISPATCH_KEY?: string;
    BUCKET?: R2Bucket;
    GITHUB_FEEDBACK_TOKEN?: string;
    GITHUB_FEEDBACK_REPO?: string;
  }
}
