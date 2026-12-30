import {
  collection, doc, setDoc, deleteDoc, getDoc, getDocs, updateDoc, query, orderBy,
  onSnapshot, serverTimestamp, deleteField, increment, type Unsubscribe,
} from 'firebase/firestore'
import { db } from '../firebase'
import type { Food, GoodFoodMeta } from '../../types/firestore'

const foodsCol = (uid: string) => collection(db, 'users', uid, 'foods')
const foodRef = (uid: string, id: string) => doc(db, 'users', uid, 'foods', id)

export async function getFood(uid: string, id: string): Promise<Food | null> {
  const snap = await getDoc(foodRef(uid, id))
  if (!snap.exists()) return null
  return { id: snap.id, ...(snap.data() as Omit<Food, 'id'>) }
}

export async function listFoods(uid: string): Promise<Food[]> {
  const snap = await getDocs(foodsCol(uid))
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Food, 'id'>) }))
}

export function subscribeToFoods(
  uid: string,
  cb: (foods: Food[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    foodsCol(uid),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Food, 'id'>) }))),
    onError,
  )
}

export const newFoodId = (uid: string): string => doc(foodsCol(uid)).id

// `id` lets callers link the food before the write is confirmed.
export async function addFood(
  uid: string,
  data: Omit<Food, 'id'>,
  id: string = newFoodId(uid),
): Promise<string> {
  await setDoc(foodRef(uid, id), { ...data, lastUsedAt: serverTimestamp() })
  return id
}

export async function deleteFood(uid: string, id: string): Promise<void> {
  await deleteDoc(foodRef(uid, id))
}

export async function updateFood(
  uid: string,
  id: string,
  changes: Partial<Pick<Food, 'per100g' | 'estimated'>>,
): Promise<void> {
  await updateDoc(foodRef(uid, id), changes)
}

// Bump useCount and lastUsedAt — call when this food gets logged into a meal.
// `changes` carries any corrections made while logging it.
export async function bumpFoodUse(
  uid: string,
  id: string,
  changes: Partial<Pick<Food, 'name' | 'barcode' | 'per100g' | 'estimated'>> = {},
): Promise<void> {
  await updateDoc(foodRef(uid, id), {
    ...changes,
    useCount: increment(1),
    lastUsedAt: serverTimestamp(),
  })
}

// ─── Good Foods ────────────────────────────────────────────────

// Add or replace the goodFood meta on an existing food. Pinned defaults false.
export async function markFoodAsGood(
  uid: string,
  id: string,
  opts: { markedBy: GoodFoodMeta['markedBy']; whyTags?: string[]; pinned?: boolean },
): Promise<void> {
  await updateDoc(foodRef(uid, id), {
    goodFood: {
      markedBy: opts.markedBy,
      pinned: opts.pinned ?? false,
      whyTags: opts.whyTags ?? [],
      addedAt: serverTimestamp(),
    },
  })
}

// Strip the goodFood field. Filter queries (`orderBy('goodFood.addedAt')`)
// will then exclude this food.
export async function unmarkFoodAsGood(uid: string, id: string): Promise<void> {
  await updateDoc(foodRef(uid, id), { goodFood: deleteField() })
}

export async function setGoodFoodPinned(uid: string, id: string, pinned: boolean): Promise<void> {
  await updateDoc(foodRef(uid, id), { 'goodFood.pinned': pinned })
}

// Live subscribe to all good foods, newest-first by addedAt. Pinned-first
// ordering happens client-side (Firestore can't combine two orderBys here
// without a composite index — and `pinned` is a low-cardinality bool, so
// client sort is fine).
export function subscribeToGoodFoods(
  uid: string,
  cb: (foods: Food[]) => void,
): Unsubscribe {
  const q = query(foodsCol(uid), orderBy('goodFood.addedAt', 'desc'))
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Food, 'id'>) })))
  })
}
