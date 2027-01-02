import type { DateKey, RepsLeft, StrengthWorkout, Workout, WorkoutSet } from '../../types/firestore'
import { parseKey } from '../dateKey'
import { getExercise } from './plan'
import { isStrength } from './progress'

// ─── One exercise, session by session ───────────────────────────

export type Entry = {
  workoutId: string
  date: DateKey
  sets: WorkoutSet[] // can be empty if it hurt
  repsLeft?: RepsLeft
  hurt: boolean
  hurtAtKg?: number
  paused: boolean // kept light for an injury
  pausedPartWay: boolean
  easy: boolean // an easy day, or kept light for an injury
  afterBreak: boolean // first time back after a break from the gym or from this exercise
}

const GYM_BREAK_DAYS = 10
const EXERCISE_BREAK_DAYS = 28 // training once a week, the plan takes 21 days to come round

export const daysBetween = (from: DateKey, to: DateKey): number =>
  Math.round((parseKey(to).getTime() - parseKey(from).getTime()) / 86_400_000)

// Oldest first. Takes workouts newest first, like everything else here.
export function entriesFor(workouts: Workout[], exerciseId: string): Entry[] {
  const entries: Entry[] = []
  let lastWorkout: DateKey | undefined
  let gymBreak = false // since this exercise was last done
  for (const w of workouts.filter(isStrength).toReversed()) {
    if (lastWorkout && daysBetween(lastWorkout, w.date) >= GYM_BREAK_DAYS) gymBreak = true
    lastWorkout = w.date
    const found = w.exercises.filter((e) => e.exerciseId === exerciseId)
    const sets = found.flatMap((e) => e.sets)
    const hurt = found.some((e) => e.hurt)
    if (sets.length === 0 && !hurt) continue
    const before = entries.at(-1)
    entries.push({
      workoutId: w.id,
      date: w.date,
      sets,
      repsLeft: found.findLast((e) => e.repsLeft)?.repsLeft,
      hurt,
      hurtAtKg: found.findLast((e) => e.hurt)?.hurtAtKg,
      paused: found.some((e) => e.paused),
      pausedPartWay: found.some((e) => e.pausedPartWay),
      easy: !!w.easy || found.some((e) => e.paused),
      afterBreak: !!before && (gymBreak || daysBetween(before.date, w.date) >= EXERCISE_BREAK_DAYS),
    })
    gymBreak = false
  }
  return entries
}

// Whether doing this exercise today would be the first time back after a break,
// by the same rules as afterBreak. Neither cardio nor
// an easy day ends a break, as targets carry on from the last proper session.
export function isBackAfterBreak(workouts: Workout[], exerciseId: string, today: DateKey): boolean {
  let next = today
  for (const w of workouts.filter(isStrength)) {
    if (daysBetween(w.date, next) >= GYM_BREAK_DAYS) return true
    next = w.date
    if (!w.easy && w.exercises.some((e) => e.exerciseId === exerciseId && !e.paused && (e.sets.length > 0 || e.hurt))) {
      return daysBetween(w.date, today) >= EXERCISE_BREAK_DAYS
    }
  }
  return false // never done
}

// ─── Better, the same or lighter? ───────────────────────────────

const isAssisted = (exerciseId: string) => !getExercise(exerciseId) && /assisted/i.test(exerciseId)

// The heaviest sets, as lighter ones are warm-ups or drop sets. On an assisted
// machine the weight is help, so less of it is harder.
export function topSets(exerciseId: string, sets: WorkoutSet[]): { load: number; reps: number[] } {
  const sign = isAssisted(exerciseId) ? -1 : 1
  const load = Math.max(...sets.map((s) => sign * s.kg))
  return { load, reps: sets.filter((s) => sign * s.kg === load).map((s) => s.reps) }
}

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)

// Epley's formula, used only to compare one exercise with itself.
export const strength = (load: number, reps: number[]) => load * (1 + Math.max(...reps) / 30)

export type Change = 'up' | 'same' | 'down'

