import { Outlet, Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import axios from 'axios'
import { useQueryClient } from '@tanstack/react-query'

export function Layout() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  async function handleLogout() {
    await axios.post('/auth/logout', {}, { withCredentials: true })
    queryClient.setQueryData(['me'], null)
    navigate('/')
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link to="/" className="text-xl font-bold tracking-widest text-brand-400">
            DRXFT
          </Link>

          <nav className="flex items-center gap-4">
            <Link to="/tournaments" className="text-sm text-slate-400 hover:text-slate-100 transition-colors">
              Torneos
            </Link>
            <Link to="/matchmaking" className="text-sm text-slate-400 hover:text-slate-100 transition-colors">
              Matchmaking
            </Link>

            {user ? (
              <div className="flex items-center gap-3">
                {user.isAdmin && (
                  <Link to="/tournaments/new" className="btn-primary text-xs px-3 py-1.5">
                    + Torneo
                  </Link>
                )}
                <Link to="/profile" className="flex items-center gap-2">
                  {user.steamAvatar && (
                    <img src={user.steamAvatar} alt={user.steamUsername} className="w-7 h-7 rounded-full" />
                  )}
                  <span className="text-sm text-slate-300">{user.steamUsername}</span>
                </Link>
                <button onClick={handleLogout} className="btn-ghost text-xs">
                  Salir
                </button>
              </div>
            ) : (
              <a href="/auth/steam" className="btn-primary">
                Login con Steam
              </a>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-slate-800 text-center text-xs text-slate-600 py-4">
        DRXFT © {new Date().getFullYear()}
      </footer>
    </div>
  )
}
