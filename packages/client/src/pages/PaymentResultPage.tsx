import { useSearchParams, Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

export function PaymentResultPage() {
  const [params] = useSearchParams()
  const status = params.get('status')
  const queryClient = useQueryClient()

  useEffect(() => {
    // Refresh user profile to reflect new coin balance
    if (status === 'success') {
      queryClient.invalidateQueries({ queryKey: ['profile'] })
    }
  }, [status, queryClient])

  const config = {
    success: {
      icon: '✓',
      color: 'text-green-400',
      border: 'border-green-700',
      bg: 'bg-green-900/10',
      title: 'Pago aprobado',
      message: 'Tus monedas fueron acreditadas. Pueden tardar unos segundos en aparecer en tu saldo.',
    },
    failure: {
      icon: '✗',
      color: 'text-red-400',
      border: 'border-red-700',
      bg: 'bg-red-900/10',
      title: 'Pago rechazado',
      message: 'Hubo un problema con tu pago. No se realizaron cargos. Intentalo de nuevo.',
    },
    pending: {
      icon: '⏳',
      color: 'text-yellow-400',
      border: 'border-yellow-700',
      bg: 'bg-yellow-900/10',
      title: 'Pago pendiente',
      message: 'Tu pago está siendo procesado. Las monedas se acreditarán automáticamente cuando se confirme.',
    },
  }[status ?? 'failure'] ?? {
    icon: '?',
    color: 'text-slate-400',
    border: 'border-slate-700',
    bg: 'bg-slate-800',
    title: 'Estado desconocido',
    message: 'No pudimos determinar el estado del pago.',
  }

  return (
    <div className="max-w-md mx-auto mt-16">
      <div className={`card border ${config.border} ${config.bg} text-center space-y-4`}>
        <div className={`text-5xl font-bold ${config.color}`}>{config.icon}</div>
        <h1 className={`text-xl font-bold ${config.color}`}>{config.title}</h1>
        <p className="text-slate-400 text-sm">{config.message}</p>
        <div className="flex gap-3 justify-center pt-2">
          <Link to="/profile" className="btn-primary text-sm">Ver mi perfil</Link>
          <Link to="/matchmaking" className="btn-secondary text-sm">Matchmaking</Link>
        </div>
      </div>
    </div>
  )
}
