import cron from 'node-cron'
import { tryMatch } from '../services/matchmaking.service'

const TIERS = ['LOW', 'MID', 'HIGH'] as const

/**
 * Periodically attempt to form matches from waiting queue entries.
 * Necessary for 5v5 modes where players join at different times —
 * the last player to join triggers tryMatch on join, but if the lobby
 * isn't full yet, subsequent arrivals won't trigger again automatically.
 */
export function startMatchmakingQueueJob() {
  // Every 30 seconds, try to form matches for all modes and tiers
  cron.schedule('*/30 * * * * *', async () => {
    try {
      for (const tier of TIERS) {
        await tryMatch('SOLO_5V5', tier)
        await tryMatch('PREMADE_5V5', tier)
      }
    } catch (err) {
      console.error('[Queue Job] Error trying to form matches:', err)
    }
  })

  console.log('[Queue Job] Scheduled — attempting 5v5 match formation every 30 seconds')
}
