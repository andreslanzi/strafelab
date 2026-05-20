-- Add DOUBLE_ELIMINATION to TournamentType enum
ALTER TYPE "TournamentType" ADD VALUE 'DOUBLE_ELIMINATION';

-- Make team IDs nullable for DE TBD slots
ALTER TABLE "Match" ALTER COLUMN "team1Id" DROP NOT NULL;
ALTER TABLE "Match" ALTER COLUMN "team2Id" DROP NOT NULL;

-- Add routing fields for double elimination bracket
ALTER TABLE "Match" ADD COLUMN "winnerNextMatchId" TEXT;
ALTER TABLE "Match" ADD COLUMN "loserNextMatchId" TEXT;
