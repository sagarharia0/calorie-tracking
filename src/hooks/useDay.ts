import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { subscribeToDay } from '../lib/repo/days'
import { subscribeToMeals } from '../lib/repo/meals'
import type { Day, Meal, DateKey } from '../types/firestore'

const NO_MEALS: Meal[] = []

// Live subscription to a single day's doc + its meals subcollection.
// Both stream in via onSnapshot — refresh in one tab, see updates in another.
// Results are stored with the day they belong to, so changing date never shows
// the previous day's numbers.
export function useDay(date: DateKey | undefined) {
  const { user } = useAuth()
  const key = user && date ? `${user.uid}/${date}` : null
  const [dayResult, setDayResult] = useState<{ key: string; day: Day | null } | null>(null)
  const [mealsResult, setMealsResult] = useState<{ key: string; meals: Meal[] } | null>(null)

  useEffect(() => {
    if (!user || !date || !key) return
    const unsubDay = subscribeToDay(user.uid, date, (day) => setDayResult({ key, day }))
    const unsubMeals = subscribeToMeals(user.uid, date, (meals) => setMealsResult({ key, meals }))
    return () => {
      unsubDay()
      unsubMeals()
    }
  }, [user, date, key])

  const dayLoaded = dayResult?.key === key
  const mealsLoaded = mealsResult?.key === key
  return {
    day: dayLoaded ? (dayResult?.day ?? null) : null,
    meals: mealsLoaded ? (mealsResult?.meals ?? NO_MEALS) : NO_MEALS,
    loading: key !== null && !(dayLoaded && mealsLoaded),
  }
}
