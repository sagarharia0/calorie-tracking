import { addDays, daysBetween, parseKey } from '../dateKey'
import { activeGoalFor } from '../insightsCalc'
import type { DateKey, Day, Goal, Weight } from '../../types/firestore'
import { averageFood, isFullDay, type FoodAverage } from './food'
import { maintenanceKcal, proteinOf } from './target'
import { currentWeight, mean, weightsBetween } from './weight'

export const KCAL_PER_KG = 7700 // the usual figure for a kilo of body fat
const EVIDENCE_DAYS = 84
export const AHEAD_DAYS = 84
const BACK_DAYS = 56
const RECENT_DAYS = 28
export const MIN_RECENT_DAYS = 7 // full days of food before an average means much

export type Inputs = {
  goals: Goal[] // newest first
  weights: Weight[] // oldest first
  days: Day[]
  trainingDays: number
  today: DateKey
}

const between = (days: Day[], from: DateKey, to: DateKey) => days.filter((d) => d.date >= from && d.date <= to)

// ─── What's burned in a day ─────────────────────────────────────

export const MIN_WEIGH_INS = 4
export const MIN_SPAN_DAYS = 21
const FORMULA_SD = 250 // how far out the general formula often is, in kcal
const READING_SD = 0.6 // kg one weigh-in moves with food and water
const LOGGING_SD = 100 // kcal, for food logged a little wrong

function line(weights: Weight[]) {
  const at = weights.map((w) => daysBetween(weights[0].date, w.date))
  const midDay = mean(at)
  const midKg = mean(weights.map((w) => w.kg))
  const spread = at.reduce((n, t) => n + (t - midDay) ** 2, 0)
  const perDay = weights.reduce((n, w, i) => n + (at[i] - midDay) * (w.kg - midKg), 0) / spread
  return { perDay, spread, startKg: midKg - perDay * midDay }
}

export type Burn = {
  kcal: number
  sd: number // how far out it could easily be
  own: boolean // uses the owner's results, not just the formula
  weighIns: number
  fullDays: number
}

// Starts from the formula, and leans on the owner's own results as they add
// up: what was eaten, less what the change in weight accounts for. Each is
// weighted by how certain it is. Null without a recent weight.
export function estimateBurn({ weights, days, goals, trainingDays, today }: Inputs): Burn | null {
  const kg = currentWeight(weights, today)
  if (kg === null) return null
  const formula = maintenanceKcal(kg, trainingDays)
  const recent = weightsBetween(weights, addDays(today, -EVIDENCE_DAYS), today)
  const span = daysBetween(recent[0].date, recent.at(-1)!.date)
  const food = averageFood(between(days, recent[0].date, recent.at(-1)!.date), goals, today)
  const counts = { weighIns: recent.length, fullDays: food.fullDays }
  if (recent.length < MIN_WEIGH_INS || span < MIN_SPAN_DAYS || food.kcal === null || food.fullDays * 2 < span) {
    return { kcal: formula, sd: FORMULA_SD, own: false, ...counts }
  }
  const { perDay, spread } = line(recent)
  const measured = food.kcal - perDay * KCAL_PER_KG
  const sd = Math.hypot((READING_SD * KCAL_PER_KG) / Math.sqrt(spread), LOGGING_SD)
  const [f, m] = [FORMULA_SD ** -2, sd ** -2]
  return { kcal: (formula * f + measured * m) / (f + m), sd: (f + m) ** -0.5, own: true, ...counts }
}

// ─── What's been eaten lately ───────────────────────────────────

export type Recent = {
  food: FoodAverage
  onTarget: boolean // every day is from the current target, not an older one
}

// The last four weeks, from the current target alone once it has enough days.
export function recentFood({ days, goals, today }: Pick<Inputs, 'days' | 'goals' | 'today'>): Recent & { days: Day[] } {
  const all = between(days, addDays(today, -RECENT_DAYS), addDays(today, -1))
  const since = activeGoalFor(today, goals)?.effectiveFrom ?? today
  const current = all.filter((d) => d.date >= since)
  const food = averageFood(current, goals, today)
  if (food.fullDays >= MIN_RECENT_DAYS) return { food, onTarget: true, days: current }
  return { food: averageFood(all, goals, today), onTarget: false, days: all }
}

// ─── The two lines ──────────────────────────────────────────────

export type TrajectoryPoint = { date: DateKey; plan: number; yours: number | null }

export type Trajectory = {
  points: TrajectoryPoint[] // one a day
  weighIns: Weight[]
  burn: Burn
  driftKg: number | null // how far recent weigh-ins sit above the owner's line
}

