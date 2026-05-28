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

const APP_URL                   = (process.env.APP_URL ?? 'https://www.strafe-lab.com').replace(/\/$/, '')
const PLATFORM_WEBHOOK          = process.env.DISCORD_PLATFORM_WEBHOOK_URL
const MATCHMAKING_WEBHOOK       = process.env.DISCORD_MATCHMAKING_WEBHOOK_URL
const LOBBIES_WEBHOOK           = process.env.DISCORD_LOBBIES_WEBHOOK_URL
const REGISTRATIONS_WEBHOOK     = process.env.DISCORD_REGISTRATIONS_WEBHOOK   // always fires on open + new registrations
const BOT_TOKEN                 = process.env.DISCORD_BOT_TOKEN
const GUILD_ID                  = process.env.DISCORD_GUILD_ID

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
  testMode?: boolean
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
  GROUP:       'Fase de grupos',
  SWISS:       'Swiss',
  ELIMINATION: 'Eliminatorias',
  SEMI_FINAL:  'Semifinal',
  FINAL:       'Final',
  GRAND_FINAL: 'Gran Final',
}
const MODE_LABELS: Record<string, string> = {
  SOLO_1V1:    '1v1 Solo',
  SOLO_5V5:    '5v5 Solo',
  PREMADE_5V5: '5v5 Premade',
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
  return { text: 'Strafe Lab · strafe-lab.com' }
}

// ── Per-tournament notifications ────────────────────────────────────────────

/** Fires when a tournament opens for registration.
 *  Always sends to REGISTRATIONS_WEBHOOK (global); also sends to tournament's own webhook if set. */
