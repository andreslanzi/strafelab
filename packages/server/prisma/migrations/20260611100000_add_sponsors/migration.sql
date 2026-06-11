-- AlterTable
ALTER TABLE "Leaderboard" ADD COLUMN IF NOT EXISTS "sponsors" JSONB;
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "sponsors" JSONB;
