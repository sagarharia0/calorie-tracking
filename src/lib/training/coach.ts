import { addDays, dateKey, todayKey } from '../dateKey'
import type { DateKey, Injury, Workout, WorkoutSet } from '../../types/firestore'
import { easingFor, statusFor, statusUnder } from './injuries'
import { MUSCLES, fullWeeks, musclesFor, plannedMuscleSets, weeklyMuscleSets } from './muscles'
import { EXERCISES, PLAN, alternativesFor, getExercise, type Exercise, type SwapGroup } from './plan'
import { WEEKLY_GOAL, isStrength, lastSetsFor, nextTarget, weekProgress, type Target } from './progress'
import { compareSets, daysBetween, entriesFor, isBackAfterBreak, plateauFor, skipEasyDays, strength, topSets, type Entry, type Plateau, type Score } from './score'
import { exerciseName } from './stats'

const RECENT_DAYS = 28

// ─── What to do about one exercise ──────────────────────────────

export type Advice = {
  kind: 'coasting' | 'stalled'
  text: string // what's happening and one next step
  step: string // just the next step
  swapTo?: string // the exercise to do instead
  target?: { kg: number; reps: number } // when the step is a different weight or rep count
}

const say = (kind: Advice['kind'], what: string, step: string, target?: Advice['target']): Advice =>
  ({ kind, text: `${what} ${step}`, step, ...(target ? { target } : {}) })

const trimKg = (kg: number) => Math.round(kg * 100) / 100

function coastingAdvice(id: string, ex: Exercise | undefined, { sessions, latest }: Plateau): Advice {
  const { load, reps } = topSets(id, latest.sets)
  const start = `Same weight and reps for ${sessions} sessions, with reps to spare.`
  const best = Math.max(...reps)
  if (ex && (load > 0 || best >= ex.reps[1])) {
    const target = { kg: trimKg(load + ex.stepKg), reps: ex.reps[0] }
    return say('coasting', start, `Try ${target.kg} kg for ${target.reps} reps a set.`, target)
  }
  const target = ex && { kg: load, reps: Math.min(ex.reps[1], best + 2) }
  return say('coasting', start, `Try ${target?.reps ?? best + 2} reps a set.`, target)
}

const LONG_STALL = 6

function stallAdvice(id: string, ex: Exercise | undefined, { sessions, latest }: Plateau, avoid: Set<string>): Advice {
  const { load, reps } = topSets(id, latest.sets)
  const start = `No progress for ${sessions} sessions, and you're working hard.`
  const swap = ex && alternativesFor(ex.id).find((e) => !avoid.has(e.id))
  const lighterBy = ex ? Math.max(ex.stepKg, Math.round((load * 0.1) / ex.stepKg) * ex.stepKg) : 0
  const canGoLighter = !!ex && load > lighterBy

  if (swap && (sessions >= LONG_STALL || !canGoLighter)) {
    return { ...say('stalled', start, `Swap it for ${swap.name} for a few weeks.`), swapTo: swap.id }
  }
  if (reps.length >= 3 && reps[reps.length - 1] <= reps[0] * 0.7) {
    return say('stalled', start, `Your later sets drop off, so rest a minute longer between them.`)
  }
  if (ex && canGoLighter) {
    const target = { kg: trimKg(load - lighterBy), reps: ex.reps[0] }
    return say('stalled', start, `Take a lighter week: ${target.kg} kg for ${target.reps} reps a set, then build back up.`, target)
  }
  return say('stalled', start, `Take a lighter week, then build back up.`)
}

// Exercises to avoid pushing: any that hurt since then, or that hurt the last
// time they were done, however long ago that was.
const hurtSince = (workouts: Workout[], from: DateKey): Set<string> =>
  new Set([
    ...workouts.filter(isStrength).filter((w) => w.date >= from)
      .flatMap((w) => w.exercises.filter((e) => e.hurt).map((e) => e.exerciseId)),
    ...EXERCISES.map((e) => e.id).filter((id) => skipEasyDays(entriesFor(workouts, id)).at(-1)?.hurt),
  ])

// Exercises the plan worked around at some point since then, for an injury.
const affectedSince = (injuries: Injury[], from: DateKey): string[] =>
  injuries
    .filter((i) => !i.betterAt || dateKey(i.betterAt.toDate()) >= from)
    .flatMap((i) => EXERCISES.map((e) => e.id).filter((id) => statusUnder(i, id) !== 'fine'))

