import {
  collection, deleteDoc, doc, onSnapshot, query, where, writeBatch,
  type Unsubscribe,
} from 'firebase/firestore'
import { db } from '../firebase'
import type { PantryItem } from '../../types/firestore'
import type { PurchasePlan } from '../pantry/purchase'
import { updateFood } from './foods'
import { settleWrite } from './settleWrite'

const pantryCol = (uid: string) => collection(db, 'users', uid, 'pantry')
const itemRef = (uid: string, id: string) => doc(db, 'users', uid, 'pantry', id)

// Everything with some left.
export function subscribeToPantry(
  uid: string,
  cb: (items: PantryItem[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(pantryCol(uid), where('left', '>', 0)),
    (snap) =>
      cb(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PantryItem, 'id'>) }))
          // Deleting a meal after its item was removed leaves only an amount.
          .filter((i) => i.name),
      ),
    onError,
  )
}

// Items and the foods they need are saved together. Everything is queued on this
// phone before the first await, so callers can treat it as saved straight away.
export async function savePurchase(uid: string, plan: PurchasePlan): Promise<void> {
  const batch = writeBatch(db)
  for (const { id, food } of plan.foods) batch.set(doc(db, 'users', uid, 'foods', id), food)
  for (const { id, item } of plan.items) batch.set(itemRef(uid, id), item)
  const saved = settleWrite(batch.commit())
  // Separate, as a food deleted on another device would reject the whole batch.
  const corrected = plan.corrections.map((c) =>
    settleWrite(updateFood(uid, c.id, c.changes)).catch(() => {}),
  )
  await saved
  await Promise.all(corrected)
}

export const removeItem = (uid: string, id: string): Promise<void> =>
  settleWrite(deleteDoc(itemRef(uid, id)))
