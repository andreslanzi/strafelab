-- Idempotent: safe to re-apply whether the objects already exist (partial prior
-- run / db push) or not. Guards every statement so recovery via
-- `prisma migrate resolve --rolled-back` + `migrate deploy` always succeeds.

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "LeaderboardStatus" AS ENUM ('UPCOMING', 'ACTIVE', 'FINALIZED', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "LeaderboardTiebreaker" AS ENUM ('WINRATE', 'MATCHES_PLAYED', 'KILLS', 'KD', 'ADR', 'HS_PERCENT');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "LeaderboardPrizeStatus" AS ENUM ('NONE', 'PENDING', 'DELIVERED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "MedalSource" AS ENUM ('TOURNAMENT', 'LEADERBOARD');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AlterEnum
ALTER TYPE "CoinTxType" ADD VALUE IF NOT EXISTS 'LEADERBOARD_PRIZE';

-- AlterTable
ALTER TABLE "Medal" ADD COLUMN IF NOT EXISTS "leaderboardId" TEXT;
ALTER TABLE "Medal" ADD COLUMN IF NOT EXISTS "source" "MedalSource" NOT NULL DEFAULT 'TOURNAMENT';
ALTER TABLE "Medal" ALTER COLUMN "tournamentId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "CoinTransaction" ADD COLUMN IF NOT EXISTS "leaderboardId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "Leaderboard" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "queueId" TEXT NOT NULL,
    "pointsPerWin" INTEGER NOT NULL DEFAULT 0,
    "pointsPerLoss" INTEGER NOT NULL DEFAULT 0,
    "streakThreshold" INTEGER,
    "streakBonus" INTEGER NOT NULL DEFAULT 0,
    "tiebreakers" "LeaderboardTiebreaker"[] DEFAULT ARRAY[]::"LeaderboardTiebreaker"[],
    "trophyImageUrl" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "status" "LeaderboardStatus" NOT NULL DEFAULT 'ACTIVE',
    "finalizedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "testMode" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Leaderboard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeaderboardPrize" (
    "id" TEXT NOT NULL,
    "leaderboardId" TEXT NOT NULL,
    "positionStart" INTEGER NOT NULL,
    "positionEnd" INTEGER NOT NULL,
    "coins" INTEGER NOT NULL DEFAULT 0,
    "productName" TEXT,
    "productDesc" TEXT,
    "productImageUrl" TEXT,
    "status" "LeaderboardPrizeStatus" NOT NULL DEFAULT 'NONE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LeaderboardPrize_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeaderboardEntry" (
    "id" TEXT NOT NULL,
    "leaderboardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "currentStreak" INTEGER NOT NULL DEFAULT 0,
    "longestStreak" INTEGER NOT NULL DEFAULT 0,
    "totalKills" INTEGER NOT NULL DEFAULT 0,
    "totalDeaths" INTEGER NOT NULL DEFAULT 0,
    "totalAssists" INTEGER NOT NULL DEFAULT 0,
    "totalHeadshots" INTEGER NOT NULL DEFAULT 0,
    "sumKd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sumAdr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sumHsPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "finalRank" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaderboardEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeaderboardPointEvent" (
    "id" TEXT NOT NULL,
    "leaderboardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "processedMatchId" TEXT NOT NULL,
    "faceitMatchId" TEXT NOT NULL,
    "won" BOOLEAN NOT NULL,
    "basePoints" INTEGER NOT NULL,
    "streakBonus" INTEGER NOT NULL DEFAULT 0,
    "pointsDelta" INTEGER NOT NULL,
    "streakAfter" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaderboardPointEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeaderboardProcessedMatch" (
    "id" TEXT NOT NULL,
    "leaderboardId" TEXT NOT NULL,
    "faceitMatchId" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaderboardProcessedMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Leaderboard_status_idx" ON "Leaderboard"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Leaderboard_queueId_idx" ON "Leaderboard"("queueId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaderboardPrize_leaderboardId_idx" ON "LeaderboardPrize"("leaderboardId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaderboardEntry_leaderboardId_idx" ON "LeaderboardEntry"("leaderboardId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LeaderboardEntry_leaderboardId_userId_key" ON "LeaderboardEntry"("leaderboardId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaderboardPointEvent_leaderboardId_userId_idx" ON "LeaderboardPointEvent"("leaderboardId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaderboardPointEvent_processedMatchId_idx" ON "LeaderboardPointEvent"("processedMatchId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LeaderboardProcessedMatch_leaderboardId_faceitMatchId_key" ON "LeaderboardProcessedMatch"("leaderboardId", "faceitMatchId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "Medal" ADD CONSTRAINT "Medal_leaderboardId_fkey" FOREIGN KEY ("leaderboardId") REFERENCES "Leaderboard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "CoinTransaction" ADD CONSTRAINT "CoinTransaction_leaderboardId_fkey" FOREIGN KEY ("leaderboardId") REFERENCES "Leaderboard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "LeaderboardPrize" ADD CONSTRAINT "LeaderboardPrize_leaderboardId_fkey" FOREIGN KEY ("leaderboardId") REFERENCES "Leaderboard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "LeaderboardEntry" ADD CONSTRAINT "LeaderboardEntry_leaderboardId_fkey" FOREIGN KEY ("leaderboardId") REFERENCES "Leaderboard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "LeaderboardEntry" ADD CONSTRAINT "LeaderboardEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "LeaderboardPointEvent" ADD CONSTRAINT "LeaderboardPointEvent_leaderboardId_fkey" FOREIGN KEY ("leaderboardId") REFERENCES "Leaderboard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "LeaderboardProcessedMatch" ADD CONSTRAINT "LeaderboardProcessedMatch_leaderboardId_fkey" FOREIGN KEY ("leaderboardId") REFERENCES "Leaderboard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
