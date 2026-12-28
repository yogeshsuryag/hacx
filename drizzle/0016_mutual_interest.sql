CREATE TABLE find_interests (
  owner TEXT NOT NULL,
  peer TEXT NOT NULL,
  created INTEGER NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (owner, peer),
  CHECK (owner <> peer)
);
CREATE INDEX find_interests_owner_created_idx ON find_interests(owner, created);
CREATE INDEX find_interests_peer_idx ON find_interests(peer);
CREATE TABLE find_interest_events (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  peer TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX find_interest_events_owner_created_idx ON find_interest_events(owner, created);
