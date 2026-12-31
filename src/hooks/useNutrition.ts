import { addDays } from '../lib/dateKey'
import type { DateKey } from '../types/firestore'
import { useActiveGoal } from './useActiveGoal'
import { useDaysSince } from './useDaysSince'
import { useWeights } from './useWeights'
import { useWorkouts } from './useWorkouts'

const HISTORY_DAYS = 112 // 12 weeks of evidence, for a review up to 4 weeks old

// Everything the weight forecast and target reviews need. Data is null until
// all of it has loaded, as part of it would give a wrong answer.
export function useNutrition(today: DateKey) {
  const { goals, loading } = useActiveGoal(today)
  const { weights, error: noWeights } = useWeights()
  const { days, error: noDays } = useDaysSince(addDays(today, -HISTORY_DAYS))
  const { workouts, error: noWorkouts } = useWorkouts()
  const data = !loading && weights && days && workouts ? { goals, weights, days, workouts } : null
  return { data, error: !data && (noWeights || noDays || noWorkouts) }
}
