declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    HN_SESSION_KEY?: string;
    PUSH_ENABLED?: string;
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    PUSH_DISPATCH_KEY?: string;
    BUCKET?: R2Bucket;
  }
}
