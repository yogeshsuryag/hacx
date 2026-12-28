import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

export function sqliteD1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter(file => file.endsWith(".sql")).sort())
    sql.exec(readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8"));
  class Statement {
    query: string;
    values: (string | number | null)[];
    constructor(query: string, values: (string | number | null)[] = []) { this.query = query; this.values = values; }
    bind(...values: (string | number | null)[]) { return new Statement(this.query, values); }
    async first() { const row = sql.prepare(this.query).get(...this.values); return row ? { ...row } : null; }
    async all() { return { results: sql.prepare(this.query).all(...this.values).map(row => ({ ...row })), success: true }; }
    async run() { return { meta: { changes: Number(sql.prepare(this.query).run(...this.values).changes) } }; }
  }
  const db = { prepare: (query: string) => new Statement(query), async batch(statements: Statement[]) {
    sql.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements)
        results.push(/^\s*SELECT\b/i.test(statement.query) ? await statement.all() : await statement.run());
      sql.exec("COMMIT");
      return results;
    }
    catch (error) { sql.exec("ROLLBACK"); throw error; }
  } } as unknown as D1Database;
  return { sql, db };
}
