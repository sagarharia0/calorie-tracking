import {
  collection, deleteDoc, doc, onSnapshot, orderBy, query, setDoc, type Unsubscribe,
} from 'firebase/firestore'
import { db } from '../firebase'
import type { DateKey, Weight } from '../../types/firestore'
import { settleWrite } from './settleWrite'

const weightsCol = (uid: string) => collection(db, 'users', uid, 'weights')

export const saveWeight = (uid: string, weight: Weight): Promise<void> =>
  settleWrite(setDoc(doc(weightsCol(uid), weight.date), weight))

export const deleteWeight = (uid: string, date: DateKey): Promise<void> =>
  settleWrite(deleteDoc(doc(weightsCol(uid), date)))

// Oldest first.
export function subscribeToWeights(
  uid: string, cb: (weights: Weight[]) => void, onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(weightsCol(uid), orderBy('date')),
    (snap) => cb(snap.docs.map((d) => d.data() as Weight)),
    onError,
  )
}