// Null once it's out of date: after a break, or when the swap has been made.
export function adviceFor(workouts: Workout[], exerciseId: string, today: DateKey, injuries: Injury[] = []): Advice | null {
  if (isBackAfterBreak(workouts, exerciseId, today)) return null
  const plateau = plateauFor(exerciseId, entriesFor(workouts, exerciseId))
  if (!plateau) return null
  const ex = getExercise(exerciseId)
  if (plateau.kind === 'coasting') return coastingAdvice(exerciseId, ex, plateau)
  const since = plateau.latest.date
  const from = addDays(since, -RECENT_DAYS)
  // A swap has to be something new, and nothing that hurts.
  const sore = EXERCISES.map((e) => e.id).filter((id) => statusFor(id, injuries) !== 'fine')
  const doneAlready = workouts.filter(isStrength).filter((w) => w.date >= from && w.date <= since)
    .flatMap((w) => w.exercises.map((e) => e.exerciseId))
  const advice = stallAdvice(exerciseId, ex, plateau, new Set([...hurtSince(workouts, from), ...doneAlready, ...sore]))
  const swapped = advice.swapTo && entriesFor(workouts, advice.swapTo).some((e) => e.date > since)
  return swapped ? null : advice
}

// ─── A first weight, from a similar exercise ────────────────────

const STALE_DAYS = 56

// Ratios between exercises differ too much from person to person to assume one.
// So this uses the owner's own: how the two compared when both were being done.
export function guessFromSimilar(ex: Exercise, workouts: Workout[], today: DateKey): { kg: number; from: string } | null {
  if (ex.bodyweight) return null
  const usable = (id: string) =>
    entriesFor(workouts, id)
      .filter((e) => e.sets.length > 0 && !e.easy && !e.hurt)
      .map((e) => ({ date: e.date, ...topSets(id, e.sets) }))
      .filter((e) => e.load > 0)
      .map((e) => ({ ...e, strength: strength(e.load, e.reps) }))
  const own = usable(ex.id)
  const roundDown = (kg: number) => trimKg(Math.floor(kg / ex.stepKg + 1e-9) * ex.stepKg)

  for (const other of alternativesFor(ex.id).filter((o) => !o.bodyweight)) {
    const theirs = usable(other.id)
    const now = theirs.at(-1)
    // Only from something being trained now, and that didn't hurt.
    if (!now || isBackAfterBreak(workouts, other.id, today)) continue
    if (skipEasyDays(entriesFor(workouts, other.id)).at(-1)?.hurt) continue

    const ratios = own.flatMap((a) => {
      const near = theirs.filter((b) => Math.abs(daysBetween(a.date, b.date)) <= RECENT_DAYS)
      return near.length > 0 ? [a.strength / near[near.length - 1].strength] : []
    }).sort((a, b) => a - b)
    let kg = 0
    if (ratios.length > 0) {
      // The weight they could lift for a couple more reps than the target.
      const ratio = ratios[Math.floor(ratios.length / 2)]
      kg = roundDown((ratio * now.strength) / (1 + (ex.reps[0] + 2) / 30))
    } else if (own.length === 0 && ex.perDumbbell && other.perDumbbell) {
      // The same dumbbells and never done before: start one size down.
      kg = roundDown(now.load - ex.stepKg)
    }
    if (kg > 0) return { kg, from: other.name }
  }
  return null
}

// ─── The target for the next session ────────────────────────────

// Below the weight that last hurt, and lower again for each time it hurt before
// a single set was done. Null if no weight is known.
function kgAfterPain(ex: Exercise, entries: Entry[], usual: WorkoutSet[] | null): number | null {
  const run = entries.slice(entries.findLastIndex((e) => !e.hurt && !e.easy) + 1).filter((e) => e.hurt)
  const last = run.at(-1)
  if (last?.hurtAtKg !== undefined) {
    // It was either the last set done or the next one, so go below both.
    const done = last.sets.length > 0 ? topSets(ex.id, last.sets).load : Infinity
    const below = trimKg(Math.min(last.hurtAtKg, done) - ex.stepKg)
    return below > 0 ? below : ex.bodyweight ? 0 : null
  }
  const at = run.findLastIndex((e) => e.sets.length > 0)
  const sets = at < 0 ? usual : run[at].sets
  if (!sets) return ex.bodyweight ? 0 : null
  const kg = trimKg(topSets(ex.id, sets).load - ex.stepKg * (at < 0 ? run.length : run.length - at))
  return kg > 0 ? kg : ex.bodyweight ? 0 : null
}

