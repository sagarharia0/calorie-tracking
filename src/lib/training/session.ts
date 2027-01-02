import type { Injury, PlanDayId, RepsLeft, StrengthWorkout, Workout, WorkoutExercise, WorkoutSet } from '../../types/firestore'
import { Timestamp } from 'firebase/firestore'
import { dateKey, todayKey } from '../dateKey'
import { EXERCISES, getExercise, type PlanDay } from './plan'
import { adjustDay, replacementFor, statusFor } from './injuries'
import { targetFor } from './injuryTarget'
import { lastSetsFor } from './progress'
import { entriesFor, skipEasyDays } from './score'

// The workout in progress. Kept in localStorage so it survives the phone
// closing the app mid-session; only the finished workout goes to Firestore.
export type SessionSet = { kg: string; reps: string; done: boolean }
export type SessionExercise = {
  exerciseId: string
  name: string
  note?: string
  sets: SessionSet[]
  plannedSets?: number // from the plan, and kept when it's swapped
  repsLeft?: RepsLeft
  hurt?: boolean
  paused?: boolean // light because of an injury
}
export type Session = {
  id: string // the workout's id, fixed at start so retrying a save can't duplicate it
  name: string
  planDay?: PlanDayId
  startedAt: number
  restEndsAt?: number
  plannedSets?: number // the whole plan day
  easy?: boolean
  exercises: SessionExercise[]
}

const key = (uid: string) => `macro:session:${uid}`

export function loadSession(uid: string): Session | null {
  try {
    return JSON.parse(localStorage.getItem(key(uid)) ?? 'null') as Session | null
  } catch {
    return null
  }
}
export const saveSession = (uid: string, s: Session) =>
  localStorage.setItem(key(uid), JSON.stringify(s))
export const clearSession = (uid: string) => localStorage.removeItem(key(uid))

export function buildExercise(id: string, setCount: number, history: Workout[], injuries: Injury[] = []): SessionExercise {
  const ex = getExercise(id)
  if (!ex) throw new Error(`Unknown exercise: ${id}`)
  const t = targetFor(ex, setCount, history, injuries, todayKey())
  return {
    exerciseId: id,
    name: ex.name,
    note: t.note,
    ...(t.paused ? { paused: true } : {}),
    sets: t.reps.map((r) => ({ kg: t.kg === null ? '' : String(t.kg), reps: String(r), done: false })),
  }
}

export const customId = (name: string) => `custom:${name.trim().toLowerCase()}`

// Anything typed by name: a catalogue exercise if it matches, else a custom one
// prefilled from the last time it was logged.
export function exerciseByName(rawName: string, history: Workout[], injuries: Injury[] = []): SessionExercise {
  const name = rawName.trim()
  const known = EXERCISES.find((e) => e.name.toLowerCase() === name.toLowerCase())
  if (known) return buildExercise(known.id, 3, history, injuries)
  const exerciseId = customId(name)
  const last = lastSetsFor(history, exerciseId)
  const hurt = skipEasyDays(entriesFor(history, exerciseId)).at(-1)?.hurt
  return {
    exerciseId,
    name,
    ...(hurt ? { note: 'This hurt last time. Pick a lighter weight, and swap or skip it if it hurts again.' } : {}),
    sets: last
      ? last.map((s) => ({ kg: hurt ? '' : String(s.kg), reps: String(s.reps), done: false }))
      : Array.from({ length: 3 }, () => ({ kg: '', reps: '', done: false })),
  }
}

// Paused exercises aren't scored, so they don't count as planned either.
const planned = (ex: SessionExercise, sets: number): SessionExercise => (ex.paused ? ex : { ...ex, plannedSets: sets })
const sumPlanned = (exercises: SessionExercise[]) => exercises.reduce((sum, e) => sum + (e.plannedSets ?? 0), 0)

export function newSession(id: string, day: PlanDay | null, history: Workout[], injuries: Injury[] = []): Session {
  const exercises = day
    ? adjustDay(day, injuries).exercises.map((e) => planned(buildExercise(e.id, e.sets, history, injuries), e.sets))
    : []
  return {
    id,
    name: day ? day.name : 'Own workout',
    ...(day ? { planDay: day.id, plannedSets: sumPlanned(exercises) } : {}),
    startedAt: Date.now(),
    exercises,
  }
}