export function compareSets(exerciseId: string, before: WorkoutSet[], after: WorkoutSet[]): Change {
  const ex = getExercise(exerciseId)
  const a = topSets(exerciseId, before)
  const b = topSets(exerciseId, after)
  if (a.load === b.load) {
    // Only sets both sessions had, so a 2-set day compares fairly with a 3-set day.
    const n = Math.min(a.reps.length, b.reps.length)
    const extra = sum(b.reps.slice(0, n)) - sum(a.reps.slice(0, n))
    return extra > 0 ? 'up' : extra >= -1 ? 'same' : 'down' // one rep fewer is noise
  }
  const heavier = b.load > a.load
  // Going up in weight starts again at the lowest reps. That's the plan working.
  if (heavier && ex && Math.max(...b.reps) >= ex.reps[0]) return 'up'
  if (ex?.bodyweight || a.load <= 0 || b.load <= 0) return heavier ? 'up' : 'down'
  const change = strength(b.load, b.reps) / strength(a.load, a.reps) - 1
  return change > 0.02 ? 'up' : change < -0.02 ? 'down' : 'same'
}

// Below the lowest target reps, so the next target is a little lighter.
const wasTooHeavy = (exerciseId: string, sets: WorkoutSet[]) =>
  Math.max(...topSets(exerciseId, sets).reps) < (getExercise(exerciseId)?.reps[0] ?? 0)

// ─── Coasting and stalls ────────────────────────────────────────

const STREAK = 3

// The latest sessions that can fairly be judged together: no break, easy day,
// pain or deliberate drop in weight among them.
function currentRun(exerciseId: string, entries: Entry[]): Entry[] {
  const run: Entry[] = []
  for (const e of entries.toReversed()) {
    if (e.easy || e.hurt || e.sets.length === 0) break
    const next = run[0]
    if (next) {
      const from = topSets(exerciseId, e.sets).load
      const to = topSets(exerciseId, next.sets).load
      if (to < from - Math.abs(from) * 0.05) break
      if (to < from && wasTooHeavy(exerciseId, e.sets)) break
    }
    run.unshift(e)
    if (e.afterBreak) break
  }
  return run
}

export type Plateau = { kind: 'coasting' | 'stalled'; sessions: number; latest: Entry }

const isSpare = (r?: RepsLeft) => r === '3-4' || r === '5+'

// An easy day changes nothing, so look past any since the last proper session.
export const skipEasyDays = (entries: Entry[]): Entry[] =>
  entries.slice(0, entries.findLastIndex((e) => !e.easy || e.hurt) + 1)

export function plateauFor(exerciseId: string, entries: Entry[]): Plateau | null {
  const run = currentRun(exerciseId, skipEasyDays(entries))
  const from = run.findIndex((start, i) =>
    run.slice(i + 1).every((later) => compareSets(exerciseId, start.sets, later.sets) !== 'up'),
  )
  const flat = from < 0 ? [] : run.slice(from)
  if (flat.length < STREAK) return null

  // Effort has to be known for most of the last three, and never contradict itself.
  const last = flat.slice(-STREAK)
  const answers = last.flatMap((e) => (e.repsLeft ? [e.repsLeft] : []))
  const latest = last[STREAK - 1]
  if (!latest.repsLeft || answers.length < 2) return null
  const sameWeight = new Set(last.map((e) => topSets(exerciseId, e.sets).load)).size === 1
  if (answers.every(isSpare)) return sameWeight ? { kind: 'coasting', sessions: flat.length, latest } : null
  return answers.some(isSpare) ? null : { kind: 'stalled', sessions: flat.length, latest }
}

// ─── The score ──────────────────────────────────────────────────

// Progress matters most, but sets and effort together outweigh it, so a hard
// session on a flat day still scores well.
export const WEIGHTS = { progress: 40, sets: 30, effort: 30 }
const CHANGE_VALUE: Record<Change, number> = { up: 1, same: 0.5, down: 0.2 }
// One or two left is the aim. Going to the limit isn't worth more.
const EFFORT_VALUE: Record<RepsLeft, number> = { '0': 0.9, '1-2': 1, '3-4': 0.7, '5+': 0.3 }

export type ScorePart = { key: keyof typeof WEIGHTS; label: string; points: number; max: number; why: string }
export type Score = { total: number; parts: ScorePart[]; notes: string[] }

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

type Verdict = Change | 'excused' | 'first'

// Compared with the last proper session. Lighter is excused when there's a good
// reason: a break, an easy day, pain, a stall, or a weight that was too heavy.
function judge(exerciseId: string, entries: Entry[], at: number): Verdict {
  const now = entries[at]
  const from = entries.slice(0, at).findLastIndex((e) => e.sets.length > 0 && !e.easy && !e.hurt)
  const between = entries.slice(from + 1, at)
  if (from < 0) return 'first'
  const before = entries[from]
  const change = compareSets(exerciseId, before.sets, now.sets)
  if (change !== 'down') return change
  return between.length > 0 || now.afterBreak || wasTooHeavy(exerciseId, before.sets) ||
    plateauFor(exerciseId, entries.slice(0, at))?.kind === 'stalled'
    ? 'excused'
    : 'down'
}

