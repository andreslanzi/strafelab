-- AlterTable: opt-out of dynamic prize pool distribution for paid tournaments
ALTER TABLE "Tournament"
  ADD COLUMN "useFixedPrizes" BOOLEAN NOT NULL DEFAULT false;
