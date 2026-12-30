import { activeGoalFor } from '../insightsCalc'
import { gramsFromGoal } from '../macros'
import type { DateKey, Day, Goal } from '../../types/firestore'
import { mean } from './weight'

export const FULL_DAY_SHARE = 0.7
const FULL_DAY_KCAL = 1200 // when no goal was set yet

// Little logged usually means meals weren't logged, not that they weren't
// eaten. Today isn't over, so it never counts.
export function isFullDay(day: Day, goals: Goal[], today: DateKey): boolean {
  const goal = activeGoalFor(day.date, goals)
  const enough = goal ? goal.kcal * FULL_DAY_SHARE : FULL_DAY_KCAL
  return day.date < today && (day.totals?.kcal ?? 0) >= enough
}

export type FoodAverage = {
  fullDays: number
  leftOut: number // something was logged, but not enough to be the whole day
  kcal: number | null
  protein: number | null
  kcalGoal: number | null // from the goal active on each of the same days
  proteinGoal: number | null
}

export function averageFood(days: Day[], goals: Goal[], today: DateKey): FoodAverage {
  const full = days.filter((d) => isFullDay(d, goals, today))
  const targets = full.flatMap((d) => activeGoalFor(d.date, goals) ?? [])
  const avg = (ns: number[]) => (ns.length > 0 ? Math.round(mean(ns)) : null)
  return {
    fullDays: full.length,
    leftOut: days.filter((d) => d.date < today && (d.totals?.kcal ?? 0) > 0).length - full.length,
    kcal: avg(full.map((d) => d.totals.kcal)),
    protein: avg(full.map((d) => d.totals.p_g)),
    kcalGoal: avg(targets.map((g) => g.kcal)),
    proteinGoal: avg(targets.map((g) => gramsFromGoal(g.kcal, g.carbsPct, g.proteinPct, g.fatPct).p_g)),
  }
}
