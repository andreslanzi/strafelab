import { create } from 'zustand'
import type { UserProfile } from '@drxft/shared'

interface AuthState {
  user: (UserProfile & { isAdmin?: boolean }) | null
  isLoading: boolean
  setUser: (user: (UserProfile & { isAdmin?: boolean }) | null) => void
  setLoading: (loading: boolean) => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: true,
  setUser: (user) => set({ user }),
  setLoading: (isLoading) => set({ isLoading }),
}))
