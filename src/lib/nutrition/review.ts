import { addDays, daysBetween } from '../dateKey'
import { activeGoalFor } from '../insightsCalc'
import type { DateKey, Goal, Workout } from '../../types/firestore'
import { estimateBurn, type Burn, type Inputs } from './forecast'
import { lowestKcal, targetKcal, trainingDays, withKcal, type Split } from './target'
import { currentWeight } from './weight'

export const REVIEW_DAYS = 28
const LARGEST_STEP = 150
const SMALLEST_STEP = 100 // less than this is within the error

export type Period = { from: DateKey; to: DateKey }

// The last finished four weeks of the goal, counted from the day it started. A
// new goal starts the count again. Null during its first four weeks.
export function reviewPeriod(goal: Goal, today: DateKey): Period | null {
  const done = Math.floor(daysBetween(goal.effectiveFrom, today) / REVIEW_DAYS)
  if (done < 1) return null
  const from = addDays(goal.effectiveFrom, (done - 1) * REVIEW_DAYS)
  return { from, to: addDays(from, REVIEW_DAYS - 1) }
}

export type Review = {
  period: Period
  burn: Burn | null
  verdict: 'need-more' | 'keep' | 'change'
  target: Split | null // only for change
}

// Whether the target still leaves the intended small deficit, given what the
// owner's own results say they burn. Judged as of the end of the period, so
// the answer doesn't shift from day to day. Whether the target is being
// followed doesn't matter here, as the estimate uses what was really eaten.
export function reviewGoal(inputs: Omit<Inputs, 'trainingDays'> & { workouts: Workout[] }): Review | null {
  const goal = activeGoalFor(inputs.today, inputs.goals)
  const period = goal && reviewPeriod(goal, inputs.today)
  if (!period) return null
  const asOf = addDays(period.to, 1)
  const { perWeek } = trainingDays(inputs.workouts, asOf)
  const burn = estimateBurn({ ...inputs, trainingDays: perWeek, today: asOf })
  const kg = currentWeight(inputs.weights, asOf)
  if (!burn?.own || kg === null) return { period, burn, verdict: 'need-more', target: null }

  const ideal = Math.max(targetKcal(burn.kcal), lowestKcal(kg, perWeek))
  const next = Math.min(goal.kcal + LARGEST_STEP, Math.max(goal.kcal - LARGEST_STEP, ideal))
  return Math.abs(next - goal.kcal) < SMALLEST_STEP
    ? { period, burn, verdict: 'keep', target: null }
    : { period, burn, verdict: 'change', target: withKcal(goal, next) }
}
