export const PING_MAX_BYTES = 2048;
export const PING_EVENTS = ["post_open", "article_open", "bookmark", "tab_switch"] as const;
export type PingEvent = (typeof PING_EVENTS)[number];

const EVENT_SET = new Set<string>(PING_EVENTS);
const UID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PingInput = {
  uid: string;
  standalone: 0 | 1;
  events: Partial<Record<PingEvent, number>>;
};

export type PingError = { error: string; status: 400 };

export type PingDB = {
  prepare: (sql: string) => { bind: (...args: unknown[]) => unknown };
  batch: (statements: unknown[]) => Promise<unknown>;
};

export function pingDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function isPingError(value: PingInput | PingError): value is PingError {
  return "status" in value;
}

export function parsePing(raw: string): PingInput | PingError {
  if (raw.length > PING_MAX_BYTES) return { error: "Payload too large.", status: 400 };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { error: "Invalid payload.", status: 400 };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid payload.", status: 400 };
  }
  const rec = body as Record<string, unknown>;
  if (typeof rec.uid !== "string" || !UID_RE.test(rec.uid)) {
    return { error: "Invalid uid.", status: 400 };
  }
  let standalone: 0 | 1 = 0;
  if (rec.standalone !== undefined) {
    if (rec.standalone === true || rec.standalone === 1) standalone = 1;
    else if (rec.standalone === false || rec.standalone === 0) standalone = 0;
    else return { error: "Invalid standalone.", status: 400 };
  }
  const events: PingInput["events"] = {};
  if (rec.events !== undefined) {
    if (!rec.events || typeof rec.events !== "object" || Array.isArray(rec.events)) {
      return { error: "Invalid events.", status: 400 };
    }
    const ev = rec.events as Record<string, unknown>;
    const keys = Object.keys(ev);
    if (keys.length > PING_EVENTS.length) return { error: "Invalid events.", status: 400 };
    for (const key of keys) {
      if (!EVENT_SET.has(key)) return { error: "Invalid events.", status: 400 };
      const n = ev[key];
      if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 1000) {
        return { error: "Invalid events.", status: 400 };
      }
      events[key as PingEvent] = n as number;
    }
  }
  return { uid: rec.uid.toLowerCase(), standalone, events };
}

export async function writePing(db: PingDB, input: PingInput, day = pingDay()) {
  const statements = [
    db
      .prepare("INSERT OR IGNORE INTO daily_users (day, uid, standalone) VALUES (?, ?, ?)")
      .bind(day, input.uid, input.standalone),
  ];
  for (const name of PING_EVENTS) {
    const n = input.events[name];
    if (!n) continue;
    statements.push(
      db
        .prepare(
          "INSERT INTO daily_events (day, name, n) VALUES (?, ?, ?) ON CONFLICT(day, name) DO UPDATE SET n = n + excluded.n",
        )
        .bind(day, name, n),
    );
  }
  await db.batch(statements);
}
