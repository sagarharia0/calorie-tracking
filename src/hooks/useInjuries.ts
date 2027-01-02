import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToInjuries } from '../lib/repo/injuries'
import type { Injury } from '../types/firestore'

// Everything reported, including what got better. Null until the first load.
export function useInjuries(): { injuries: Injury[] | null; error: boolean } {
  const { user } = useAuth()
  const [injuries, setInjuries] = useState<Injury[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) return
    return subscribeToInjuries(
      user.uid,
      (next) => {
        setInjuries(next)
        setError(false)
      },
      () => {
        console.error('[useInjuries] failed') // health data, so no details
        setError(true)
      },
    )
  }, [user])

  return { injuries, error }
}
