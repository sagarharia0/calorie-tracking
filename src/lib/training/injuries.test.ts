import { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import type { BodyArea, Injury, StrengthWorkout, Workout, WorkoutExercise, WorkoutSet } from '../../types/firestore'
import { addDays, parseKey } from '../dateKey'
import { factsFor, findingsFor, neglectedMuscles } from './coach'
import { AREAS, MOVEMENTS, adjustDay, adviceFor, easingFor, isReturning, mustRest, statusFor } from './injuries'
import { targetFor } from './injuryTarget'
import { EXERCISES, PLAN, getExercise } from './plan'
import { lastSetsFor } from './progress'
import { scoreWorkout } from './score'
import { adjustSession, newSession, swapExercise, toggleHurt, toWorkout } from './session'

const START = '2026-01-05' // a Monday
const at = (n: number, hour = 12) => Timestamp.fromMillis(parseKey(addDays(START, n)).getTime() + hour * 3_600_000)
const hurts = (area: BodyArea, more: Partial<Injury> = {}): Injury =>
  ({ id: area, area, severity: 'mild', movements: [], startedOn: START, ...more })
const sets = (kg: number, ...reps: number[]): WorkoutSet[] => reps.map((r) => ({ kg, reps: r }))
const did = (id: string, s: WorkoutSet[], more: Partial<WorkoutExercise> = {}): WorkoutExercise =>
  ({ exerciseId: id, name: id, sets: s, plannedSets: 3, ...more })
const day = (n: number, exercises: WorkoutExercise[], more: Partial<StrengthWorkout> = {}): StrengthWorkout => ({
  id: `d${n}`, kind: 'strength', name: 'Gym', date: addDays(START, n), startedAt: at(n), finishedAt: at(n), exercises,
  plannedSets: exercises.reduce((sum, e) => sum + (e.plannedSets ?? 0), 0), ...more,
})
const history = (...ws: StrengthWorkout[]): Workout[] => ws.toReversed() // newest first
const target = (id: string, h: Workout[], injuries: Injury[], n: number) =>
  targetFor(getExercise(id)!, 3, h, injuries, addDays(START, n))

// Every change to the plan, written out in full. Changing a rule should mean
// reading and changing these.
const EXPECTED: Record<BodyArea, { mild: string[]; bad: string[] }> = {
  neck: {
    mild: [
      'squat > leg-press',
    ],
    bad: [
      'incline-db-press > chest-press-machine',
      'lat-pulldown out',
      'lateral-raise out',
      'squat > leg-press',
      'overhead-triceps > triceps-pushdown',
      'romanian-deadlift out',
      'bench-press > chest-press-machine',
    ],
  },
  shoulder: {
    mild: [
      'incline-db-press > chest-press-machine',
      'lateral-raise > cable-lateral-raise',
      'squat > leg-press',
      'overhead-triceps > triceps-pushdown',
      'bench-press > chest-press-machine',
    ],
    bad: [
      'chest-supported-row > seated-row',
      'lat-pulldown out',
      'incline-db-press out',
      'lateral-raise out',
      'squat > leg-press',
      'overhead-triceps > triceps-pushdown',
      'romanian-deadlift out',
      'bench-press out',
      'reverse-fly-machine out',
    ],
  },
  chest: {
    mild: [
      'incline-db-press > chest-press-machine',
      'bench-press > chest-press-machine',
    ],
    bad: [
      'chest-supported-row > seated-row',
      'incline-db-press out',
      'squat > leg-press',
      'overhead-triceps > triceps-pushdown',
      'reverse-fly-machine > face-pull',
      'bench-press out',
    ],
  },
  'upper-back': {
    mild: [
      'squat > leg-press',
      'romanian-deadlift > db-romanian-deadlift',
      'seated-row > chest-supported-row',
    ],
    bad: [
      'lat-pulldown out',
      'chest-supported-row out',
      'squat > leg-press',
      'romanian-deadlift out',
      'seated-row out',
      'reverse-fly-machine out',
    ],
  },
  'lower-back': {
    mild: [
      'squat > leg-press',
      'romanian-deadlift out',
      'seated-row > chest-supported-row',
    ],
    bad: [
      'overhead-triceps > triceps-pushdown',
      'calf-raise > leg-press-calf-raise',
      'squat out',
      'romanian-deadlift out',
      'seated-row > chest-supported-row',
      'bench-press > incline-db-press',
      'leg-press out',
    ],
  },
  elbow: {
    mild: [
      'biceps-curl > hammer-curl',
      'overhead-triceps > triceps-pushdown',
    ],
    bad: [
      'lat-pulldown out',
      'incline-db-press out',
      'chest-supported-row out',
      'biceps-curl out',
      'triceps-pushdown out',
      'squat > leg-press',
      'romanian-deadlift out',
      'hammer-curl out',
      'overhead-triceps out',
      'seated-row out',
      'bench-press out',
    ],
  },
  wrist: {
    mild: [
      'biceps-curl > hammer-curl',
      'romanian-deadlift > db-romanian-deadlift',
      'bench-press > incline-db-press',
    ],
    bad: [
      'lat-pulldown out',
      'incline-db-press out',
      'chest-supported-row out',
      'lateral-raise out',
      'biceps-curl out',
      'triceps-pushdown out',
      'squat > leg-press',
      'romanian-deadlift out',
      'hammer-curl out',
      'overhead-triceps out',
      'seated-row out',
      'bench-press out',
    ],
  },
  hip: {
    mild: [
      'squat > leg-press',
      'romanian-deadlift > db-romanian-deadlift',
    ],
    bad: [
      'leg-curl > lying-leg-curl',
      'squat out',
      'romanian-deadlift out',
      'leg-press out',
    ],
  },
  thigh: {
    mild: [
      'squat > leg-press',
      'romanian-deadlift out',
      'leg-curl out',
    ],
    bad: [
      'squat out',
      'romanian-deadlift out',
      'leg-curl out',
      'leg-press out',
    ],
  },
  knee: {
    mild: [
      'squat > leg-press',
    ],
    bad: [
      'squat out',
      'leg-curl out',
      'leg-press out',
    ],
  },
  ankle: {
    mild: [
      'squat > leg-press',
      'calf-raise out',
    ],
    bad: [
      'squat out',
      'romanian-deadlift out',
      'calf-raise out',
      'leg-press out',
    ],
  },
}

const changes = (injury: Injury) => [...new Set(PLAN.flatMap((d) => {
  const { swapped, left } = adjustDay(d, [injury])
  return [...Object.entries(swapped).map(([to, from]) => `${from} > ${to}`), ...left.map((id) => `${id} out`)]
}))]

describe('each body area', () => {
  it.each(AREAS.map((a) => a.id))('%s changes only what it should', (area) => {
    expect(changes(hurts(area))).toEqual(EXPECTED[area].mild)
    expect(changes(hurts(area, { severity: 'bad' }))).toEqual(EXPECTED[area].bad)
  })

  const all = AREAS.flatMap(({ id: area }) => (['mild', 'bad'] as const).flatMap((severity) =>
    [[], ...MOVEMENTS.map((m) => [m.id])].map((movements) => hurts(area, { severity, movements }))))

  it('never leaves in anything to avoid, and keeps the rest as planned', () => {
    for (const injury of all) for (const d of PLAN) {
      const after = adjustDay(d, [injury])
      const ids = after.exercises.map((e) => e.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const e of after.exercises) {
        expect(statusFor(e.id, [injury])).not.toBe('avoid')
        const from = d.exercises.find((x) => x.id === (after.swapped[e.id] ?? e.id))!
        expect(e.sets).toBe(from.sets)
        expect(getExercise(e.id)!.group).toBe(getExercise(from.id)!.group)
      }
      expect(after.exercises.length + after.left.length).toBe(d.exercises.length)
    }
  })

  it('takes out a movement that hurts badly, and never adds to what is allowed', () => {
    const rank = { fine: 0, ease: 1, avoid: 2 }
    for (const injury of all) for (const e of EXERCISES) {
      const plain = statusFor(e.id, [{ ...injury, movements: [] }])
      const now = statusFor(e.id, [injury])
      expect(rank[now]).toBeGreaterThanOrEqual(rank[plain])
      if (injury.movements.includes(e.group)) expect(now).not.toBe('fine')
      if (injury.movements.includes(e.group) && injury.severity === 'bad') expect(now).toBe('avoid')
    }
  })

  it('restores the plan exactly once the injury is removed', () => {
    const before = structuredClone(PLAN)
    for (const injury of all) for (const d of PLAN) adjustDay(d, [injury])
    expect(PLAN).toEqual(before)
    const h = history(day(0, [did('squat', sets(80, 8, 8, 8))]))
    for (const d of PLAN) {
      expect(adjustDay(d, [])).toEqual({ ...d, swapped: {}, left: [] })
      const strip = (s: object) => ({ ...s, startedAt: 0 })
      expect(strip(newSession('w', d, h, []))).toEqual(strip(newSession('w', d, h)))
    }
  })
})

it('uses an easier version of a movement that hurts, or none', () => {
  const back = hurts('lower-back', { movements: ['row'] })
  expect(adjustDay(PLAN[2], [back]).swapped).toMatchObject({ 'chest-supported-row': 'seated-row' })
  expect(adjustDay(PLAN[1], [hurts('knee', { movements: ['squat'] })]).left).toEqual(['squat'])
  // Not a movement this area normally affects, so there's no version known to be easier.
  expect(adjustDay(PLAN[1], [hurts('neck', { movements: ['calves'] })]).left).toContain('calf-raise')
})

it('combines two injuries, and can rule out a whole day', () => {
  const both = [hurts('knee', { severity: 'bad' }), hurts('wrist', { severity: 'bad' })]
  expect(adjustDay(PLAN[0], both).exercises).toEqual([])
  expect(adjustDay(PLAN[1], both).exercises.map((e) => e.id)).toEqual(['calf-raise'])
})

describe('targets', () => {
  const before = day(0, [did('leg-press', sets(100, 10, 10, 10)), did('bench-press', sets(60, 10, 10, 10))])
  const light = (n: number, kg: number) => day(n, [did('leg-press', sets(kg, 10, 10, 10), { paused: true, plannedSets: undefined })])

  it('pauses only what is affected, and never shrinks from one light session to the next', () => {
    const knee = [hurts('knee')]
    expect(target('leg-press', history(before), knee, 2)).toMatchObject({ kg: 80, reps: [10, 10, 10], paused: true })
    expect(target('leg-press', history(before, light(2, 80)), knee, 4)).toMatchObject({ kg: 80, paused: true })
    expect(target('bench-press', history(before), knee, 2)).toMatchObject({ kg: 62.5, paused: false })
    expect(lastSetsFor(history(before, light(2, 80)), 'leg-press')).toEqual(sets(100, 10, 10, 10))
  })

  it('comes back over two lighter sessions, then the usual weight, then as normal', () => {
    const better = [hurts('knee', { betterAt: at(3) })]
    const h = [before, light(2, 80)]
    expect(target('leg-press', history(...h), better, 4)).toMatchObject({ kg: 70, paused: true })
    h.push(light(4, 70))
    expect(target('leg-press', history(...h), better, 6)).toMatchObject({ kg: 80, paused: true }) // 85, in 10 kg steps
    h.push(light(6, 80))
    expect(target('leg-press', history(...h), better, 8)).toMatchObject({ kg: 100, reps: [10, 10, 10], paused: false })
    expect(isReturning(better[0], history(...h), addDays(START, 8))).toBe(true)
    h.push(day(8, [did('leg-press', sets(100, 10, 10, 10))]))
    expect(target('leg-press', history(...h), better, 10)).toMatchObject({ kg: 100, reps: [11, 11, 11], paused: false })
    expect(easingFor('leg-press', better, history(...h), addDays(START, 10))).toBeNull()
  })

  it('starts coming back again if it hurt, and not at all for something never done before', () => {
    const better = [hurts('knee', { betterAt: at(3) })]
    const sore = day(6, [did('leg-press', sets(80, 10), { hurt: true, paused: true })])
    expect(target('leg-press', history(before, light(4, 70), sore), better, 8)).toMatchObject({ kg: 70, paused: true })
    expect(easingFor('leg-curl', better, history(before), addDays(START, 4))).toBeNull()
  })

  it('counts only sessions since it got better, even on the same day', () => {
    const better = [hurts('knee', { betterAt: at(4, 18) })]
    expect(target('leg-press', history(before, light(4, 80)), better, 5)).toMatchObject({ kg: 70 })
  })

  it('goes lighter than a weight that hurt, and stays there while sore', () => {
    const sore = day(2, [did('leg-press', sets(80, 10), { hurt: true, paused: true })])
    const next = target('leg-press', history(before, sore), [hurts('knee')], 4)
    expect(next).toMatchObject({ kg: 70, paused: true })
    expect(next.note).toMatch(/hurt last time/)
    const after = target('leg-press', history(before, sore, light(4, 70)), [hurts('knee')], 6)
    expect(after).toMatchObject({ kg: 70, paused: true })
    expect(after.note).not.toMatch(/hurt last time/)
  })

  it('goes lighter each time it hurts before a set is done', () => {
    const atOnce = (n: number) => day(n, [did('leg-press', [], { hurt: true, paused: true })])
    const knee = [hurts('knee')]
    expect(target('leg-press', history(before, atOnce(2)), knee, 4)).toMatchObject({ kg: 70 })
    expect(target('leg-press', history(before, atOnce(2), atOnce(4)), knee, 6)).toMatchObject({ kg: 60 })
    expect(target('leg-press', history(before, atOnce(2), light(4, 70)), knee, 6)).toMatchObject({ kg: 70 })
    expect(target('leg-press', history(before, atOnce(4)), [hurts('knee', { betterAt: at(3) })], 6)).toMatchObject({ kg: 60 })
  })

  it('goes below a weight lowered by hand if that hurts at once', () => {
    const atOnce = day(4, [did('leg-press', [], { hurt: true, paused: true })])
    expect(target('leg-press', history(before, light(2, 50)), [hurts('knee')], 4)).toMatchObject({ kg: 50 })
    expect(target('leg-press', history(before, light(2, 50), atOnce), [hurts('knee')], 6)).toMatchObject({ kg: 40 })
    expect(target('leg-press', history(before, light(2, 50), atOnce), [hurts('knee', { betterAt: at(5) })], 6)).toMatchObject({ kg: 40 })
  })

  // Every mix of three sessions: as suggested or lowered by hand, fine, hurting
  // or hurting at once, on easy days or not, and reported before or part-way.
  it.each([['sore', undefined], ['better from the start', 1], ['better by the end', 7]])(
    'never suggests a weight that just hurt, while %s', (_, betterOn) => {
      const wrong: string[] = []
      let checked = 0
      const go = (h: Workout[], n: number, path: string) => {
        const injuries = (on: number) => [hurts('knee', betterOn !== undefined && on >= betterOn ? { betterAt: at(betterOn) } : {})]
        const shown = target('leg-press', h, injuries(n), n)
        if (n > 7 || shown.kg === null || !shown.paused) return
        for (const kg of [shown.kg, shown.kg - 20].filter((x) => x > 0)) for (const easy of [false, true])
          for (const how of ['fine', 'hurt', 'at once'] as const) for (const partWay of n === 2 ? [false, true] : [false]) {
            const reps = how === 'at once' ? [] : sets(kg, 10)
            const w = day(n, [did('leg-press', partWay ? [...sets(100, 10), ...reps] : reps, {
              paused: true, plannedSets: undefined, ...(how === 'fine' ? {} : { hurt: true, hurtAtKg: kg }), ...(partWay ? { pausedPartWay: true } : {}),
            })], easy ? { easy } : {})
            const after = [w, ...h]
            const next = target('leg-press', after, injuries(n + 2), n + 2).kg
            const at = `${path} | ${kg} ${how}${easy ? ' easy' : ''}${partWay ? ' part-way' : ''}`
            checked++
            if (next !== null && how !== 'fine' && next >= kg) wrong.push(`${at} > ${next}`)
            if (next !== null && how === 'fine' && betterOn === undefined && next > kg) wrong.push(`${at} > ${next}`)
            go(after, n + 2, at)
          }
      }
      go(history(before), 2, '')
      go(history({ ...before, easy: true }), 2, 'only an easy day')
      expect(wrong.slice(0, 10)).toEqual([])
      expect(checked).toBeGreaterThan(500)
    })

  it('never suggests more than it would with no injury', () => {
    // Done long ago, when stronger, and now guessed from a similar exercise.
    const press = (n: number, machine: number | null, dumbbell: number) => day(n, [
      ...(machine ? [did('chest-press-machine', sets(machine, 10, 10, 10))] : []),
      did('incline-db-press', sets(dumbbell, 10, 10, 10)),
    ])
    const old = history(press(0, 80, 30), press(197, null, 16), press(200, null, 16))
    const normal = target('chest-press-machine', old, [], 202).kg!
    expect(normal).toBeLessThan(60)
    expect(target('chest-press-machine', old, [hurts('shoulder')], 202).kg).toBeLessThanOrEqual(normal)

    // The guess hurt at once, and the injury was only reported afterwards.
    // Here the exercise it was guessed from hurt too, or there's been a rest.
    const atOnce = did('chest-press-machine', [], { hurt: true, hurtAtKg: normal })
    for (const more of [[], [did('incline-db-press', [], { hurt: true, hurtAtKg: 16 })]]) for (const later of [204, 215]) {
      const h = [day(202, [atOnce, ...more]), ...old]
      expect(target('chest-press-machine', h, [hurts('shoulder')], later).kg).toBeLessThan(normal)
      expect(target('chest-press-machine', h, [], later).kg).toBeLessThan(normal)
    }

    // Too heavy to reach the lowest reps, so it comes down.
    const heavy = history(day(0, [did('chest-press-machine', sets(50, 5, 4, 4), { paused: true })]))
    expect(target('chest-press-machine', heavy, [hurts('shoulder')], 2)).toMatchObject({ kg: 45 })
    const few = day(0, [did('leg-press', sets(100, 7, 6, 6))])
    const better = [hurts('knee', { betterAt: at(1) })]
    expect(target('leg-press', history(few, light(2, 70), light(4, 80)), better, 6)).toMatchObject({ kg: 90, paused: false })
  })

  it('ends easing back in below the usual weight if that is what hurt', () => {
    for (const more of [{}, { hurtAtKg: 100 }]) {
      const first = day(1, [did('leg-press', [], { hurt: true, ...more })])
      const h = history(before, first, light(4, 60), light(6, 80))
      expect(target('leg-press', h, [hurts('knee', { betterAt: at(3) })], 8)).toMatchObject({ kg: 90, paused: false })
    }
  })

  it('takes only one step off, and comes back to the usual weight', () => {
    const partWay = day(2, [did('leg-press', sets(100, 10), { paused: true, pausedPartWay: true, hurt: true, hurtAtKg: 80 })])
    expect(target('leg-press', history(before, partWay), [hurts('knee')], 4)).toMatchObject({ kg: 70 })
    const better = [hurts('knee', { betterAt: at(3) })]
    expect(target('leg-press', history(before, partWay, light(4, 60), light(6, 80)), better, 8)).toMatchObject({ kg: 90, paused: false })
    const lowered = day(2, [did('leg-press', [], { hurt: true, hurtAtKg: 50 })]) // reported afterwards
    expect(target('leg-press', history(before, lowered), [hurts('knee')], 4)).toMatchObject({ kg: 40 })
  })

  it('makes an exercise lighter even if it was only ever done on an easy day', () => {
    const h = history({ ...before, easy: true })
    expect(target('leg-press', h, [hurts('knee')], 2)).toMatchObject({ kg: 80, paused: true })
    expect(target('leg-press', h, [hurts('knee', { betterAt: at(1) })], 2)).toMatchObject({ kg: 70, paused: true })
  })

  it('goes by the light sets when it was reported part-way through', () => {
    const partWay = (id: string, s: WorkoutSet[], hurt: boolean) =>
      day(2, [did(id, s, { paused: true, pausedPartWay: true, ...(hurt ? { hurt } : {}) })])
    const next = (s: WorkoutSet[], hurt: boolean) =>
      target('leg-press', history(before, partWay('leg-press', s, hurt)), [hurts('knee')], 4).kg
    expect(next([...sets(100, 10), ...sets(80, 10)], true)).toBe(70)
    expect(next(sets(100, 10), true)).toBe(70) // the light set wasn't ticked
    expect(next([...sets(100, 10), ...sets(50, 10, 10)], false)).toBe(50)
    expect(next([...sets(100, 10), ...sets(80, 10, 10)], false)).toBe(80)
    const calves = (s: WorkoutSet[]) => target('calf-raise', history(
      day(0, [did('calf-raise', sets(0, 12, 12))]), partWay('calf-raise', s, true)), [hurts('lower-back')], 4).reps[0]
    expect(calves(sets(0, 12, 8))).toBe(6)
    expect(calves(sets(0, 12))).toBe(6)
  })

  it('starts coming back again after pain on an easy day, which is no step forward itself', () => {
    const better = [hurts('knee', { betterAt: at(3) })]
    const easy = (hurt: boolean) => day(6, [did('leg-press', sets(80, 10), { paused: true, ...(hurt ? { hurt } : {}) })], { easy: true })
    expect(target('leg-press', history(before, light(4, 70), easy(true), light(8, 70)), better, 10)).toMatchObject({ kg: 80, paused: true })
    expect(target('leg-press', history(before, light(4, 70), easy(false)), better, 8)).toMatchObject({ kg: 80, paused: true })
  })

  it('takes one step off each time, after a session that hurt part-way', () => {
    const sore = day(2, [did('leg-press', sets(80, 10), { hurt: true, paused: true })])
    const atOnce = (n: number) => day(n, [did('leg-press', [], { hurt: true, paused: true })])
    expect(target('leg-press', history(before, sore, atOnce(4)), [hurts('knee')], 6)).toMatchObject({ kg: 60 })
    expect(target('leg-press', history(before, sore, atOnce(4), atOnce(6)), [hurts('knee')], 8)).toMatchObject({ kg: 50 })
  })

  it('eases back in even if it hurt the first time it was ever done', () => {
    const first = day(0, [did('leg-press', sets(100, 10), { hurt: true })])
    const better = [hurts('knee', { betterAt: at(1) })]
    expect(target('leg-press', history(first), [hurts('knee')], 2)).toMatchObject({ kg: 70, paused: true })
    expect(target('leg-press', history(first), better, 2)).toMatchObject({ kg: 60, paused: true })
    expect(target('leg-press', history(first, light(2, 60)), better, 4)).toMatchObject({ kg: 70, paused: true })
    // Below the weight that hurt, even at the end.
    expect(target('leg-press', history(first, light(2, 60), light(4, 70)), better, 6)).toMatchObject({ kg: 90, paused: false })
  })

  it('goes lighter still if the first session back hurts, then carries on up', () => {
    const better = [hurts('knee', { betterAt: at(3) })]
    const sore = day(4, [did('leg-press', sets(70, 10), { hurt: true, paused: true })])
    expect(target('leg-press', history(before, sore), better, 6)).toMatchObject({ kg: 60, paused: true })
    expect(target('leg-press', history(before, sore, light(6, 60)), better, 8)).toMatchObject({ kg: 80, paused: true })
  })

  it('holds steady for a stand-in only ever done while hurt', () => {
    const shoulder = [hurts('shoulder')]
    const press = (n: number, kg: number) => day(n, [did('chest-press-machine', sets(kg, 8, 8, 8), { paused: true })])
    expect(target('chest-press-machine', history(press(0, 50)), shoulder, 2)).toMatchObject({ kg: 50, paused: true })
    expect(target('chest-press-machine', history(press(0, 50), press(2, 50)), shoulder, 4)).toMatchObject({ kg: 50 })
  })

  it('lowers reps after pain, and never raises them while sore, with no weight to change', () => {
    const calves = (n: number, reps: number[], more: Partial<WorkoutExercise> = {}) =>
      day(n, [did('calf-raise', sets(0, ...reps), { paused: true, ...more })])
    const back = [hurts('lower-back')]
    const usual = day(0, [did('calf-raise', sets(0, 12, 12, 12))])
    const reps = (...h: StrengthWorkout[]) => target('calf-raise', history(...h), back, 9).reps[0]
    expect(reps(usual, calves(2, [8], { hurt: true }))).toBe(6)
    expect(reps(usual, calves(2, [8], { hurt: true }), calves(4, [6, 6, 6]))).toBe(6)
    expect(reps(usual, calves(2, [], { hurt: true }))).toBe(6)
    expect(reps(calves(0, [8, 8, 8]))).toBe(8) // never done before it hurt
  })

  it('takes reps off when there is no weight to take off', () => {
    const h = history(day(0, [did('calf-raise', sets(0, 12, 12, 12))]))
    expect(target('calf-raise', h, [hurts('lower-back')], 2)).toMatchObject({ kg: 0, reps: [8, 8, 8], paused: true })
  })
})

describe('sessions and scores', () => {
  const knee = [hurts('knee')]

  it('leaves paused exercises out of the plan, the score and later targets', () => {
    const s = newSession('w', PLAN[2], [], knee)
    expect(s.plannedSets).toBe(14) // 17, less 3 of leg press
    expect(s.exercises.find((e) => e.exerciseId === 'leg-press')).toMatchObject({ paused: true })
    s.exercises.forEach((e) => e.sets.forEach((x) => { x.kg = '20'; x.done = true }))
    const w = { ...toWorkout(s, new Date()), id: 'w' }
    expect(w.exercises.find((e) => e.exerciseId === 'leg-press')).toMatchObject({ paused: true })
    w.exercises.forEach((e) => { if (!e.paused) e.repsLeft = '1-2' })
    const score = scoreWorkout([w], 'w')!
    expect(score.total).toBe(100)
    expect(score.parts.find((p) => p.key === 'sets')?.why).toBe('14 of 14 planned sets done.')
    expect(score.notes.join()).toMatch(/1 exercise kept light/)
    expect(factsFor('Gym', score, []).join()).not.toMatch(/recover|hurt|light/) // stays on the phone
  })

  it('does not mark down swapping to a paused exercise part-way through', () => {
    const s = newSession('w', PLAN[1], [], [hurts('knee', { severity: 'mild' })])
    const i = s.exercises.findIndex((e) => e.exerciseId === 'romanian-deadlift')
    const [swapped] = swapExercise(s.exercises[i], 'db-romanian-deadlift', [], [hurts('hip')])
    expect(swapped).toMatchObject({ paused: true, plannedSets: 3 })
    s.exercises[i] = swapped
    s.exercises.forEach((e) => { e.sets.forEach((x) => { x.kg = '20'; x.done = true }); e.repsLeft = '1-2' })
    expect(scoreWorkout([{ ...toWorkout(s, new Date()), id: 'w' }], 'w')?.total).toBe(100)
  })

  it('puts a workout back when the injury is removed, keeping sets done since', () => {
    const wrist = [hurts('wrist', { severity: 'bad' })]
    for (const d of PLAN) for (const start of [newSession('w', d, []), newSession('w', d, [], wrist)]) {
      const plain = { ...newSession('w', d, []), startedAt: start.startedAt }
      const hurt = adjustSession(start, [], wrist)
      expect(adjustSession(hurt, [], wrist)).toEqual(hurt) // safe to run twice
      // Through storage, as the app does.
      expect(adjustSession(JSON.parse(JSON.stringify(hurt)), [], [])).toEqual(plain)
    }
    const s = newSession('w', PLAN[1], [])
    s.exercises[0].sets[0] = { kg: '60', reps: '6', done: true }
    const hurt = adjustSession(s, [], [hurts('knee', { severity: 'bad' })])
    hurt.exercises[1].sets[0].done = true // Romanian deadlift
    const back = adjustSession(hurt, [], [])
    expect(back.exercises.map((e) => e.exerciseId)).toEqual(PLAN[1].exercises.map((e) => e.id))
    expect(back.exercises.slice(0, 2).map((e) => e.sets[0].done)).toEqual([true, true])
    expect(back.exercises[0]).toMatchObject({ plannedSets: 5, sets: s.exercises[0].sets })
    expect(back.exercises[0].paused).toBeFalsy()
    expect(back.plannedSets).toBe(s.plannedSets)
  })

  const yesterday = Timestamp.fromMillis(Date.now() - 86_400_000) // sessions always start today
  const pressed = history(day(0, [did('leg-press', sets(100, 10, 10, 10))]))
  const press = (s: { exercises: { exerciseId: string }[] }) => s.exercises.findIndex((e) => e.exerciseId === 'leg-press')

  it.each([['removed', []], ['better', [hurts('knee', { betterAt: yesterday })]]])(
    'keeps light sets light when the injury is %s mid-workout', (_, after) => {
      const s = newSession('w', PLAN[2], pressed, knee)
      const i = press(s)
      expect(s.exercises[i].sets[0].kg).toBe('80')
      s.exercises[i].sets[0].done = true
      const back = adjustSession(s, pressed, after)
      expect(back.exercises[i]).toMatchObject({ paused: true })
      const done = toWorkout(back, new Date()).exercises.find((e) => e.exerciseId === 'leg-press')
      expect(done).toMatchObject({ paused: true, sets: [{ kg: 80, reps: 10 }] })
      expect(adjustSession(back, pressed, after).exercises[i]).toMatchObject({ paused: true })
    })

  it('lightens the sets left of an exercise already started, and can undo it', () => {
    const s = newSession('w', PLAN[2], pressed)
    const i = press(s)
    s.exercises[i].sets[0].done = true
    const kgs = (x: typeof s) => x.exercises[i].sets.map((e) => e.kg)
    expect(kgs(s)).toEqual(['100', '100', '100'])
    const hurt = adjustSession(s, pressed, knee)
    expect(kgs(hurt)).toEqual(['100', '80', '80'])
    expect(adjustSession(hurt, pressed, knee)).toEqual(hurt)
    const better = adjustSession(hurt, pressed, [hurts('knee', { betterAt: yesterday })])
    expect(kgs(better)).toEqual(['100', '70', '70'])
    expect(better.exercises[i].paused).toBe(true)
    hurt.exercises[i].sets[1].done = true
    expect(kgs(adjustSession(hurt, pressed, []))).toEqual(['100', '80', '100'])
    s.exercises[i].sets[0].done = false
    s.exercises[i].hurt = true // before the first set
    const bad = adjustSession(s, pressed, [hurts('knee', { severity: 'bad' })])
    expect(bad.exercises[i]).toMatchObject({ hurt: true, sets: [] })
    expect(kgs(adjustSession(bad, pressed, []))).toEqual(['100', '100', '100'])
  })

  it('eases off an exercise first done just before it started hurting', () => {
    const s = newSession('w', PLAN[2], [])
    const i = press(s)
    s.exercises[i].sets.forEach((x) => { x.kg = '100'; x.done = true })
    const first: Workout = { ...toWorkout(adjustSession(s, [], knee), at(0).toDate()), id: 'w', date: START, startedAt: at(0) }
    expect(target('leg-press', [first], knee, 2)).toMatchObject({ kg: 80, paused: true })
    expect(target('leg-press', [first], [hurts('knee', { betterAt: at(1) })], 2)).toMatchObject({ kg: 70, paused: true })
  })

  it('keeps a lower weight typed since, until the injury is removed', () => {
    const both = [...knee, hurts('ankle')]
    for (const ticked of [true, false]) {
      const s = newSession('w', PLAN[2], pressed)
      const i = press(s)
      s.exercises[i].sets[0].done = ticked
      const hurt = adjustSession(s, pressed, knee)
      hurt.exercises[i].sets.forEach((x) => { if (!x.done) x.kg = '50' })
      expect(adjustSession(hurt, pressed, both).exercises[i].sets.at(-1)?.kg).toBe('50')
      expect(adjustSession(hurt, pressed, []).exercises[i].sets.at(-1)?.kg).toBe('100')
    }
  })

  it('never raises the reps left when it hurts again or is updated', () => {
    const calves = history(day(0, [did('calf-raise', sets(0, 12, 12))]))
    const s = newSession('w', PLAN[1], calves, [hurts('lower-back', { betterAt: yesterday })])
    const left = (x: typeof s) => x.exercises.find((e) => e.exerciseId === 'calf-raise')!.sets
    expect(left(s)[0].reps).toBe('7')
    const again = adjustSession(s, calves, [hurts('lower-back')])
    expect(left(again)[0].reps).toBe('7')
    left(again).forEach((x) => { x.reps = '5' })
    expect(left(adjustSession(again, calves, [hurts('lower-back'), hurts('neck')]))[0].reps).toBe('5')
  })

  it('hands the sets left of a started exercise to an easier one', () => {
    const ids = (x: { exercises: { exerciseId: string }[] }) => x.exercises.map((e) => e.exerciseId)
    for (const ticked of [2, 0]) {
      const s = newSession('w', PLAN[1], [])
      s.exercises[0].sets.slice(0, ticked).forEach((x) => { x.kg = '60'; x.done = true })
      s.exercises[0].hurt = true
      const neck = [hurts('neck')] // leg press is fine
      const hurt = adjustSession(s, [], neck)
      expect(ids(hurt).slice(0, 3)).toEqual(['squat', 'leg-press', 'romanian-deadlift'])
      expect(hurt.exercises.slice(0, 2).map((e) => e.sets.length)).toEqual([ticked, 5 - ticked])
      expect(hurt.exercises[1].plannedSets).toBe(5 - ticked)
      expect(adjustSession(hurt, [], neck)).toEqual(hurt)
      const back = adjustSession(hurt, [], [])
      expect(ids(back)).toEqual(ids(s))
      expect(back.exercises[0].sets).toHaveLength(5)
      expect(back.plannedSets).toBe(s.plannedSets)

      hurt.exercises[1].sets[0].done = true // started, so it stays
      for (const after of [adjustSession(hurt, [], neck), adjustSession(hurt, [], [])]) {
        expect(ids(after).slice(0, 3)).toEqual(['squat', 'leg-press', 'romanian-deadlift'])
        expect(after.exercises[0].sets).toHaveLength(ticked)
      }
    }
  })

  const totals = (x: { exercises: { exerciseId: string; sets: unknown[] }[] }) =>
    x.exercises.filter((e) => getExercise(e.exerciseId)!.group === 'squat').map((e) => [e.exerciseId, e.sets.length])
  const sore = () => {
    const s = newSession('w', PLAN[1], [])
    s.exercises[0].sets.slice(0, 2).forEach((x) => { x.kg = '60'; x.done = true })
    return s
  }

  it('remembers the weight on screen when it hurt, through a swap and a report', () => {
    const s = newSession('w', PLAN[1], [])
    s.exercises[0].sets.forEach((x) => { x.kg = '60' })
    s.exercises[0] = toggleHurt(s.exercises[0])
    expect(toggleHurt(s.exercises[0])).toMatchObject({ hurt: false, hurtAtKg: undefined })
    const swapped = { ...s, exercises: [...swapExercise(s.exercises[0], 'leg-press', []), ...s.exercises.slice(1)] }
    for (const x of [s, swapped, adjustSession(s, [], knee), adjustSession(swapped, [], knee)]) {
      expect(toWorkout(x, new Date()).exercises[0]).toMatchObject({ exerciseId: 'squat', sets: [], hurt: true, hurtAtKg: 60 })
    }
  })

  it('adds nothing when it was swapped before the injury was reported', () => {
    const s = sore()
    s.exercises[0].hurt = true
    s.exercises.splice(0, 1, ...swapExercise(s.exercises[0], 'leg-press', []))
    for (const finished of [false, true]) {
      s.exercises[1].sets.forEach((x) => { x.done = finished })
      const hurt = adjustSession(s, [], knee)
      expect(totals(hurt)).toEqual([['squat', 2], ['leg-press', 3]])
      expect(hurt.exercises[1].paused).toBe(true)
      expect(totals(adjustSession(hurt, [], []))).toEqual([['squat', 2], ['leg-press', 3]])
    }
  })

  it('keeps the same number of sets when the stand-in is swapped too', () => {
    const hurt = adjustSession(sore(), [], knee)
    expect(totals(hurt)).toEqual([['squat', 2], ['leg-press', 3]])
    hurt.exercises.splice(1, 1, ...swapExercise(hurt.exercises[1], 'goblet-squat', [], knee))
    expect(totals(adjustSession(hurt, [], []))).toEqual([['squat', 5]])
    hurt.exercises[1].sets.forEach((x) => { x.done = true })
    for (const after of [[], knee, [hurts('knee', { betterAt: yesterday })]]) {
      expect(totals(adjustSession(hurt, [], after))).toEqual([['squat', 2], ['goblet-squat', 3]])
    }
  })

  it('keeps your own swap through an update, and undoes it when the injury is removed', () => {
    const both = [...knee, hurts('neck')]
    const start = newSession('w', PLAN[1], [])
    for (const s of [start, sore()]) {
      const hurt = adjustSession(s, [], knee)
      const i = hurt.exercises.findIndex((e) => e.exerciseId === 'leg-press')
      hurt.exercises.splice(i, 1, ...swapExercise(hurt.exercises[i], 'goblet-squat', [], knee))
      hurt.exercises[i].sets.forEach((x) => { x.kg = '10' })
      const updated = adjustSession(adjustSession(hurt, [], both), [], knee)
      expect(totals(updated)).toEqual(totals(hurt))
      expect(updated.exercises[i].sets[0].kg).toBe('10')
      const back = adjustSession(updated, [], [])
      expect(totals(back)).toEqual([['squat', 5]])
      expect(back.plannedSets).toBe(s.plannedSets)
      // No longer safe, so it goes.
      expect(totals(adjustSession(hurt, [], [hurts('wrist')])).map(([id]) => id)).not.toContain('goblet-squat')
    }
  })

  it('never makes a light exercise heavier when it hurts again', () => {
    const s = newSession('w', PLAN[2], pressed, [hurts('knee', { betterAt: yesterday })])
    expect(s.exercises[press(s)].sets[0].kg).toBe('70')
    expect(adjustSession(s, pressed, knee).exercises[press(s)].sets[0].kg).toBe('70')
  })

  it('changes what is left of a workout in progress, and keeps what was done', () => {
    const s = newSession('w', PLAN[1], [])
    s.exercises[0].sets[0] = { kg: '60', reps: '6', done: true } // squat
    const after = adjustSession(s, [], [hurts('knee', { severity: 'bad' })])
    expect(after.exercises.map((e) => e.exerciseId)).toEqual(
      ['squat', 'romanian-deadlift', 'hammer-curl', 'overhead-triceps', 'calf-raise'])
    expect(after.exercises[0]).toMatchObject({ paused: true, sets: [{ kg: '60', reps: '6', done: true }] })
    expect(after.plannedSets).toBe(s.plannedSets! - 5 - 2) // squat and leg curl
  })
})

describe('coaching', () => {
  const weeks = history(...Array.from({ length: 9 }, (_, i) =>
    day(i * 3, [did('bench-press', sets(60, 8, 8, 8), { repsLeft: '0' })], { planDay: 'B' })))

  it("doesn't call muscles neglected while the plan works around them", () => {
    const today = addDays(START, 28)
    expect(neglectedMuscles(weeks, today).map((m) => m.muscle)).toContain('Front thighs')
    for (const injury of [hurts('knee'), hurts('knee', { betterAt: at(20) })]) {
      expect(neglectedMuscles(weeks, today, [injury]).map((m) => m.muscle)).not.toContain('Front thighs')
    }
  })

  it('says nothing about being stuck while targets are paused, and never suggests a sore swap', () => {
    const today = addDays(START, 24)
    const stuck = (injuries: Injury[]) => findingsFor(weeks, today, injuries).filter((f) => f.kind === 'stalled')
    expect(stuck([])).toHaveLength(1)
    expect(stuck([hurts('shoulder')])).toHaveLength(0)
  })
})

describe('getting help', () => {
  it('speaks up for warning signs, chest pain, backs and anything lasting 2 weeks', () => {
    expect(adviceFor(hurts('knee'), addDays(START, 13))).toEqual([])
    expect(adviceFor(hurts('knee'), addDays(START, 14)).join()).toMatch(/GP or physio/)
    expect(adviceFor(hurts('knee', { warning: true }), START).join()).toMatch(/see a professional.*111.*A&E/)
    expect(adviceFor(hurts('chest'), START).join()).toMatch(/999/)
    expect(adviceFor(hurts('chest', { warning: true }), START)[0]).toMatch(/999/) // first
    expect(adviceFor(hurts('lower-back'), START).join()).toMatch(/999/)
  })
  it('rules out training with a worrying chest pain', () => {
    expect(mustRest([hurts('chest', { warning: true })])).toBe(true)
    expect(mustRest([hurts('chest'), hurts('knee', { warning: true })])).toBe(false)
  })
})
