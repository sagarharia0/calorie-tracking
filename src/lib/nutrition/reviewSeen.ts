import type { DateKey } from '../../types/firestore'

// Which two-week review was last opened on this phone, so Today stops mentioning it.
const key = (uid: string) => `macro:reviewSeen:${uid}`

export const reviewSeen = (uid: string): DateKey | null => localStorage.getItem(key(uid))
export const markReviewSeen = (uid: string, periodEnd: DateKey): void =>
  localStorage.setItem(key(uid), periodEnd)