// Something started hurting part-way through. What's been started stays, as a
// record. The rest is changed the way a new session would be.
export function adjustSession(s: Session, history: Workout[], injuries: Injury[]): Session {
  const taken = new Set(s.exercises.map((e) => e.exerciseId))
  const exercises = s.exercises.flatMap((e): SessionExercise[] => {
    const status = statusFor(e.exerciseId, injuries)
    if (status === 'fine') return [e]
    if (e.hurt || e.sets.some((x) => x.done)) {
      const { note } = buildExercise(e.exerciseId, 1, history, injuries)
      return [{ ...e, note, paused: true, plannedSets: undefined }]
    }
    if (status === 'ease') return [e.paused ? e : buildExercise(e.exerciseId, e.sets.length, history, injuries)]
    const id = replacementFor(e.exerciseId, injuries, taken)
    if (!id) return []
    taken.add(id)
    const next = buildExercise(id, e.sets.length, history, injuries)
    return [e.plannedSets === undefined ? next : planned(next, e.plannedSets)]
  })
  const dropped = sumPlanned(s.exercises) - sumPlanned(exercises)
  return { ...s, exercises, ...(s.plannedSets ? { plannedSets: Math.max(0, s.plannedSets - dropped) } : {}) }
}

export const formatSet = ({ kg, reps }: WorkoutSet) => (kg > 0 ? `${kg} kg × ${reps}` : `${reps} reps`)

export function canTick(exerciseId: string, set: SessionSet): boolean {
  const kg = Number(set.kg)
  const reps = Number(set.reps)
  const ex = getExercise(exerciseId)
  const blankOk = !ex || !!ex.bodyweight
  return Number.isInteger(reps) && reps > 0 && kg >= 0 && (set.kg.trim() !== '' || blankOk)
}

// Swapping keeps the plan's set count. If it hurt, that stays on record and the
// replacement takes over the sets that were left.
export function swapExercise(ex: SessionExercise, id: string, history: Workout[], injuries: Injury[] = []): SessionExercise[] {
  const done = ex.hurt ? ex.sets.filter((s) => s.done).length : 0
  const setsLeft = ex.plannedSets === undefined ? undefined : Math.max(0, ex.plannedSets - done)
  const replacement = {
    ...buildExercise(id, Math.max(1, ex.sets.length - done), history, injuries),
    ...(setsLeft === undefined ? {} : { plannedSets: setsLeft }),
  }
  if (!ex.hurt) return [replacement]
  return [{ ...ex, ...(setsLeft === undefined ? {} : { plannedSets: ex.plannedSets! - setsLeft }) }, replacement]
}

export const canFinish = (s: Session) => s.exercises.some((e) => e.hurt || e.sets.some((x) => x.done))

export const allDone = (e: SessionExercise) => e.sets.length > 0 && e.sets.every((s) => s.done)

export function toWorkout(s: Session, finishedAt: Date): Omit<StrengthWorkout, 'id'> {
  const exercises: WorkoutExercise[] = s.exercises
    .map((e) => ({
      exerciseId: e.exerciseId,
      name: e.name,
      sets: e.sets.filter((x) => x.done).map((x) => ({ kg: Number(x.kg), reps: Number(x.reps) })),
      ...(e.plannedSets ? { plannedSets: e.plannedSets } : {}),
      ...(e.repsLeft && allDone(e) && !e.hurt ? { repsLeft: e.repsLeft } : {}),
      ...(e.hurt ? { hurt: true } : {}),
      ...(e.paused ? { paused: true } : {}),
    }))
    .filter((e) => e.sets.length > 0 || e.hurt)
  return {
    kind: 'strength',
    name: s.name,
    ...(s.planDay ? { planDay: s.planDay } : {}),
    date: dateKey(new Date(s.startedAt)),
    startedAt: Timestamp.fromMillis(s.startedAt),
    finishedAt: Timestamp.fromDate(finishedAt),
    exercises,
    ...(s.plannedSets ? { plannedSets: s.plannedSets } : {}),
    ...(s.easy ? { easy: true } : {}),
  }
}
