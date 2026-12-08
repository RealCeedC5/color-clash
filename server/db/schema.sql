-- Color Clash schema (PostgreSQL 13+ / Supabase).
-- The server runs this automatically on startup when DATABASE_URL is set;
-- every statement is idempotent.

CREATE TABLE IF NOT EXISTS players (
  id               UUID PRIMARY KEY,
  token_hash       CHAR(64) NOT NULL UNIQUE,         -- sha256 of the guest session token
  name             VARCHAR(18) NOT NULL,
  xp               INTEGER NOT NULL DEFAULT 0,
  level            INTEGER NOT NULL DEFAULT 1,
  wins             INTEGER NOT NULL DEFAULT 0,
  losses           INTEGER NOT NULL DEFAULT 0,
  matches          INTEGER NOT NULL DEFAULT 0,
  best_similarity  REAL NOT NULL DEFAULT 0,
  favorites        JSONB NOT NULL DEFAULT '[]'::jsonb,  -- ["#AABBCC", ...]
  palettes         JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{id,name,colors:[hex]}]
  settings         JSONB NOT NULL DEFAULT '{"sound":true,"reducedMotion":false}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id          UUID PRIMARY KEY,               -- server-generated; PK makes reward grants idempotent
  room_code   VARCHAR(8) NOT NULL,
  mode        VARCHAR(16) NOT NULL,
  difficulty  VARCHAR(8) NOT NULL,
  rounds      INTEGER NOT NULL,
  rated       BOOLEAN NOT NULL,
  played_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS match_players (
  match_id         UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id        UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  name             VARCHAR(18) NOT NULL,
  rank             INTEGER NOT NULL,
  points           INTEGER NOT NULL,
  avg_similarity   REAL NOT NULL,
  best_similarity  REAL NOT NULL,
  xp_gained        INTEGER NOT NULL,
  won              BOOLEAN NOT NULL,
  PRIMARY KEY (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS match_players_player_idx ON match_players (player_id);
CREATE INDEX IF NOT EXISTS players_xp_idx ON players (xp DESC);
CREATE INDEX IF NOT EXISTS players_wins_idx ON players (wins DESC);
CREATE INDEX IF NOT EXISTS players_best_idx ON players (best_similarity DESC);
