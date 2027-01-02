import type { BodyArea, DateKey, Injury, InjuryArea, Workout } from '../../types/firestore'
import { dateKey, daysBetween } from '../dateKey'
import { EXERCISES, PLAN, alternativesFor, getExercise, type PlanDay, type SwapGroup } from './plan'
import { entriesFor } from './score'

// Fixed rules for training around something that hurts. Nothing here comes from
// Claude. They're general caution, not medical advice, so when unsure they
// leave an exercise out.

export const AREAS: { id: BodyArea; label: string }[] = [
  { id: 'neck', label: 'Neck' },
  { id: 'shoulder', label: 'Shoulder' },
  { id: 'chest', label: 'Chest' },
  { id: 'upper-back', label: 'Upper back' },
  { id: 'lower-back', label: 'Lower back' },
  { id: 'elbow', label: 'Elbow' },
  { id: 'wrist', label: 'Wrist or hand' },
  { id: 'hip', label: 'Hip or groin' },
  { id: 'thigh', label: 'Thigh' },
  { id: 'knee', label: 'Knee' },
  { id: 'ankle', label: 'Calf, ankle or foot' },
]
export const areaLabel = (area: BodyArea) => AREAS.find((a) => a.id === area)!.label
export const yourArea = (area: BodyArea) => `your ${areaLabel(area).toLowerCase()}`

export const MOVEMENTS: { id: SwapGroup; label: string }[] = [
  { id: 'pulldown', label: 'Pulling down from above' },
  { id: 'row', label: 'Pulling towards you' },
  { id: 'press', label: 'Pushing away from your chest' },
  { id: 'side-delt', label: 'Raising your arms to the side' },
  { id: 'rear-delt', label: 'Opening your arms backwards' },
  { id: 'biceps', label: 'Bending your elbows' },
  { id: 'triceps', label: 'Straightening your elbows' },
  { id: 'squat', label: 'Squatting or pushing with your legs' },
  { id: 'hinge', label: 'Bending forward at the hips' },
  { id: 'leg-curl', label: 'Curling your legs back' },
  { id: 'calves', label: 'Rising onto your toes' },
]

// How hard each exercise is on each area: 1 is some strain, 2 is the most.
// Anything not listed is fine.
const STRAIN: Record<BodyArea, Record<string, 1 | 2>> = {
  neck: {
    'lat-pulldown': 1, 'pull-up': 2, 'bench-press': 1, 'incline-db-press': 1,
    'lateral-raise': 1, 'cable-lateral-raise': 1, 'face-pull': 1, 'overhead-triceps': 1,
    squat: 2, 'romanian-deadlift': 1, 'db-romanian-deadlift': 1,
  },
  shoulder: {
    'lat-pulldown': 1, 'pull-up': 2, 'chest-supported-row': 1,
    'bench-press': 2, 'incline-db-press': 2, 'chest-press-machine': 1,
    'lateral-raise': 2, 'cable-lateral-raise': 1, 'reverse-fly-machine': 1, 'face-pull': 1,
    'overhead-triceps': 2, squat: 2, 'romanian-deadlift': 1, 'db-romanian-deadlift': 1,
  },
  chest: {
    'pull-up': 1, 'bench-press': 2, 'incline-db-press': 2, 'chest-press-machine': 1,
    'reverse-fly-machine': 1, 'overhead-triceps': 1, 'chest-supported-row': 1, squat: 1,
  },
  'upper-back': {
    'lat-pulldown': 1, 'pull-up': 2, 'seated-row': 2, 'chest-supported-row': 1,
    'reverse-fly-machine': 1, 'face-pull': 2,
    squat: 2, 'goblet-squat': 1, 'romanian-deadlift': 2, 'db-romanian-deadlift': 1,
  },
  'lower-back': {
    'seated-row': 2, 'bench-press': 1, 'overhead-triceps': 1,
    squat: 2, 'leg-press': 1, 'goblet-squat': 1, 'supported-split-squat': 1,
    'romanian-deadlift': 2, 'db-romanian-deadlift': 2, 'lying-leg-curl': 1, 'calf-raise': 1,
  },
  elbow: {
    'lat-pulldown': 1, 'pull-up': 2, 'seated-row': 1, 'chest-supported-row': 1,
    'bench-press': 1, 'incline-db-press': 1, 'chest-press-machine': 1, 'face-pull': 1,
    'biceps-curl': 2, 'hammer-curl': 1, 'cable-curl': 1, 'triceps-pushdown': 1, 'overhead-triceps': 2,
    squat: 1, 'goblet-squat': 1, 'romanian-deadlift': 1, 'db-romanian-deadlift': 1,
  },
  wrist: {
    'lat-pulldown': 1, 'pull-up': 2, 'seated-row': 1, 'chest-supported-row': 1,
    'bench-press': 2, 'incline-db-press': 1, 'chest-press-machine': 1,
    'lateral-raise': 1, 'cable-lateral-raise': 1, 'face-pull': 1,
    'biceps-curl': 2, 'hammer-curl': 1, 'cable-curl': 2, 'triceps-pushdown': 1, 'overhead-triceps': 1,
    squat: 1, 'goblet-squat': 2, 'romanian-deadlift': 2, 'db-romanian-deadlift': 1,
  },
  hip: {
    squat: 2, 'leg-press': 1, 'goblet-squat': 2, 'supported-split-squat': 2,
    'romanian-deadlift': 2, 'db-romanian-deadlift': 1, 'leg-curl': 1,
  },
  thigh: {
    squat: 2, 'leg-press': 1, 'goblet-squat': 1, 'supported-split-squat': 2,
    'romanian-deadlift': 2, 'db-romanian-deadlift': 2, 'leg-curl': 2, 'lying-leg-curl': 2,
  },
  knee: {
    squat: 2, 'leg-press': 1, 'goblet-squat': 1, 'supported-split-squat': 2,
    'leg-curl': 1, 'lying-leg-curl': 1,
  },
  ankle: {
    squat: 2, 'leg-press': 1, 'goblet-squat': 1, 'supported-split-squat': 2,
    'romanian-deadlift': 1, 'db-romanian-deadlift': 1, 'calf-raise': 2, 'leg-press-calf-raise': 2,
  },
}

