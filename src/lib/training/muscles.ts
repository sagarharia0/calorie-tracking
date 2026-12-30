import { addDays } from '../dateKey'
import type { DateKey, Workout } from '../../types/firestore'
import { PLAN, getExercise, type PlanDay, type SwapGroup } from './plan'
import { isStrength, weekStart } from './progress'

export const MUSCLES = [
  'Chest', 'Back', 'Side shoulders', 'Rear shoulders', 'Biceps', 'Triceps',
  'Front thighs', 'Back of thighs', 'Calves',
] as const
export type Muscle = (typeof MUSCLES)[number]
export type MuscleSets = Record<Muscle, number>

// About 10 sets a week for each muscle: ACSM's 2026 position stand on
// resistance training, https://acsm.org/resistance-training-guidelines-update-2026/
// Counting indirect sets as half predicted growth best in Pelland et al.,
// https://sportrxiv.org/index.php/server/preprint/view/460
export const WEEKLY_SETS_GUIDE = 10
const INDIRECT = 0.5

const WORKS: Record<SwapGroup, { direct: Muscle; indirect?: Muscle[] }> = {
  pulldown: { direct: 'Back', indirect: ['Biceps'] },
  row: { direct: 'Back', indirect: ['Biceps', 'Rear shoulders'] },
  press: { direct: 'Chest', indirect: ['Triceps'] },
  'side-delt': { direct: 'Side shoulders' },
  'rear-delt': { direct: 'Rear shoulders' },
  biceps: { direct: 'Biceps' },
  triceps: { direct: 'Triceps' },
  squat: { direct: 'Front thighs' },
  hinge: { direct: 'Back of thighs' },
  'leg-curl': { direct: 'Back of thighs' },
  calves: { direct: 'Calves' },
}

export const musclesFor = (exerciseId: string): Muscle[] => {
  const ex = getExercise(exerciseId)
  return ex ? [WORKS[ex.group].direct, ...(WORKS[ex.group].indirect ?? [])] : []
}

function countSets(done: { id: string; sets: number }[]): MuscleSets {
  const totals = Object.fromEntries(MUSCLES.map((m) => [m, 0])) as MuscleSets
  for (const { id, sets } of done) {
    const ex = getExercise(id)
    if (!ex) continue // there's no telling what a custom exercise trains
    const { direct, indirect = [] } = WORKS[ex.group]
    totals[direct] += sets
    for (const m of indirect) totals[m] += sets * INDIRECT
  }
  return totals
}

export const plannedMuscleSets = (plan: PlanDay[] = PLAN): MuscleSets =>
  countSets(plan.flatMap((d) => d.exercises))

export const TREND_WEEKS = 4

// The last full weeks, Monday to Sunday, not counting one the first workout was part-way through. This week
// isn't over, so it would always look short.
export function fullWeeks(workouts: Workout[], today: DateKey): { from: DateKey; to: DateKey; weeks: number } {
  const to = weekStart(today)
  const first = workouts.at(-1)?.date
  let weeks = 0
  while (weeks < TREND_WEEKS && first && first <= addDays(to, -7 * (weeks + 1))) weeks++
  return { from: addDays(to, -7 * weeks), to, weeks }
}

export function weeklyMuscleSets(workouts: Workout[], today: DateKey): MuscleSets | null {
  const { from, to, weeks } = fullWeeks(workouts, today)
  if (weeks === 0) return null
  const totals = countSets(
    workouts
      .filter((w) => w.date >= from && w.date < to)
      .filter(isStrength)
      .flatMap((w) => w.exercises.map((e) => ({ id: e.exerciseId, sets: e.sets.length }))),
  )
  for (const m of MUSCLES) totals[m] = Math.round((totals[m] / weeks) * 10) / 10
  return totals
}
