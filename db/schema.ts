import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  blob,
} from "drizzle-orm/sqlite-core";
export const findProfiles = sqliteTable("find_profiles", {
  username: text("username").primaryKey(),
  role: text("role").notNull(),
  company: text("company").notNull().default(""),
  headline: text("headline").notNull(),
  lookingFor: text("looking_for").notNull(),
  topics: text("topics").notNull().default("[]"),
  stages: text("stages").notNull().default("[]"),
  location: text("location").notNull().default(""),
  url: text("url").notNull().default(""),
  githubUrl: text("github_url").notNull().default(""),
  portfolioUrl: text("portfolio_url").notNull().default(""),
  productUrl: text("product_url").notNull().default(""),
  updated: integer("updated").notNull(),
}, t => [index("find_profiles_updated_idx").on(t.updated)]);

export const findSignals = sqliteTable("find_signals", {
  username: text("username").primaryKey().references(() => findProfiles.username, { onDelete: "cascade" }),
  intentions: text("intentions").notNull().default("[]"),
  openHours: text("open_hours").notNull().default(""),
  expiresAt: integer("expires_at").notNull(),
  updated: integer("updated").notNull(),
}, t => [index("find_signals_expires_idx").on(t.expiresAt)]);

export const connectionReports = sqliteTable("connection_reports", {
  id: text("id").primaryKey(),
  connectionId: text("connection_id").notNull(),
  reporter: text("reporter").notNull(),
  reportedUser: text("reported_user").notNull(),
  reason: text("reason").notNull(),
  details: text("details").notNull().default(""),
  messageId: integer("message_id"),
  messageKind: text("message_kind"),
  messageExcerpt: text("message_excerpt"),
  fingerprint: text("fingerprint").notNull(),
  status: text("status").notNull().default("open"),
  created: integer("created").notNull(),
}, t => [
  index("connection_reports_reporter_idx").on(t.reporter, t.created),
  index("connection_reports_pair_idx").on(t.reporter, t.connectionId, t.created),
  index("connection_reports_status_idx").on(t.status, t.created),
]);

export const findInterests = sqliteTable("find_interests", {
  owner: text("owner").notNull(),
  peer: text("peer").notNull(),
  created: integer("created").notNull(),
  eventId: text("event_id").notNull().unique(),
}, t => [
  primaryKey({ columns: [t.owner, t.peer] }),
  index("find_interests_owner_created_idx").on(t.owner, t.created),
  index("find_interests_peer_idx").on(t.peer),
]);

export const findInterestEvents = sqliteTable("find_interest_events", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  peer: text("peer").notNull(),
  created: integer("created").notNull(),
}, t => [index("find_interest_events_owner_created_idx").on(t.owner, t.created)]);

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
  // Public profile fields (kept apart from private `preferences`).
  displayName: text("display_name").notNull().default(""),
  // Unused since the building line was removed; kept so the schema matches the prod DB.
  building: text("building").notNull().default(""),
  xHandle: text("x_handle").notNull().default(""),
  githubHandle: text("github_handle").notNull().default(""),
  linkedinHandle: text("linkedin_handle").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  website: text("website").notNull().default(""),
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
export const pushOperations = sqliteTable("push_operations", {
  sessionHash: text("session_hash").primaryKey().references(() => sessions.tokenHash, { onDelete: "cascade" }),
  revision: text("revision").notNull(),
});
export const pushDevices = sqliteTable("push_devices", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  sessionHash: text("session_hash").notNull().unique().references(() => sessions.tokenHash, { onDelete: "cascade" }),
  keyHash: text("key_hash").notNull(),
  sealed: text("sealed").notNull(),
  afterItem: integer("after_item").notNull(),
  created: integer("created").notNull(),
}, table => [index("push_devices_username_idx").on(table.username)]);
export const pushState = sqliteTable("push_state", {
  id: text("id").primaryKey(),
  cursor: integer("cursor").notNull().default(0),
  lease: text("lease"),
  leaseUntil: integer("lease_until").notNull().default(0),
  checked: integer("checked").notNull().default(0),
});
export const pushMissing = sqliteTable("push_missing", {
  item: integer("item").primaryKey(),
  created: integer("created").notNull(),
  due: integer("due").notNull(),
  attempts: integer("attempts").notNull().default(0),
}, table => [index("push_missing_due_idx").on(table.due)]);
export const pushOutbox = sqliteTable("push_outbox", {
  device: text("device").notNull().references(() => pushDevices.id, { onDelete: "cascade" }),
  reply: integer("reply").notNull(),
  username: text("username").notNull(),
  sessionHash: text("session_hash").notNull().references(() => sessions.tokenHash, { onDelete: "cascade" }),
  created: integer("created").notNull(),
  due: integer("due").notNull(),
  attempts: integer("attempts").notNull().default(0),
  status: text("status").notNull().default("pending"),
}, table => [primaryKey({ columns: [table.device, table.reply] }), index("push_outbox_due_idx").on(table.status, table.due)]);
// t150u: L2 cache for link previews, Article view content and frame checks.
export const linkCache = sqliteTable("link_cache", {
  id: integer("id").notNull(),
  kind: text("kind").notNull(),
  value: text("value").notNull(),
  expires: integer("expires").notNull(),
}, table => [primaryKey({ columns: [table.id, table.kind] }), index("link_cache_expires_idx").on(table.expires)]);

// Anonymous daily users and event counts. No PII.
export const dailyUsers = sqliteTable("daily_users", {
  day: text("day").notNull(),
  uid: text("uid").notNull(),
  standalone: integer("standalone").notNull().default(0),
}, table => [primaryKey({ columns: [table.day, table.uid] })]);
export const dailyEvents = sqliteTable("daily_events", {
  day: text("day").notNull(),
  name: text("name").notNull(),
  n: integer("n").notNull(),
}, table => [primaryKey({ columns: [table.day, table.name] })]);

export const profileMedia = sqliteTable(
  "profile_media",
  {
    username: text("username").notNull(),
    kind: text("kind").notNull(),
    mime: text("mime").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.username, table.kind] })],
);

export const feedback = sqliteTable(
  "feedback",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    contact: text("contact").notNull().default(""),
    username: text("username"),
    screen: text("screen").notNull().default(""),
    diagnosticsJson: text("diagnostics_json").notNull().default("{}"),
    githubIssueNumber: integer("github_issue_number"),
    githubIssueUrl: text("github_issue_url"),
    githubError: text("github_error"),
    created: integer("created").notNull(),
  },
  (table) => [index("feedback_created_idx").on(table.created)],
);

// A waiting note and the exchange it becomes share an ID. No public HN writes.
export const notePairs = sqliteTable(
  "note_pairs",
  {
    id: text("id").primaryKey(),
    story: integer("story").notNull(),
    title: text("title").notNull(),
    firstUser: text("first_user").notNull(),
    firstNote: text("first_note").notNull(),
    secondUser: text("second_user"),
    secondNote: text("second_note"),
    replies: text("replies").notNull().default("[]"),
    version: integer("version").notNull().default(0),
    created: integer("created").notNull(),
    updated: integer("updated").notNull(),
  },
  (t) => [
    index("note_waiting_idx").on(t.story, t.secondUser, t.created),
    index("note_first_idx").on(t.firstUser, t.story),
    index("note_second_idx").on(t.secondUser, t.story),
  ],
);

export const noteBlocks = sqliteTable(
  "note_blocks",
  { owner: text("owner").notNull(), peer: text("peer").notNull() },
  (t) => [primaryKey({ columns: [t.owner, t.peer] })],
);

export * from "./connections";
export * from "./warm-intros";
