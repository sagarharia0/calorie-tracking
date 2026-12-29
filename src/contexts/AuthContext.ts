import { createContext, useContext } from 'react'
import type { User } from 'firebase/auth'
import type { Diet } from '../types/firestore'

export type AuthState = {
  user: User | null
  loading: boolean
  // Set when a recent sign-in redirect failed (popup blocked, Google error,
  // network blip mid-redirect). SignIn surfaces this so the user knows why.
  redirectError: string | null
  // User's dietary preference, mirrored from /users/{uid}.diet. undefined =
  // no restriction. Consumed by the LLM callables to filter suggestions and
  // by the Settings screen to render the picker.
  diet: Diet | undefined
}

export const AuthContext = createContext<AuthState>({
  user: null,
  loading: true,
  redirectError: null,
  diet: undefined,
})

export const useAuth = () => useContext(AuthContext)
