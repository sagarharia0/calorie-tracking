import { collection, deleteDoc, doc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore'
import { db } from '../firebase'
import type { Injury } from '../../types/firestore'
import { settleWrite } from './settleWrite'

const injuriesCol = (uid: string) => collection(db, 'users', uid, 'injuries')

export const newInjuryId = (uid: string): string => doc(injuriesCol(uid)).id

export const saveInjury = (uid: string, { id, ...data }: Injury): Promise<void> =>
  settleWrite(setDoc(doc(injuriesCol(uid), id), data))

export const deleteInjury = (uid: string, id: string): Promise<void> =>
  settleWrite(deleteDoc(doc(injuriesCol(uid), id)))

// Oldest first, including ones that got better.
export function subscribeToInjuries(
  uid: string, cb: (injuries: Injury[]) => void, onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    injuriesCol(uid),
    (snap) => cb(
      snap.docs.map((d) => ({ ...(d.data() as Injury), id: d.id }))
        .sort((a, b) => a.startedOn.localeCompare(b.startedOn)),
    ),
    onError,
  )
}
