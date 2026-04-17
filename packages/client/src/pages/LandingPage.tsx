import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { SteamLoginButton } from '../components/SteamLoginButton'

export function LandingPage() {
  const { user } = useAuth()

  return (
    <div className="flex flex-col">

      {/* ── HERO ── */}
      <section className="flex flex-col items-center text-center gap-8 pt-12 pb-20">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-brand-500/30 bg-brand-500/10 text-brand-400 text-xs font-semibold uppercase tracking-widest">
          CS2 Competitive Platform
        </div>

        <div className="space-y-5 max-w-3xl">
          <h1 className="text-5xl md:text-7xl font-extrabold tracking-widest text-white leading-none">
            DRX<span className="text-brand-400">FT</span>
          </h1>
          <p className="text-xl md:text-2xl font-semibold text-slate-200 leading-snug">
            La plataforma competitiva de CS2.
          </p>
          <p className="text-base md:text-lg text-slate-400 max-w-xl mx-auto leading-relaxed">
            Draft en vivo, equipos balanceados y torneos con premios reales.
          </p>
        </div>

        <div className="flex flex-wrap gap-4 justify-center">
          {user ? (
            <Link to="/matchmaking" className="btn-primary text-base px-8 py-3">
              Entrar en cola →
            </Link>
          ) : (
            <SteamLoginButton className="btn-primary text-base px-8 py-3 flex items-center gap-2">
              <SteamIcon />
              Entrar ahora con Steam
            </SteamLoginButton>
          )}
          <Link to="/tournaments" className="btn-secondary text-base px-6 py-3">
            Ver torneos
          </Link>
        </div>

        {/* Trust signals */}
        <div className="flex flex-wrap gap-x-6 gap-y-2 justify-center text-xs text-slate-500">
          <span>✓ Sin bots. Sin partidas desbalanceadas.</span>
          <span>✓ Solo jugadores verificados.</span>
          <span>✓ Resultados sincronizados con FACEIT.</span>
        </div>
      </section>

      {/* ── MATCHMAKING ── */}
      <section className="py-16 border-t border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-400">⚔️ Matchmaking</span>
          <h2 className="text-3xl md:text-4xl font-bold text-white">
            Matchmaking competitivo, sin RNG.
          </h2>
          <p className="text-slate-400 max-w-lg mt-2">
            Jugá contra rivales de tu nivel. Nuestro sistema balancea equipos por ELO para que cada partida sea justa y competitiva.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {[
            {
              icon: '⚡',
              title: '1v1 Rápidos',
              desc: 'Duelo directo para probar tu skill. Rápido, sin vueltas.',
            },
            {
              icon: '🎮',
              title: 'Mixes 5v5',
              desc: '10 jugadores armados automáticamente en 2 equipos balanceados por ELO.',
              highlight: true,
            },
            {
              icon: '🛡️',
              title: 'Premades',
              desc: 'Traé tu equipo de FACEIT y enfrentalo contra equipos reales de tu nivel.',
            },
          ].map(({ icon, title, desc, highlight }) => (
            <div
              key={title}
              className={`card space-y-3 text-center ${
                highlight
                  ? 'border-brand-500/50 bg-brand-900/20 shadow-[0_0_20px_rgba(99,102,241,0.08)]'
                  : 'hover:border-slate-600'
              } transition-colors`}
            >
              <div className="text-3xl">{icon}</div>
              <h3 className="font-bold text-slate-100">{title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
              {highlight && (
                <span className="inline-block text-[10px] px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30 font-semibold uppercase tracking-wide">
                  Más popular
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="card border-slate-700 bg-slate-800/40 flex flex-wrap items-center justify-between gap-4 mb-8">
          <p className="text-sm text-slate-400">
            Entrás en cola en <span className="text-white font-semibold">menos de 10 segundos</span>. El sistema arma el match solo.
          </p>
          <div className="flex gap-6 text-center shrink-0">
            <div>
              <div className="text-xs text-slate-500">Entrada por partida</div>
              <div className="text-yellow-400 font-bold text-lg">1.000 coins</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Premio al ganador</div>
              <div className="text-green-400 font-bold text-lg">2.000 coins</div>
            </div>
          </div>
        </div>

        <div className="text-center">
          <Link to="/matchmaking" className="btn-primary px-8 py-3">
            Entrar en cola →
          </Link>
        </div>
      </section>

      {/* ── DRAFT ── */}
      <section className="py-16 border-t border-slate-800">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="text-xs font-semibold uppercase tracking-widest text-brand-400">🧠 Draft</span>
            <h2 className="text-3xl md:text-4xl font-bold text-white leading-snug">
              Draft en vivo.<br />Estrategia real.
            </h2>
            <p className="text-slate-400 leading-relaxed">
              Capitanes eligen jugadores en tiempo real. Cada decisión importa antes de que empiece la partida.
            </p>
            <ul className="space-y-3">
              {[
                { icon: '🔄', text: 'Snake draft dinámico — el orden rota para mantener el balance' },
                { icon: '🎯', text: 'Roles visibles — IGL, AWPer, Entry, Support, Lurker' },
                { icon: '⚖️', text: 'Partidas más balanceadas desde el vamos' },
              ].map(({ icon, text }) => (
                <li key={text} className="flex items-start gap-3 text-sm text-slate-300">
                  <span className="text-base mt-0.5 shrink-0">{icon}</span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <Link to="/tournaments" className="btn-secondary inline-flex px-6 py-2.5 text-sm">
              Ver cómo funciona →
            </Link>
          </div>

          {/* Draft preview visual */}
          <div className="card border-slate-700 bg-slate-800/60 space-y-3 p-5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Draft en vivo</span>
              <span className="flex items-center gap-1.5 text-xs text-green-400">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block" />
                En curso
              </span>
            </div>
            {[
              { team: 'Team xX_headshotr', pick: 'devGOD', role: 'IGL', elo: 2140 },
              { team: 'Team clutchmaster', pick: 'awpOrNothing', role: 'AWPer', elo: 2310 },
              { team: 'Team xX_headshotr', pick: 'rushB_cyka', role: 'Entry', elo: 1980 },
            ].map((row, i) => (
              <div key={i} className="flex items-center gap-3 text-sm py-2 border-b border-slate-700/50 last:border-0">
                <span className={`text-xs font-bold px-2 py-0.5 rounded ${i % 2 === 0 ? 'bg-brand-500/20 text-brand-300' : 'bg-orange-500/20 text-orange-300'}`}>
                  Pick {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <span className="text-slate-200 font-medium truncate block">{row.pick}</span>
                  <span className="text-xs text-slate-500">{row.team}</span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs text-yellow-400 font-semibold block">{row.elo} ELO</span>
                  <span className="text-[10px] text-slate-500">{row.role}</span>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2 pt-1 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" />
              <span className="text-xs text-yellow-300 font-semibold">Turno de Team clutchmaster...</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── PREMIOS / ECONOMÍA ── */}
      <section className="py-16 border-t border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-400">💰 Premios</span>
          <h2 className="text-3xl md:text-4xl font-bold text-white">
            Jugás. Ganás. Cobrás.
          </h2>
          <p className="text-slate-400 max-w-lg mt-2">
            Cada partida tiene un pozo. El equipo ganador se lleva todo.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {[
            {
              icon: '🪙',
              title: 'Entrada fija',
              value: '1.000 coins',
              desc: 'Igual para todos los jugadores. Sin sorpresas.',
              color: 'text-yellow-400',
            },
            {
              icon: '🏆',
              title: 'Pozo automático',
              value: '10.000 coins',
              desc: 'En un 5v5. Se genera solo cuando empieza la partida.',
              color: 'text-brand-400',
              highlight: true,
            },
            {
              icon: '💸',
              title: 'Premio por ganador',
              value: '2.000 coins',
              desc: 'Cada jugador del equipo ganador. Recompensas claras.',
              color: 'text-green-400',
            },
          ].map(({ icon, title, value, desc, color, highlight }) => (
            <div
              key={title}
              className={`card text-center space-y-3 ${highlight ? 'border-brand-500/40 bg-brand-900/15' : ''}`}
            >
              <div className="text-3xl">{icon}</div>
              <div>
                <div className="text-xs text-slate-500 uppercase tracking-wide mb-1">{title}</div>
                <div className={`text-2xl font-extrabold ${color}`}>{value}</div>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Link to="/matchmaking" className="btn-secondary px-6 py-2.5 text-sm">
            Ver premios →
          </Link>
        </div>
      </section>

      {/* ── TORNEOS ── */}
      <section className="py-16 border-t border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-400">🏆 Torneos</span>
          <h2 className="text-3xl md:text-4xl font-bold text-white">
            Competí en torneos organizados.
          </h2>
          <p className="text-slate-400 max-w-lg mt-2">
            Desde grupos hasta playoffs con bracket visual completo.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {[
            {
              icon: '🗓️',
              title: 'Draft o Premade',
              desc: 'Formato flexible — tournaments con draft en vivo o para equipos armados.',
            },
            {
              icon: '📊',
              title: 'Tablas en tiempo real',
              desc: 'Posiciones actualizadas automáticamente en fase de grupos.',
            },
            {
              icon: '🌳',
              title: 'Bracket visual completo',
              desc: 'Eliminación directa con árbol, conectores, byes y TBD para rondas futuras.',
            },
            {
              icon: '🔗',
              title: 'Resultados desde FACEIT',
              desc: 'Importá resultados directamente desde tu sala de FACEIT. BO1, BO3 y BO5.',
            },
          ].map(({ icon, title, desc }) => (
            <div key={title} className="card flex gap-4 items-start hover:border-slate-600 transition-colors">
              <div className="text-2xl shrink-0">{icon}</div>
              <div>
                <h3 className="font-semibold text-slate-100 mb-1">{title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Link to="/tournaments" className="btn-primary px-8 py-3">
            Ver torneos activos →
          </Link>
        </div>
      </section>

      {/* ── PERFIL ── */}
      <section className="py-16 border-t border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-400">📊 Perfil</span>
          <h2 className="text-3xl md:text-4xl font-bold text-white">
            Tu identidad competitiva.
          </h2>
          <p className="text-slate-400 max-w-lg mt-2">
            Mostrá tu nivel real con stats sincronizados de FACEIT.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {[
            {
              icon: '📈',
              title: 'Stats de FACEIT',
              items: ['ELO y nivel', 'K/D, Win Rate, HS%, ADR', 'Ranking regional'],
            },
            {
              icon: '🎭',
              title: 'Roles visibles',
              items: ['IGL, AWPer, Entry', 'Support, Lurker', 'Visibles en partidas y torneos'],
            },
            {
              icon: '🥇',
              title: 'Medallas & Coins',
              items: ['Medallas por torneos', 'Coins recargables', 'Historial de partidas'],
            },
          ].map(({ icon, title, items }) => (
            <div key={title} className="card space-y-3">
              <div className="text-2xl">{icon}</div>
              <h3 className="font-semibold text-slate-100">{title}</h3>
              <ul className="space-y-1.5">
                {items.map(item => (
                  <li key={item} className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="text-brand-400 font-bold">·</span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="text-center">
          {user ? (
            <Link to="/profile" className="btn-secondary px-6 py-2.5 text-sm">
              Ver mi perfil →
            </Link>
          ) : (
            <SteamLoginButton className="btn-secondary px-6 py-2.5 text-sm flex items-center gap-2 mx-auto w-fit">
              <SteamIcon />
              Ver mi perfil →
            </SteamLoginButton>
          )}
        </div>
      </section>

      {/* ── REQUISITOS ── */}
      <section className="py-10 border-t border-slate-800">
        <div className="card border-slate-700 bg-slate-800/40">
          <h3 className="font-semibold text-slate-200 mb-4 text-sm uppercase tracking-wide">Requisitos para matchmaking</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            {[
              'Cuenta FACEIT vinculada con 300+ partidas jugadas',
              'Cuenta Steam con más de 3 años de antigüedad',
              'Mínimo 1.000 monedas (recargables con MercadoPago)',
            ].map(req => (
              <div key={req} className="flex items-start gap-2">
                <span className="text-brand-400 font-bold mt-0.5 shrink-0">✓</span>
                <span className="text-slate-400">{req}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CLOSER ── */}
      <section className="py-20 border-t border-slate-800 flex flex-col items-center text-center gap-8">
        <div className="space-y-4 max-w-2xl">
          <h2 className="text-4xl md:text-5xl font-extrabold text-white leading-tight">
            Dejá de jugar matches<br />
            <span className="text-brand-400">sin sentido.</span>
          </h2>
          <p className="text-slate-400 text-lg">
            Acá cada partida importa.
          </p>
        </div>

        <div className="flex flex-wrap gap-6 justify-center text-sm">
          {['Jugadores reales', 'Partidas balanceadas', 'Premios reales'].map(item => (
            <div key={item} className="flex items-center gap-2 text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-400 inline-block" />
              {item}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-4 justify-center">
          {user ? (
            <Link to="/matchmaking" className="btn-primary text-lg px-10 py-4">
              Entrar en cola →
            </Link>
          ) : (
            <SteamLoginButton className="btn-primary text-lg px-10 py-4 flex items-center gap-3">
              <SteamIcon />
              Entrar ahora con Steam
            </SteamLoginButton>
          )}
        </div>

        <p className="text-xs text-slate-600">Jugá cuando quieras, ganá cuando puedas.</p>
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
