import type { DateKey, Injury, Workout } from '../../types/firestore'
import { coachedTarget } from './coach'
import { easingFor, usualEntry, yourArea, type Easing } from './injuries'
import type { Exercise } from './plan'
import type { Target } from './progress'
import { entriesFor, topSets } from './score'

const NOTES: Record<Easing['kind'], (area: string) => string> = {
  avoid: (area) => `Best left out while ${area} recovers.`,
  injured: (area) => `Targets are paused for ${area}. Keep it light, and stop if it hurts.`,
  returning: (area) => `Easing back in after ${area}. Lighter on purpose, and not scored.`,
}

const AVOIDED_REPS = 0.5 // if they add it anyway
const AFTER_PAIN = 0.8

// As if the light sessions never happened, to compare with no injury at all.
const withoutLight = (workouts: Workout[], id: string): Workout[] =>
  workouts.map((w) => (w.kind === 'strength'
    ? {
        ...w,
        exercises: w.exercises
          .filter((e) => e.exerciseId !== id || !e.paused || e.pausedPartWay)
          // Only the sets before it was reported were at the usual weight.
          .map((e) => (e.exerciseId === id && e.pausedPartWay ? { ...e, hurtAtKg: undefined } : e)),
      }
    : w))

// The usual target, unless something hurts or has only just got better.
export function targetFor(
  ex: Exercise, setCount: number, workouts: Workout[], injuries: Injury[], today: DateKey,
): Target & { paused: boolean } {
  const target = coachedTarget(ex, setCount, workouts, today, injuries)
  const easing = easingFor(ex.id, injuries, workouts, today)
  if (!easing) return { ...target, paused: false }

  const { paused } = easing
  const avoid = easing.kind === 'avoid'
  const entries = entriesFor(workouts, ex.id)
  const latest = entries.at(-1)
  // From the last proper weight and not the last lighter one, so it can't keep
  // shrinking. If it's only ever been done lighter, that weight is light enough.
  const usual = usualEntry(workouts, ex.id)
  const light = usual ? undefined : entries.findLast((e) => e.sets.length > 0 && !e.hurt)
  const last = usual ?? light
  const load = last ? topSets(ex.id, last.sets).load : target.kg
  // If the only proper weight there's been is one that hurt, start below it.
  const from = usual?.hurt && load !== null ? Math.min(load, target.kg ?? load) : load
  const factor = light && !avoid ? 1 : easing.factor
  const limits = [
    from === null || avoid
      ? 0
      : factor === 1 ? from : Math.round(Math.floor((from * factor) / ex.stepKg + 1e-9) * ex.stepKg * 100) / 100,
  ]
  // How many times running it's hurt before a set was done, and the session before that.
  const hurtAtOnce = entries.length - 1 - entries.findLastIndex((e) => !e.hurt || e.sets.length > 0)
  const before = entries.at(-1 - hurtAtOnce)
  // While it's sore, no heavier than last time. After pain, lighter than that.
  const capped = easing.kind === 'injured' || !!latest?.hurt
  // Where only the later sets were light, those are the ones to go by.
  const partWay = !!before?.pausedPartWay
  if (capped && before?.easy) {
    limits.push(partWay ? Math.min(...before.sets.map((x) => x.kg)) : topSets(ex.id, before.sets).load)
  }
  const stepsDown = hurtAtOnce + (partWay && before?.hurt ? 1 : 0)
  // If it hurt before a set was done, the weight wasn't saved. It was the one
  // suggested, so go a step below that for each time. The target already has.
  const lowest = Math.round((Math.min(...limits) - stepsDown * ex.stepKg) * 100) / 100
  // Never more than it would be with no injury.
  const normal = usual ? coachedTarget(ex, setCount, withoutLight(workouts, ex.id), today, injuries).kg : target.kg
  const eased = Math.min(lowest, latest?.hurt ? target.kg ?? 0 : Infinity, avoid ? Infinity : normal ?? Infinity)
  // With no weight to take off, the reps come down in the same way.
  let reps = ex.reps[0]
  if (ex.bodyweight) {
    reps = Math.ceil(reps * (easing.factor || AVOIDED_REPS))
    const done = before?.sets.map((x) => x.reps) ?? []
    const managed = done.length > 0 && (partWay ? Math.min(...done) : Math.max(...done))
    if (managed && before?.hurt) reps = Math.min(reps, managed) * AFTER_PAIN
    else if (managed && before?.easy && capped) reps = Math.min(reps, managed)
    reps = Math.max(1, Math.floor(reps * AFTER_PAIN ** hurtAtOnce))
  }
  return {
    kg: eased > 0 ? eased : ex.bodyweight ? 0 : null,
    reps: Array.from({ length: setCount }, () => reps),
    note: latest?.hurt && !avoid ? target.note : paused ? NOTES[easing.kind](yourArea(easing.area)) : 'Back to your usual weight. Start with the lower reps.',
    paused,
  }
}
