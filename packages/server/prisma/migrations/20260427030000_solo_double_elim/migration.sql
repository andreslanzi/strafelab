-- Add SOLO to TournamentFormat enum
ALTER TYPE "TournamentFormat" ADD VALUE IF NOT EXISTS 'SOLO';

-- Add double-elimination phases to MatchPhase enum
ALTER TYPE "MatchPhase" ADD VALUE IF NOT EXISTS 'UPPER';
ALTER TYPE "MatchPhase" ADD VALUE IF NOT EXISTS 'LOWER';
ALTER TYPE "MatchPhase" ADD VALUE IF NOT EXISTS 'GRAND_FINAL';

-- Add elimStyle to Tournament (SINGLE or DOUBLE)
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "elimStyle" TEXT NOT NULL DEFAULT 'SINGLE';

-- Add bracketRound to Match (tracks round within upper/lower bracket)
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "bracketRound" INTEGER;
