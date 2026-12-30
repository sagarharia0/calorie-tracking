import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToDays } from '../lib/repo/days'
import type { DateKey, Day } from '../types/firestore'

// Logged days from a date onwards, oldest first. Null until the first load.
export function useDaysSince(from: DateKey): { days: Day[] | null; error: boolean } {
  const { user } = useAuth()
  const [days, setDays] = useState<Day[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) return
    return subscribeToDays(
      user.uid,
      from,
      (next) => {
        setDays(next)
        setError(false)
      },
      (err) => {
        console.error('[useDaysSince] failed:', err)
        setError(true)
      },
    )
  }, [user, from])

  return { days, error }
}
