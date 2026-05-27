import axios from 'axios'

// Dedicated deposits webhook → fallback to registrations → fallback to platform
const WEBHOOK =
  process.env.DISCORD_DEPOSITS_WEBHOOK ??
  process.env.DISCORD_REGISTRATIONS_WEBHOOK ??
  process.env.DISCORD_PLATFORM_WEBHOOK_URL ??
  null

const COLORS = {
  info:    0x5865F2, // blurple  — transferencia recibida / pendiente revisión
  success: 0x57F287, // green    — aprobado / coins acreditados
  warning: 0xFEE75C, // yellow   — rechazado / cancelado
  danger:  0xED4245, // red      — error crítico
}

type Level = keyof typeof COLORS

export async function notifyDeposit(
  level: Level,
  title: string,
  fields: { name: string; value: string; inline?: boolean }[],
) {
  if (!WEBHOOK) return
  try {
    await axios.post(WEBHOOK!, {
      embeds: [{
        title,
        color: COLORS[level],
        fields,
        timestamp: new Date().toISOString(),
        footer: { text: 'StrafeLab · Depósitos' },
      }],
    })
  } catch {
    // fire-and-forget — never blocks the response
  }
}