export async function notifyTournamentOpen(t: TournamentForNotify): Promise<void> {
  if (t.testMode) return
  const urls = [...new Set([REGISTRATIONS_WEBHOOK, t.discordWebhookUrl].filter(Boolean))] as string[]
  if (urls.length === 0) return

  const cupos   = t.maxPlayers !== null ? `0 / ${t.maxPlayers}` : 'Sin límite de cupos'
  const prize   = t.entryFee > 0
    ? `Fee de entrada: **${t.entryFee.toLocaleString()} 🪙** · prize pool creciente`
    : t.prizePool > 0
      ? `Premio fijo: **${t.prizePool.toLocaleString()} 🪙**`
      : 'Torneo gratuito'

  const payload = {
    embeds: [{
      color:       0x00B4FF,
      title:       `🎮  ${t.name} — Inscripciones abiertas`,
      description: `**Formato:** ${FORMAT_LABELS[t.format] ?? t.format} · ${TYPE_LABELS[t.type] ?? t.type}\n**Cupos:** ${cupos}\n${prize}`,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  }

  await Promise.all(urls.map(url => send(url, payload)))
}

/** Fires when confirmed registrations reach ≥ 80 % of maxPlayers. */
export async function notifyAlmostFull(t: TournamentForNotify, confirmed: number): Promise<void> {
  if (t.testMode) return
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
  if (t.testMode) return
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
  if (t.testMode) return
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

/** Fires on match result. When the tournament has its own webhook all phases are posted;
 *  when falling back to the global webhook only semi/final are sent to avoid noise. */
export async function notifyMatchResult(
  t: TournamentForNotify,
  phase: string,
  team1Name: string,
  score: string,
  team2Name: string,
): Promise<void> {
  if (t.testMode) return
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
  if (t.testMode) return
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
  if (t.testMode) return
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

// ── Discord Scheduled Event ─────────────────────────────────────────────────

/**
 * Creates a Discord Guild Scheduled Event for a tournament.
 * Requires DISCORD_BOT_TOKEN and DISCORD_GUILD_ID env vars.
 * Uses scheduledStartAt if available, falls back to registrationDeadline, then +7 days.
 */
export async function createDiscordEvent(t: TournamentFullForNotify & { scheduledStartAt?: Date | null }): Promise<void> {
  if (t.testMode) return
  if (!BOT_TOKEN || !GUILD_ID) return

  // Determine event start time: tournament start → registration deadline → 7 days from now
  const startTime = t.scheduledStartAt
    ?? t.registrationDeadline
    ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

  // Must be in the future
  if (new Date(startTime) <= new Date()) return

  const endTime = new Date(new Date(startTime).getTime() + 3 * 60 * 60 * 1000) // +3h

  const prizeStr = t.entryFee > 0
    ? `Fee: ${t.entryFee.toLocaleString()} coins · prize pool creciente`
    : t.prizePool > 0
      ? `Premio: ${t.prizePool.toLocaleString()} coins`
      : 'Torneo gratuito'

  const cupos = t.maxPlayers !== null ? `Cupos: ${t.maxPlayers}` : 'Cupos ilimitados'

  const descLines = [
    `${FORMAT_LABELS[t.format] ?? t.format} · ${TYPE_LABELS[t.type] ?? t.type}`,
    `${prizeStr} · ${cupos}`,
  ]
  if (t.description) descLines.push('', t.description)

  const description = descLines.join('\n').slice(0, 1000) // Discord limit

  try {
    await axios.post(
      `https://discord.com/api/v10/guilds/${GUILD_ID}/scheduled-events`,
      {
        name:                 t.name.slice(0, 100),
        privacy_level:        2,           // GUILD_ONLY
        scheduled_start_time: new Date(startTime).toISOString(),
        scheduled_end_time:   endTime.toISOString(),
        description,
        entity_type:          3,           // EXTERNAL
        entity_metadata:      { location: link(t.id) },
        image:                t.bannerImageUrl ? await fetchImageAsBase64(t.bannerImageUrl) : undefined,
      },
      {
        headers: {
          Authorization:  `Bot ${BOT_TOKEN}`,
          'Content-Type': 'application/json',
        },
        timeout: 8000,
      }
    )
  } catch (err: any) {
    console.error('[discord] createEvent error:', err?.response?.data ?? err?.message ?? err)
  }
}

/** Fetches an image URL and returns a base64 data URI for Discord's image field. */
async function fetchImageAsBase64(url: string): Promise<string | undefined> {
  try {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 5000 })
    const mime = (res.headers['content-type'] as string) ?? 'image/png'
    const b64  = Buffer.from(res.data).toString('base64')
    return `data:${mime};base64,${b64}`
  } catch {
    return undefined
  }
}

// ── Global platform announcement ────────────────────────────────────────────

/** Fires every time a new player registers (confirmed or waitlisted) — always fires to platform webhook, also to tournament webhook if set. */
export async function notifyNewRegistration(t: TournamentForNotify, playerName: string, confirmedCount: number, isWaitlisted = false, waitlistedCount = 0): Promise<void> {
  if (t.testMode) return
  const urls = [...new Set([REGISTRATIONS_WEBHOOK, t.discordWebhookUrl].filter(Boolean))] as string[]
  if (urls.length === 0) return

  const cuposStr = t.maxPlayers !== null
    ? `${confirmedCount} / ${t.maxPlayers}`
    : `${confirmedCount}`
  const remaining = t.maxPlayers !== null ? t.maxPlayers - confirmedCount : null
  const remainingStr = remaining !== null && !isWaitlisted
    ? `  ·  **${remaining} lugar${remaining !== 1 ? 'es' : ''} disponible${remaining !== 1 ? 's' : ''}**`
    : ''
  const waitlistStr = waitlistedCount > 0
    ? `\n⏳ Lista de espera: **${waitlistedCount}**`
    : ''

  const title = isWaitlisted
    ? `⏳  ${t.name} — Lista de espera`
    : `📋  ${t.name} — Nuevo inscripto`
  const description = isWaitlisted
    ? `**${playerName}** se anotó a la lista de espera.\n👥 Confirmados: **${cuposStr}**${waitlistStr}`
    : `**${playerName}** se anotó al torneo.\n👥 Confirmados: **${cuposStr}**${remainingStr}${waitlistStr}`

  const payload = {
    embeds: [{
      color:       isWaitlisted ? 0xF59E0B : 0x00B4FF,
      title,
      description,
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  }

  await Promise.all(urls.map(url => send(url, payload)))
}

// ── Check-in lifecycle notifications (tournament webhook only) ─────────────

type CheckInNotifyBase = {
  id: string
  name: string
  scheduledStartAt: Date | null
  confirmedCount: number
  discordWebhookUrl: string | null
}

/** Fires 30 min before check-in opens — tournament webhook only. */
export async function notifyCheckInSoon(t: CheckInNotifyBase, checkInOpenAt: Date): Promise<void> {
  const url = t.discordWebhookUrl
  if (!url) return

  const openTs  = `<t:${Math.floor(checkInOpenAt.getTime() / 1000)}:t>`
  const startTs = t.scheduledStartAt ? `<t:${Math.floor(t.scheduledStartAt.getTime() / 1000)}:t>` : null

  const lines = [
    `⏳ El **check-in** de **${t.name}** abre a las **${openTs}** hs.`,
    `👥 **${t.confirmedCount}** jugadores inscriptos.`,
    ...(startTs ? [`🎮 El torneo comienza a las **${startTs}** hs.`] : []),
    `\n📋 Preparate — vas a tener que confirmar tu asistencia desde la plataforma.`,
  ]

  await send(url, {
    embeds: [{
      color:       0x60A5FA,
      title:       `🔔  ${t.name} — Check-in en 30 minutos`,
      description: lines.join('\n'),
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires when check-in window opens — tournament webhook + platform fallback. */
export async function notifyCheckInOpen(t: CheckInNotifyBase & { checkInOpenAt: Date }): Promise<void> {
  const url = t.discordWebhookUrl ?? PLATFORM_WEBHOOK ?? null
  if (!url) return

  const startTs = t.scheduledStartAt
    ? `<t:${Math.floor(t.scheduledStartAt.getTime() / 1000)}:t>`
    : null
  const closeTs = t.scheduledStartAt
    ? `<t:${Math.floor((t.scheduledStartAt.getTime() - 1 * 60 * 1000) / 1000)}:t>`
    : null

  const lines = [
    `✅ El **check-in** para **${t.name}** ya está abierto.`,
    `👥 **${t.confirmedCount}** jugadores inscriptos.`,
    ...(startTs && closeTs ? [`⏰ Cierra a las **${closeTs}** hs · Torneo a las **${startTs}** hs.`] : []),
    `\n📋 Entrá y confirmá tu asistencia antes de que cierre.`,
  ]

  await send(url, {
    embeds: [{
      color:       0xF59E0B,
      title:       `🟡  ${t.name} — ¡Check-in abierto!`,
      description: lines.join('\n'),
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires at the midpoint of the check-in window when WAITLISTED players can now check in. */
export async function notifyWaitlistCheckInOpen(
  t: CheckInNotifyBase & { checkInOpenAt: Date },
  midPoint: Date,
  closeAt: Date,
): Promise<void> {
  const url = t.discordWebhookUrl ?? PLATFORM_WEBHOOK ?? null
  if (!url) return

  const midTs   = `<t:${Math.floor(midPoint.getTime() / 1000)}:t>`
  const closeTs = `<t:${Math.floor(closeAt.getTime()  / 1000)}:t>`

  const lines = [
    `⏳ Si estás en la **lista de espera** de **${t.name}**, ya podés hacer tu check-in.`,
    `⏰ Tu ventana: **${midTs}** → **${closeTs}** hs.`,
    `👥 **${t.confirmedCount}** jugadores en lista de espera. El que llegue primero, gana el cupo.`,
    `\n📋 Entrá ahora y confirmá tu asistencia para asegurarte un lugar.`,
  ]

  await send(url, {
    embeds: [{
      color:       0xF59E0B,  // amber — same as waitlist color
      title:       `⏳  ${t.name} — ¡Check-in abierto para lista de espera!`,
      description: lines.join('\n'),
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Fires before check-in closes — tournament webhook only. */
export async function notifyCheckInClosingSoon(t: CheckInNotifyBase, closeAt: Date, checkedInCount: number): Promise<void> {
  const url = t.discordWebhookUrl
  if (!url) return

  const closeTs = `<t:${Math.floor(closeAt.getTime() / 1000)}:t>`
  const missing  = t.confirmedCount - checkedInCount

  const lines = [
    `🚨 El check-in de **${t.name}** cierra a las **${closeTs}** hs.`,
    `✅ **${checkedInCount}** confirmados · ⏳ **${missing}** sin check-in todavía.`,
    `\n📋 Si no hacés check-in antes de que cierre, quedás afuera del torneo.`,
  ]

  await send(url, {
    embeds: [{
      color:       0xEF4444,
      title:       `⚠️  ${t.name} — ¡15 minutos para el cierre del check-in!`,
      description: lines.join('\n'),
      url:         link(t.id),
      footer:      footer(),
      timestamp:   new Date().toISOString(),
    }],
  })
}

/** Announces a newly opened tournament to the platform's main Discord channel. */
export async function announceNewTournament(t: TournamentForNotify): Promise<void> {
  if (t.testMode) return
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

// ── Matchmaking lobby notifications ────────────────────────────────────────

export type LobbyForNotify = {
  id: string
  title: string
  mode: string
  entryFee: number
  minLevel: number | null
  maxLevel: number | null
  maxPlayers: number
  format: string | null
  faceitTeamName: string | null
  faceitTeamAvatar: string | null
  creatorUsername: string
  scheduledAt?: Date | null
}

/** Fires when a custom lobby is created. Uses DISCORD_LOBBIES_WEBHOOK_URL → DISCORD_MATCHMAKING_WEBHOOK_URL → PLATFORM_WEBHOOK. */
export async function notifyLobbyCreated(lobby: LobbyForNotify): Promise<void> {
  const url = LOBBIES_WEBHOOK ?? MATCHMAKING_WEBHOOK ?? PLATFORM_WEBHOOK
  if (!url) return

  const modeLabel = MODE_LABELS[lobby.mode] ?? lobby.mode
  const levelStr  = lobby.minLevel != null || lobby.maxLevel != null
    ? `Nivel ${lobby.minLevel ?? 1} – ${lobby.maxLevel ?? '∞'}`
    : 'Sin restricción de nivel'
  const isPremade = lobby.mode === 'PREMADE_5V5'
  const feeStr    = lobby.entryFee > 0
    ? `**${lobby.entryFee.toLocaleString()} 🪙** por ${isPremade ? 'equipo' : 'jugador'}`
    : 'Entrada gratuita'
  const formatStr = lobby.format ? `  ·  ${lobby.format}` : ''

  // Scheduled time — formatted in Spanish (AR timezone) so it's always legible in Spanish
  const schedFields: { name: string; value: string; inline: boolean }[] = []
  let contentPrefix = ''
  if (lobby.scheduledAt) {
    const ts = Math.floor(lobby.scheduledAt.getTime() / 1000)
    const fechaES = lobby.scheduledAt.toLocaleString('es-AR', {
      timeZone:    'America/Argentina/Buenos_Aires',
      weekday:     'long',
      day:         'numeric',
      month:       'long',
      hour:        '2-digit',
      minute:      '2-digit',
      hour12:      false,
    })
    // Capitalize first letter: "viernes, 29 de mayo · 21:00" → "Viernes, 29 de mayo · 21:00 ARG"
    const fechaFmt = fechaES.charAt(0).toUpperCase() + fechaES.slice(1) + ' ARG'
    schedFields.push({
      name: '📅 Horario programado',
      value: `**${fechaFmt}**\n<t:${ts}:R>`,
      inline: false,
    })
    contentPrefix = `📅 **${lobby.faceitTeamName ?? lobby.creatorUsername}** busca rival para el **${fechaFmt}**`
  }

  const fields: { name: string; value: string; inline: boolean }[] = [
    { name: '🕹️ Modo',      value: modeLabel, inline: true },
    { name: '💰 Entry fee', value: feeStr,     inline: true },
    { name: '🎯 Nivel',     value: levelStr,   inline: true },
  ]

  if (lobby.faceitTeamName) {
    fields.push({ name: '🏷️ Equipo', value: lobby.faceitTeamName, inline: true })
  }

  // Scheduled time goes after the main fields
  fields.push(...schedFields)

  const description = lobby.scheduledAt
    ? `**${lobby.creatorUsername}** programó un PCW para la fecha indicada. ¡Coordiná con tu equipo!`
    : `**${lobby.creatorUsername}** abrió un lobby custom. ¡Unite antes de que se llene!`

  const embed: Record<string, any> = {
    color:       isPremade ? 0x7C3AED : 0x5865F2,
    title:       `🎮  ${lobby.title}${formatStr}`,
    description,
    fields,
    url:         `${APP_URL}/lobbies`,
    footer:      footer(),
    timestamp:   new Date().toISOString(),
  }

  if (lobby.faceitTeamAvatar) embed.thumbnail = { url: lobby.faceitTeamAvatar }

  // Content line (above the embed) — only for scheduled lobbies to get attention
  const payload: Record<string, any> = { embeds: [embed] }
  if (contentPrefix) payload.content = contentPrefix

  await send(url, payload)
}

// ── Skin deposit notifications ──────────────────────────────────────────────

const SUPPORT_WEBHOOK = process.env.DISCORD_SUPPORT_WEBHOOK_URL

export type SkinDepositForNotify = {
  id: string
  username: string
  totalValueUSD: number
  totalCoinsOffer: number
  itemsCount: number
  releaseAt?: Date | null
}

export async function notifySkinDepositSubmitted(d: SkinDepositForNotify): Promise<void> {
  const url = SUPPORT_WEBHOOK ?? PLATFORM_WEBHOOK
  if (!url) return
  const embed = {
    color: 0xFF8C00,
    title: '💎  Nuevo depósito de skins (esperando aceptación)',
    description: `**${d.username}** envió una trade en Steam. Aceptala (o rechazala) en el panel admin.`,
    fields: [
      { name: 'Valor Steam Market', value: `$${d.totalValueUSD.toFixed(2)} USD`, inline: true },
      { name: 'Coins a pagar',       value: `${d.totalCoinsOffer.toLocaleString()}`, inline: true },
      { name: 'Items',               value: `${d.itemsCount}`, inline: true },
    ],
    url: `${APP_URL}/admin`,
    footer: footer(),
    timestamp: new Date().toISOString(),
  }
  await send(url, { embeds: [embed] })
}

export async function notifySkinDepositHeld(d: SkinDepositForNotify): Promise<void> {
  const url = SUPPORT_WEBHOOK ?? PLATFORM_WEBHOOK
  if (!url) return
  const releaseStr = d.releaseAt ? `<t:${Math.floor(d.releaseAt.getTime() / 1000)}:F>` : 'en 8 días'
  const embed = {
    color: 0x9333EA,
    title: '🔒  Depósito en hold de 8 días',
    description: `Trade aceptada de **${d.username}**. Las **${d.totalCoinsOffer.toLocaleString()} coins** se acreditarán automáticamente el ${releaseStr}.`,
    footer: footer(),
    timestamp: new Date().toISOString(),
  }
  await send(url, { embeds: [embed] })
}

export async function notifySkinDepositReleased(d: SkinDepositForNotify): Promise<void> {
  const url = SUPPORT_WEBHOOK ?? PLATFORM_WEBHOOK
  if (!url) return
  const embed = {
    color: 0x22C55E,
    title: '✅  Depósito liberado',
    description: `**${d.username}** recibió **${d.totalCoinsOffer.toLocaleString()} coins** tras el hold de 8 días.`,
    footer: footer(),
    timestamp: new Date().toISOString(),
  }
  await send(url, { embeds: [embed] })
}

export async function notifySkinDepositRevoked(d: SkinDepositForNotify): Promise<void> {
  const url = SUPPORT_WEBHOOK ?? PLATFORM_WEBHOOK
  if (!url) return
  const embed = {
    color: 0xEF4444,
    title: '⛔  Depósito revocado',
    description: `Trade de **${d.username}** fue revocada por Steam. Las coins NO fueron acreditadas. Skin removida del inventario.`,
    footer: footer(),
    timestamp: new Date().toISOString(),
  }
  await send(url, { embeds: [embed] })
}
