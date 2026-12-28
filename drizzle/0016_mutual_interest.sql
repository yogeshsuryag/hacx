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
CREATE TRIGGER find_interests_drop_on_profile_delete
AFTER DELETE ON find_profiles
BEGIN
  DELETE FROM find_interests WHERE owner = OLD.username OR peer = OLD.username;
END;
CREATE TRIGGER find_interests_drop_on_connection_block
AFTER INSERT ON connection_blocks
BEGIN
  DELETE FROM find_interests
  WHERE (owner = NEW.owner AND peer = NEW.peer)
     OR (owner = NEW.peer AND peer = NEW.owner);
END;
CREATE TRIGGER find_interests_drop_on_note_block
AFTER INSERT ON note_blocks
BEGIN
  DELETE FROM find_interests
  WHERE (owner = NEW.owner AND peer = NEW.peer)
     OR (owner = NEW.peer AND peer = NEW.owner);
END;
CREATE TRIGGER find_interests_drop_on_decline_insert
AFTER INSERT ON connection_cooldowns
BEGIN
  DELETE FROM find_interests
  WHERE (owner = NEW.requester AND peer = NEW.recipient)
     OR (owner = NEW.recipient AND peer = NEW.requester);
END;
CREATE TRIGGER find_interests_drop_on_decline_update
AFTER UPDATE ON connection_cooldowns
WHEN NEW.until >= OLD.until
BEGIN
  DELETE FROM find_interests
  WHERE (owner = NEW.requester AND peer = NEW.recipient)
     OR (owner = NEW.recipient AND peer = NEW.requester);
END;
