import { sqliteTable, text, integer, primaryKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const connections = sqliteTable("connections", {
  id: text("id").primaryKey(), requester: text("requester").notNull(), recipient: text("recipient").notNull(),
  pairLow: text("pair_low").notNull(), pairHigh: text("pair_high").notNull(), intro: text("intro").notNull(),
  state: text("state").notNull(), updated: integer("updated").notNull(),
  requesterUnread: integer("requester_unread").notNull().default(0), recipientUnread: integer("recipient_unread").notNull().default(1),
}, t => [uniqueIndex("connections_pair_idx").on(t.pairLow, t.pairHigh), index("connections_requester_idx").on(t.requester, t.updated), index("connections_recipient_idx").on(t.recipient, t.updated)]);
export const connectionMessages = sqliteTable("connection_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }), connectionId: text("connection_id").notNull().references(() => connections.id, { onDelete: "cascade" }),
  author: text("author").notNull(), text: text("text").notNull(), at: integer("at").notNull(), requestId: text("request_id").notNull(),
}, t => [uniqueIndex("connection_message_request_idx").on(t.connectionId, t.author, t.requestId), index("connection_messages_thread_idx").on(t.connectionId, t.id)]);
export const connectionBlocks = sqliteTable("connection_blocks", { owner: text("owner").notNull(), peer: text("peer").notNull() }, t => [primaryKey({ columns: [t.owner, t.peer] })]);
export const connectionCooldowns = sqliteTable("connection_cooldowns", { requester: text("requester").notNull(), recipient: text("recipient").notNull(), until: integer("until").notNull() }, t => [primaryKey({ columns: [t.requester, t.recipient] })]);
export const connectionRequests = sqliteTable("connection_requests", { id: text("id").primaryKey(), owner: text("owner").notNull(), peer: text("peer").notNull(), fingerprint: text("fingerprint").notNull(), created: integer("created").notNull() }, t => [index("connection_requests_daily_idx").on(t.owner,t.created)]);
