import { addDays } from '../dateKey'
import type { DateKey, Weight } from '../../types/firestore'

export const mean = (ns: number[]): number => ns.reduce((a, b) => a + b, 0) / ns.length
export const round1 = (n: number): number => Math.round(n * 10) / 10

const WEEK = 7

// Whether the weekly weigh-in is due. Not before the first, and it stops asking
// after a month without one.
export function weighInDue(weights: Weight[], today: DateKey): boolean {
  const last = weights.at(-1)
  return !!last && last.date <= addDays(today, -WEEK) && last.date > addDays(today, -STALE_DAYS)
}

export const weightsBetween = (weights: Weight[], from: DateKey, to: DateKey): Weight[] =>
  weights.filter((w) => w.date >= from && w.date <= to)

// The mean of the weigh-ins in the 7 days ending on this date. One reading can
// be a kilo out from food and water alone. Null if there were none.
export function averageWeight(weights: Weight[], date: DateKey): number | null {
  const week = weightsBetween(weights, addDays(date, -6), date)
  return week.length > 0 ? mean(week.map((w) => w.kg)) : null
}

const STALE_DAYS = 28

// The average as of the last weigh-in, unless that was too long ago to rely on.
export function currentWeight(weights: Weight[], today: DateKey): number | null {
  const last = weights.findLast((w) => w.date <= today)
  return last && last.date > addDays(today, -STALE_DAYS) ? averageWeight(weights, last.date) : null
}
