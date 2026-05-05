-- Drop the QueueEntry table — replaced by the Lobby/LobbyMember system
-- Quick Play and Custom lobbies now handle all matchmaking flows.
DROP TABLE IF EXISTS "QueueEntry";
