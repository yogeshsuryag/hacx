import {
  sqliteTable,
  text,
  integer,
  primaryKey,
} from "drizzle-orm/sqlite-core";
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  username: text("username").notNull(),
  hnCookie: text("hn_cookie").notNull(),
  expires: integer("expires").notNull(),
});
export const profiles = sqliteTable("profiles", {
  username: text("username").primaryKey(),
  preferences: text("preferences").notNull().default("{}"),
  updated: integer("updated").notNull(),
});
export const saved = sqliteTable(
  "saved",
  {
    username: text("username").notNull(),
    kind: text("kind").notNull(),
    target: text("target").notNull(),
    data: text("data").notNull().default("{}"),
    created: integer("created").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.username, table.kind, table.target] }),
  ],
);
export const posts = sqliteTable("posts", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  itemId: integer("item_id").notNull(),
  body: text("body").notNull().default(""),
  created: integer("created").notNull(),
});
export const attempts = sqliteTable("attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  expires: integer("expires").notNull(),
});
export const publicationReceipts = sqliteTable("publication_receipts", {
  key: text("key").primaryKey(),
  username: text("username").notNull(),
  fingerprint: text("fingerprint").notNull(),
  status: text("status").notNull(),
  baseline: integer("baseline").notNull().default(0),
  created: integer("created").notNull(),
  sent: integer("sent"),
  item: integer("item"),
  destination: text("destination"),
  error: text("error"),
});
