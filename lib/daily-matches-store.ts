import { findOne } from "../db/find.ts";
import { DAILY_MATCH_LIMIT, getDailyMatches, type DailyMatch } from "./daily-matches.ts";
import { validFindUsername, type FindProfile } from "./find.ts";

export const DAILY_MATCH_CANDIDATE_LIMIT = 120;

type Row = {
  username: string;
  role: FindProfile["role"];
  company: string;
  headline: string;
  looking_for: string;
  topics: string;
  stages: string;
  location: string;
  url: string;
  updated: number;
};

const toProfile = (row: Row): FindProfile => ({
  username: row.username,
  role: row.role,
  company: row.company,
  headline: row.headline,
  lookingFor: row.looking_for,
  topics: JSON.parse(row.topics),
  stages: JSON.parse(row.stages),
  location: row.location,
  url: row.url,
  updated: row.updated,
});

/** Private daily recommendations from opt-in Find listings using a bounded SQL query. */
export async function readDailyMatches(
  db: D1Database,
  owner: string,
  now: number = Date.now(),
  limit = DAILY_MATCH_LIMIT,
): Promise<DailyMatch[]> {
  if (!validFindUsername(owner) || limit <= 0) return [];
  const mine = await findOne(db, owner);
  if (!mine) return [];

  const at = Number.isFinite(now) ? now : Date.now();
  const result = await db
    .prepare(
      `SELECT p.username, p.role, p.company, p.headline, p.looking_for, p.topics, p.stages, p.location, p.url, p.updated
      FROM find_profiles p
      JOIN find_profiles mine ON mine.username = ?1
      WHERE p.username <> mine.username
        AND LOWER(p.username) <> LOWER(mine.username)
        AND EXISTS (
          SELECT 1 FROM json_each(mine.topics) a
          JOIN json_each(p.topics) b ON a.value = b.value
        )
        AND (
          mine.stages = '[]' OR p.stages = '[]'
          OR EXISTS (
            SELECT 1 FROM json_each(mine.stages) a
            JOIN json_each(p.stages) b ON a.value = b.value
          )
        )
        AND NOT EXISTS (
          SELECT 1 FROM connections c
          WHERE c.pair_low = CASE WHEN mine.username < p.username THEN mine.username ELSE p.username END
            AND c.pair_high = CASE WHEN mine.username < p.username THEN p.username ELSE mine.username END
        )
        AND NOT EXISTS (
          SELECT 1 FROM connection_blocks b
          WHERE (b.owner = mine.username AND b.peer = p.username)
             OR (b.owner = p.username AND b.peer = mine.username)
        )
        AND NOT EXISTS (
          SELECT 1 FROM note_blocks b
          WHERE (b.owner = mine.username AND b.peer = p.username)
             OR (b.owner = p.username AND b.peer = mine.username)
        )
        AND NOT EXISTS (
          SELECT 1 FROM connection_cooldowns cd
          WHERE ((cd.requester = mine.username AND cd.recipient = p.username)
              OR (cd.requester = p.username AND cd.recipient = mine.username))
            AND cd.until > ?2
        )
      ORDER BY CASE WHEN p.role <> mine.role THEN 0 ELSE 1 END, p.updated DESC, p.username ASC
      LIMIT ?3`,
    )
    .bind(owner, at, DAILY_MATCH_CANDIDATE_LIMIT)
    .all<Row>();

  return getDailyMatches(mine, result.results.map(toProfile), [], at, limit);
}
