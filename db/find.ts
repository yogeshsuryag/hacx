import type { FindProfile } from "../lib/find.ts";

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
  github_url?: string;
  portfolio_url?: string;
  product_url?: string;
  updated: number;
};

const PAGE_SIZE = 24;
const profile = (row: Row): FindProfile => ({
  username: row.username,
  role: row.role,
  company: row.company,
  headline: row.headline,
  lookingFor: row.looking_for,
  topics: JSON.parse(row.topics),
  stages: JSON.parse(row.stages),
  location: row.location,
  url: row.url,
  ...(row.github_url ? { githubUrl: row.github_url } : {}),
  ...(row.portfolio_url ? { portfolioUrl: row.portfolio_url } : {}),
  ...(row.product_url ? { productUrl: row.product_url } : {}),
  updated: row.updated,
});

export async function findOne(db: D1Database, username: string) {
  const row = await db.prepare("SELECT * FROM find_profiles WHERE username = ?").bind(username).first<Row>();
  return row ? profile(row) : null;
}

export async function putFind(db: D1Database, p: FindProfile) {
  await db
    .prepare(
      `INSERT INTO find_profiles (username, role, company, headline, looking_for, topics, stages, location, url, github_url, portfolio_url, product_url, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET role=excluded.role, company=excluded.company,
      headline=excluded.headline, looking_for=excluded.looking_for, topics=excluded.topics, stages=excluded.stages,
      location=excluded.location, url=excluded.url, github_url=excluded.github_url, portfolio_url=excluded.portfolio_url,
      product_url=excluded.product_url, updated=excluded.updated`,
    )
    .bind(
      p.username,
      p.role,
      p.company,
      p.headline,
      p.lookingFor,
      JSON.stringify(p.topics),
      JSON.stringify(p.stages),
      p.location,
      p.url,
      p.githubUrl ?? "",
      p.portfolioUrl ?? "",
      p.productUrl ?? "",
      p.updated,
    )
    .run();
}

export async function deleteFind(db: D1Database, username: string) {
  await db.prepare("DELETE FROM find_profiles WHERE username = ?").bind(username).run();
}

export type FindFilters = { match?: string; role: string; topic: string; stage: string; q: string; page: number };

export async function listFind(db: D1Database, filters: FindFilters) {
  const where: string[] = [];
  const values: (string | number)[] = [];
  if (filters.match) {
    // A real overlap, never an inferred similarity score. No stage preference
    // on either side means that only their chosen topics need to intersect.
    where.push(`EXISTS (SELECT 1 FROM find_profiles mine
      WHERE mine.username = ? AND mine.username <> find_profiles.username
      AND EXISTS (SELECT 1 FROM json_each(mine.topics) a JOIN json_each(find_profiles.topics) b ON a.value = b.value)
      AND (mine.stages = '[]' OR find_profiles.stages = '[]' OR
        EXISTS (SELECT 1 FROM json_each(mine.stages) a JOIN json_each(find_profiles.stages) b ON a.value = b.value)))`);
    values.push(filters.match);
  }
  if (filters.role) {
    where.push("role = ?");
    values.push(filters.role);
  }
  if (filters.topic) {
    where.push("EXISTS (SELECT 1 FROM json_each(topics) AS topic WHERE topic.value = ?)");
    values.push(filters.topic);
  }
  if (filters.stage) {
    where.push("EXISTS (SELECT 1 FROM json_each(stages) AS stage WHERE stage.value = ?)");
    values.push(filters.stage);
  }
  const query = filters.q.trim();
  const term = query.startsWith("@") ? query.slice(1).trim() : query;
  if (query && !term) return { profiles: [], more: false };
  // A shared @handle must never resolve to someone mentioning that person.
  if (query.startsWith("@")) {
    where.push("username = ?");
    values.push(term);
  } else if (term) {
    where.push(`(instr(lower(username || ' ' || company || ' ' || headline || ' ' || looking_for || ' ' || location || ' ' || url || ' ' || github_url || ' ' || portfolio_url || ' ' || product_url), lower(?)) > 0
      OR EXISTS (SELECT 1 FROM json_each(topics) AS topic WHERE instr(lower(topic.value), lower(?)) > 0)
      OR EXISTS (SELECT 1 FROM json_each(stages) AS stage WHERE instr(lower(stage.value), lower(?)) > 0))`);
    values.push(term, term, term);
  }
  const page = Number.isSafeInteger(filters.page) && filters.page > 0 ? filters.page : 0;
  const result = await db
    .prepare(
      `SELECT * FROM find_profiles ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY updated DESC, username ASC LIMIT ${PAGE_SIZE + 1} OFFSET ?`,
    )
    .bind(...values, page * PAGE_SIZE)
    .all<Row>();
  return { profiles: result.results.slice(0, PAGE_SIZE).map(profile), more: result.results.length > PAGE_SIZE };
}

export async function findMany(db: D1Database, usernames: string[]) {
  if (!usernames.length) return [];
  const result = await db
    .prepare(
      `SELECT * FROM find_profiles WHERE username IN (${usernames.map(() => "?").join(",")})
      ORDER BY updated DESC, username ASC`,
    )
    .bind(...usernames)
    .all<Row>();
  return result.results.map(profile);
}