// Null when there isn't enough to be fair: an easy day, or only one of the
// three parts known, as with imported workouts.
export function scoreWorkout(workouts: Workout[], workoutId: string): Score | null {
  const index = workouts.findIndex((w) => w.id === workoutId)
  const workout = workouts[index]
  if (!workout || !isStrength(workout) || workout.easy) return null
  const past = workouts.slice(index)
  const scored = workout.exercises.filter((e) => !e.hurt && !e.paused && e.sets.length > 0)

  const found: { key: ScorePart['key']; label: string; value: number; why: string }[] = []
  const notes: string[] = []

  const verdicts = [...new Set(scored.map((e) => e.exerciseId))].map((id) => {
    const entries = entriesFor(past, id)
    return judge(id, entries, entries.length - 1)
  })
  const tally = (v: Verdict) => verdicts.filter((x) => x === v).length
  const compared = verdicts.filter((v): v is Change => v === 'up' || v === 'same' || v === 'down')
  if (compared.length > 0) {
    const why = [
      tally('up') > 0 && `better on ${tally('up')}`,
      tally('same') > 0 && `the same on ${tally('same')}`,
      tally('down') > 0 && `lighter on ${tally('down')}`,
    ].filter(Boolean).join(', ')
    found.push({
      key: 'progress',
      label: 'Progress',
      value: sum(compared.map((v) => CHANGE_VALUE[v])) / compared.length,
      why: `Compared with last time: ${why}.`,
    })
  }

  if (workout.plannedSets) {
    const unscored = sum(workout.exercises.map((e) => (e.hurt || e.paused ? e.plannedSets ?? 0 : 0)))
    const planned = workout.plannedSets - unscored
    // Extra sets of one exercise don't make up for skipping another.
    const done = sum(scored.map((e) => Math.min(e.sets.length, e.plannedSets ?? 0)))
    if (planned > 0) {
      found.push({ key: 'sets', label: 'Sets', value: done / planned, why: `${done} of ${planned} planned sets done.` })
    }
  }

  const answers = scored.flatMap((e) => (e.repsLeft ? [e.repsLeft] : []))
  if (answers.length > 0) {
    const easy = answers.filter(isSpare).length
    found.push({
      key: 'effort',
      label: 'Effort',
      value: sum(answers.map((a) => EFFORT_VALUE[a])) / answers.length,
      why: easy === 0
        ? 'You finished close to your limit.'
        : `You had 3 or more reps left on ${easy} of ${count(answers.length, 'exercise')}.`,
    })
  }

  if (tally('excused') > 0) {
    notes.push(`${count(tally('excused'), 'exercise')} lighter for a good reason, so not marked down.`)
  }
  const hurt = workout.exercises.filter((e) => e.hurt).length
  if (hurt > 0) notes.push(`${count(hurt, 'exercise')} stopped because it hurt. That was the right call, and isn't scored.`)
  const paused = workout.exercises.filter((e) => e.paused && !e.hurt).length
  if (paused > 0) notes.push(`${count(paused, 'exercise')} kept light while you recover, so not scored.`)
  if (found.length < 2) return null

  // One good exercise isn't a good workout, so below half the plan the other
  // two parts shrink with it.
  const share = Math.min(1, 2 * (found.find((p) => p.key === 'sets')?.value ?? 1))
  if (share < 1) notes.push('Less than half the plan was done, so progress and effort count for less.')

  // Parts that aren't known share their points among the others, so the bars
  // always add up to the total.
  const known = sum(found.map((p) => WEIGHTS[p.key]))
  let left = 100
  const parts = found.map(({ key, label, value, why }, i): ScorePart => {
    const max = i === found.length - 1 ? left : Math.round((100 * WEIGHTS[key]) / known)
    left -= max
    return { key, label, points: Math.round(value * (key === 'sets' ? 1 : share) * max), max, why }
  })
  return { total: sum(parts.map((p) => p.points)), parts, notes }
}

export const latestStrength = (workouts: Workout[]): StrengthWorkout | undefined => workouts.find(isStrength)
