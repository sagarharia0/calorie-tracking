import { addDays, parseKey } from '../dateKey'
import type {
  DateKey, PlanDayId, StrengthWorkout, Workout, WorkoutSet,
} from '../../types/firestore'
import { PLAN, type Exercise } from './plan'

export const WEEKLY_GOAL = { gym: 3, cardio: 1 }

// All helpers take workouts newest first, as subscribeToWorkouts returns them.

export const isStrength = (w: Workout): w is StrengthWorkout => w.kind === 'strength'

// Easy days, and sets kept light for an injury, don't set the next target, unless there's nothing else to go on.
export function lastSetsFor(workouts: Workout[], exerciseId: string): WorkoutSet[] | null {
  let fromEasyDay: WorkoutSet[] | null = null
  for (const w of workouts) {
    if (!isStrength(w)) continue
    const found = w.exercises.filter((e) => e.exerciseId === exerciseId)
    const sets = found.flatMap((e) => e.sets)
    if (sets.length === 0) continue
    if (!w.easy && !found.some((e) => e.paused)) return sets
    fromEasyDay ??= sets
  }
  return fromEasyDay
}

export type Target = { kg: number | null; reps: number[]; note: string }

// Double progression: add reps until every set hits the top of the range,
// then add weight and start again from the bottom.
export function nextTarget(ex: Exercise, setCount: number, last: WorkoutSet[] | null): Target {
  const [min, max] = ex.reps
  const fill = (reps: number) => Array.from({ length: setCount }, () => reps)
  if (!last || last.length === 0) {
    return {
      kg: ex.bodyweight ? 0 : null,
      reps: fill(min),
      note: `First time: pick a weight you could lift about ${min + 2} times.`,
    }
  }
  // Lighter sets are warm-ups or drop sets, so judge the top weight only.
  const kg = Math.max(...last.map((s) => s.kg))
  const top = last.filter((s) => s.kg === kg).map((s) => s.reps)

  if (top.length >= setCount && top.every((r) => r >= max)) {
    return { kg: kg + ex.stepKg, reps: fill(min), note: `You hit ${max} on every set. Weight goes up.` }
  }
  if (Math.max(...top) < min && kg > ex.stepKg) {
    return { kg: kg - ex.stepKg, reps: fill(min), note: 'A little lighter, to get clean reps.' }
  }
  return {
    kg,
    reps: fill(0).map((_, i) => Math.min(max, Math.max(min, (top[i] ?? top[top.length - 1]) + 1))),
    note: `Same weight, one more rep per set. Aim for ${max} on all of them.`,
  }
}

// The day after the last one done, however long ago, so nothing is skipped.
export function nextPlanDay(workouts: Workout[]): PlanDayId {
  const last = workouts.find((w): w is StrengthWorkout => isStrength(w) && !!w.planDay)
  const i = PLAN.findIndex((d) => d.id === last?.planDay)
  return PLAN[(i + 1) % PLAN.length].id
}

export function weekStart(date: DateKey): DateKey {
  return addDays(date, -((parseKey(date).getDay() + 6) % 7)) // Monday
}

export function weekProgress(workouts: Workout[], today: DateKey) {
  const from = weekStart(today)
  const to = addDays(from, 7)
  const week = workouts.filter((w) => w.date >= from && w.date < to)
  const gym = week.filter(isStrength).length
  return { gym, cardio: week.length - gym, total: week.length }
}
