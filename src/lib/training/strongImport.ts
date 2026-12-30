import { Timestamp } from 'firebase/firestore'
import type { StrengthWorkout, WorkoutExercise } from '../../types/firestore'
import { dateKey } from '../dateKey'
import { EXERCISES, getExercise } from './plan'
import { customId } from './session'

// Strong's columns differ between app versions, so they're found by name:
//   Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,…
//   Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;…

export type Unit = 'kg' | 'lb'

type StrongSet = { exercise: string; weight: number; unit: Unit | null; reps: number }
type StrongWorkout = { id: string; name: string; startedAt: Date; seconds: number; sets: StrongSet[] }

export type StrongExport = {
  workouts: StrongWorkout[] // oldest first, only those with something to import
  exercises: { name: string; sets: number; topWeight: number; unit: Unit | null }[] // most used first
  unitKnown: boolean // whether the file says kg or lb for every weight
  warmUps: number // left out: they'd drag down totals and targets
  withoutReps: number // left out: timed holds and distances
  unreadable: number // rows with a date or number that makes no sense
}

export class NotStrongExport extends Error {}

export function parseCsv(text: string): { rows: string[][]; delimiter: string } {
  const src = text.replace(/^\uFEFF/, '')
  const header = src.slice(0, src.search(/[\r\n]|$/))
  const delimiter = header.split(';').length > header.split(',').length ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endRow = () => {
    row.push(cell)
    if (row.some((c) => c.trim() !== '')) rows.push(row)
    row = []
    cell = ''
  }
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (src[i + 1] === '"') cell += src[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === delimiter) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') endRow()
    else cell += c
  }
  endRow()
  return { rows, delimiter }
}

function parseDate(raw: string): Date | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d?):(\d\d)(?::(\d\d))?/.exec(raw.trim())
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1).map((n) => Number(n ?? 0))
  const date = new Date(y, mo - 1, d, h, mi, s)
  return date.getMonth() === mo - 1 && date.getDate() === d ? date : null
}

// "1h 5m", "45m", "50s" or plain seconds
function parseDuration(raw: string): number {
  const text = raw.trim()
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text))
  const part = (unit: string) => Number(new RegExp(`(\\d+)\\s*${unit}`, 'i').exec(text)?.[1] ?? 0)
  return part('h') * 3600 + part('m') * 60 + part('s')
}

