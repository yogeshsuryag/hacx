CREATE TABLE connections (
 id TEXT PRIMARY KEY NOT NULL, requester TEXT NOT NULL, recipient TEXT NOT NULL,
 pair_low TEXT NOT NULL, pair_high TEXT NOT NULL, intro TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','connected')), updated INTEGER NOT NULL,
 requester_unread INTEGER NOT NULL DEFAULT 0, recipient_unread INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX connections_pair_idx ON connections(pair_low, pair_high);
CREATE INDEX connections_requester_idx ON connections(requester, updated);
CREATE INDEX connections_recipient_idx ON connections(recipient, updated);
CREATE TABLE connection_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
 author TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, request_id TEXT NOT NULL
);
CREATE UNIQUE INDEX connection_message_request_idx ON connection_messages(connection_id, author, request_id);
CREATE INDEX connection_messages_thread_idx ON connection_messages(connection_id, id);
CREATE TABLE connection_blocks (owner TEXT NOT NULL, peer TEXT NOT NULL, PRIMARY KEY(owner, peer));
CREATE TABLE connection_cooldowns (requester TEXT NOT NULL, recipient TEXT NOT NULL, until INTEGER NOT NULL, PRIMARY KEY(requester, recipient));
CREATE TABLE connection_requests (id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, peer TEXT NOT NULL, fingerprint TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX connection_requests_daily_idx ON connection_requests(owner, created);
