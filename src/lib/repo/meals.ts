import {
  collection, doc, getDoc, getDocs, query, orderBy,
  onSnapshot, writeBatch, increment, type Unsubscribe, type WriteBatch,
} from 'firebase/firestore'
import { db } from '../firebase'
import { settleWrite } from './settleWrite'
import { G_PER_UNIT } from '../macros'
import { stockChanges } from '../pantry/eating'
import type { Meal, MealItem, DateKey } from '../../types/firestore'

const mealsCol = (uid: string, dateKey: DateKey) =>
  collection(db, 'users', uid, 'days', dateKey, 'meals')

const mealRef = (uid: string, dateKey: DateKey, id: string) =>
  doc(db, 'users', uid, 'days', dateKey, 'meals', id)

const dayRef = (uid: string, dateKey: DateKey) => doc(db, 'users', uid, 'days', dateKey)

export async function listMeals(uid: string, dateKey: DateKey): Promise<Meal[]> {
  const snap = await getDocs(query(mealsCol(uid, dateKey), orderBy('time')))
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Meal, 'id'>) }))
}

// Keeps "What I have in" in step with a meal, in the same all-or-nothing batch.
// An increment is right offline and across devices. It's a merge so that an
// item removed on another device can't cause the meal itself to be rejected.
function adjustStock(batch: WriteBatch, uid: string, before: MealItem[], after: MealItem[]) {
  for (const [id, change] of stockChanges(before, after)) {
    batch.set(doc(db, 'users', uid, 'pantry', id), { left: increment(change) }, { merge: true })
  }
}

// Adds a meal, bumps the cached day totals and reduces stock atomically.
// The day is merged rather than read first, so this works offline and
// creates the day doc when it's missing.
export async function addMeal(
  uid: string,
  dateKey: DateKey,
  data: Omit<Meal, 'id'>,
): Promise<string> {
  const newMealRef = doc(mealsCol(uid, dateKey))
  const alcohol_g = data.alcohol_g ?? 0
  const batch = writeBatch(db)
  batch.set(newMealRef, data)
  adjustStock(batch, uid, [], data.items)
  batch.set(
    dayRef(uid, dateKey),
    {
      date: dateKey,
      totals: {
        kcal: increment(data.kcal),
        c_g: increment(data.c_g),
        p_g: increment(data.p_g),
        f_g: increment(data.f_g),
        alcohol_g: increment(alcohol_g),
        units: increment(alcohol_g / G_PER_UNIT),
        mealCount: increment(1),
      },
    },
    { merge: true },
  )
  await settleWrite(batch.commit())
  return newMealRef.id
}

export async function getMeal(
  uid: string,
  dateKey: DateKey,
  id: string,
): Promise<Meal | null> {
  const snap = await getDoc(mealRef(uid, dateKey, id))
  if (!snap.exists()) return null
  return { id: snap.id, ...(snap.data() as Omit<Meal, 'id'>) }
}

// Edit an existing meal: writes the new meal payload and applies the macro
// delta to the cached day totals atomically. Reads the old meal first so the
// delta is computed without trusting the caller — safer than passing the diff
// in from the form.
export async function updateMeal(
  uid: string,
  dateKey: DateKey,
  id: string,
  next: Omit<Meal, 'id'>,
): Promise<void> {
  const ref = mealRef(uid, dateKey, id)
  const snap = await getDoc(ref)
  if (!snap.exists()) throw new Error('Meal not found')
  const prev = snap.data() as Omit<Meal, 'id'>
  const prevAlcohol = prev.alcohol_g ?? 0
  const nextAlcohol = next.alcohol_g ?? 0
  const batch = writeBatch(db)
  batch.set(ref, next)
  adjustStock(batch, uid, prev.items, next.items)
  batch.update(dayRef(uid, dateKey), {
    'totals.kcal': increment(next.kcal - prev.kcal),
    'totals.c_g': increment(next.c_g - prev.c_g),
    'totals.p_g': increment(next.p_g - prev.p_g),
    'totals.f_g': increment(next.f_g - prev.f_g),
    'totals.alcohol_g': increment(nextAlcohol - prevAlcohol),
    'totals.units': increment((nextAlcohol - prevAlcohol) / G_PER_UNIT),
  })
  await settleWrite(batch.commit())
}

// `known` is the meal as saved, when the caller has it. It skips a read that
// can stall on a poor signal.
export async function deleteMeal(
  uid: string,
  dateKey: DateKey,
  id: string,
  known?: Omit<Meal, 'id'>,
): Promise<void> {
  const ref = mealRef(uid, dateKey, id)
  const m = known ?? ((await getDoc(ref)).data() as Omit<Meal, 'id'> | undefined)
  if (!m) return
  const alcohol_g = m.alcohol_g ?? 0
  const batch = writeBatch(db)
  batch.delete(ref)
  adjustStock(batch, uid, m.items, [])
  batch.update(dayRef(uid, dateKey), {
    'totals.kcal': increment(-m.kcal),
    'totals.c_g': increment(-m.c_g),
    'totals.p_g': increment(-m.p_g),
    'totals.f_g': increment(-m.f_g),
    'totals.alcohol_g': increment(-alcohol_g),
    'totals.units': increment(-alcohol_g / G_PER_UNIT),
    'totals.mealCount': increment(-1),
  })
  await settleWrite(batch.commit())
}

export function subscribeToMeals(
  uid: string, dateKey: DateKey, cb: (meals: Meal[]) => void,
): Unsubscribe {
  return onSnapshot(query(mealsCol(uid, dateKey), orderBy('time')), (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Meal, 'id'>) })))
  })
}
