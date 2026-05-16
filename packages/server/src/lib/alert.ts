/**
 * alert.ts — sends a Discord webhook notification to the admin alert channel.
 * Set DISCORD_ALERT_WEBHOOK in Railway env vars to enable.
 */
import axios from 'axios'

type AlertLevel = 'error' | 'warn' | 'info'

const COLORS: Record<AlertLevel, number> = {
  error: 0xef4444, // red
  warn:  0xf97316, // orange
  info:  0x3b82f6, // blue
}

const EMOJIS: Record<AlertLevel, string> = {
  error: '🔴',
  warn:  '🟠',
  info:  '🔵',
}

export async function sendAlert(
  level: AlertLevel,
  title: string,
  description: string,
  fields?: { name: string; value: string; inline?: boolean }[]
) {
  const webhookUrl = process.env.DISCORD_ALERT_WEBHOOK
  if (!webhookUrl) return // silently skip if not configured

  try {
    await axios.post(webhookUrl, {
      embeds: [{
        title: `${EMOJIS[level]} ${title}`,
        description,
        color: COLORS[level],
        fields: fields ?? [],
        footer: { text: 'StrafeLab · Sistema de alertas' },
        timestamp: new Date().toISOString(),
      }],
    }, { timeout: 4000 })
  } catch {
    // never crash the app because an alert failed
  }
}
