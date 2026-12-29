import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToWorkouts } from '../lib/repo/workouts'
import type { Workout } from '../types/firestore'

// Live workout history, newest first. Null until the first load.
export function useWorkouts(): { workouts: Workout[] | null; error: boolean } {
  const { user } = useAuth()
  const [workouts, setWorkouts] = useState<Workout[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) return
    return subscribeToWorkouts(
      user.uid,
      (next) => {
        setWorkouts(next)
        setError(false)
      },
      (err) => {
        console.error('[useWorkouts] failed:', err)
        setError(true)
      },
    )
  }, [user])

  return { workouts, error }
}
