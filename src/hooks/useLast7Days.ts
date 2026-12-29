import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { getDay } from '../lib/repo/days'
import { listMeals } from '../lib/repo/meals'
import { addDays } from '../lib/dateKey'
import type { Day, DateKey, Meal } from '../types/firestore'

export type DayBundle = {
  date: DateKey
  day: Day | null
  meals: Meal[]
}

const NO_DAYS: DayBundle[] = []

// One-shot fetch of the last 7 days (oldest → today). Insights doesn't need
// realtime — the user navigates here, sees the snapshot, and moves on. If they
// log a new meal we'll see it next time the screen mounts. Saves us 14 listeners.
export function useLast7Days(today: DateKey | undefined): {
  days: DayBundle[]
  loading: boolean
} {
  const { user } = useAuth()
  const key = user && today ? `${user.uid}/${today}` : null
  const [result, setResult] = useState<{ key: string; days: DayBundle[] } | null>(null)

  useEffect(() => {
    if (!user || !today || !key) return
    let cancelled = false

    const dates: DateKey[] = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))

    Promise.all(
      dates.map(async (date) => {
        const [day, meals] = await Promise.all([
          getDay(user.uid, date),
          listMeals(user.uid, date),
        ])
        return { date, day, meals } satisfies DayBundle
      }),
    ).then((bundles) => {
      if (!cancelled) setResult({ key, days: bundles })
    })

    return () => {
      cancelled = true
    }
  }, [user, today, key])

  const loaded = result?.key === key
  return { days: loaded ? (result?.days ?? NO_DAYS) : NO_DAYS, loading: key !== null && !loaded }
}