export function coachedTarget(ex: Exercise, setCount: number, workouts: Workout[], today: DateKey = todayKey(), injuries: Injury[] = []): Target {
  const fill = (reps: number) => Array.from({ length: setCount }, () => reps)
  const usual = lastSetsFor(workouts, ex.id)
  const target = nextTarget(ex, setCount, usual)
  const entries = entriesFor(workouts, ex.id)
  const latest = skipEasyDays(entries).at(-1)

  if (latest?.hurt) {
    return {
      kg: kgAfterPain(ex, entries, usual),
      reps: fill(ex.reps[0]),
      note: 'This hurt last time. Go lighter, and swap or skip it if it hurts again.',
    }
  }
  const newest = workouts[0]?.date
  const lastDone = entries.at(-1)
  if (!lastDone || daysBetween(lastDone.date, newest) > STALE_DAYS) {
    const guess = guessFromSimilar(ex, workouts, today)
    if (guess) {
      return { kg: guess.kg, reps: fill(ex.reps[0]), note: `A guess from your ${guess.from.toLowerCase()}. Change it if it feels wrong.` }
    }
  }
  // After a break, earlier advice is out of date and nothing goes up.
  if (lastDone && isBackAfterBreak(workouts, ex.id, today) && usual && target.kg !== null) {
    return {
      kg: Math.min(target.kg, topSets(ex.id, usual).load),
      reps: fill(ex.reps[0]),
      note: 'First time back after a break. Start here or lighter, then build up.',
    }
  }
  const advice = adviceFor(workouts, ex.id, today, injuries)
  if (!advice) return target
  return advice.target
    ? { kg: advice.target.kg, reps: fill(advice.target.reps), note: advice.text }
    : { ...target, note: advice.text }
}

// ─── Everything worth saying, most useful first ─────────────────

export type Finding = {
  kind: 'stalled-together' | 'coasting' | 'stalled' | 'press-ahead' | 'neglected' | 'consistency'
  title: string
  text: string
}

const groupOf = (id: string) => getExercise(id)?.group

// How much stronger a group of exercises got between the last four weeks and
// the four before, using only exercises done in both. Null if there are none.
function groupChange(workouts: Workout[], group: SwapGroup, today: DateKey): number | null {
  const middle = addDays(today, -RECENT_DAYS)
  const start = addDays(middle, -RECENT_DAYS)
  const changes = EXERCISES.filter((e) => e.group === group && !e.bodyweight).flatMap((e) => {
    const best = (from: DateKey, to: DateKey) => Math.max(0, ...entriesFor(workouts, e.id)
      .filter((x) => x.date > from && x.date <= to && x.sets.length > 0 && !x.easy && !x.hurt)
      .map((x) => topSets(e.id, x.sets))
      .map((x) => strength(x.load, x.reps)))
    const before = best(start, middle)
    const now = best(middle, today)
    return before > 0 && now > 0 ? [now / before - 1] : []
  })
  return changes.length > 0 ? changes.reduce((a, b) => a + b, 0) / changes.length : null
}

const PRESS_AHEAD = 0.1 // smaller gaps are within the noise of the estimate

function recentExercises(workouts: Workout[], today: DateKey): string[] {
  const from = addDays(today, -RECENT_DAYS)
  return [...new Set(
    workouts.filter(isStrength).filter((w) => w.date > from).flatMap((w) => w.exercises.map((e) => e.exerciseId)),
  )]
}

export function findingsFor(workouts: Workout[], today: DateKey, injuries: Injury[] = []): Finding[] {
  const findings: Finding[] = []
  const advice = recentExercises(workouts, today).flatMap((id) => {
    if (easingFor(id, injuries, workouts, today)) return [] // targets are paused
    const a = adviceFor(workouts, id, today, injuries)
    return a ? [{ id, name: exerciseName(id, workouts), ...a }] : []
  })
  const stalled = advice.filter((a) => a.kind === 'stalled')
  const press = stalled.find((a) => groupOf(a.id) === 'press')
  const triceps = stalled.find((a) => groupOf(a.id) === 'triceps')
  const together = press && triceps ? [press, triceps] : []
  if (press && triceps) {
    findings.push({
      kind: 'stalled-together',
      title: `${press.name} and ${triceps.name.toLowerCase()} are stuck together`,
      text: `Both need your triceps, so tired triceps may be holding them back. ${press.name}: ${press.step} ${triceps.name}: ${triceps.step}`,
    })
  }
  for (const a of [...advice.filter((x) => x.kind === 'coasting'), ...stalled.filter((x) => !together.includes(x))]) {
    findings.push({ kind: a.kind, title: a.kind === 'coasting' ? `${a.name}: ready for more` : `${a.name}: stuck`, text: a.text })
  }

  const pressChange = groupChange(workouts, 'press', today)
  const rowChange = groupChange(workouts, 'row', today)
  const hurting = hurtSince(workouts, addDays(today, -RECENT_DAYS))
  const rowsHurt = [...hurting, ...affectedSince(injuries, addDays(today, -RECENT_DAYS))].some((id) => groupOf(id) === 'row')
  if (!rowsHurt && pressChange !== null && rowChange !== null && pressChange > 0 && pressChange - rowChange >= PRESS_AHEAD) {
    findings.push({
      kind: 'press-ahead',
      title: 'Pressing is pulling ahead of rowing',
      text: 'Your presses are improving faster than your rows. Give rows your best effort for the next few weeks.',
    })
  }

  const week = consistency(workouts, today)
  const neglected = neglectedMuscles(workouts, today, injuries)
  if (neglected.length > 0) {
    findings.push({
      kind: 'neglected',
      title: `${neglected[0].muscle}: falling behind`,
      text: `About ${neglected[0].actual} sets a week lately, against ${neglected[0].planned} planned for the days you trained. Don't skip the exercises for it.`,
    })
  }
  if (week.weeks >= 2 && week.gymWeeks * 2 < week.weeks) {
    findings.push({
      kind: 'consistency',
      title: 'Getting there is the next win',
      text: `You reached ${WEEKLY_GOAL.gym} gym sessions in ${week.gymWeeks} of the last ${week.weeks} weeks. Aim for ${WEEKLY_GOAL.gym} this week.`,
    })
  }
  return findings
}

