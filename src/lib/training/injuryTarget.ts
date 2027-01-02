import type { DateKey, Injury, Workout } from '../../types/firestore'
import { coachedTarget } from './coach'
import { easingFor, usualEntry, yourArea, type Easing } from './injuries'
import type { Exercise } from './plan'
import type { Target } from './progress'
import { topSets } from './score'

const NOTES: Record<Easing['kind'], (area: string) => string> = {
  avoid: (area) => `Best left out while ${area} recovers.`,
  injured: (area) => `Targets are paused for ${area}. Keep it light, and stop if it hurts.`,
  returning: (area) => `Easing back in after ${area}. Lighter on purpose, and not scored.`,
}

const AVOIDED_REPS = 0.5 // if they add it anyway

// The usual target, unless something hurts or has only just got better.
export function targetFor(
  ex: Exercise, setCount: number, workouts: Workout[], injuries: Injury[], today: DateKey,
): Target & { paused: boolean } {
  const target = coachedTarget(ex, setCount, workouts, today, injuries)
  const easing = easingFor(ex.id, injuries, workouts, today)
  if (!easing) return { ...target, paused: false }

  const { factor, paused } = easing
  // From the last proper weight and not the last lighter one, so it can't keep shrinking.
  const usual = usualEntry(workouts, ex.id)
  const from = usual ? topSets(ex.id, usual.sets).load : target.kg
  const eased = from === null || easing.kind === 'avoid'
    ? 0
    : factor === 1 ? from : Math.round(Math.floor((from * factor) / ex.stepKg + 1e-9) * ex.stepKg * 100) / 100
  // With no weight to take off, do fewer reps instead.
  const reps = ex.bodyweight ? Math.ceil(ex.reps[0] * (factor || AVOIDED_REPS)) : ex.reps[0]
  return {
    kg: eased > 0 ? eased : ex.bodyweight ? 0 : null,
    reps: Array.from({ length: setCount }, () => reps),
    note: paused ? NOTES[easing.kind](yourArea(easing.area)) : 'Back to your usual weight. Start with the lower reps.',
    paused,
  }
}
