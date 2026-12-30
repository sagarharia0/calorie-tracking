import type { DateKey, Workout, WorkoutSet } from '../../types/firestore'
import { getExercise } from './plan'

const MAX_REPS_FOR_ESTIMATE = 12 // beyond this the formula drifts too far

// Epley: the most you could probably lift once. A single is its own answer.
export function estimatedMax({ kg, reps }: WorkoutSet, maxReps = MAX_REPS_FOR_ESTIMATE): number | null {
  if (kg <= 0 || reps < 1 || reps > maxReps) return null
  return reps === 1 ? kg : kg * (1 + reps / 30)
}

export type SessionStats = {
  workoutId: string
  date: DateKey
  sets: WorkoutSet[]
  topKg: number
  estMax: number | null
  liftedKg: number // every rep, both dumbbells and both sides
  bestReps: number
  totalReps: number
}

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)

// Every session with this exercise, oldest first. Takes workouts newest first.
export function exerciseHistory(workouts: Workout[], exerciseId: string): SessionStats[] {
  const ex = getExercise(exerciseId)
  const times = (ex?.perDumbbell ? 2 : 1) * (ex?.perSide ? 2 : 1)
  return workouts
    .flatMap((w): SessionStats[] => {
      if (w.kind !== 'strength') return []
      const sets = w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets)
      if (sets.length === 0) return []
      const estimates = sets.map((s) => estimatedMax(s)).filter((n) => n !== null)
      return [{
        workoutId: w.id,
        date: w.date,
        sets,
        topKg: Math.max(...sets.map((s) => s.kg)),
        estMax: estimates.length > 0 ? Math.max(...estimates) : null,
        liftedKg: sum(sets.map((s) => s.kg * s.reps)) * times,
        bestReps: Math.max(...sets.map((s) => s.reps)),
        totalReps: sum(sets.map((s) => s.reps)),
      }]
    })
    .reverse()
}

export type Point = { date: DateKey; value: number }
export type Metric = { title: string; note?: string; unit: 'kg' | 'reps'; points: Point[] }

const round = (n: number) => Math.round(n * 10) / 10

// The charts worth showing for an exercise. Where your body is the weight, the
// kg field is only what was added (or taken away by an assisted machine), so a
// max can't be worked out from it and reps are what count.
export function metricsFor(exerciseId: string, history: SessionStats[]): Metric[] {
  const points = (pick: (s: SessionStats) => number | null): Point[] =>
    history.flatMap((s) => {
      const value = pick(s)
      return value === null ? [] : [{ date: s.date, value: round(value) }]
    })
  const ex = getExercise(exerciseId)
  const assisted = !ex && /assisted/i.test(exerciseId)
  const weightedCount = history.filter((s) => s.topKg > 0).length
  const weighted = weightedCount > 0
  // A custom exercise done mostly without weight, such as press-ups.
  const mostlyBodyweight = !ex && weightedCount * 2 < history.length

  if (ex?.bodyweight || assisted || mostlyBodyweight || !weighted) {
    return [
      { title: 'Most reps in a set', unit: 'reps', points: points((s) => s.bestReps) },
      { title: 'Total reps', unit: 'reps', points: points((s) => s.totalReps) },
      ...(weighted && !assisted
        ? [{ title: 'Added weight', unit: 'kg' as const, points: points((s) => s.topKg) }]
        : []),
    ]
  }
  const each = ex?.perDumbbell ? 'Per dumbbell.' : undefined
  return [
    {
      title: 'Estimated one-rep max',
      note: `${each ? `${each} ` : ''}The most you could probably lift once, worked out from sets of 12 reps or fewer.`,
      unit: 'kg',
      points: points((s) => s.estMax),
    },
    { title: 'Top weight', note: each, unit: 'kg', points: points((s) => s.topKg) },
    {
      title: 'Total weight lifted',
      note: `Weight × reps, added up over the session${each ? ', counting both dumbbells' : ex?.perSide ? ', counting both sides' : ''}.`,
      unit: 'kg',
      points: points((s) => s.liftedKg),
    },
  ]
}

// About three round numbers that cover the values.
export function axisTicks(values: number[]): number[] {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const rough = Math.max(max - min, max * 0.05, 1) / 2
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!
  const from = Math.floor(min / step)
  const to = Math.max(Math.ceil(max / step), from + 1)
  return Array.from({ length: to - from + 1 }, (_, i) => round((from + i) * step))
}

export function exerciseName(exerciseId: string, workouts: Workout[]): string {
  const known = getExercise(exerciseId)
  if (known) return known.name
  for (const w of workouts) {
    const found = w.kind === 'strength' && w.exercises.find((e) => e.exerciseId === exerciseId)
    if (found) return found.name
  }
  return 'Exercise'
}
