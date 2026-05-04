/**
 * Discord Webhook Notification Service
 *
 * Fire-and-forget embeds sent to Discord channels via webhook URLs.
 * Two levels:
 *   - Per-tournament: uses tournament.discordWebhookUrl  (set by organizer)
 *   - Global platform: uses DISCORD_PLATFORM_WEBHOOK_URL env var (announces new tournaments)
 *
 * All functions are safe — they never throw, log errors to console only.
 */
import axios from 'axios'

const APP_URL    = (process.env.APP_URL ?? 'https://drxft.app').replace(/\/$/, '')
const PLATFORM_WEBHOOK = process.env.DISCORD_PLATFORM_WEBHOOK_URL

// ── Minimal type so callers don't have to pass a full Prisma model ─────────
export type TournamentForNotify = {
  id: string
  name: string
  format: string
  type: string
  maxPlayers: number | null
  entryFee: number
  prizePool: number
  discordWebhookUrl: string | null
}

// ── Extended type for the full tournament announcement ──────────────────────
export type TournamentFullForNotify = TournamentForNotify & {
  minPlayers: number
  coinsWinner: number
  coinsRunnerUp: number
  description: string | null
  rules: string | null
  bannerImageUrl: string | null
  trophyImageUrl: string | null
  formatGroupStage: string | null
  formatElimination: string | null
  formatSemiFinal: string
  formatFinal: string
  registrationDeadline: Date | null
}

// ── Labels ─────────────────────────────────────────────────────────────────
const FORMAT_LABELS: Record<string, string> = {
  DRAFT:   'Draft',
  PREMADE: 'Premade',
  SOLO:    '1v1',
}
const TYPE_LABELS: Record<string, string> = {
  GROUP_STAGE:        'Grupos + Playoff',
  DIRECT_ELIMINATION: 'Eliminación directa',
  SWISS:              'Swiss',
}
const PHASE_LABELS: Record<string, string> = {
  SEMI_FINAL:  'Semifinal',
  FINAL:       'Final',
  GRAND_FINAL: 'Gran Final',
}

// ── Core sender ─────────────────────────────────────────────────────────────
async function send(webhookUrl: string, payload: object): Promise<void> {
  try {
    await axios.post(webhookUrl, payload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 5000,
    })
  } catch (err: any) {
    console.error('[discord] webhook error:', err?.response?.data ?? err?.message ?? err)
  }
}

/** Resolves the effective webhook URL: tournament-specific → global fallback → null */
function resolveWebhook(t: TournamentForNotify): string | null {
  return t.discordWebhookUrl ?? PLATFORM_WEBHOOK ?? null
}

function link(tournamentId: string) {
  return `${APP_URL}/tournaments/${tournamentId}`
}

function footer() {
  return { text: 'DRxFT · drxft.app' }
}

// ── Per-tournament notifications ────────────────────────────────────────────

