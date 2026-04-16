import { useState } from 'react'

interface Props {
  className?: string
  children?: React.ReactNode
}

/**
 * Replaces a plain <a href="/auth/steam"> link.
 * Before navigating, it pings /health to wake up the Railway container.
 * This prevents the 502 that happens when the server is cold-starting.
 */
export function SteamLoginButton({ className = 'btn-primary', children }: Props) {
  const [loading, setLoading] = useState(false)

  async function handleClick() {
    setLoading(true)
    try {
      // Ping up to 6 times (every 2 s = 12 s total) until the server responds
      for (let i = 0; i < 6; i++) {
        try {
          const res = await fetch('/health', { cache: 'no-store' })
          if (res.ok) break
        } catch {
          // server not reachable yet — wait and retry
        }
        await new Promise(r => setTimeout(r, 2000))
      }
    } finally {
      // Navigate regardless — worst case the 502 was a one-off network blip
      window.location.href = '/auth/steam'
    }
  }

  return (
    <button onClick={handleClick} disabled={loading} className={className}>
      {loading ? (
        <span className="flex items-center gap-2">
          <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          Conectando...
        </span>
      ) : (
        children ?? 'Login con Steam'
      )}
    </button>
  )
}
