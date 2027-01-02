import { addDays, daysBetween } from '../dateKey'
import { weekStart } from '../training/progress'
import { topSets } from '../training/score'
import { estimatedMax, exerciseHistory, metricsFor, type SessionStats } from '../training/stats'
import type { DateKey, Day, Goal, Weight, Workout } from '../../types/firestore'
import { averageFood, type FoodAverage } from './food'
import { mean, round1, weightsBetween } from './weight'

export const MIN_DAYS_A_WEEK = 4 // full days before a week's average means much
export const MIN_WEEKS = 8
const LONGEST_GAP_WEEKS = 3 // after a longer break the change says little about food
const PROTEIN_GAP_G = 10

export type Week = {
  start: DateKey // Monday
  best: number // where reps are counted, the most at atKg
  atKg: number | null // where reps are counted, the weight added, or the help from an assisted machine
  food: FoodAverage
  bodyKg: number | null
}

export type Beside = { title: string; unit: 'kg' | 'reps'; weeks: Week[]; leftOut: number }

// Food and body weight for each week this exercise was done, oldest first. Easy
// days, and sets kept light for an injury, are skipped, as they were meant to be light.
export function besideFood({ exerciseId, workouts, days, goals, weights, today }: {
  exerciseId: string
  workouts: Workout[]
  days: Day[]
  goals: Goal[]
  weights: Weight[]
  today: DateKey
}): Beside | null {
  const history = exerciseHistory(
    workouts.filter((w) => w.kind !== 'strength' ||
      (!w.easy && !w.exercises.some((e) => e.exerciseId === exerciseId && e.paused))),
    exerciseId,
  )
  const metric = metricsFor(exerciseId, history).find((m) => m.points.length > 0)
  if (!metric) return null

  // The charts skip sets over 12 reps, as the estimate gets rough. Here that
  // would drop whole weeks of exercises meant for 12 to 15, so they count.
  const byReps = metric.unit === 'reps'
  const valueOf = (s: SessionStats) =>
    byReps ? s.bestReps : Math.max(0, ...s.sets.map((set) => estimatedMax(set, Infinity) ?? 0))
  const byWeek = new Map<DateKey, SessionStats[]>()
  for (const s of history) {
    if (valueOf(s) <= 0) continue
    const start = weekStart(s.date)
    byWeek.set(start, [...(byWeek.get(start) ?? []), s])
  }
  const weeks = [...byWeek].map(([start, sessions]): Week => {
    const end = addDays(start, 6)
    // Reps only compare at the same weight, so judge the hardest sets alone.
    const hardest = topSets(exerciseId, sessions.flatMap((s) => s.sets))
    const weighIns = weightsBetween(weights, start, end)
    return {
      start,
      best: byReps ? Math.max(...hardest.reps) : round1(Math.max(...sessions.map(valueOf))),
      atKg: byReps ? Math.abs(hardest.load) : null,
      food: averageFood(days.filter((d) => d.date >= start && d.date <= end), goals, today),
      bodyKg: weighIns.length > 0 ? round1(mean(weighIns.map((w) => w.kg))) : null,
    }
  })
  return {
    title: byReps ? metric.title : 'Estimated one-rep max',
    unit: metric.unit,
    weeks,
    leftOut: weeks.reduce((n, w) => n + w.food.leftOut, 0),
  }
}

export const hasEnoughFood = (w: Week): boolean => w.food.fullDays >= MIN_DAYS_A_WEEK

type Half = { weeks: number; protein: number; change: number }

export type Comparison =
  | { kind: 'more-weeks'; have: number }
  | { kind: 'same-protein'; protein: number }
  | { kind: 'compared'; high: Half; low: Half; better: 'high' | 'low' | 'neither' }

// Splits the weeks into higher and lower protein, and compares how the lift
// moved in each. It uses the change since last time, not the level: lifts
// climb over months anyway, which would flatter whichever weeks came later.
export function compareProtein(weeks: Week[], today: DateKey): Comparison {
  const usable = weeks.flatMap((w, i) => {
    const before = weeks[i - 1]
    if (!before || !hasEnoughFood(w) || w.food.protein === null || addDays(w.start, 7) > today) return []
    // Fewer reps with more weight isn't a step back, so those can't be compared.
    if (before.atKg !== w.atKg) return []
    const gap = daysBetween(before.start, w.start) / 7
    return gap > LONGEST_GAP_WEEKS ? [] : [{ protein: w.food.protein, change: (w.best - before.best) / gap }]
  })
  if (usable.length < MIN_WEEKS) return { kind: 'more-weeks', have: usable.length }

  const sorted = usable.toSorted((a, b) => a.protein - b.protein)
  const size = Math.floor(sorted.length / 2) // an odd one out in the middle is left out
  const half = (part: typeof usable): Half => ({
    weeks: part.length,
    protein: Math.round(mean(part.map((w) => w.protein))),
    change: mean(part.map((w) => w.change)),
  })
  const low = half(sorted.slice(0, size))
  const high = half(sorted.slice(-size))
  if (high.protein - low.protein < PROTEIN_GAP_G) {
    return { kind: 'same-protein', protein: Math.round(mean(sorted.map((w) => w.protein))) }
  }
  const difference = high.change - low.change
  const tooSmall = Math.max(0.1, mean(weeks.map((w) => w.best)) * 0.0025)
  return {
    kind: 'compared', high, low,
    better: Math.abs(difference) < tooSmall ? 'neither' : difference > 0 ? 'high' : 'low',
  }
}
