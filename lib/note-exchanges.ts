/** Private exchanges live only in Hacx. The server always supplies the current HN username. */
export type NoteReply = { by: string; text: string; at: number };
export type NoteSummary = {
  id: string;
  story: number;
  title: string;
  peer: string | null;
  updated: number;
  version: number;
  lastBy: string | null;
};
export type NotePair = NoteSummary & { mine: string; theirs: string | null; replies: NoteReply[] };

export const NOTE_LENGTH = 500;
export const MAX_TURNS = 40;
const MAX_OPEN = 50;

export class NotesError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export function noteText(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > NOTE_LENGTH)
    throw new NotesError(`Write a note of up to ${NOTE_LENGTH} characters.`, 400);
  return value.trim();
}

// Never return waiting notes, identities or even queue sizes to a non-participant.
const participant = "(first_user = ?1 OR second_user = ?1)";
const peer = "CASE WHEN first_user = ?1 THEN second_user ELSE first_user END";
const summary = `id, story, title, updated, version, ${peer} AS peer,
  json_extract(replies, '$[#-1].by') AS lastBy`;
const lookup = `SELECT ${summary},
  CASE WHEN first_user = ?1 THEN first_note ELSE second_note END AS mine,
  CASE WHEN first_user = ?1 THEN second_note ELSE first_note END AS theirs, replies
  FROM note_pairs WHERE ${participant} AND story = ?2`;
type Row = Omit<NotePair, "replies"> & { replies: string };
const expand = (row: Row): NotePair => ({ ...row, replies: JSON.parse(row.replies) });

export async function listNotes(db: D1Database, owner: string) {
  const rows = await db.prepare(`SELECT ${summary} FROM note_pairs
    WHERE ${participant} ORDER BY updated DESC, id LIMIT ${MAX_OPEN}`).bind(owner).all<NoteSummary>();
  return rows.results;
}

export async function getNote(db: D1Database, owner: string, story: number) {
  const row = await db.prepare(lookup).bind(owner, story).first<Row>();
  return row && expand(row);
}

export async function joinNotes(db: D1Database, owner: string, story: number, title: string, text: string) {
  const now = Date.now();
  const message = noteText(text);
  const available = `NOT EXISTS (SELECT 1 FROM note_pairs WHERE ${participant} AND story = ?2)
    AND (SELECT count(*) FROM note_pairs WHERE ${participant}) < ${MAX_OPEN}`;
  // D1 runs a batch as one transaction. Claim the oldest compatible note, or
  // create a waiting note only if the claim didn't give us a seat on this story.
  const [,, result] = await db.batch<Row>([
    db.prepare(`UPDATE note_pairs SET second_user = ?1, second_note = ?3, updated = ?4, version = 1
      WHERE id = (
        SELECT n.id FROM note_pairs n
        WHERE n.story = ?2 AND n.second_user IS NULL AND n.first_user <> ?1
        AND NOT EXISTS (SELECT 1 FROM note_blocks b
          WHERE (b.owner = ?1 AND b.peer = n.first_user) OR (b.owner = n.first_user AND b.peer = ?1))
        AND ${available}
        ORDER BY n.created, n.id LIMIT 1
      )`).bind(owner, story, message, now),
    db.prepare(`INSERT INTO note_pairs (first_user, story, first_note, created, updated, title, id)
      SELECT ?1, ?2, ?3, ?4, ?4, ?5, ?6 WHERE ${available}`)
      .bind(owner, story, message, now, title, crypto.randomUUID()),
    db.prepare(lookup).bind(owner, story),
  ]);
  const row = result.results[0];
  if (!row) throw new NotesError("Close an older exchange in Notifications to start another.");
  if (row.mine !== message) throw new NotesError("You already have a note on this story. Refresh to see it.");
  return expand(row);
}

export type NoteTarget = { id: string; version: number };
const changed = () => new NotesError("This exchange changed. Refresh to see the latest notes.");
const current = `${participant} AND id = ?2 AND version = ?3`;

export async function replyToNote(db: D1Database, owner: string, target: NoteTarget, value: string) {
  const text = noteText(value);
  // Either reader can start the conversation. Each subsequent turn belongs
  // to the other reader. A stale tab can never append to a newer exchange.
  const result = await db.prepare(`UPDATE note_pairs
    SET replies = json_insert(replies, '$[#]', json_object('by', ?1, 'text', ?4, 'at', ?5)),
        updated = ?5, version = version + 1
    WHERE ${current} AND second_user IS NOT NULL AND json_array_length(replies) < ${MAX_TURNS}
      AND json_extract(replies, '$[#-1].by') IS NOT ?1
    RETURNING ${summary}, CASE WHEN first_user = ?1 THEN first_note ELSE second_note END AS mine,
      CASE WHEN first_user = ?1 THEN second_note ELSE first_note END AS theirs, replies`)
    .bind(owner, target.id, target.version, text, Date.now()).first<Row>();
  if (!result) throw changed();
  return expand(result);
}

export async function endNotes(db: D1Database, owner: string, target: NoteTarget, block: boolean) {
  const args = [owner, target.id, target.version];
  if (!block) {
    const result = await db.prepare(`DELETE FROM note_pairs WHERE ${current}`).bind(...args).run();
    if (!result.meta.changes) throw changed();
    return;
  }
  // Resolve the peer from a live, owned exchange. Never accept a name from the caller.
  const partner = `SELECT ${peer} FROM note_pairs WHERE ${current} AND second_user IS NOT NULL`;
  const [insert] = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO note_blocks (owner, peer)
      SELECT ?1, (${partner}) WHERE EXISTS (${partner})`).bind(...args),
    db.prepare(`DELETE FROM note_pairs WHERE ${participant} AND (${peer}) = (${partner})`).bind(...args),
  ]);
  if (!insert.meta.changes) throw changed();
}