// The movements that use an area, to ask about first.
export const movementsFor = (area: BodyArea) =>
  MOVEMENTS.filter((m) => EXERCISES.some((e) => e.group === m.id && STRAIN[area][e.id]))

export const isActive = (i: Injury) => !i.betterAt

// ─── Which exercises are safe ───────────────────────────────────

export type Status = 'fine' | 'ease' | 'avoid'

export function statusUnder(injury: InjuryArea, exerciseId: string): Status {
  const ex = getExercise(exerciseId)
  if (!ex) return 'fine' // there's no telling what a custom exercise uses
  const strain = STRAIN[injury.area][exerciseId] ?? 0
  const bad = injury.severity === 'bad'
  if (injury.movements.includes(ex.group)) {
    // They know best. Only keep a version known to be easier on this area.
    const expected = movementsFor(injury.area).some((m) => m.id === ex.group)
    return bad || strain > 0 || !expected ? 'avoid' : 'ease'
  }
  if (bad) return strain > 0 ? 'avoid' : 'fine'
  return strain === 2 ? 'avoid' : strain === 1 ? 'ease' : 'fine'
}

export function statusFor(exerciseId: string, injuries: Injury[]): Status {
  const all = injuries.filter(isActive).map((i) => statusUnder(i, exerciseId))
  return all.includes('avoid') ? 'avoid' : all.includes('ease') ? 'ease' : 'fine'
}

// The same kind of exercise, but easier on what hurts.
export function replacementFor(exerciseId: string, injuries: Injury[], taken: Set<string>): string | null {
  const options = alternativesFor(exerciseId).filter((e) => !taken.has(e.id))
  const pick = (s: Status) => options.find((e) => statusFor(e.id, injuries) === s)
  return (pick('fine') ?? pick('ease'))?.id ?? null
}

export type AdjustedDay = PlanDay & {
  swapped: Record<string, string> // the new exercise, and the one it stands in for
  left: string[] // out of the session for now
}

// Worked out fresh each time and never saved, so the plan itself can't change.
export function adjustDay(day: PlanDay, injuries: Injury[]): AdjustedDay {
  const taken = new Set(day.exercises.map((e) => e.id))
  const swapped: Record<string, string> = {}
  const left: string[] = []
  const exercises = day.exercises.flatMap((e) => {
    if (statusFor(e.id, injuries) !== 'avoid') return [e]
    const id = replacementFor(e.id, injuries, taken)
    if (!id) {
      left.push(e.id)
      return []
    }
    taken.add(id)
    swapped[id] = e.id
    return [{ ...e, id }]
  })
  return { ...day, exercises, swapped, left }
}

// ─── Lighter for now, and while coming back ─────────────────────

const INJURED_FACTOR = 0.8
// Two lighter sessions, then the usual weight at the lowest reps.
const RETURN_FACTORS = [0.7, 0.85, 1]
const RETURN_DAYS = 56 // after this it's treated like any other long break

export type Easing = {
  kind: 'avoid' | 'injured' | 'returning'
  area: BodyArea
  factor: number
  paused: boolean // not scored, and doesn't set later targets
}

