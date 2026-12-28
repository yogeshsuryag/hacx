import { sqliteTable, text, integer, primaryKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { connections } from "./connections";

// CHECK constraints and find_profiles(username) ON DELETE CASCADE foreign keys
// are enforced in drizzle/0017_warm_intros.sql (findProfiles lives in db/schema.ts,
// which re-exports this file, so importing it here would create a circular import).
export const warmIntros = sqliteTable(
  "warm_intros",
  {
    id: text("id").primaryKey(),
    proposer: text("proposer").notNull(),
    first: text("first").notNull(),
    second: text("second").notNull(),
    pairLow: text("pair_low").notNull(),
    pairHigh: text("pair_high").notNull(),
    firstConnectionId: text("first_connection_id").notNull().references(() => connections.id, { onDelete: "cascade" }),
    secondConnectionId: text("second_connection_id").notNull().references(() => connections.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    firstAccepted: integer("first_accepted").notNull().default(0),
    secondAccepted: integer("second_accepted").notNull().default(0),
    proposerDismissed: integer("proposer_dismissed").notNull().default(0),
    firstDismissed: integer("first_dismissed").notNull().default(0),
    secondDismissed: integer("second_dismissed").notNull().default(0),
    created: integer("created").notNull(),
    expires: integer("expires").notNull(),
  },
  t => [
    uniqueIndex("warm_intros_pair_idx").on(t.pairLow, t.pairHigh),
    index("warm_intros_proposer_idx").on(t.proposer, t.created),
    index("warm_intros_first_idx").on(t.first, t.created),
    index("warm_intros_second_idx").on(t.second, t.created),
    index("warm_intros_first_conn_idx").on(t.firstConnectionId),
    index("warm_intros_second_conn_idx").on(t.secondConnectionId),
  ],
);

export const warmIntroCooldowns = sqliteTable(
  "warm_intro_cooldowns",
  {
    pairLow: text("pair_low").notNull(),
    pairHigh: text("pair_high").notNull(),
    until: integer("until").notNull(),
  },
  t => [primaryKey({ columns: [t.pairLow, t.pairHigh] })],
);

export const warmIntroRequests = sqliteTable(
  "warm_intro_requests",
  {
    id: text("id").primaryKey(),
    proposer: text("proposer").notNull(),
    created: integer("created").notNull(),
  },
  t => [index("warm_intro_requests_daily_idx").on(t.proposer, t.created)],
);
