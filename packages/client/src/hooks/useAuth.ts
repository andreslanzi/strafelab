import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import { useAuthStore } from '../stores/auth.store'

export function useAuth() {
  const { user, isLoading, setUser, setLoading } = useAuthStore()

  const { data, isLoading: queryLoading } = useQuery({
    queryKey: ['me'],
    queryFn: () => axios.get('/auth/me', { withCredentials: true }).then(r => r.data).catch(() => null),
    staleTime: 0, // always refetch on focus/mount so coins balance is never stale
    retry: false,
  })

  useEffect(() => {
    setUser(data ?? null)
    setLoading(queryLoading)
  }, [data, queryLoading, setUser, setLoading])

  return { user, isLoading }
}
