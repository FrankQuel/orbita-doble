CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, handle TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, mfa_secret TEXT, last_totp_step INTEGER NOT NULL DEFAULT -1,
  created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK(stage IN ('full','pending')), expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS enrollments (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, secret TEXT NOT NULL, expires INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS recovery_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, digest TEXT NOT NULL,
  used_at INTEGER, PRIMARY KEY(user_id, digest)
) STRICT;
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL
    CHECK(status IN ('lobby','ready','playing','finished','abandoned')),
  created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER,
  turn INTEGER NOT NULL DEFAULT 0 CHECK(turn BETWEEN 0 AND 12),
  initiative INTEGER NOT NULL CHECK(initiative IN (1,2)),
  winner INTEGER CHECK(winner IN (1,2)), tie_break TEXT,
  result_hash TEXT, result_mac TEXT
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_live_game ON games(owner_id)
  WHERE status IN ('lobby','ready','playing');
CREATE INDEX IF NOT EXISTS games_history ON games(owner_id, finished_at DESC);
CREATE TABLE IF NOT EXISTS players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK(slot IN (1,2)), name TEXT NOT NULL,
  avatar TEXT NOT NULL CHECK(avatar IN ('sol','luna','nova','cometa')), points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
  PRIMARY KEY(game_id, slot), UNIQUE(game_id, avatar)
) STRICT;
CREATE TABLE IF NOT EXISTS rounds (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 12),
  slot INTEGER NOT NULL, route TEXT NOT NULL, opened_at INTEGER NOT NULL,
  answer TEXT, answered_at INTEGER, earned INTEGER NOT NULL DEFAULT 0 CHECK(earned >= 0),
  matches INTEGER NOT NULL DEFAULT 0 CHECK(matches BETWEEN 0 AND 5), elapsed INTEGER,
  PRIMARY KEY(game_id, number), FOREIGN KEY(game_id,slot) REFERENCES players(game_id,slot)
) STRICT;
CREATE TABLE IF NOT EXISTS security_events (
  id INTEGER PRIMARY KEY, user_id TEXT REFERENCES users(id), kind TEXT NOT NULL,
  resource TEXT, at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS event_time ON security_events(at);
CREATE TABLE IF NOT EXISTS rate_windows (
  scope TEXT NOT NULL, subject TEXT NOT NULL, reset_at INTEGER NOT NULL,
  hits INTEGER NOT NULL CHECK(hits >= 1), PRIMARY KEY(scope, subject)
) STRICT;
