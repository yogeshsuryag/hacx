import { env } from "cloudflare:workers";
import { isPingError, parsePing, writePing, type PingDB } from "@/lib/ping";

export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > 2048) {
    return Response.json({ error: "Payload too large." }, { status: 400 });
  }
  const raw = await req.text();
  const parsed = parsePing(raw);
  if (isPingError(parsed)) {
    return Response.json({ error: parsed.error }, { status: parsed.status });
  }
  const db = (env as { DB?: PingDB }).DB;
  if (db) {
    try {
      await writePing(db, parsed);
    } catch {
      // Missing tables or a transient D1 error must not affect the client.
    }
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
