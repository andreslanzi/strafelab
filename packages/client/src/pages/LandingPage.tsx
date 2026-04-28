import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useT } from '../hooks/useT'
import { SteamLoginButton } from '../components/SteamLoginButton'

export function LandingPage() {
  const { user } = useAuth()
  const t = useT()

  return (
    <div className="flex flex-col">

      {/* ── HERO ── */}
      <section className="flex flex-col items-center text-center gap-8 pt-12 pb-20">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-brand-500/30 bg-brand-500/10 text-brand-600 dark:text-brand-400 text-xs font-semibold uppercase tracking-widest">
          {t.hero.badge}
        </div>

        <div className="space-y-5 max-w-3xl">
          <h1 className="text-4xl sm:text-5xl md:text-7xl font-extrabold tracking-widest text-gray-900 dark:text-white leading-none">
            Strafe<span className="text-brand-600 dark:text-brand-400">Lab</span>
          </h1>
          <p className="text-xl md:text-2xl font-semibold text-gray-800 dark:text-slate-200 leading-snug">
            {t.hero.headline}
          </p>
          <p className="text-base md:text-lg text-gray-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
            {t.hero.sub}
          </p>
        </div>

        <div className="flex flex-wrap gap-4 justify-center">
          {user ? (
            <Link to="/matchmaking" className="btn-primary text-base px-8 py-3">
              {t.hero.cta_play}
            </Link>
          ) : (
            <SteamLoginButton className="btn-primary text-base px-8 py-3 flex items-center gap-2">
              <SteamIcon />
              {t.hero.cta_steam}
            </SteamLoginButton>
          )}
          <Link to="/tournaments" className="btn-secondary text-base px-6 py-3">
            {t.hero.cta_tournaments}
          </Link>
        </div>

        {/* Trust signals */}
        <div className="flex flex-wrap gap-x-6 gap-y-2 justify-center text-xs text-gray-400 dark:text-slate-500">
          <span>{t.hero.trust_1}</span>
          <span>{t.hero.trust_2}</span>
          <span>{t.hero.trust_3}</span>
        </div>
      </section>

      {/* ── MATCHMAKING ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t.mm.label}</span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.mm.title}
          </h2>
          <p className="text-gray-500 dark:text-slate-400 max-w-xl mt-2">
            {t.mm.sub}
          </p>
        </div>

        {/* Mode cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {[
            { icon: '⚡', title: t.mm.mode_1v1_title, desc: t.mm.mode_1v1_desc },
            { icon: '🎮', title: t.mm.mode_5v5_title, desc: t.mm.mode_5v5_desc, badge: t.mm.mode_5v5_badge, highlight: true },
            { icon: '🛡️', title: t.mm.mode_pre_title, desc: t.mm.mode_pre_desc },
          ].map(({ icon, title, desc, badge, highlight }) => (
            <div
              key={title}
              className={`card space-y-3 text-center ${
                highlight
                  ? 'border-brand-500/50 bg-brand-50 dark:bg-brand-900/20 shadow-[0_0_20px_rgba(99,102,241,0.08)]'
                  : 'hover:border-gray-400 dark:hover:border-slate-600'
              } transition-colors`}
            >
              <div className="text-3xl">{icon}</div>
              <h3 className="font-bold text-gray-800 dark:text-slate-100">{title}</h3>
              <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">{desc}</p>
              {highlight && badge && (
                <span className="inline-block text-[10px] px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-700 dark:text-brand-300 border border-brand-500/30 font-semibold uppercase tracking-wide">
                  {badge}
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Lobby hint strip */}
        <div className="card dark:border-slate-700 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-4 mb-8">
          <p className="text-sm text-gray-500 dark:text-slate-400 flex-1">
            {t.mm.lobby_hint}
          </p>
          <div className="flex gap-6 text-center shrink-0">
            <div>
              <div className="text-xs text-gray-400 dark:text-slate-500">{t.mm.entry_label}</div>
              <div className="text-green-600 dark:text-green-400 font-bold text-lg">{t.mm.entry_value}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 dark:text-slate-500">{t.mm.prize_label}</div>
              <div className="text-yellow-600 dark:text-yellow-400 font-bold text-lg">{t.mm.prize_value}</div>
            </div>
          </div>
        </div>

        <div className="text-center">
          <Link to="/matchmaking" className="btn-primary px-8 py-3">
            {t.mm.cta}
          </Link>
        </div>
      </section>

      {/* ── DRAFT ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <span className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t.draft.label}</span>
            <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white leading-snug whitespace-pre-line">
              {t.draft.title}
            </h2>
            <p className="text-gray-500 dark:text-slate-400 leading-relaxed">
              {t.draft.sub}
            </p>
            <ul className="space-y-3">
              {[
                { icon: '🔄', text: t.draft.b1 },
                { icon: '🎯', text: t.draft.b2 },
                { icon: '⚖️', text: t.draft.b3 },
              ].map(({ icon, text }) => (
                <li key={text} className="flex items-start gap-3 text-sm text-gray-600 dark:text-slate-300">
                  <span className="text-base mt-0.5 shrink-0">{icon}</span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <Link to="/tournaments" className="btn-secondary inline-flex px-6 py-2.5 text-sm">
              {t.draft.cta}
            </Link>
          </div>

          {/* Draft preview visual */}
          <div className="card dark:border-slate-700 dark:bg-slate-800/60 space-y-3 p-5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide">
                {t.draft.preview_label}
              </span>
              <span className="flex items-center gap-1.5 text-xs text-green-600 dark:text-green-400">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 dark:bg-green-400 animate-pulse inline-block" />
                {t.draft.preview_live}
              </span>
            </div>
            {[
              { team: 'Team xX_headshotr', pick: 'devGOD', role: 'IGL', elo: 2140 },
              { team: 'Team clutchmaster', pick: 'awpOrNothing', role: 'AWPer', elo: 2310 },
              { team: 'Team xX_headshotr', pick: 'rushB_cyka', role: 'Entry', elo: 1980 },
            ].map((row, i) => (
              <div key={i} className="flex items-center gap-3 text-sm py-2 border-b border-gray-100 dark:border-slate-700/50 last:border-0">
                <span className={`text-xs font-bold px-2 py-0.5 rounded ${i % 2 === 0 ? 'bg-brand-500/20 text-brand-700 dark:text-brand-300' : 'bg-orange-500/20 text-orange-700 dark:text-orange-300'}`}>
                  Pick {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <span className="text-gray-800 dark:text-slate-200 font-medium truncate block">{row.pick}</span>
                  <span className="text-xs text-gray-400 dark:text-slate-500">{row.team}</span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs text-yellow-600 dark:text-yellow-400 font-semibold block">{row.elo} ELO</span>
                  <span className="text-[10px] text-gray-400 dark:text-slate-500">{row.role}</span>
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2 pt-1 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" />
              <span className="text-xs text-yellow-600 dark:text-yellow-300 font-semibold">
                {t.draft.preview_turn} Team clutchmaster...
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ── PREMIOS / ECONOMÍA ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t.prizes.label}</span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.prizes.title}
          </h2>
          <p className="text-gray-500 dark:text-slate-400 max-w-lg mt-2">
            {t.prizes.sub}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {[
            {
              icon: '🪙',
              title: t.prizes.c1_title,
              value: t.prizes.c1_value,
              desc: t.prizes.c1_desc,
              color: 'text-yellow-600 dark:text-yellow-400',
            },
            {
              icon: '🏆',
              title: t.prizes.c2_title,
              value: t.prizes.c2_value,
              desc: t.prizes.c2_desc,
              color: 'text-brand-600 dark:text-brand-400',
              highlight: true,
            },
            {
              icon: '💸',
              title: t.prizes.c3_title,
              value: t.prizes.c3_value,
              desc: t.prizes.c3_desc,
              color: 'text-green-600 dark:text-green-400',
            },
          ].map(({ icon, title, value, desc, color, highlight }) => (
            <div
              key={title}
              className={`card text-center space-y-3 ${highlight ? 'border-brand-500/40 bg-brand-50 dark:bg-brand-900/15' : ''}`}
            >
              <div className="text-3xl">{icon}</div>
              <div>
                <div className="text-xs text-gray-400 dark:text-slate-500 uppercase tracking-wide mb-1">{title}</div>
                <div className={`text-2xl font-extrabold ${color}`}>{value}</div>
              </div>
              <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Link to="/matchmaking" className="btn-secondary px-6 py-2.5 text-sm">
            {t.prizes.cta}
          </Link>
        </div>
      </section>

      {/* ── TORNEOS ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t.tournaments.label}</span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.tournaments.title}
          </h2>
          <p className="text-gray-500 dark:text-slate-400 max-w-lg mt-2">
            {t.tournaments.sub}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {[
            { icon: '🗓️', title: t.tournaments.f1_title, desc: t.tournaments.f1_desc },
            { icon: '📊', title: t.tournaments.f2_title, desc: t.tournaments.f2_desc },
            { icon: '🌳', title: t.tournaments.f3_title, desc: t.tournaments.f3_desc },
            { icon: '🔗', title: t.tournaments.f4_title, desc: t.tournaments.f4_desc },
          ].map(({ icon, title, desc }) => (
            <div key={title} className="card flex gap-4 items-start hover:border-gray-400 dark:hover:border-slate-600 transition-colors">
              <div className="text-2xl shrink-0">{icon}</div>
              <div>
                <h3 className="font-semibold text-gray-800 dark:text-slate-100 mb-1">{title}</h3>
                <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Link to="/tournaments" className="btn-primary px-8 py-3">
            {t.tournaments.cta}
          </Link>
        </div>
      </section>

      {/* ── PERFIL ── */}
      <section className="py-16 border-t border-gray-200 dark:border-slate-800">
        <div className="flex flex-col items-center text-center gap-2 mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t.profile.label}</span>
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">
            {t.profile.title}
          </h2>
          <p className="text-gray-500 dark:text-slate-400 max-w-lg mt-2">
            {t.profile.sub}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
          {[
            {
              icon: '📈',
              title: t.profile.s1_title,
              items: [t.profile.s1_i1, t.profile.s1_i2, t.profile.s1_i3],
            },
            {
              icon: '🎭',
              title: t.profile.s2_title,
              items: [t.profile.s2_i1, t.profile.s2_i2, t.profile.s2_i3],
            },
            {
              icon: '🥇',
              title: t.profile.s3_title,
              items: [t.profile.s3_i1, t.profile.s3_i2, t.profile.s3_i3],
            },
          ].map(({ icon, title, items }) => (
            <div key={title} className="card space-y-3">
              <div className="text-2xl">{icon}</div>
              <h3 className="font-semibold text-gray-800 dark:text-slate-100">{title}</h3>
              <ul className="space-y-1.5">
                {items.map(item => (
                  <li key={item} className="flex items-center gap-2 text-xs text-gray-500 dark:text-slate-400">
                    <span className="text-brand-600 dark:text-brand-400 font-bold">·</span>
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
              {t.profile.cta}
            </Link>
          ) : (
            <SteamLoginButton className="btn-secondary px-6 py-2.5 text-sm flex items-center gap-2 mx-auto w-fit">
              <SteamIcon />
              {t.profile.cta}
            </SteamLoginButton>
          )}
        </div>
      </section>

      {/* ── REQUISITOS ── */}
      <section className="py-10 border-t border-gray-200 dark:border-slate-800">
        <div className="card dark:border-slate-700 dark:bg-slate-800/40">
          <h3 className="font-semibold text-gray-700 dark:text-slate-200 mb-4 text-sm uppercase tracking-wide">
            {t.req.title}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            {[t.req.r1, t.req.r2, t.req.r3].map(req => (
              <div key={req} className="flex items-start gap-2">
                <span className="text-brand-600 dark:text-brand-400 font-bold mt-0.5 shrink-0">✓</span>
                <span className="text-gray-500 dark:text-slate-400">{req}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── DISCORD ── */}
      <section className="py-10 border-t border-gray-200 dark:border-slate-800">
        <div className="card dark:border-slate-700 dark:bg-slate-800/40 flex flex-col sm:flex-row items-center gap-5 sm:gap-8">
          <div className="flex items-center gap-4 shrink-0">
            <div className="w-12 h-12 rounded-2xl bg-[#5865F2]/10 border border-[#5865F2]/30 flex items-center justify-center shrink-0">
              <DiscordIcon className="w-6 h-6 text-[#5865F2]" />
            </div>
            <div>
              <p className="font-bold text-gray-900 dark:text-slate-100 text-sm">Comunidad en Discord</p>
              <p className="text-xs text-gray-500 dark:text-slate-400">Torneos, novedades y soporte en tiempo real</p>
            </div>
          </div>
          <p className="text-sm text-gray-500 dark:text-slate-400 flex-1 text-center sm:text-left">
            Unite al servidor para enterarte de torneos, coordinar partidas con otros jugadores y hablar directo con el equipo.
          </p>
          <a
            href="https://discord.gg/jQeA9AuZ9"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary shrink-0 flex items-center gap-2 px-5 py-2.5 text-sm !bg-[#5865F2] !border-[#5865F2] hover:!bg-[#4752C4]"
          >
            <DiscordIcon className="w-4 h-4" />
            Unirse al Discord
          </a>
        </div>
      </section>

      {/* ── CLOSER ── */}
      <section className="py-20 border-t border-gray-200 dark:border-slate-800 flex flex-col items-center text-center gap-8">
        <div className="space-y-4 max-w-2xl">
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-gray-900 dark:text-white leading-tight">
            {t.closer.title_1}<br />
            <span className="text-brand-600 dark:text-brand-400">{t.closer.title_2}</span>
          </h2>
          <p className="text-gray-500 dark:text-slate-400 text-lg">
            {t.closer.sub}
          </p>
        </div>

        <div className="flex flex-wrap gap-6 justify-center text-sm">
          {[t.closer.b1, t.closer.b2, t.closer.b3].map(item => (
            <div key={item} className="flex items-center gap-2 text-gray-600 dark:text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-500 dark:bg-brand-400 inline-block" />
              {item}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-4 justify-center">
          {user ? (
            <Link to="/matchmaking" className="btn-primary text-lg px-10 py-4">
              {t.closer.cta}
            </Link>
          ) : (
            <SteamLoginButton className="btn-primary text-lg px-10 py-4 flex items-center gap-3">
              <SteamIcon />
              {t.closer.cta_steam}
            </SteamLoginButton>
          )}
        </div>

        <p className="text-xs text-gray-300 dark:text-slate-600">{t.closer.tagline}</p>
      </section>

    </div>
  )
}

function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? 'w-5 h-5'} viewBox="0 0 127.14 96.36" fill="currentColor">
      <path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.14ZM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69Zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69Z" />
    </svg>
  )
}

function SteamIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 496 512" fill="currentColor">
      <path d="M496 256c0 137-111.2 248-248.4 248-113.8 0-209.7-76.3-239-180.4l99.2 41.1c10.4 25.7 40.8 45.1 72.2 42.9 47.5-3.3 83.4-42.5 83.4-90.1V256h68.8c0 80.8-65.5 146.4-146.3 146.4-65.9 0-121.6-43.2-141.1-102.8L0 250.5c24.4 134.6 143.5 237.5 247.6 237.5 137.2 0 248.4-111 248.4-248V256zM155.4 325.7c0-4.7.7-9.4 2.1-13.9l-76-31.5C77.9 295.5 76 310.5 76 325.8c0 80.8 65.4 146.4 146.1 146.4 46.4 0 87.7-21.4 114.8-55.1l-70.1-29c-13.2 18.1-34.4 29.8-58.6 29.8-40.3-.1-72.8-32.7-72.8-72.2zm231.1-187c-46.4 0-84.1 37.8-84.1 84.3 0 5.8.6 11.5 1.8 16.9l72.3-29.9c11.7-4.9 25.1.6 29.9 12.4 4.9 11.7-.6 25.1-12.4 29.9l-71.9 29.8c16.5 20.1 41.2 33 69.2 33 49.2 0 89.1-40 89.1-89.2.1-49.4-39.8-87.2-93.9-87.2z" />
    </svg>
  )
}
