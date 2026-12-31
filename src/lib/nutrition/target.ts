import { addDays } from '../dateKey'
import { gramsFromGoal } from '../macros'
import { WEEKLY_GOAL } from '../training/progress'
import type { DateKey, Goal, Workout } from '../../types/firestore'

// The aim is fixed: build muscle first, lose fat second. That means plenty of
// protein and only a small calorie deficit.

export const PROTEIN_G_PER_KG = 1.8 // a little over the 1.6 where the benefit levels off, as there's a deficit
const DEFICIT = 0.1
const LOWEST_SHARE = 0.85 // never suggest less than this much of what's burned
const FAT_PCT = 30

export const SOURCES = [
  {
    title: 'Calories: UK Scientific Advisory Committee on Nutrition, energy report (2011)',
    url: 'https://www.gov.uk/government/publications/sacn-dietary-reference-values-for-energy',
  },
  {
    title: 'Protein: Morton and others, review of 49 studies (2018)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/28698222/',
  },
  {
    title: 'Small deficit: Murphy and Koehler, review of dieting while lifting (2022)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/34623696/',
  },
  {
    title: 'Pace of loss: Garthe and others, trial in athletes (2011)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/21558571/',
  },
]

export type Split = Pick<Goal, 'kcal' | 'carbsPct' | 'proteinPct' | 'fatPct'>

const to50 = (n: number) => Math.round(n / 50) * 50

// Calories burned at rest, from weight alone: SACN table 19 (Henry, ages 30–60),
// halfway between the equations for men and women as the app asks for neither.
const atRest = (kg: number) => 12 * kg + 643.5

// SACN's figure for less active adults, plus table 13's 0.15 for five
// half-hours of moderate activity. An hour of lifting is about half rest.
const activityLevel = (trainingDays: number) => 1.49 + 0.03 * Math.min(7, trainingDays)

export const maintenanceKcal = (kg: number, trainingDays: number): number =>
  atRest(kg) * activityLevel(trainingDays)

export const lowestKcal = (kg: number, trainingDays: number): number =>
  Math.ceil((maintenanceKcal(kg, trainingDays) * LOWEST_SHARE) / 50) * 50

export const proteinOf = (s: Split): number =>
  gramsFromGoal(s.kcal, s.carbsPct, s.proteinPct, s.fatPct).p_g

// Goals store whole percentages, so protein rounds up. Carbs take what's left.
function split(kcal: number, proteinG: number, fatPct: number): Split {
  const proteinPct = Math.min(100 - fatPct, Math.ceil((proteinG * 400) / kcal))
  return { kcal, proteinPct, fatPct, carbsPct: 100 - fatPct - proteinPct }
}

// A small deficit from what's burned.
export const targetKcal = (burned: number): number => to50(burned * (1 - DEFICIT))

export function startingTarget(kg: number, burned: number): Split {
  return split(targetKcal(burned), kg * PROTEIN_G_PER_KG, FAT_PCT)
}

// Same protein and share of fat, different calories.
export const withKcal = (goal: Split, kcal: number): Split => split(kcal, proteinOf(goal), goal.fatPct)

// Within this is the same target, as the estimates aren't that exact.
export const TOLERANCE_KCAL = 100

// More protein than suggested is fine.
export const isClose = (goal: Split, suggested: Split): boolean =>
  Math.abs(goal.kcal - suggested.kcal) <= TOLERANCE_KCAL && proteinOf(goal) >= proteinOf(suggested) * 0.9

const WEEKS = 4

// Days trained in a typical week lately, or the plan until there's a month to go on.
export function trainingDays(workouts: Workout[], today: DateKey): { perWeek: number; fromPlan: boolean } {
  const from = addDays(today, -7 * WEEKS)
  if (!workouts.some((w) => w.date <= from)) {
    return { perWeek: WEEKLY_GOAL.gym + WEEKLY_GOAL.cardio, fromPlan: true }
  }
  const dates = new Set(workouts.map((w) => w.date).filter((d) => d > from && d <= today))
  return { perWeek: Math.round(dates.size / WEEKS), fromPlan: false }
}
