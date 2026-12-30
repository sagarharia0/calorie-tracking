import type { Timestamp } from 'firebase/firestore'
import type { DateKey, Diet, Food, Meal, MealItem, MealType, PantryItem } from '../../types/firestore'
import { scale } from '../foodLibrary'

export const oldestFirst = (items: PantryItem[]): PantryItem[] =>
  [...items].sort(
    (a, b) => a.boughtOn.localeCompare(b.boughtOn) || a.name.localeCompare(b.name),
  )

// The one item to suggest finishing next: the oldest that fits the diet.
// Nothing is suggested when everything was bought today.
export function eatNext(
  items: PantryItem[],
  diet: Diet | undefined,
  today: DateKey,
): PantryItem | undefined {
  return oldestFirst(items).find((i) => i.boughtOn < today && (!diet || i.suits.includes(diet)))
}

// The usual amount, or whatever is left when that's less.
export function nextPortion(item: PantryItem, food: Food | undefined): number {
  const serving = food?.defaultServing
  const usual = serving?.unit === item.unit && serving.qty > 0 ? serving.qty : item.portion
  return Math.min(item.left, Math.max(1, Math.round(usual)))
}

export const isEstimated = (item: PantryItem, food: Food | undefined): boolean =>
  !!(food ?? item).estimated

// Uses the saved food's current nutrition, so corrections to it count.
export function mealFor(
  item: PantryItem,
  food: Food | undefined,
  amount: number,
  type: MealType,
  time: Timestamp,
): Omit<Meal, 'id'> {
  const macros = scale((food ?? item).per100g, amount / 100)
  return {
    type,
    time,
    ...macros,
    items: [{ name: item.name, foodId: item.foodId, pantryId: item.id, pantryAmount: amount, pantryFoodId: item.foodId, amount, unit: item.unit, ...macros }],
  }
}

// How much to add back to (or take from) each pantry item when a meal's items
// change. Pass no `before` for a new meal and no `after` for a deleted one.
export function stockChanges(before: MealItem[], after: MealItem[]): Map<string, number> {
  const changes = new Map<string, number>()
  const count = (items: MealItem[], sign: number) => {
    for (const { pantryId, pantryAmount = 0 } of items) {
      if (!pantryId) continue
      changes.set(pantryId, (changes.get(pantryId) ?? 0) + sign * pantryAmount)
    }
  }
  count(before, 1)
  count(after, -1)
  return new Map([...changes].filter(([, change]) => change !== 0))
}
