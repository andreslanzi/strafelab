-- Add abandon cooldown to User
ALTER TABLE "User" ADD COLUMN "matchmakingBannedUntil" TIMESTAMP(3);

-- Add faceitStartedAt to MatchmakingMatch (set when match_status_ongoing webhook arrives)
ALTER TABLE "MatchmakingMatch" ADD COLUMN "faceitStartedAt" TIMESTAMP(3);
