-- Add team info fields to Lobby (creator's team) and LobbyMember (rival's team)

ALTER TABLE "Lobby" ADD COLUMN "faceitTeamName"   TEXT;
ALTER TABLE "Lobby" ADD COLUMN "faceitTeamAvatar" TEXT;

ALTER TABLE "LobbyMember" ADD COLUMN "faceitTeamId"     TEXT;
ALTER TABLE "LobbyMember" ADD COLUMN "faceitTeamName"   TEXT;
ALTER TABLE "LobbyMember" ADD COLUMN "faceitTeamAvatar" TEXT;
