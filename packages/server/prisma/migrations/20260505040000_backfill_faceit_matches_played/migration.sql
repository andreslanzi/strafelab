-- Backfill faceitMatchesPlayed from the faceitStats JSON for users
-- who were synced before the column was added.
UPDATE "User"
SET "faceitMatchesPlayed" = ("faceitStats"->>'Matches')::INTEGER
WHERE "faceitMatchesPlayed" IS NULL
  AND "faceitStats" IS NOT NULL
  AND "faceitStats"->>'Matches' IS NOT NULL
  AND ("faceitStats"->>'Matches') ~ '^\d+$';
