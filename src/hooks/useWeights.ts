import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToWeights } from '../lib/repo/weights'
import type { Weight } from '../types/firestore'

// Every weigh-in, oldest first. Null until the first load.
export function useWeights(): { weights: Weight[] | null; error: boolean } {
  const { user } = useAuth()
  const [weights, setWeights] = useState<Weight[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) return
    return subscribeToWeights(
      user.uid,
      (next) => {
        setWeights(next)
        setError(false)
      },
      (err) => {
        console.error('[useWeights] failed:', err)
        setError(true)
      },
    )
  }, [user])

  return { weights, error }
}
