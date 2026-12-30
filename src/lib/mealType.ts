import type { MealType } from '../types/firestore'

// Time of day → most likely meal type.
export function defaultMealTypeForNow(): MealType {
  const h = new Date().getHours()
  if (h >= 5 && h < 11) return 'Breakfast'
  if (h >= 11 && h < 15) return 'Lunch'
  if (h >= 17 && h < 21) return 'Dinner'
  return 'Snack'
}
