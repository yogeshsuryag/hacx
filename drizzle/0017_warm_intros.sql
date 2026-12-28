CREATE TABLE warm_intros (
  id TEXT PRIMARY KEY NOT NULL,
  proposer TEXT NOT NULL,
  first TEXT NOT NULL REFERENCES find_profiles(username) ON DELETE CASCADE,
  second TEXT NOT NULL REFERENCES find_profiles(username) ON DELETE CASCADE,
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  first_connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  second_connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 280 AND trim(text) <> ''),
  first_accepted INTEGER NOT NULL DEFAULT 0 CHECK(first_accepted IN (0, 1)),
  second_accepted INTEGER NOT NULL DEFAULT 0 CHECK(second_accepted IN (0, 1)),
  proposer_dismissed INTEGER NOT NULL DEFAULT 0 CHECK(proposer_dismissed IN (0, 1)),
  first_dismissed INTEGER NOT NULL DEFAULT 0 CHECK(first_dismissed IN (0, 1)),
  second_dismissed INTEGER NOT NULL DEFAULT 0 CHECK(second_dismissed IN (0, 1)),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  CHECK(
    first <> second
    AND proposer <> first
    AND proposer <> second
    AND pair_low < pair_high
    AND ((pair_low = first AND pair_high = second) OR (pair_low = second AND pair_high = first))
    AND first_connection_id <> second_connection_id
    AND expires > created
  )
);
CREATE UNIQUE INDEX warm_intros_pair_idx ON warm_intros(pair_low, pair_high);
CREATE INDEX warm_intros_proposer_idx ON warm_intros(proposer, created);
CREATE INDEX warm_intros_first_idx ON warm_intros(first, created);
CREATE INDEX warm_intros_second_idx ON warm_intros(second, created);
CREATE INDEX warm_intros_first_conn_idx ON warm_intros(first_connection_id);
CREATE INDEX warm_intros_second_conn_idx ON warm_intros(second_connection_id);
CREATE TABLE warm_intro_cooldowns (
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  until INTEGER NOT NULL,
  PRIMARY KEY(pair_low, pair_high),
  CHECK(pair_low < pair_high)
);
CREATE TABLE warm_intro_requests (
  id TEXT PRIMARY KEY NOT NULL,
  proposer TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX warm_intro_requests_daily_idx ON warm_intro_requests(proposer, created);
