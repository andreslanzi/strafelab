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

  // TEST: every 20 seconds (prod: every 5 min)
  setInterval(run, 20 * 1000)
  console.log('[LobbyJob] Started')
}
