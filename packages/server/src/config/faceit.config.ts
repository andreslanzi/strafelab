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
  '1v1 Solo':          '69de92452c2a5ada5f6efa54',
  '5v5 Solo BO1':      '69de93967044ecf1df43c109',
  '5v5 Premade BO1-A': '69de93d13078dc98c7950cfd',
  '5v5 Premade BO1-B': '69fb96b6ab4ff4eff9b7a9dc',
  '5v5 Premade BO3':   '69fb7f7aab4ff4eff9b7a61f',
  '5v5 Premade BO5':   '69fb9d1ef78c8726ba766d87',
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