// Weight from up to eight weeks back to twelve ahead: on the plan, and on what
// was really eaten. Past days use that day's goal and log, days not fully
// logged use the recent average, and the future carries on as now.
export function trajectory(inputs: Inputs): Trajectory | null {
  const { weights, days, goals, trainingDays, today } = inputs
  const goal = activeGoalFor(today, goals)
  const burn = estimateBurn(inputs)
  const nowKg = currentWeight(weights, today)
  if (!goal || !burn || nowKg === null) return null

  const { food } = recentFood(inputs)
  const usual = food.fullDays >= MIN_RECENT_DAYS ? food.kcal : null
  const weighIns = weightsBetween(weights, addDays(today, -BACK_DAYS), today)
  const start = weighIns[0].date
  const spanned = weighIns.length >= MIN_WEIGH_INS && daysBetween(start, weighIns.at(-1)!.date) >= MIN_SPAN_DAYS
  const startKg = spanned ? line(weighIns).startKg : weighIns[0].kg

  const byDate = new Map(days.map((d) => [d.date, d]))
  // A lighter body burns less, so the lines flatten out over time.
  const perKg = maintenanceKcal(nowKg + 1, trainingDays) - maintenanceKcal(nowKg, trainingDays)
  const next = (kg: number, eaten: number) => kg + (eaten - burn.kcal - perKg * (kg - nowKg)) / KCAL_PER_KG

  const points: TrajectoryPoint[] = []
  let plan = startKg
  let yours = startKg
  const length = daysBetween(start, today) + AHEAD_DAYS
  for (let i = 0; i <= length; i++) {
    const date = addDays(start, i)
    points.push({ date, plan, yours: usual === null ? null : yours })
    const day = byDate.get(date)
    plan = next(plan, (date < today ? activeGoalFor(date, goals) : goal)?.kcal ?? goal.kcal)
    yours = next(yours, day && isFullDay(day, goals, today) ? day.totals.kcal : usual ?? 0)
  }

  const lately = weightsBetween(weighIns, addDays(today, -RECENT_DAYS), today)
  const driftKg = usual === null || lately.length < 2
    ? null
    : mean(lately.map((w) => w.kg - points[daysBetween(start, w.date)].yours!))
  return { points, weighIns, burn, driftKg }
}

// Kilos the target itself would add from here. The aim is to lose slowly, so
// a clear gain means the target is wrong, however well it's followed.
export function plannedGain({ points }: Trajectory, today: DateKey): number {
  return points.at(-1)!.plan - points.find((p) => p.date === today)!.plan
}

// ─── The one thing to improve ───────────────────────────────────

const NEAR = 0.05
const WEEKEND_GAP_KCAL = 200
const round50 = (n: number) => Math.round(n / 50) * 50

export type Opportunity = {
  kind: 'log-more' | 'over' | 'under' | 'on-target'
  daysNeeded: number // for log-more
  kcal: number
  kcalGoal: number
  weekend: { kcal: number; weekdayKcal: number; aim: number } | null // when weekends are most of it
  protein: number
  proteinGoal: number
  proteinLow: boolean
  leftOut: number
}

export function opportunity(inputs: Pick<Inputs, 'days' | 'goals' | 'today'>): Opportunity | null {
  const goal = activeGoalFor(inputs.today, inputs.goals)
  if (!goal) return null
  const { food, onTarget, days } = recentFood(inputs)
  const proteinGoal = proteinOf(goal)
  const result = {
    kcal: food.kcal ?? 0, kcalGoal: goal.kcal, protein: food.protein ?? 0, proteinGoal,
    daysNeeded: 0, weekend: null, leftOut: food.leftOut,
    proteinLow: (food.protein ?? 0) < proteinGoal * 0.9,
  }
  if (!onTarget) {
    const done = averageFood(days.filter((d) => d.date >= goal.effectiveFrom), inputs.goals, inputs.today).fullDays
    return { ...result, kind: 'log-more', daysNeeded: MIN_RECENT_DAYS - done }
  }
  const off = result.kcal / goal.kcal - 1
  if (Math.abs(off) <= NEAR) return { ...result, kind: 'on-target' }
  if (off < 0) return { ...result, kind: 'under' }

  const isWeekend = (d: Day) => parseKey(d.date).getDay() % 6 === 0
  const ends = averageFood(days.filter(isWeekend), inputs.goals, inputs.today)
  const weekdays = averageFood(days.filter((d) => !isWeekend(d)), inputs.goals, inputs.today)
  if (ends.fullDays >= 2 && weekdays.fullDays >= 4 && ends.kcal! - weekdays.kcal! >= WEEKEND_GAP_KCAL) {
    // What would average out over the week, but never below the target itself:
    // eating less than planned to make up for weekdays isn't realistic.
    const aim = round50(Math.max(goal.kcal, (7 * goal.kcal - 5 * weekdays.kcal!) / 2))
    const closes = (2 * (ends.kcal! - aim)) / (7 * (result.kcal - goal.kcal))
    if (closes >= 0.5) {
      return { ...result, kind: 'over', weekend: { kcal: ends.kcal!, weekdayKcal: weekdays.kcal!, aim } }
    }
  }
  return { ...result, kind: 'over' }
}
