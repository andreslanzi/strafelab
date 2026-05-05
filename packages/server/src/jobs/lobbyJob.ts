import { ensureQuickPlayLobby, expireStaleLobbies, kickInactiveLobbyMembers } from '../services/lobby.service'

// Run every 5 minutes: expire stale lobbies + ensure quick play is available
export function startLobbyJob() {
  const run = async () => {
    try {
      await kickInactiveLobbyMembers()
      await expireStaleLobbies()
      await ensureQuickPlayLobby()
    } catch (err) {
      console.error('[LobbyJob] Error:', err)
    }
  }

  // Run immediately on startup
  run()

  // Every 60 seconds — accurate enough for the 8/10 min inactivity window
  setInterval(run, 60 * 1000)
  console.log('[LobbyJob] Started')
}