function parseUnit(raw: string): Unit | null {
  if (/\bkgs?\b/i.test(raw)) return 'kg'
  if (/\blbs?\b/i.test(raw)) return 'lb'
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')

const ID_PREFIX = 'strong-'
export const isImported = (workoutId: string) => workoutId.startsWith(ID_PREFIX)

// The start time as written in the file, so the same workout always gets the
// same id, whatever the phone's time zone or the workout's name.
const idFor = (d: Date) =>
  `${ID_PREFIX}${dateKey(d).replaceAll('-', '')}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

export function parseStrong(text: string): StrongExport {
  const { rows, delimiter } = parseCsv(text)
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
  const col = (name: string) => header.findIndex((h) => h === name || h.startsWith(`${name} (`))
  const at = {
    date: col('date'), workout: col('workout name'), duration: col('duration'),
    exercise: col('exercise name'), order: col('set order'), weight: col('weight'),
    unit: col('weight unit'), reps: col('reps'),
  }
  if ([at.date, at.exercise, at.order, at.weight, at.reps].includes(-1)) throw new NotStrongExport()

  const headerUnit = parseUnit(header[at.weight])
  const number = (raw: string) => {
    const t = raw.trim()
    return t === '' ? 0 : Number(delimiter === ';' ? t.replace(',', '.') : t)
  }

  const workouts = new Map<string, StrongWorkout>()
  const exercises = new Map<string, StrongExport['exercises'][number]>()
  let unitKnown = true
  let warmUps = 0
  let withoutReps = 0
  let unreadable = 0

  for (const row of rows.slice(1)) {
    const cell = (i: number) => (i < 0 ? '' : row[i] ?? '')
    const order = cell(at.order).trim().toLowerCase()
    if (/^(rest|note)/.test(order)) continue // not sets
    if (/^w/.test(order)) {
      warmUps++
      continue
    }
    const startedAt = parseDate(cell(at.date))
    const name = cell(at.exercise).trim()
    const weight = number(cell(at.weight))
    const reps = number(cell(at.reps))
    if (!startedAt || !name || !(weight >= 0) || !(reps >= 0) || !Number.isInteger(reps)) {
      unreadable++
      continue
    }
    if (reps === 0) {
      withoutReps++
      continue
    }
    const unit = parseUnit(cell(at.unit)) ?? headerUnit
    if (weight > 0 && !unit) unitKnown = false

    const id = idFor(startedAt)
    const workout = workouts.get(id) ?? {
      id, startedAt, name: cell(at.workout).trim() || 'Workout', seconds: parseDuration(cell(at.duration)), sets: [],
    }
    workout.sets.push({ exercise: name, weight, unit, reps })
    workouts.set(id, workout)

    const seen = exercises.get(name) ?? { name, sets: 0, topWeight: 0, unit }
    exercises.set(name, {
      ...seen, sets: seen.sets + 1, ...(weight > seen.topWeight ? { topWeight: weight, unit } : {}),
    })
  }

  return {
    workouts: [...workouts.values()].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime()),
    exercises: [...exercises.values()].sort((a, b) => b.sets - a.sets),
    unitKnown, warmUps, withoutReps, unreadable,
  }
}

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Strong's names for the catalogue exercises. Only sure matches: anything else
// is kept as its own exercise unless it's matched by hand.
const STRONG_NAMES: Record<string, string[]> = {
  'lat-pulldown': ['Lat Pulldown (Cable)', 'Lat Pulldown (Machine)'],
  'pull-up': ['Pull Up', 'Pull Up (Weighted)'],
  'chest-supported-row': ['Chest Supported Row (Dumbbell)', 'Incline Row (Dumbbell)'],
  'seated-row': ['Seated Row (Cable)'],
  'incline-db-press': ['Incline Bench Press (Dumbbell)'],
  'bench-press': ['Bench Press (Barbell)'],
  'chest-press-machine': ['Chest Press (Machine)'],
  'lateral-raise': ['Lateral Raise (Dumbbell)'],
  'cable-lateral-raise': ['Lateral Raise (Cable)'],
  'reverse-fly-machine': ['Reverse Fly (Machine)'],
  'face-pull': ['Face Pull (Cable)'],
  'biceps-curl': ['Bicep Curl (Dumbbell)'],
  'hammer-curl': ['Hammer Curl (Dumbbell)'],
  'cable-curl': ['Bicep Curl (Cable)'],
  'triceps-pushdown': ['Triceps Pushdown (Cable - Straight Bar)', 'Triceps Pushdown (Cable - Rope)', 'Triceps Pushdown (Cable)'],
  squat: ['Squat (Barbell)'],
  'goblet-squat': ['Goblet Squat (Dumbbell)', 'Goblet Squat (Kettlebell)'],
  'romanian-deadlift': ['Romanian Deadlift (Barbell)'],
  'db-romanian-deadlift': ['Romanian Deadlift (Dumbbell)'],
  'leg-curl': ['Seated Leg Curl (Machine)'],
  'lying-leg-curl': ['Lying Leg Curl (Machine)'],
  'calf-raise': ['Standing Calf Raise (Machine)', 'Standing Calf Raise (Bodyweight)'],
  'leg-press-calf-raise': ['Calf Press on Leg Press', 'Calf Press on Seated Leg Press'],
}

// Choices from the last import, kept on the phone so that adding newer workouts
// later treats them the same way.
const choicesKey = (uid: string) => `macro:strong-import:${uid}`

export function rememberChoices(uid: string, choices: ImportChoices) {
  const before = lastChoices(uid)
  localStorage.setItem(choicesKey(uid), JSON.stringify({ ...choices, matches: { ...before?.matches, ...choices.matches } }))
}

function lastChoices(uid: string): ImportChoices | null {
  try {
    return JSON.parse(localStorage.getItem(choicesKey(uid)) ?? 'null') as ImportChoices | null
  } catch {
    return null
  }
}

export function startingChoices(uid: string, parsed: StrongExport): ImportChoices {
  const last = lastChoices(uid)
  return {
    unit: last?.unit ?? 'kg',
    dumbbells: last?.dumbbells ?? 'each',
    matches: Object.fromEntries(parsed.exercises.map(({ name }) => {
      const before = last?.matches[name] // null means it was kept as its own
      return [name, before === undefined ? matchExercise(name) : before]
    })),
  }
}

const byStrongName = new Map([
  ...EXERCISES.map((e) => [plain(e.name), e.id] as const),
  ...Object.entries(STRONG_NAMES).flatMap(([id, names]) => names.map((n) => [plain(n), id] as const)),
])

export const matchExercise = (strongName: string): string | null => byStrongName.get(plain(strongName)) ?? null

export type ImportChoices = {
  matches: Record<string, string | null> // Strong name → catalogue id, or null to keep it as its own
  unit: Unit // for weights where the file doesn't say
  dumbbells: 'each' | 'both' // whether Strong's dumbbell weights are for one or for the pair
}

// Longer than this and the timer was left running, so the real length is unknown.
const MAX_SECONDS = 3 * 3600

const KG_PER_LB = 0.45359237

export function toWorkouts(parsed: StrongExport, { matches, unit, dumbbells }: ImportChoices): StrengthWorkout[] {
  return parsed.workouts.map((w) => {
    const exercises = new Map<string, WorkoutExercise>()
    for (const s of w.sets) {
      const known = getExercise(matches[s.exercise] ?? '')
      const exerciseId = known?.id ?? customId(s.exercise)
      const kg = s.weight * ((s.unit ?? unit) === 'lb' ? KG_PER_LB : 1) *
        (known?.perDumbbell && dumbbells === 'both' ? 0.5 : 1)
      const entry = exercises.get(exerciseId) ?? { exerciseId, name: known?.name ?? s.exercise, sets: [] }
      entry.sets.push({ kg: Math.round(kg * 100) / 100, reps: s.reps })
      exercises.set(exerciseId, entry)
    }
    return {
      id: w.id,
      kind: 'strength',
      name: w.name,
      date: dateKey(w.startedAt),
      startedAt: Timestamp.fromDate(w.startedAt),
      finishedAt: Timestamp.fromMillis(w.startedAt.getTime() + (w.seconds > MAX_SECONDS ? 0 : w.seconds) * 1000),
      exercises: [...exercises.values()],
    }
  })
}
