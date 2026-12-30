import {
  collection, deleteDoc, doc, onSnapshot, orderBy, query, setDoc, writeBatch, type Unsubscribe,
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

const BATCH_SIZE = 400 // Firestore allows 500 writes at once

// Batches are all handed over together, so an import works offline too.
async function inBatches<T>(items: T[], add: (batch: ReturnType<typeof writeBatch>, item: T) => void) {
  const commits: Promise<void>[] = []
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = writeBatch(db)
    items.slice(i, i + BATCH_SIZE).forEach((item) => add(batch, item))
    commits.push(batch.commit())
  }
  await settleWrite(Promise.all(commits))
}

export const saveWorkouts = (uid: string, workouts: StrengthWorkout[]): Promise<void> =>
  inBatches(workouts, (batch, { id, ...data }) => batch.set(doc(workoutsCol(uid), id), data))

export const deleteWorkouts = (uid: string, ids: string[]): Promise<void> =>
  inBatches(ids, (batch, id) => batch.delete(doc(workoutsCol(uid), id)))

// Newest first, and all of them: progress charts need the full history, and an
// import can add years of it. Reopening reads from the offline cache.
export function subscribeToWorkouts(
  uid: string,
  cb: (workouts: Workout[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(workoutsCol(uid), orderBy('startedAt', 'desc')),
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as Workout), id: d.id }))),
    onError,
  )
}
