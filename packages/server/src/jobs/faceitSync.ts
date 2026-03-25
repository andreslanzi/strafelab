import cron from 'node-cron'
import { faceitService } from '../services/faceit.service'

export function startFaceitSyncJob() {
  // Run every day at 3:00 AM
  cron.schedule('0 3 * * *', async () => {
    console.log('[FACEIT Sync Job] Starting daily sync...')
    await faceitService.syncAllUsers()
  })

  console.log('[FACEIT Sync Job] Scheduled daily at 3:00 AM')
}
