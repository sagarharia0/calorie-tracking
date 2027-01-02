import type { Injury, PlanDayId, RepsLeft, StrengthWorkout, Workout, WorkoutExercise, WorkoutSet } from '../../types/firestore'
import { Timestamp } from 'firebase/firestore'
import { dateKey, todayKey } from '../dateKey'
import { EXERCISES, getExercise, type PlanDay } from './plan'
import { easingFor, isActive, replacementFor, statusFor } from './injuries'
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
  hurtAtKg?: string
  paused?: boolean // light because of an injury
  was?: SessionExercise // before it was changed for an injury
  picked?: boolean // the owner's own choice of what to do instead
  takesOver?: boolean // does the sets left of the one before it, which hurts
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
  left?: { at: number; exercise: SessionExercise }[] // out for an injury, and where they go back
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
  // Built as planned, then adjusted, so the original can be put back.
  const better = injuries.filter((i) => !isActive(i))
  const exercises = (day?.exercises ?? []).map((e) => planned(buildExercise(e.id, e.sets, history, better), e.sets))
  return adjustSession({
    id,
    name: day ? day.name : 'Own workout',
    ...(day ? { planDay: day.id, plannedSets: sumPlanned(exercises) } : {}),
    startedAt: Date.now(),
    exercises,
  }, history, injuries)
}

const isStarted = (e: SessionExercise) => !!e.hurt || e.sets.some((x) => x.done)

type Most = { kg: string; reps: string }

const least = (...values: string[]) => {
  const known = values.filter((v) => v !== '').map(Number)
  return known.length > 0 ? String(Math.min(...known)) : ''
}

// Ticked sets stay. The rest get easier, and never harder than they were or
// than they've been since.
const lighten = (sets: SessionSet[], to: SessionSet, most: Most = { kg: '', reps: '' }): SessionSet[] =>
  sets.map((x) => (x.done ? x : {
    ...to,
    kg: least(to.kg, to.kg && x.kg, most.kg),
    reps: least(to.reps, x.reps, most.reps),
  }))

// The easiest set still to do on each exercise already changed for an injury.
const easiestLeft = (s: Session) => new Map(s.exercises.filter((e) => e.was || e.takesOver).map((e): [string, Most] => {
  const toDo = e.sets.filter((x) => !x.done)
  return [e.exerciseId, { kg: least(...toDo.map((x) => x.kg)), reps: least(...toDo.map((x) => x.reps)) }]
}))

// The ticked sets, then as many of the original ones as are still to do.
function restoreSets(now: SessionSet[], was: SessionSet[]): SessionSet[] {
  const done = now.filter((x) => x.done)
  const toDo = Math.max(0, was.length - done.length)
  const pool = [...was.filter((x) => x.done), ...was.filter((x) => !x.done)].map((x) => ({ ...x, done: false }))
  return [...done, ...pool.slice(pool.length - toDo)]
}

// As it was before any injury, except that sets already done stay, and an
// exercise only started once it was light still doesn't count.
function restoreExercises(s: Session): SessionExercise[] {
  const exercises = s.exercises.flatMap(({ was, takesOver, ...rest }, i): SessionExercise[] => {
    const now = { ...rest, picked: undefined }
    if (takesOver) return isStarted(now) ? [now] : []
    if (!was) return [now]
    const next = s.exercises[i + 1]
    if (isStarted(was) && next?.takesOver && isStarted(next)) {
      const sets = now.sets.filter((x) => x.done)
      const plannedSets = was.plannedSets === undefined ? undefined : Math.min(was.plannedSets, sets.length)
      return [{ ...now, sets, note: was.note, paused: was.paused, plannedSets }]
    }
    if (isStarted(was)) {
      return [{ ...now, sets: restoreSets(now.sets, was.sets), note: was.note, paused: was.paused, plannedSets: was.plannedSets }]
    }
    return [isStarted(now) ? now : was]
  })
  for (const { at, exercise } of s.left ?? []) exercises.splice(at, 0, exercise)
  return exercises
}

