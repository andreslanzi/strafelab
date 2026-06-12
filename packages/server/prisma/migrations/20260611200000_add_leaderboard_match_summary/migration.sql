-- AlterTable
ALTER TABLE "LeaderboardProcessedMatch" ADD COLUMN IF NOT EXISTS "finishedAt" TIMESTAMP(3);
ALTER TABLE "LeaderboardProcessedMatch" ADD COLUMN IF NOT EXISTS "summary" JSONB;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaderboardProcessedMatch_leaderboardId_finishedAt_idx" ON "LeaderboardProcessedMatch"("leaderboardId", "finishedAt");