// The last proper sets, which is what "usual weight" means while easing. If
// there are none, sets done just before it started hurting will do, or the ones
// that hurt.
export function usualEntry(workouts: Workout[], exerciseId: string) {
  const entries = entriesFor(workouts, exerciseId).filter((e) => e.sets.length > 0)
  const proper = entries.filter((e) => !e.easy || (e.pausedPartWay && !e.easyDay))
  return entries.findLast((e) => !e.easy && !e.hurt) ?? proper.findLast((e) => !e.hurt) ?? proper.at(-1)
}

// How many sessions of this exercise have gone well since it got better. Null
// once it's back to normal, or if this injury never affected it.
export function returnStep(injury: Injury, exerciseId: string, workouts: Workout[], today: DateKey): number | null {
  const { betterAt } = injury
  if (!betterAt || statusUnder(injury, exerciseId) === 'fine') return null
  if (daysBetween(dateKey(betterAt.toDate()), today) > RETURN_DAYS) return null
  const split = (after: boolean) => workouts.filter((w) => (w.startedAt.toMillis() >= betterAt.toMillis()) === after)
  if (!usualEntry(split(false), exerciseId)) return null // nothing to come back to
  let step = 0
  for (const w of split(true).toReversed()) {
    if (w.kind !== 'strength') continue
    const found = w.exercises.filter((e) => e.exerciseId === exerciseId)
    if (found.some((e) => e.hurt)) step = 0 // even on an easy day
    else if (!w.easy && found.some((e) => e.sets.length > 0)) step++
    if (step === RETURN_FACTORS.length) return null
  }
  return step
}

export function easingFor(exerciseId: string, injuries: Injury[], workouts: Workout[], today: DateKey): Easing | null {
  const active = injuries.filter(isActive)
  const avoid = active.find((i) => statusUnder(i, exerciseId) === 'avoid')
  if (avoid) return { kind: 'avoid', area: avoid.area, factor: 0, paused: true }

  const returning = injuries
    .flatMap((i) => {
      const step = returnStep(i, exerciseId, workouts, today)
      return step === null ? [] : [{ area: i.area, step }]
    })
    .sort((a, b) => a.step - b.step)
    .at(0)
  const factor = returning ? RETURN_FACTORS[returning.step] : 1
  const sore = active.find((i) => statusUnder(i, exerciseId) === 'ease')
  if (sore) return { kind: 'injured', area: sore.area, factor: Math.min(factor, INJURED_FACTOR), paused: true }
  return returning ? { kind: 'returning', area: returning.area, factor, paused: factor < 1 } : null
}

// Better, but some of the plan isn't back to normal yet.
export const isReturning = (injury: Injury, workouts: Workout[], today: DateKey): boolean =>
  PLAN.some((d) => d.exercises.some((e) => returnStep(injury, e.id, workouts, today) !== null))

// ─── When to get help ───────────────────────────────────────────

// From the NHS pages on sprains, joint pain, back pain and chest pain:
// https://www.nhs.uk/conditions/sprains-and-strains/
export const WARNING_SIGNS = [
  'Severe or sudden pain',
  'It keeps getting worse',
  'Numbness, tingling or weakness',
  'Swelling, or it looks out of shape',
  "You can't put weight on it or use it",
]

const PERSISTENT_DAYS = 14

export function adviceFor(injury: InjuryArea & { startedOn: DateKey }, today: DateKey): string[] {
  const { area, warning } = injury
  return [ // emergencies first
    ...(area === 'chest'
      ? ["Chest pain isn't always a strain. Call 999 if it's sudden and won't go away, spreads to your arm, neck, jaw, stomach or back, or comes with sweating, sickness or shortness of breath."]
      : []),
    ...(area === 'lower-back' || area === 'upper-back'
      ? ['Call 999 or go to A&E if both legs are numb, weak or tingling, you lose feeling around your genitals or bottom, your bladder or bowels change, or you have chest pain too.']
      : []),
    ...(warning
      ? [
          'Stop training it, and see a professional before you train it again.',
          "Call 111 if it's very painful, swelling up or not improving. Go to A&E if it's numb or tingling, looks out of shape, you heard a crack, or you can't put weight on it.",
        ]
      : []),
    ...(!warning && daysBetween(injury.startedOn, today) >= PERSISTENT_DAYS
      ? ["It's been 2 weeks or more. See a GP or physio if it isn't getting better."]
      : []),
  ]
}

// Nothing to train around until somebody has ruled out the heart.
export const mustRest = (injuries: Injury[]) => injuries.some((i) => isActive(i) && i.area === 'chest' && !!i.warning)
