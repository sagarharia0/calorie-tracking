import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToFoods } from '../lib/repo/foods'
import type { Food } from '../types/firestore'

// Live view of the whole food library. `foods` is null until the first load.
export function useFoods(): { foods: Food[] | null; error: boolean } {
  const { user } = useAuth()
  const [foods, setFoods] = useState<Food[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) return
    return subscribeToFoods(
      user.uid,
      (next) => {
        setFoods(next)
        setError(false)
      },
      (err) => {
        console.error('[useFoods] failed:', err)
        setError(true)
      },
    )
  }, [user])

  return { foods, error }
}