// ─── Trends ─────────────────────────────────────────────────────

// How many recent weeks reached each part of the weekly goal.
export function consistency(workouts: Workout[], today: DateKey) {
  const { from, weeks } = fullWeeks(workouts, today)
  const totals = Array.from({ length: weeks }, (_, i) => weekProgress(workouts, addDays(from, 7 * i)))
  return {
    weeks,
    gymWeeks: totals.filter((t) => t.gym >= WEEKLY_GOAL.gym).length,
    cardioWeeks: totals.filter((t) => t.cardio >= WEEKLY_GOAL.cardio).length,
  }
}

// Exercises done at least twice in four weeks: the first time against the latest.
export function fourWeekProgress(workouts: Workout[], today: DateKey): { up: number; total: number } {
  const from = addDays(today, -RECENT_DAYS)
  const changes = recentExercises(workouts, today).flatMap((id) => {
    const recent = entriesFor(workouts, id).filter((e) => e.date > from && e.sets.length > 0 && !e.easy && !e.hurt)
    return recent.length >= 2 ? [compareSets(id, recent[0].sets, recent[recent.length - 1].sets)] : []
  })
  return { up: changes.filter((c) => c === 'up').length, total: changes.length }
}

// Muscles getting far fewer sets than planned for the plan days that were done,
// so it points at skipped exercises and not at missed sessions. The days don't
// share muscles out evenly, so a full week would be the wrong thing to compare.
export function neglectedMuscles(workouts: Workout[], today: DateKey, injuries: Injury[] = []) {
  const actual = weeklyMuscleSets(workouts, today)
  const { from, to, weeks } = fullWeeks(workouts, today)
  if (!actual || weeks < 2) return []
  const painful = new Set([...hurtSince(workouts, from), ...affectedSince(injuries, from)].flatMap(musclesFor))
  const recent = workouts.filter(isStrength).filter((w) => w.date >= from && w.date < to)
  // Nobody knows what a custom exercise trains, so it might fill the gap.
  const customSets = recent.flatMap((w) => w.exercises).filter((e) => !getExercise(e.exerciseId))
    .reduce((sum, e) => sum + e.sets.length, 0) / weeks
  // Nothing is skipped on a day that was meant to be light, or that had no plan.
  const planned = plannedMuscleSets(recent.filter((w) => !w.easy).flatMap((w) => PLAN.filter((d) => d.id === w.planDay)))
  return MUSCLES
    .map((muscle) => ({ muscle, actual: actual[muscle], planned: Math.round((planned[muscle] / weeks) * 10) / 10 }))
    .filter((m) => m.planned > 0)
    .filter((m) => !painful.has(m.muscle)) // stopping for pain isn't skipping
    .filter((m) => (m.actual + customSets) / m.planned < 0.6)
    .sort((a, b) => a.actual / a.planned - b.actual / b.planned)
}

// ─── What Claude gets to put into words ─────────────────────────

// Finished sentences only, so there's nothing left to work out. Anything about
// pain stays on the phone.
export function factsFor(name: string, score: Score, findings: Finding[]): string[] {
  return [
    `Workout: ${name.slice(0, 80)}. Score: ${score.total} out of 100.`,
    ...score.parts.map((p) => `${p.label}, ${p.points} of ${p.max} points. ${p.why}`),
    ...findings.slice(0, 2).map((f) => `${f.title}. ${f.text}`.slice(0, 400)),
  ]
}
