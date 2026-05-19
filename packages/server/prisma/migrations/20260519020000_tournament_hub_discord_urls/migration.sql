-- AlterTable: add FACEIT hub URL and Discord invite URL to Tournament
ALTER TABLE "Tournament"
  ADD COLUMN "faceitHubUrl" TEXT,
  ADD COLUMN "discordUrl"   TEXT;
