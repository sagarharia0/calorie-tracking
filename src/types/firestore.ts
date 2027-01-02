import type { Timestamp } from 'firebase/firestore'
import type { SwapGroup } from '../lib/training/plan'

// ─── Shared ─────────────────────────────────────────────────────

export type Macros = { c_g: number; p_g: number; f_g: number }

export type DateKey = string // 'YYYY-MM-DD'

// ─── User ───────────────────────────────────────────────────────

// Dietary preference. Filters LLM-generated suggestions (swap, suggestFoods,
// insightSummary). undefined = no restriction. Filters "flesh-only" — i.e.
// vegetarian excludes meat/poultry/fish as primary ingredients but tolerates
// trace gelatin/rennet/anchovies in condiments. See functions prompt code.
export type Diet = 'vegetarian' | 'vegan' | 'pescatarian'

export type User = {
  email: string | null
  displayName: string | null
  photoURL: string | null
  createdAt: Timestamp
  diet?: Diet
}

// ─── Goal (period-based, time-series) ───────────────────────────

export type Goal = {
  id: string
  effectiveFrom: DateKey
  kcal: number
  carbsPct: number
  proteinPct: number
  fatPct: number
  weeklyUnitsTarget?: number // optional alcohol target; NHS default 14
  suggested?: boolean // accepted from a suggestion, rather than typed in
  createdAt?: Timestamp // missing on older goals; settles two goals from the same day
}

// ─── Body weight ────────────────────────────────────────────────

// One a day, stored under its date, so weighing again replaces it.
export type Weight = { date: DateKey; kg: number }

// ─── Label ──────────────────────────────────────────────────────

export type LabelColor = 'blue' | 'green' | 'amber' | 'rose' | 'slate'

export type Label = {
  id: string
  name: string
  icon: string // matches IconName from design but stored loose
  color: LabelColor
  archived?: boolean
}

// ─── Day ────────────────────────────────────────────────────────

export type DayTotals = {
  kcal: number
  c_g: number
  p_g: number
  f_g: number
  alcohol_g: number
  units: number
  mealCount: number
}

export type Day = {
  id: DateKey
  date: DateKey
  labelIds: string[]
  totals: DayTotals
}

export const ZERO_TOTALS: DayTotals = {
  kcal: 0, c_g: 0, p_g: 0, f_g: 0, alcohol_g: 0, units: 0, mealCount: 0,
}

// ─── Meal ───────────────────────────────────────────────────────

export type MealType = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack' | 'Drink'

export type AmountUnit = 'g' | 'ml' | 'serving'

export type MealItem = {
  name: string
  foodId?: string
  pantryId?: string // eaten from "What I have in"
  pantryAmount?: number // whole g or ml taken from its stock
  pantryFoodId?: string // its saved food; unlike foodId, a rename doesn't clear it
  barcode?: string
  amount: number
  unit: AmountUnit
  kcal: number
  c_g: number
  p_g: number
  f_g: number
  alcohol_g?: number
  units?: number // UK alcohol units, for alcoholic items only
}

export type Meal = {
  id: string
  type: MealType
  time: Timestamp
  kcal: number
  c_g: number
  p_g: number
  f_g: number
  alcohol_g?: number
  items: MealItem[]
}

// ─── Food ───────────────────────────────────────────────────────

export type FoodKind = 'ingredient' | 'meal'

export type FoodSource = 'barcode' | 'manual' | 'cofid' | 'llm-suggested'

export type FoodPer100g = {
  kcal: number
  c_g: number
  p_g: number
  f_g: number
  alcohol_g?: number
}

export type GoodFoodMeta = {
  markedBy: 'ai' | 'user'
  pinned: boolean
  whyTags: string[]
  addedAt: Timestamp
}

export type Food = {
  id: string
  name: string
  brand?: string
  barcode?: string
  per100g: FoodPer100g
  abv?: number // % alcohol by volume; for liquids only
  defaultServing?: { qty: number; unit: AmountUnit }
  kind: FoodKind
  source: FoodSource
  estimated?: boolean // nutrition is Claude's estimate, not from a label or database
  useCount: number
  lastUsedAt: Timestamp
  goodFood?: GoodFoodMeta
}

// ─── Pantry (what I have in) ────────────────────────────────────

// One bought product. Kept once finished, as a record of what was bought and
// for how much; the list shows only items with something left.
export type PantryItem = {
  id: string
  name: string
  foodId: string
  per100g: FoodPer100g // copy, in case the saved food is deleted
  estimated?: boolean
  bought: number // whole g or ml across all packs
  left: number // whole g or ml; changed only by increments, in src/lib/repo/meals.ts
  packSize: number
  portion: number // usual amount for one sitting
  unit: 'g' | 'ml'
  pricePence?: number // paid for all packs
  suits: Diet[] // diets it fits, so suggestions respect the preference
  boughtOn: DateKey
  addedAt: Timestamp
}

// ─── Workout ────────────────────────────────────────────────────

export type PlanDayId = 'A' | 'B' | 'C'

export type WorkoutSet = { kg: number; reps: number }

// "How many more could you have done?" after an exercise's last set.
export type RepsLeft = '0' | '1-2' | '3-4' | '5+'

export type WorkoutExercise = {
  exerciseId: string // catalogue id, or `custom:<name>` for anything else
  name: string
  sets: WorkoutSet[] // completed sets only; can be empty if it hurt
  plannedSets?: number // from the plan, so missing on own workouts and older ones
  repsLeft?: RepsLeft
  hurt?: boolean // stopped because of pain, so it's never scored
  hurtAtKg?: number // the weight for the next set when it hurt
  pausedPartWay?: boolean // some sets were done at the usual weight, before it was paused
  paused?: boolean // lighter because of an injury: not scored, and doesn't set targets
}

type WorkoutBase = {
  id: string
  date: DateKey
  name: string
  startedAt: Timestamp
}

export type StrengthWorkout = WorkoutBase & {
  kind: 'strength'
  planDay?: PlanDayId
  finishedAt: Timestamp // same as startedAt when the length isn't known
  exercises: WorkoutExercise[]
  plannedSets?: number // the whole plan day, including exercises that were skipped
  easy?: boolean // meant to be light: ill, tired or coming back
}

export type CardioWorkout = WorkoutBase & {
  kind: 'cardio'
  minutes: number
  distanceKm?: number
}

export type Workout = StrengthWorkout | CardioWorkout

// ─── Injury ─────────────────────────────────────────────────────

export type BodyArea =
  | 'neck' | 'shoulder' | 'chest' | 'upper-back' | 'lower-back' | 'elbow' | 'wrist'
  | 'hip' | 'thigh' | 'knee' | 'ankle'

// Health data: never log it or send it to Claude.
export type InjuryArea = {
  area: BodyArea
  severity: 'mild' | 'bad'
  movements: SwapGroup[] // the ones that hurt
  warning?: boolean // has a sign that needs a professional
}

export type Injury = InjuryArea & {
  id: string
  startedOn: DateKey
  betterAt?: Timestamp // missing while it still hurts
}