/** Fires when a tournament opens for registration (only if the tournament has its own webhook). */
export async function notifyTournamentOpen(t: TournamentForNotify): Promise<void> {
  const url = t.discordWebhookUrl  // no fallback — announceNewTournament covers the global channel
  if (!url) return
  const cupos   = t.maxPlayers !== null ? `0 / ${t.maxPlayers}` : 'Sin límite de cupos'
  const prize   = t.entryFee > 0
    ? `Fee de entrada: **${t.entryFee.toLocaleString()} 🪙** · prize pool creciente`
    : t.prizePool > 0
      ? `Premio fijo: **${t.prizePool.toLocaleString()} 🪙**`
      : 'Torneo gratuito'

  await send(url, {
    embeds: [{
      color:       0x00B4FF,
      title:       `🎮  ${t.name} — Inscripciones abiertas`,
      description: `**Formato:** ${FORMAT_LABELS[t.format] ?? t.format} · ${TYPE_LABELS[t.type] ?? t.type}\n**Cupos:** ${cupos}\n${prize}`,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires when confirmed registrations reach ≥ 80 % of maxPlayers. */
export async function notifyAlmostFull(t: TournamentForNotify, confirmed: number): Promise<void> {
  const url = resolveWebhook(t)
  if (!url || t.maxPlayers === null) return
  const remaining = t.maxPlayers - confirmed

  await send(url, {
    embeds: [{
      color:       0xFF6B00,
      title:       `🔥  ${t.name} — ¡Casi lleno!`,
      description: `**${confirmed} / ${t.maxPlayers}** inscriptos — quedan solo **${remaining} lugar${remaining !== 1 ? 'es' : ''}**.\n¡Anotate antes de que se llene!`,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires when the snake draft starts (DRAFT format). */
export async function notifyDraftStarted(t: TournamentForNotify): Promise<void> {
  const url = resolveWebhook(t)
  if (!url) return

  await send(url, {
    embeds: [{
      color:       0xA855F7,
      title:       `🎯  ${t.name} — El draft comenzó`,
      description: 'Los capitanes están eligiendo equipos **ahora mismo**.\n¡Entrá a la sala para seguirlo en vivo!',
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires when the bracket is generated and the tournament goes ONGOING. */
export async function notifyBracketGenerated(t: TournamentForNotify): Promise<void> {
  const url = resolveWebhook(t)
  if (!url) return

  await send(url, {
    embeds: [{
      color:       0x22C55E,
      title:       `⚔️  ${t.name} — ¡El torneo comienza!`,
      description: 'El bracket está generado y los partidos ya tienen asignaciones.\n¡Buena suerte a todos los equipos!',
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires on match result for SEMI_FINAL / FINAL / GRAND_FINAL phases. */
export async function notifyMatchResult(
  t: TournamentForNotify,
  phase: string,
  team1Name: string,
  score: string,
  team2Name: string,
): Promise<void> {
  const url = resolveWebhook(t)
  if (!url) return
  const phaseLabel = PHASE_LABELS[phase] ?? phase

  await send(url, {
    embeds: [{
      color:       0xF59E0B,
      title:       `🏟️  ${t.name} — ${phaseLabel}`,
      description: `**${team1Name}**  ${score}  **${team2Name}**`,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires when the tournament is closed and prizes are distributed. */
export async function notifyTournamentComplete(
  t: TournamentForNotify,
  winners: string[],
  runnerUp: string[],
  prizeCoins: number,
): Promise<void> {
  const url = resolveWebhook(t)
  if (!url) return
  const prizeStr = prizeCoins > 0 ? `\n💰 **${prizeCoins.toLocaleString()} coins** distribuidos` : ''

  await send(url, {
    embeds: [{
      color:       0xFFD700,
      title:       `🏆  ${t.name} — FINALIZADO`,
      description: `🥇 **Campeones:** ${winners.join(', ')}\n🥈 **Subcampeones:** ${runnerUp.join(', ')}${prizeStr}`,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

// ── Full tournament announcement (fires on creation) ───────────────────────

/** Fires when a tournament is created — rich embed with all tournament details. */
export async function notifyTournamentAnnounced(t: TournamentFullForNotify): Promise<void> {
  const url = resolveWebhook(t)
  if (!url) return

  // ── Prize / entry fee line ────────────────────────────────────────────────
  const prizeField = t.entryFee > 0
    ? `Fee de entrada: **${t.entryFee.toLocaleString()} 🪙** · prize pool creciente`
    : t.prizePool > 0
      ? `Premio fijo: **${t.prizePool.toLocaleString()} 🪙**`
      : 'Torneo gratuito'

  // ── Coins line ────────────────────────────────────────────────────────────
  const coinsLine = (t.coinsWinner > 0 || t.coinsRunnerUp > 0)
    ? `🥇 **${t.coinsWinner.toLocaleString()} coins** al campeón  ·  🥈 **${t.coinsRunnerUp.toLocaleString()} coins** al subcampeón`
    : null

  // ── Cupos ─────────────────────────────────────────────────────────────────
  const cupos = t.maxPlayers !== null
    ? `${t.minPlayers} – ${t.maxPlayers} jugadores`
    : `Mínimo ${t.minPlayers} jugadores`

  // ── Match formats ─────────────────────────────────────────────────────────
  const formats: string[] = []
  if (t.formatGroupStage)   formats.push(`Grupos: ${t.formatGroupStage}`)
  if (t.formatElimination)  formats.push(`Eliminación: ${t.formatElimination}`)
  formats.push(`Semifinal: ${t.formatSemiFinal}`, `Final: ${t.formatFinal}`)

  // ── Registration deadline ─────────────────────────────────────────────────
  const deadlineStr = t.registrationDeadline
    ? `<t:${Math.floor(new Date(t.registrationDeadline).getTime() / 1000)}:F>`
    : 'Sin fecha límite'

  // ── Fields ────────────────────────────────────────────────────────────────
  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: '🎮 Formato',        value: `${FORMAT_LABELS[t.format] ?? t.format} · ${TYPE_LABELS[t.type] ?? t.type}`, inline: true },
    { name: '👥 Cupos',          value: cupos,        inline: true },
    { name: '💰 Premio',         value: prizeField,   inline: false },
  ]
  if (coinsLine) {
    fields.push({ name: '🏅 Coins',  value: coinsLine, inline: false })
  }
  fields.push(
    { name: '⚔️ Formatos de partidos', value: formats.join('  ·  '), inline: false },
    { name: '📅 Cierre de inscripciones', value: deadlineStr, inline: true },
  )
  if (t.rules) {
    const rulesText = t.rules.length > 900 ? t.rules.slice(0, 900) + '…' : t.rules
    fields.push({ name: '📋 Reglas', value: rulesText, inline: false })
  }

  const embed: Record<string, any> = {
    color:       0x00B4FF,
    title:       `🏆  ${t.name}`,
    url:         link(t.id),
    description: t.description ?? undefined,
    fields,
    footer:      footer(),
    timestamp:   new Date().toISOString(),
  }

  if (t.bannerImageUrl)  embed.image     = { url: t.bannerImageUrl }
  if (t.trophyImageUrl)  embed.thumbnail = { url: t.trophyImageUrl }

  await send(url, { embeds: [embed] })
}

// ── Global platform announcement ────────────────────────────────────────────

/** Announces a newly opened tournament to the platform's main Discord channel. */
export async function announceNewTournament(t: TournamentForNotify): Promise<void> {
  if (!PLATFORM_WEBHOOK) return
  const cupos   = t.maxPlayers !== null ? `hasta ${t.maxPlayers} jugadores` : 'cupos ilimitados'
  const prize   = t.entryFee > 0
    ? `Fee de entrada: **${t.entryFee.toLocaleString()} coins** · prize pool creciente`
    : t.prizePool > 0
      ? `Premio: **${t.prizePool.toLocaleString()} coins**`
      : 'Torneo gratuito'

  await send(PLATFORM_WEBHOOK, {
    embeds: [{
      color:       0x00B4FF,
      title:       `🎮  Nuevo torneo abierto: ${t.name}`,
      description: `**${FORMAT_LABELS[t.format] ?? t.format}** · ${TYPE_LABELS[t.type] ?? t.type}\n${prize} · ${cupos}\n\n📋 ¡Inscripciones abiertas ahora!`,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}
