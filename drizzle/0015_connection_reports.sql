CREATE TABLE connection_reports (
  id TEXT PRIMARY KEY NOT NULL,
  connection_id TEXT NOT NULL,
  reporter TEXT NOT NULL,
  reported_user TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('spam', 'harassment', 'scam', 'other')),
  details TEXT NOT NULL DEFAULT '',
  message_id INTEGER,
  message_kind TEXT CHECK(message_kind IN ('intro', 'message')),
  message_excerpt TEXT,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'reviewed', 'dismissed')),
  created INTEGER NOT NULL,
  CHECK(
    (message_kind IS NULL AND message_id IS NULL AND message_excerpt IS NULL) OR
    (message_kind = 'intro' AND message_id IS NULL AND message_excerpt IS NOT NULL) OR
    (message_kind = 'message' AND message_id IS NOT NULL AND message_excerpt IS NOT NULL)
  )
);
CREATE INDEX connection_reports_reporter_idx ON connection_reports(reporter, created);
CREATE INDEX connection_reports_pair_idx ON connection_reports(reporter, connection_id, created);
CREATE INDEX connection_reports_status_idx ON connection_reports(status, created);
