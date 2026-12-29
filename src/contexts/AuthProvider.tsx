import { useEffect, useState, type ReactNode } from 'react'
import { consumeRedirectResult, subscribeToAuth } from '../lib/auth'
import { ensureUser, subscribeToUser } from '../lib/repo/users'
import { AuthContext, type AuthState } from './AuthContext'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    loading: true,
    redirectError: null,
    diet: undefined,
  })

  useEffect(() => {
    // Process the redirect result on first mount. Resolves to null if there
    // was no redirect; resolves to a UserCredential if sign-in succeeded
    // (onAuthStateChanged will also fire); rejects on error.
    consumeRedirectResult().catch((err) => {
      const message = err instanceof Error ? err.message : 'Sign-in failed'
      setState((prev) => ({ ...prev, redirectError: message }))
    })

    // Diet belongs to the account, so drop it whenever the account changes.
    return subscribeToAuth((user) =>
      setState((prev) => ({
        ...prev,
        user,
        loading: false,
        diet: prev.user?.uid === user?.uid ? prev.diet : undefined,
      })),
    )
  }, [])

  // When a user signs in, ensure the /users/{uid} doc exists, then subscribe
  // to its `diet` field.
  const { user } = state
  useEffect(() => {
    if (!user) return
    // Fire-and-forget ensureUser. Safe to call on every mount — idempotent.
    ensureUser(user).catch(() => {
      // Allowlist-gated users may not have write perms yet on first sign-in
      // (Pending Approval flow). Silent failure is fine — the diet picker
      // is gated behind allowlist anyway.
    })
    const unsub = subscribeToUser(user.uid, (doc) => {
      setState((prev) => ({ ...prev, diet: doc?.diet }))
    })
    return unsub
  }, [user])

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
}
