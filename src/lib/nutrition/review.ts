import { addDays, daysBetween, parseKey } from '../dateKey'
import { activeGoalFor } from '../insightsCalc'
import type { DateKey, Day, Goal, Weight } from '../../types/firestore'
import { averageFood, type FoodAverage } from './food'
import { lowestKcal, withKcal, type Split } from './target'
import { mean, weightsBetween } from './weight'

export const REVIEW_DAYS = 14
export const MIN_WEIGH_INS = 3 // in each of the two weeks
export const MIN_FULL_DAYS = 8 // of the 14
const MIN_GAP_DAYS = 5 // between the two weeks' averages, or a daily wobble looks like a trend
const STEP_KCAL = 100
const FASTEST_LOSS = -0.7 // % of body weight a week; faster costs muscle
const FASTEST_GAIN = 0.25
const NEAR_TARGET = 0.05

export type Period = { from: DateKey; to: DateKey }

// The last finished fortnight of the goal, counted from the day it started. A
// new goal starts the count again. Null during its first two weeks.
export function reviewPeriod(goal: Goal, today: DateKey): Period | null {
  const done = Math.floor(daysBetween(goal.effectiveFrom, today) / REVIEW_DAYS)
  if (done < 1) return null
  const from = addDays(goal.effectiveFrom, (done - 1) * REVIEW_DAYS)
  return { from, to: addDays(from, REVIEW_DAYS - 1) }
}

export type Verdict =
  | 'weigh-more' // too few weigh-ins, or too close together, to see a trend
  | 'log-more' // the weight is off course, but too little food was logged to say why
  | 'on-track'
  | 'eat-more' // losing fast because the target isn't being reached
  | 'eat-less' // gaining because the target is being passed
  | 'at-lowest' // gaining, but a lower target wouldn't be sensible
  | 'check-log' // gaining on less than the target, so food is probably missing from the log
  | 'raise'
  | 'raise-from-eaten' // losing fast even on more than the target, so it was set too low
  | 'lower'

export type Review = {
  period: Period
  verdict: Verdict
  weighIns: [number, number] // in each week
  kgPerWeek: number | null
  food: FoodAverage
  target: Split | null // only when a change is suggested
}

// % change a week is judged on, and kg is shown.
function weightTrend(weeks: [Weight[], Weight[]]) {
  if (weeks.some((w) => w.length < MIN_WEIGH_INS)) return null
  const [a, b] = weeks.map((w) => ({
    kg: mean(w.map((x) => x.kg)),
    at: mean(w.map((x) => parseKey(x.date).getTime())),
  }))
  const gapDays = (b.at - a.at) / 86_400_000
  if (gapDays < MIN_GAP_DAYS) return null
  const kgPerWeek = ((b.kg - a.kg) / gapDays) * 7
  return { kgPerWeek, pct: (kgPerWeek / a.kg) * 100, kg: b.kg }
}

// Null until the active goal has run for two weeks.
export function reviewGoal({ goals, weights, days, trainingDays, today }: {
  goals: Goal[]
  weights: Weight[]
  days: Day[]
  trainingDays: number
  today: DateKey
}): Review | null {
  const goal = activeGoalFor(today, goals)
  const period = goal && reviewPeriod(goal, today)
  if (!period) return null

  const weeks: [Weight[], Weight[]] = [
    weightsBetween(weights, period.from, addDays(period.from, 6)),
    weightsBetween(weights, addDays(period.from, 7), period.to),
  ]
  const trend = weightTrend(weeks)
  const food = averageFood(days.filter((d) => d.date >= period.from && d.date <= period.to), goals, today)
  const result = (verdict: Verdict, kcal?: number): Review => ({
    period,
    verdict,
    weighIns: [weeks[0].length, weeks[1].length],
    kgPerWeek: trend?.kgPerWeek ?? null,
    food,
    target: kcal ? withKcal(goal, kcal) : null,
  })

  if (!trend) return result('weigh-more')
  const losingFast = trend.pct < FASTEST_LOSS
  if (!losingFast && trend.pct <= FASTEST_GAIN) return result('on-track')
  if (food.fullDays < MIN_FULL_DAYS || !food.kcal || !food.kcalGoal) return result('log-more')

  // Moving the target only helps if it's being followed.
  const off = food.kcal / food.kcalGoal - 1
  const eaten = Math.round(food.kcal / 50) * 50
  if (losingFast) {
    if (off < -NEAR_TARGET) return result('eat-more')
    // Stepping from whichever is higher, so it's always more than now.
    return result(off > NEAR_TARGET ? 'raise-from-eaten' : 'raise', Math.max(goal.kcal, eaten) + STEP_KCAL)
  }
  if (off > NEAR_TARGET) return result('eat-less')
  if (off < -NEAR_TARGET) return result('check-log')
  const now = Math.min(goal.kcal, eaten)
  const next = Math.max(now - STEP_KCAL, lowestKcal(trend.kg, trainingDays))
  return next < now ? result('lower', next) : result('at-lowest')
}
