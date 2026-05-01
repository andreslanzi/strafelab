-- AlterTable: make maxPlayers nullable on Tournament (null = unlimited)
ALTER TABLE "Tournament" ALTER COLUMN "maxPlayers" DROP NOT NULL;
