import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'

export function LandingPage() {
  const { user } = useAuth()

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center gap-8">
      <div className="space-y-4">
        <h1 className="text-6xl font-extrabold tracking-widest text-white">
          DRX<span className="text-brand-400">FT</span>
        </h1>
        <p className="text-xl text-slate-400 max-w-lg">
          Torneos de CS2 en formato draft. Armá tu equipo, compite en FACEIT y llevá el trofeo.
        </p>
      </div>

      <div className="flex gap-4">
        <Link to="/tournaments" className="btn-primary text-base px-6 py-3">
          Ver Torneos
        </Link>
        {!user && (
          <a href="/auth/steam" className="btn-secondary text-base px-6 py-3 flex items-center gap-2">
            <SteamIcon />
            Login con Steam
          </a>
        )}
      </div>

      <div className="grid grid-cols-3 gap-6 mt-8 max-w-2xl">
        {[
          { title: 'Draft en Vivo', desc: 'Capitanes eligen a sus compañeros en tiempo real ante todos los espectadores.' },
          { title: 'Stats de FACEIT', desc: 'ELO, nivel, K/D y más directamente desde la plataforma.' },
          { title: 'Brackets Automáticos', desc: 'Cruces generados automáticamente. Resultados en tiempo real.' },
        ].map(({ title, desc }) => (
          <div key={title} className="card text-left">
            <h3 className="font-semibold text-slate-100 mb-1">{title}</h3>
            <p className="text-xs text-slate-400">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function SteamIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 496 512" fill="currentColor">
      <path d="M496 256c0 137-111.2 248-248.4 248-113.8 0-209.7-76.3-239-180.4l99.2 41.1c10.4 25.7 40.8 45.1 72.2 42.9 47.5-3.3 83.4-42.5 83.4-90.1V256h68.8c0 80.8-65.5 146.4-146.3 146.4-65.9 0-121.6-43.2-141.1-102.8L0 250.5c24.4 134.6 143.5 237.5 247.6 237.5 137.2 0 248.4-111 248.4-248V256zM155.4 325.7c0-4.7.7-9.4 2.1-13.9l-76-31.5C77.9 295.5 76 310.5 76 325.8c0 80.8 65.4 146.4 146.1 146.4 46.4 0 87.7-21.4 114.8-55.1l-70.1-29c-13.2 18.1-34.4 29.8-58.6 29.8-40.3-.1-72.8-32.7-72.8-72.2zm231.1-187c-46.4 0-84.1 37.8-84.1 84.3 0 5.8.6 11.5 1.8 16.9l72.3-29.9c11.7-4.9 25.1.6 29.9 12.4 4.9 11.7-.6 25.1-12.4 29.9l-71.9 29.8c16.5 20.1 41.2 33 69.2 33 49.2 0 89.1-40 89.1-89.2.1-49.4-39.8-87.2-93.9-87.2z" />
    </svg>
  )
}
