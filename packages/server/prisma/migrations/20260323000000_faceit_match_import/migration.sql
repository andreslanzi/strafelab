-- Add faceitMatchId to Match
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "faceitMatchId" TEXT;

-- Create PlayerMatchStat table
CREATE TABLE IF NOT EXISTS "PlayerMatchStat" (
  "id"        TEXT    NOT NULL PRIMARY KEY,
  "matchId"   TEXT    NOT NULL REFERENCES "Match"("id"),
  "userId"    TEXT    REFERENCES "User"("id"),
  "faceitId"  TEXT    NOT NULL,
  "nickname"  TEXT    NOT NULL,
  "teamId"    TEXT    NOT NULL,
  "kills"     INTEGER NOT NULL,
  "deaths"    INTEGER NOT NULL,
  "assists"   INTEGER NOT NULL,
  "headshots" INTEGER NOT NULL,
  "hsPercent" DOUBLE PRECISION NOT NULL,
  "kd"        DOUBLE PRECISION NOT NULL,
  "adr"       DOUBLE PRECISION NOT NULL,
  UNIQUE("matchId", "faceitId")
);

-- Register migration
INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
SELECT gen_random_uuid(), 'manual', now(), '20260323000000_faceit_match_import', NULL, NULL, now(), 1
WHERE NOT EXISTS (
  SELECT 1 FROM "_prisma_migrations" WHERE migration_name = '20260323000000_faceit_match_import'
);
