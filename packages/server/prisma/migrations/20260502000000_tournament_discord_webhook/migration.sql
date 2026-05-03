-- AlterTable: add optional Discord webhook URL to Tournament
ALTER TABLE "Tournament" ADD COLUMN "discordWebhookUrl" TEXT;
