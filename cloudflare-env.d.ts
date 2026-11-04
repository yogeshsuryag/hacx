declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    HN_SESSION_KEY?: string;
    BUCKET?: R2Bucket;
  }
}
