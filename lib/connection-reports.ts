import { ConnectionError, validId, validUser } from "./connections.ts";

export const REPORT_REASONS = ["spam", "harassment", "scam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_DETAILS_MAX = 500;
export const REPORT_EXCERPT_MAX = 500;
export const REPORT_BODY_MAX_BYTES = 4096;
export const REPORTS_PER_DAY = 10;
export const REPORTS_PER_CONNECTION_DAY = 3;
const DAY_MS = 86_400_000;

export type ConnectionReportInput = {
  id: unknown; reason: unknown; details?: unknown;
  includeMessage?: unknown; includeIntro?: unknown; messageId?: unknown; requestId: unknown;
};
export type ConnectionReport = {
  id: string; connectionId: string; reason: ReportReason;
  includesMessage: boolean; messageId: number | null;
  status: "open" | "reviewed" | "dismissed"; created: number;
};
type ReportRow = {
  id: string; connection_id: string; reporter: string; reason: ReportReason;
  message_id: number | null; message_kind: "intro" | "message" | null;
  fingerprint: string; status: "open" | "reviewed" | "dismissed"; created: number;
};
const toReport = (r: ReportRow): ConnectionReport => ({
  id: r.id, connectionId: r.connection_id, reason: r.reason,
  includesMessage: r.message_kind !== null, messageId: r.message_id, status: r.status, created: r.created,
});
const isReason = (v: unknown): v is ReportReason =>
  typeof v === "string" && (REPORT_REASONS as readonly string[]).includes(v);

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalize(input: ConnectionReportInput) {
  if (!validId(input.id) || !validId(input.requestId))
    throw new ConnectionError("Invalid report request.", 400);
  const connectionId = input.id.toLowerCase();
  const requestId = input.requestId.toLowerCase();
  if (!isReason(input.reason))
    throw new ConnectionError("Choose a reason for this report.", 400);
  if (input.details !== undefined && input.details !== null && typeof input.details !== "string")
    throw new ConnectionError("Details must be text.", 400);
  const details = typeof input.details === "string" ? input.details.trim() : "";
  if (details.length > REPORT_DETAILS_MAX)
    throw new ConnectionError(`Keep details to ${REPORT_DETAILS_MAX} characters or fewer.`, 400);
  if (input.includeMessage !== undefined && typeof input.includeMessage !== "boolean")
    throw new ConnectionError("Invalid message permission.", 400);
  if (input.includeIntro !== undefined && typeof input.includeIntro !== "boolean")
    throw new ConnectionError("Invalid message selection.", 400);
  const include = input.includeMessage === true, hasMsg = input.messageId !== undefined && input.messageId !== null;
  const intro = input.includeIntro === true;
  if (!include) {
    if (hasMsg || intro) throw new ConnectionError("Allow message sharing before including a message.", 400);
    return { connectionId, requestId, reason: input.reason, details, kind: null, messageId: null };
  }
  if (hasMsg && intro) throw new ConnectionError("Select only one message to include.", 400);
  if (intro) return { connectionId, requestId, reason: input.reason, details, kind: "intro" as const, messageId: null };
  if (typeof input.messageId !== "number" || !Number.isSafeInteger(input.messageId) || input.messageId < 1)
    throw new ConnectionError("Select a valid message to include.", 400);
  return { connectionId, requestId, reason: input.reason, details, kind: "message" as const, messageId: input.messageId };
}

/** Stores a participant-only abuse report locally in D1; never forwards externally or alters blocks. */
export async function submitConnectionReport(
  db: D1Database, owner: string, input: ConnectionReportInput, now = Date.now(),
): Promise<ConnectionReport> {
  if (!validUser(owner)) throw new ConnectionError("Invalid account.", 400);
  const p = normalize(input);
  const fp = await digest(JSON.stringify([p.connectionId, p.reason, p.details, p.kind, p.messageId]));
  const byId = "SELECT id, connection_id, reporter, reason, message_id, message_kind, fingerprint, status, created FROM connection_reports WHERE id = ?1";
  const check = (row: ReportRow) => {
    if (row.reporter !== owner || row.fingerprint !== fp) throw new ConnectionError("This report request changed.", 409);
    return toReport(row);
  };
  const existing = await db.prepare(byId).bind(p.requestId).first<ReportRow>();
  if (existing) return check(existing);
  const from = p.kind === "message"
    ? "FROM connections c JOIN connection_messages m ON m.connection_id = c.id AND m.id = ?8"
    : "FROM connections c";
  const kindGuard = p.kind === "intro"
    ? "AND c.recipient = ?3"
    : p.kind === "message"
      ? "AND c.state = 'connected' AND m.author = CASE WHEN c.requester = ?3 THEN c.recipient ELSE c.requester END"
      : "";
  const msgCols = p.kind === "message"
    ? `m.id, 'message', substr(m.text, 1, ${REPORT_EXCERPT_MAX})`
    : p.kind === "intro" ? `NULL, 'intro', substr(c.intro, 1, ${REPORT_EXCERPT_MAX})` : "NULL, NULL, NULL";
  const args: (string | number)[] = [p.requestId, p.connectionId, owner, p.reason, p.details, fp, now];
  if (p.kind === "message") args.push(p.messageId);
  const result = await db.prepare(`INSERT OR IGNORE INTO connection_reports
      (id, connection_id, reporter, reported_user, reason, details, message_id, message_kind, message_excerpt, fingerprint, created)
      SELECT ?1, c.id, ?3, CASE WHEN c.requester = ?3 THEN c.recipient ELSE c.requester END, ?4, ?5, ${msgCols}, ?6, ?7 ${from}
      WHERE c.id = ?2 AND (c.requester = ?3 OR c.recipient = ?3) ${kindGuard}
        AND (SELECT count(*) FROM connection_reports WHERE reporter = ?3 AND created > ?7 - ${DAY_MS}) < ${REPORTS_PER_DAY}
        AND (SELECT count(*) FROM connection_reports WHERE reporter = ?3 AND connection_id = ?2 AND created > ?7 - ${DAY_MS}) < ${REPORTS_PER_CONNECTION_DAY}
        AND NOT EXISTS (SELECT 1 FROM connection_reports WHERE id = ?1)`).bind(...args).run();
  const saved = await db.prepare(byId).bind(p.requestId).first<ReportRow>();
  if (saved) return check(saved);
  if (!result.meta.changes) {
    const conn = await db.prepare("SELECT requester, recipient, state FROM connections WHERE id = ?1 AND (requester = ?2 OR recipient = ?2)")
      .bind(p.connectionId, owner).first<{ requester: string; recipient: string; state: string }>();
    if (!conn) throw new ConnectionError("Connection not found.", 404);
    if (p.kind === "intro" && conn.recipient !== owner)
      throw new ConnectionError("You can only include an incoming introduction.", 400);
    if (p.kind === "message") {
      if (conn.state !== "connected") throw new ConnectionError("Selected message not found.", 404);
      const msg = await db.prepare("SELECT author FROM connection_messages WHERE connection_id = ?1 AND id = ?2")
        .bind(p.connectionId, p.messageId).first<{ author: string }>();
      if (!msg) throw new ConnectionError("Selected message not found.", 404);
      if (msg.author === owner) throw new ConnectionError("You can only include an incoming message.", 400);
    }
    const capped = await db.prepare(`SELECT 1 WHERE
      (SELECT count(*) FROM connection_reports WHERE reporter = ?1 AND created > ?3) >= ${REPORTS_PER_DAY}
      OR (SELECT count(*) FROM connection_reports WHERE reporter = ?1 AND connection_id = ?2 AND created > ?3) >= ${REPORTS_PER_CONNECTION_DAY}`)
      .bind(owner, p.connectionId, now - DAY_MS).first();
    if (capped) throw new ConnectionError("Report limit reached. Please try again later.", 429);
  }
  throw new ConnectionError("Could not submit report. Please try again.", 409);
}
