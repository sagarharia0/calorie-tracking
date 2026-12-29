import {
  collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, setDoc, type Unsubscribe,
} from 'firebase/firestore'
import { db } from '../firebase'
import type { CardioWorkout, StrengthWorkout, Workout } from '../../types/firestore'
import { settleWrite } from './settleWrite'

const workoutsCol = (uid: string) => collection(db, 'users', uid, 'workouts')

export const newWorkoutId = (uid: string): string => doc(workoutsCol(uid)).id

export async function saveWorkout(
  uid: string,
  id: string,
  data: Omit<StrengthWorkout, 'id'> | Omit<CardioWorkout, 'id'>,
): Promise<void> {
  await settleWrite(setDoc(doc(workoutsCol(uid), id), data))
}

export async function deleteWorkout(uid: string, id: string): Promise<void> {
  await settleWrite(deleteDoc(doc(workoutsCol(uid), id)))
}

// Newest first. 300 is well over a year at four sessions a week.
export function subscribeToWorkouts(
  uid: string,
  cb: (workouts: Workout[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(workoutsCol(uid), orderBy('startedAt', 'desc'), limit(300)),
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as Workout), id: d.id }))),
    onError,
  )
}
