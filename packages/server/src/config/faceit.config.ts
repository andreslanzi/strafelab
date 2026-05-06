/**
 * FACEIT Hub & Queue IDs — single source of truth.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW TO ADD A NEW QUEUE
 * ─────────────────────────────────────────────────────────────────────────────
 * 1. Add a new entry to FACEIT_QUEUES below with a descriptive key and label.
 * 2. That's it — OUR_FACEIT_IDS is derived automatically and both cron jobs
 *    (matchmakingPoll & tournamentPoll) will start recognising matches from
 *    the new queue immediately on next deploy.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** The StrafeLab Club ID on FACEIT */
export const FACEIT_CLUB_ID = 'b13db4cd-aeae-44d4-a2ec-5a873066a3cd'

/** All active Club queue IDs, keyed by a human-readable label. */
export const FACEIT_QUEUES: Record<string, string> = {
  '1v1 Solo':          '301e2793-a607-41c4-8d5f-1f7a94497e88',
  '5v5 Solo BO1':      '71b5a63d-5897-49e9-a08e-d800ac97fcb3',
  '5v5 Premade BO1-A': 'b54265a1-ba70-47e5-a56f-8bbf9f37939c',
  '5v5 Premade BO1-B': '93ab8dc9-b861-4e6c-9acc-3acf798ee8a8',
  '5v5 Premade BO3':   'b067d6ba-02d2-4b48-8235-8cb687262e53',
}

/**
 * Set of all FACEIT IDs that belong to this platform.
 * Includes the club ID itself plus every queue ID.
 * Used by cron jobs to filter match history results.
 */
export const OUR_FACEIT_IDS = new Set<string>([
  FACEIT_CLUB_ID,
  ...Object.values(FACEIT_QUEUES),
])