// Fits a workout to what hurts now. Starts from the original each time, so it
// can be run again whenever an injury is added, changed or removed.
export function adjustSession(s: Session, history: Workout[], injuries: Injury[]): Session {
  const original = restoreExercises(s)
  const current = easiestLeft(s)
  // What the owner swapped each one for, if that's still safe.
  const picks = new Map(s.exercises.flatMap((e, i): [string, string][] => {
    const from = e.takesOver ? s.exercises[i - 1]?.exerciseId : e.was?.exerciseId
    return e.picked && from && statusFor(e.exerciseId, injuries) !== 'avoid' ? [[from, e.exerciseId]] : []
  }))
  const standIn = (id: string) => picks.get(id) ?? replacementFor(id, injuries, taken)
  const mark = (from: string, id: string) => (picks.get(from) === id ? { picked: true } : {})
  const taken = new Set(original.map((e) => e.exerciseId))
  const left: NonNullable<Session['left']> = []
  const exercises = original.flatMap((e, at): SessionExercise[] => {
    const build = (id: string) => buildExercise(id, Math.max(1, e.sets.length), history, injuries)
    const status = statusFor(e.exerciseId, injuries)
    const paused = !!easingFor(e.exerciseId, injuries, history, todayKey())?.paused
    if (isStarted(e)) {
      if (status === 'fine' && (e.paused || !paused)) return [e]
      const light = build(e.exerciseId)
      const sets = status === 'avoid' ? e.sets.filter((x) => x.done) : lighten(e.sets, light.sets[0], current.get(e.exerciseId))
      const kept = { ...e, sets, note: light.note, paused: true, plannedSets: undefined, was: e }
      const toDo = e.sets.length - sets.length
      const id = status === 'avoid' && toDo > 0 ? standIn(e.exerciseId) : null
      if (!id) return [kept]
      taken.add(id)
      const built = buildExercise(id, toDo, history, injuries)
      const next = { ...built, sets: lighten(built.sets, built.sets[0], current.get(id)), takesOver: true, ...mark(e.exerciseId, id) }
      const setsLeft = e.plannedSets === undefined ? 0 : Math.max(0, e.plannedSets - sets.length)
      return [kept, setsLeft > 0 ? planned(next, setsLeft) : next]
    }
    if (status === 'avoid' || (status === 'ease' && picks.has(e.exerciseId))) {
      const id = standIn(e.exerciseId)
      if (!id) {
        left.push({ at, exercise: e })
        return []
      }
      taken.add(id)
      const built = build(id)
      const next = { ...built, sets: lighten(built.sets, built.sets[0], current.get(id)) }
      return [{ ...(e.plannedSets === undefined ? next : planned(next, e.plannedSets)), was: e, ...mark(e.exerciseId, id) }]
    }
    if (status === 'ease' || (paused && !e.paused)) {
      const light = build(e.exerciseId)
      return [{ ...light, sets: lighten(e.sets, light.sets[0], current.get(e.exerciseId)), was: e }]
    }
    return [e.paused && !paused ? build(e.exerciseId) : e]
  })
  const change = sumPlanned(exercises) - sumPlanned(s.exercises)
  return {
    ...s,
    exercises,
    left: left.length > 0 ? left : undefined,
    ...(s.plannedSets === undefined ? {} : { plannedSets: Math.max(0, s.plannedSets + change) }),
  }
}

// For the workout in progress, if there is one.
export function adjustSaved(uid: string, history: Workout[], injuries: Injury[]) {
  const session = loadSession(uid)
  if (session) saveSession(uid, adjustSession(session, history, injuries))
}

export const formatSet = ({ kg, reps }: WorkoutSet) => (kg > 0 ? `${kg} kg × ${reps}` : `${reps} reps`)

export function canTick(exerciseId: string, set: SessionSet): boolean {
  const kg = Number(set.kg)
  const reps = Number(set.reps)
  const ex = getExercise(exerciseId)
  const blankOk = !ex || !!ex.bodyweight
  return Number.isInteger(reps) && reps > 0 && kg >= 0 && (set.kg.trim() !== '' || blankOk)
}

// Tapping it again takes it back.
export const toggleHurt = (ex: SessionExercise): SessionExercise => ({
  ...ex,
  hurt: !ex.hurt,
  hurtAtKg: ex.hurt ? undefined : (ex.sets.find((s) => !s.done) ?? ex.sets.at(-1))?.kg,
})

// Swapping keeps the plan's set count. If it hurt, that stays on record and the
// replacement takes over the sets that were left.
export function swapExercise(ex: SessionExercise, id: string, history: Workout[], injuries: Injury[] = []): SessionExercise[] {
  const done = ex.hurt ? ex.sets.filter((s) => s.done).length : 0
  const setsLeft = ex.plannedSets === undefined ? undefined : Math.max(0, ex.plannedSets - done)
  const replacement = {
    ...buildExercise(id, Math.max(1, ex.sets.length - done), history, injuries),
    ...(setsLeft === undefined ? {} : { plannedSets: setsLeft }),
  }
  // If it was changed for an injury, remember what from, so that can be undone.
  if (!ex.hurt) {
    return [{
      ...replacement,
      ...(ex.was ? { was: ex.was } : {}),
      ...(ex.takesOver ? { takesOver: true } : {}),
      ...(ex.was || ex.takesOver ? { picked: true } : {}),
    }]
  }
  // The sets left have been handed over, so none of them can come back.
  const handOver = (e: SessionExercise): SessionExercise => ({
    ...e,
    sets: e.sets.filter((x) => x.done),
    ...(e.plannedSets === undefined ? {} : { plannedSets: Math.min(e.plannedSets, done) }),
  })
  return [{ ...handOver(ex), ...(ex.was ? { was: handOver(ex.was) } : {}) }, replacement]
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
      ...(e.hurt && e.hurtAtKg ? { hurtAtKg: Number(e.hurtAtKg) } : {}),
      ...(e.paused ? { paused: true } : {}),
      ...(e.paused && e.was?.exerciseId === e.exerciseId && !e.was.paused && e.was.sets.some((x) => x.done)
        ? { pausedPartWay: true } : {}),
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
