import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { SteamLoginButton } from '../components/SteamLoginButton'

export function LandingPage() {
  const { user } = useAuth()

  return (
    <div className="flex flex-col gap-20">

      {/* ── Hero ── */}
      <section className="flex flex-col items-center text-center gap-8 pt-10">
        <div className="space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-brand-500/30 bg-brand-500/10 text-brand-400 text-xs font-semibold uppercase tracking-widest mb-2">
            CS2 Competitive Platform
          </div>
          <h1 className="text-6xl md:text-7xl font-extrabold tracking-widest text-white leading-none">
            DRX<span className="text-brand-400">FT</span>
          </h1>
          <p className="text-xl text-slate-400 max-w-xl mx-auto leading-relaxed">
            Matchmaking competitivo, torneos con draft en vivo y premios reales en monedas.
            Todo en un solo lugar para jugadores de CS2.
          </p>
        </div>

        <div className="flex flex-wrap gap-4 justify-center">
          <Link to="/matchmaking" className="btn-primary text-base px-8 py-3 text-lg">
            Jugar ahora
          </Link>
          <Link to="/tournaments" className="btn-secondary text-base px-6 py-3">
            Ver torneos
          </Link>
          {!user && (
            <SteamLoginButton className="btn-secondary text-base px-6 py-3 flex items-center gap-2">
              <SteamIcon />
              Login con Steam
            </SteamLoginButton>
          )}
        </div>
      </section>

      {/* ── Matchmaking hero feature ── */}
      <section className="space-y-6">
        <div className="flex flex-col items-center text-center gap-2 mb-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-400">Feature principal</span>
          <h2 className="text-3xl font-bold text-white">Matchmaking Competitivo</h2>
          <p className="text-slate-400 max-w-lg text-sm">
            Encontrá rivales de tu nivel y apostá tus monedas. El equipo ganador se lleva todo.
          </p>
        </div>

        {/* Tier cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { tier: 'Low', range: 'Nivel 1–4', color: 'text-green-400', border: 'border-green-500/30', bg: 'bg-green-500/5' },
            { tier: 'Mid', range: 'Nivel 5–7', color: 'text-yellow-400', border: 'border-yellow-500/30', bg: 'bg-yellow-500/5' },
            { tier: 'High', range: 'Nivel 8–10', color: 'text-red-400', border: 'border-red-500/30', bg: 'bg-red-500/5' },
          ].map(({ tier, range, color, border, bg }) => (
            <div key={tier} className={`card border ${border} ${bg} text-center space-y-2`}>
              <div className={`text-2xl font-extrabold ${color}`}>{tier}</div>
              <div className="text-sm text-slate-300 font-medium">{range}</div>
              <div className="text-xs text-slate-500">Solo jugadores de tu tier</div>
            </div>
          ))}
        </div>

        {/* Modes */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              icon: '⚔️',
              title: 'Solo 1v1',
              desc: 'Duelo directo contra un jugador de ELO similar. Rápido y al punto.',
            },
            {
              icon: '🎮',
              title: 'Solo 5v5 Mix',
              desc: '10 jugadores sueltos balanceados por ELO en 2 equipos. El algoritmo arma los mejores cruces.',
            },
            {
              icon: '🏆',
              title: 'Premade 5v5',
              desc: 'Traé tu equipo de FACEIT y enfrentalo contra otro equipo de nivel similar.',
            },
          ].map(({ icon, title, desc }) => (
            <div key={title} className="card space-y-2 hover:border-brand-600 transition-colors">
              <div className="text-2xl">{icon}</div>
              <h3 className="font-semibold text-slate-100">{title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>

        {/* Prize explanation */}
        <div className="card border-brand-700/50 bg-brand-900/10 flex flex-wrap items-center gap-6 justify-between">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-200">Cómo funcionan los premios</p>
            <p className="text-xs text-slate-400">
              Cada jugador pone <span className="text-yellow-400 font-bold">1.000 monedas</span> para entrar.
              El equipo ganador se lleva el <span className="text-green-400 font-bold">100% del pozo</span>.
            </p>
          </div>
          <div className="flex gap-6 text-center">
            <div>
              <div className="text-xs text-slate-500">Entrada 5v5</div>
              <div className="text-yellow-400 font-bold text-lg">10.000</div>
              <div className="text-xs text-slate-600">coins (pozo)</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Premio por jugador</div>
              <div className="text-green-400 font-bold text-lg">2.000</div>
              <div className="text-xs text-slate-600">coins c/u</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Tournaments ── */}
      <section className="space-y-5">
        <div className="flex flex-col items-center text-center gap-1 mb-2">
          <h2 className="text-3xl font-bold text-white">Torneos Organizados</h2>
          <p className="text-slate-400 text-sm max-w-lg">
            Torneos con grupos, playoffs y bracket visual. Formato draft o premade.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              icon: '🗺️',
              title: 'Draft en Vivo',
              desc: 'Capitanes eligen sus jugadores en tiempo real con snake draft. Todos pueden seguirlo en vivo.',
            },
            {
              icon: '📊',
              title: 'Grupos + Playoffs',
              desc: 'Fase de grupos con tablas de posiciones y bracket de eliminación directa con representación visual.',
            },
            {
              icon: '🎯',
              title: 'Bracket Visual',
              desc: 'Árbol de eliminación con conectores, byes automáticos y TBD para rondas futuras.',
            },
            {
              icon: '📥',
              title: 'Import de FACEIT',
              desc: 'Cargá resultados directamente desde una sala de FACEIT. Soporta BO1, BO3 y BO5.',
            },
          ].map(({ icon, title, desc }) => (
            <div key={title} className="card flex gap-4 items-start">
              <div className="text-2xl shrink-0">{icon}</div>
              <div>
                <h3 className="font-semibold text-slate-100 mb-1">{title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="text-center">
          <Link to="/tournaments" className="btn-secondary text-sm">Ver torneos activos →</Link>
        </div>
      </section>

      {/* ── Profile & Stats ── */}
      <section className="space-y-5">
        <div className="flex flex-col items-center text-center gap-1 mb-2">
          <h2 className="text-3xl font-bold text-white">Perfil Competitivo</h2>
          <p className="text-slate-400 text-sm max-w-lg">
            Tu identidad dentro de la plataforma. Stats de FACEIT, rol y medallas de torneos.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              icon: '🧠',
              title: 'Roles de jugador',
              desc: 'Declarás tu rol principal y secundario (IGL, Awper, Entry, Support, Lurker) visible en partidos y torneos.',
            },
            {
              icon: '📈',
              title: 'Stats de FACEIT',
              desc: 'ELO, nivel, K/D, Win Rate, HS%, ADR y ranking regional sincronizados automáticamente.',
            },
            {
              icon: '🥇',
              title: 'Medallas & Coins',
              desc: 'Ganá medallas en torneos y monedas que podés usar en matchmaking o recargar con MercadoPago.',
            },
          ].map(({ icon, title, desc }) => (
            <div key={title} className="card text-left space-y-2">
              <div className="text-2xl">{icon}</div>
              <h3 className="font-semibold text-slate-100">{title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Requirements ── */}
      <section className="card border-slate-700 bg-slate-800/40 space-y-3 text-sm">
        <h3 className="font-semibold text-slate-200">Requisitos para matchmaking</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="flex items-start gap-2">
            <span className="text-brand-400 font-bold mt-0.5">✓</span>
            <span className="text-slate-400">Cuenta FACEIT vinculada con <span className="text-slate-200">300+ partidas</span></span>
          </div>
          <div className="flex items-start gap-2">
            <span className="text-brand-400 font-bold mt-0.5">✓</span>
            <span className="text-slate-400">Cuenta Steam con <span className="text-slate-200">más de 3 años</span> de antigüedad</span>
          </div>
          <div className="flex items-start gap-2">
            <span className="text-brand-400 font-bold mt-0.5">✓</span>
            <span className="text-slate-400">Mínimo <span className="text-yellow-400 font-bold">1.000 monedas</span> (recargables con MercadoPago)</span>
          </div>
        </div>
      </section>

      {/* ── CTA final ── */}
      <section className="flex flex-col items-center text-center gap-6 pb-10">
        <h2 className="text-3xl font-bold text-white">¿Listo para competir?</h2>
        <p className="text-slate-400 max-w-md text-sm">
          Logeate con Steam, sincronizá tu FACEIT y entrá en cola. La plataforma hace el resto.
        </p>
        <div className="flex flex-wrap gap-4 justify-center">
          {user ? (
            <Link to="/matchmaking" className="btn-primary text-base px-8 py-3">
              Ir al Matchmaking
            </Link>
          ) : (
            <SteamLoginButton className="btn-primary text-base px-8 py-3 flex items-center gap-2">
              <SteamIcon />
              Login con Steam
            </SteamLoginButton>
          )}
          <Link to="/tournaments" className="btn-secondary text-base px-6 py-3">
            Ver torneos
          </Link>
        </div>
      </section>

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
