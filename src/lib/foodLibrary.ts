import type { AmountUnit, Food, FoodPer100g } from '../types/firestore'

// Pure helpers over the user's saved foods: matching, search and scaling.
// A personal library is small enough to hold in memory, which allows the
// any-word and typo-tolerant matching Firestore queries can't do.

type Macros4 = { kcal: number; c_g: number; p_g: number; f_g: number }
type Identity = { name: string; barcode?: string }

export const words = (s: string): string[] =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

const nameKey = (s: string) => words(s).join(' ')

// The same product can be reported as UPC-A (12 digits) or EAN-13 (leading 0).
const barcodeKey = (s: string) => s.replace(/^0+/, '')

// AI-suggested foods keep absolute per-serving values in `per100g`.
export const isPerServing = (f: Pick<Food, 'defaultServing'>) =>
  f.defaultServing?.unit === 'serving'

// A just-written food has a null lastUsedAt until the server confirms it.
const lastUsed = (f: Food) =>
  (f.lastUsedAt as Food['lastUsedAt'] | null)?.toMillis() ?? Number.MAX_SAFE_INTEGER

const newestFirst = (foods: Food[]) => [...foods].sort((a, b) => lastUsed(b) - lastUsed(a))

function isSameFood(a: Identity, b: Identity): boolean {
  if (a.barcode && b.barcode) return barcodeKey(a.barcode) === barcodeKey(b.barcode)
  const key = nameKey(a.name)
  return key !== '' && key === nameKey(b.name)
}

export function findByBarcode(foods: Food[], barcode: string): Food | undefined {
  const key = barcodeKey(barcode)
  return newestFirst(foods).find(
    (f) => !isPerServing(f) && f.barcode && barcodeKey(f.barcode) === key,
  )
}

// The saved food a weighed/measured entry refers to. Barcode wins over name.
export function findSavedFood(foods: Food[], entry: Identity): Food | undefined {
  return (
    (entry.barcode ? findByBarcode(foods, entry.barcode) : undefined) ??
    newestFirst(foods).find((f) => !isPerServing(f) && isSameFood(f, entry))
  )
}

// Hides repeats of the same food, keeping the most recently used.
export function uniqueFoods(foods: Food[]): Food[] {
  const kept: Food[] = []
  for (const f of newestFirst(foods)) {
    if (!kept.some((k) => isPerServing(k) === isPerServing(f) && isSameFood(k, f))) kept.push(f)
  }
  return kept
}

// Counts a swapped pair of neighbouring letters as one typo.
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[a.length][b.length]
}

function wordScore(term: string, word: string): number {
  if (word === term) return 4
  if (word.startsWith(term)) return 3
  if (word.includes(term)) return 2
  const allowed = term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0
  if (allowed === 0) return 0
  // Also compare the start of the word, so typos match while still typing.
  const typo =
    editDistance(term, word) <= allowed ||
    editDistance(term, word.slice(0, term.length)) <= allowed
  return typo ? 1 : 0
}

// Every term must match some word, in any order. Best match first, then most used.
// An empty query returns the most recent foods.
export function searchFoods(foods: Food[], query: string, n: number): Food[] {
  const unique = uniqueFoods(foods)
  const terms = words(query)
  if (terms.length === 0) return query.trim() ? [] : unique.slice(0, n)
  return unique
    .map((food) => {
      const target = words(`${food.brand ?? ''} ${food.name}`)
      const scores = terms.map((t) => Math.max(0, ...target.map((w) => wordScore(t, w))))
      return { food, score: scores.includes(0) ? 0 : scores.reduce((a, b) => a + b, 0) }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.food.useCount - a.food.useCount)
    .slice(0, n)
    .map((r) => r.food)
}

export const scale = (p: FoodPer100g, factor: number): Macros4 => ({
  kcal: Math.round(p.kcal * factor),
  c_g: Math.round(p.c_g * factor),
  p_g: Math.round(p.p_g * factor),
  f_g: Math.round(p.f_g * factor),
})

// Portion and macros for a picked food. An amount already typed is kept only
// if its unit makes sense for the food: grams can't scale a per-serving food.
export function portionFor(
  food: Food,
  typed: { amount: number; unit: AmountUnit },
): Macros4 & { amount: number; unit: AmountUnit } {
  const perServing = isPerServing(food)
  const keep = typed.amount > 0 && (typed.unit === 'serving') === perServing
  const amount = keep
    ? typed.amount
    : perServing
      ? 1
      : food.defaultServing?.qty || 100
  const unit = keep ? typed.unit : (food.defaultServing?.unit ?? 'g')
  return { amount, unit, ...scale(food.per100g, perServing ? amount : amount / 100) }
}

// True when an entry is just the saved food at this amount, so nothing was
// corrected. Avoids rewriting accurate values with rounded ones.
export function matchesSaved(food: Food, amount: number, entry: Macros4): boolean {
  const s = scale(food.per100g, amount / 100)
  return (
    s.kcal === entry.kcal && s.c_g === entry.c_g && s.p_g === entry.p_g && s.f_g === entry.f_g
  )
}
