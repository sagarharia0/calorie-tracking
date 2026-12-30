import {
  collection, doc, getDoc, setDoc, updateDoc, onSnapshot, orderBy, query, where, type DocumentData, type Unsubscribe,
} from 'firebase/firestore'
import { db } from '../firebase'
import {
  type Day, type DayTotals, type DateKey, ZERO_TOTALS,
} from '../../types/firestore'

const dayRef = (uid: string, dateKey: DateKey) => doc(db, 'users', uid, 'days', dateKey)

// Days created by logging a meal have no labelIds until one is applied.
const toDay = (id: string, data: DocumentData): Day => ({
  labelIds: [],
  ...(data as Omit<Day, 'id' | 'labelIds'> & { labelIds?: string[] }),
  id,
})

export async function getDay(uid: string, dateKey: DateKey): Promise<Day | null> {
  const snap = await getDoc(dayRef(uid, dateKey))
  if (!snap.exists()) return null
  return toDay(snap.id, snap.data())
}

// Create the day doc if missing. Safe to call repeatedly.
export async function ensureDay(uid: string, dateKey: DateKey): Promise<void> {
  const ref = dayRef(uid, dateKey)
  const snap = await getDoc(ref)
  if (snap.exists()) return
  await setDoc(ref, {
    date: dateKey,
    labelIds: [],
    totals: ZERO_TOTALS,
  })
}

export async function setDayTotals(uid: string, dateKey: DateKey, totals: DayTotals): Promise<void> {
  await updateDoc(dayRef(uid, dateKey), { totals })
}

export async function setDayLabels(uid: string, dateKey: DateKey, labelIds: string[]): Promise<void> {
  await updateDoc(dayRef(uid, dateKey), { labelIds })
}

export function subscribeToDay(
  uid: string, dateKey: DateKey, cb: (day: Day | null) => void,
): Unsubscribe {
  return onSnapshot(dayRef(uid, dateKey), (snap) => {
    cb(snap.exists() ? toDay(snap.id, snap.data()) : null)
  })
}

// Every day from a date onwards, oldest first. Days nothing was logged on are missing.
export function subscribeToDays(
  uid: string, from: DateKey, cb: (days: Day[]) => void, onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'users', uid, 'days'), where('date', '>=', from), orderBy('date')),
    (snap) => cb(snap.docs.map((d) => toDay(d.id, d.data()))),
    onError,
  )
}
