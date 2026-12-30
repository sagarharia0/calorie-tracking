import { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { checkNote } from '../../../functions/src/checkNote'
import type { RepsLeft, StrengthWorkout, Workout, WorkoutExercise, WorkoutSet } from '../../types/firestore'
import { addDays } from '../dateKey'
import {
  adviceFor as adviceOn, coachedTarget as targetOn, consistency, factsFor, findingsFor, fourWeekProgress, guessFromSimilar as guessOn, neglectedMuscles,
} from './coach'
import { plannedMuscleSets, weeklyMuscleSets } from './muscles'
import { PLAN, estimateMinutes, getExercise, type Exercise } from './plan'
import { compareSets, scoreWorkout } from './score'
import { exerciseByName, newSession, swapExercise, toWorkout } from './session'

const ts = Timestamp.fromMillis(0)
const START = '2026-01-05' // a Monday
const sets = (kg: number, ...reps: number[]): WorkoutSet[] => reps.map((r) => ({ kg, reps: r }))
const did = (id: string, s: WorkoutSet[], repsLeft?: RepsLeft, more: Partial<WorkoutExercise> = {}): WorkoutExercise =>
  ({ exerciseId: id, name: id, sets: s, plannedSets: 3, ...(repsLeft ? { repsLeft } : {}), ...more })
const day = (n: number, exercises: WorkoutExercise[], more: Partial<StrengthWorkout> = {}): StrengthWorkout => ({
  id: `d${n}`, kind: 'strength', name: 'Gym', date: addDays(START, n), startedAt: ts, finishedAt: ts, exercises,
  plannedSets: exercises.reduce((sum, e) => sum + (e.plannedSets ?? 0), 0), ...more,
})
const bench = (n: number, s: WorkoutSet[], repsLeft?: RepsLeft, more: Partial<StrengthWorkout> = {}) =>
  day(n, [did('bench-press', s, repsLeft)], more)
// Written oldest first, as it happened, but used newest first.
const history = (...ws: StrengthWorkout[]): Workout[] => ws.toReversed()
const latestScore = (h: Workout[]) => scoreWorkout(h, h[0].id)
// As if training again on the day of the last workout, unless told otherwise.
const coachedTarget = (ex: Exercise, count: number, h: Workout[], today = h[0].date) => targetOn(ex, count, h, today)
const adviceFor = (h: Workout[], id: string, today = h[0].date) => adviceOn(h, id, today)
const guessFromSimilar = (ex: Exercise, h: Workout[], today = h[0].date) => guessOn(ex, h, today)
const pointsFor = (h: Workout[], key: string) => latestScore(h)?.parts.find((p) => p.key === key)?.points

describe('comparing two sessions', () => {
  it.each([
    ['one more rep', sets(60, 8, 8, 8), sets(60, 9, 8, 8), 'up'],
    ['heavier, back at the lowest reps', sets(60, 10, 10, 10), sets(62.5, 6, 6, 6), 'up'],
    ['one rep fewer', sets(60, 8, 8, 8), sets(60, 8, 8, 7), 'same'],
    ['two reps fewer', sets(60, 8, 8, 8), sets(60, 8, 7, 7), 'down'],
    ['lighter', sets(60, 8, 8, 8), sets(50, 8, 8, 8), 'down'],
    ['heavier but far too few reps', sets(60, 10, 10), sets(65, 3, 3), 'down'],
    ['fewer sets of the same', sets(60, 8, 8, 8), sets(60, 8, 8), 'same'],
    ['a lighter warm-up added', sets(60, 8, 8), [...sets(40, 10), ...sets(60, 8, 8)], 'same'],
  ])('%s', (_, a, b, expected) => expect(compareSets('bench-press', a, b)).toBe(expected))

  it('counts less help on an assisted machine as better', () => {
    expect(compareSets('custom:assisted dip', sets(30, 8), sets(25, 8))).toBe('up')
    expect(compareSets('custom:assisted dip', sets(25, 8), sets(30, 8))).toBe('down')
  })
})

const improving = history(
  bench(0, sets(60, 8, 8, 8), '1-2'), bench(7, sets(60, 9, 9, 9), '1-2'),
  bench(14, sets(60, 10, 10, 10), '1-2'), bench(21, sets(62.5, 6, 6, 6), '1-2'),
)
const flat = (repsLeft: RepsLeft, n = 3) =>
  history(...Array.from({ length: n }, (_, i) => bench(i * 7, sets(60, 8, 8, 8), repsLeft)))

describe('improving', () => {
  it('scores full marks and says why', () => {
    const score = latestScore(improving)!
    expect(score.total).toBe(100)
    expect(score.parts.map((p) => p.why)).toEqual([
      'Compared with last time: better on 1.', '3 of 3 planned sets done.', 'You finished close to your limit.',
    ])
  })
  it('needs no advice', () => {
    expect(adviceFor(improving, 'bench-press')).toBeNull()
    expect(fourWeekProgress(improving, addDays(START, 21))).toEqual({ up: 1, total: 1 })
  })
})

describe('coasting', () => {
  it('scores well below a hard session, and suggests the next weight', () => {
    expect(latestScore(flat('5+'))!.total).toBe(59) // 20 progress + 30 sets + 9 effort
    expect(latestScore(flat('1-2'))!.total).toBe(80)
    expect(adviceFor(flat('3-4'), 'bench-press')).toMatchObject({
      kind: 'coasting', target: { kg: 62.5, reps: 6 },
      text: 'Same weight and reps for 3 sessions, with reps to spare. Try 62.5 kg for 6 reps a set.',
    })
    expect(coachedTarget(getExercise('bench-press')!, 3, flat('3-4'))).toMatchObject({ kg: 62.5, reps: [6, 6, 6] })
  })
  it('takes three sessions and a known effort', () => {
    expect(adviceFor(flat('3-4', 2), 'bench-press')).toBeNull()
    const unanswered = history(bench(0, sets(60, 8)), bench(7, sets(60, 8)), bench(14, sets(60, 8)))
    expect(adviceFor(unanswered, 'bench-press')).toBeNull()
  })
  it('reads the hardest sets on an assisted machine, not the warm-up', () => {
    const id = 'custom:assisted pull-up'
    const h = history(...[0, 7, 14].map((n) => day(n, [did(id, [...sets(40, 12), ...sets(25, 6, 6, 6)], '3-4')])))
    expect(adviceFor(h, id)?.text).toContain('Try 8 reps a set')
  })
  it('asks for more reps when there is no weight to add yet', () => {
    const h = history(...[0, 7, 14].map((n) => day(n, [did('pull-up', sets(0, 6, 6), '3-4')])))
    expect(adviceFor(h, 'pull-up')?.target).toEqual({ kg: 0, reps: 8 })
  })
})

describe('stalled', () => {
  it('suggests a lighter week, which is not marked down', () => {
    const stalled = flat('0')
    expect(adviceFor(stalled, 'bench-press')).toMatchObject({ kind: 'stalled', target: { kg: 55, reps: 6 } })
    const after = [bench(21, sets(55, 6, 6, 6), '1-2'), ...stalled]
    expect(latestScore(after)).toMatchObject({ total: 100, notes: [expect.stringContaining('not marked down')] })
    expect(adviceFor(after, 'bench-press')).toBeNull()
  })
  it('sees through a rep lost and regained', () => {
    const h = history(bench(0, sets(60, 8, 8, 8), '0'), bench(7, sets(60, 8, 8, 7), '0'), bench(14, sets(60, 8, 8, 8), '1-2'))
    expect(adviceFor(h, 'bench-press')?.kind).toBe('stalled')
  })
  it('does not mistake building back up from a small step down', () => {
    const h = history(bench(0, sets(60, 5, 5, 5), '0'), bench(7, sets(57.5, 6, 6, 6), '1-2'), bench(14, sets(57.5, 7, 7, 7), '1-2'))
    expect(adviceFor(h, 'bench-press')).toBeNull()
    expect(coachedTarget(getExercise('bench-press')!, 3, h)).toMatchObject({ kg: 57.5, reps: [8, 8, 8] })
  })
  it('suggests more rest when later sets drop off, and a swap when it goes on', () => {
    const drop = history(...[0, 7, 14].map((n) => bench(n, sets(60, 10, 8, 6), '0')))
    expect(adviceFor(drop, 'bench-press')?.text).toContain('rest a minute longer')
    expect(adviceFor(flat('0', 6), 'bench-press')?.text).toContain('Swap it for Incline dumbbell press')
  })
  it('never suggests swapping to something that hurt, however long ago', () => {
    const h = [...flat('0', 6), day(-60, [did('incline-db-press', sets(20, 8), undefined, { hurt: true })])]
    expect(adviceFor(h, 'bench-press')?.text).toContain('Swap it for Chest press machine')
  })
  it('swaps to something new when following the plan, and keeps saying so', () => {
    const weeks = Array.from({ length: 6 }, (_, w) => PLAN.map((p, i) => day(w * 7 + i * 2, p.exercises.map((e) =>
      did(e.id, sets(60, 8, 8, 8), e.id === 'bench-press' || e.id === 'seated-row' ? '0' : undefined))))).flat()
    const nextA = day(42, PLAN[0].exercises.map((e) => did(e.id, sets(60, 8, 8, 8))))
    for (const h of [history(...weeks), history(...weeks, nextA)]) {
      expect(adviceFor(h, 'bench-press')?.text).toContain('Swap it for Chest press machine')
      expect(adviceFor(h, 'seated-row')?.text).toContain('Take a lighter week') // both rows are in the plan
    }
  })
  it('joins up presses and triceps', () => {
    const h = history(...[0, 7, 14].map((n) =>
      day(n, [did('bench-press', sets(60, 8, 8), '0'), did('triceps-pushdown', sets(20, 12, 12), '1-2')])))
    const kinds = findingsFor(h, addDays(START, 14)).map((f) => f.kind)
    expect(kinds[0]).toBe('stalled-together')
    expect(kinds).not.toContain('stalled') // said once, not three times
  })
  it('gives stuck pairs the same steps as their next targets', () => {
    const h = history(...[0, 7, 14].map((n) =>
      day(n, [did('bench-press', sets(60, 10, 8, 6), '0'), did('triceps-pushdown', sets(20, 12, 12), '1-2')])))
    const { text } = findingsFor(h, addDays(START, 14))[0]
    expect(text).toContain('Bench press: Your later sets drop off, so rest a minute longer')
    expect(text).toContain('Triceps pushdown: Take a lighter week: 17.5 kg')
    expect(coachedTarget(getExercise('triceps-pushdown')!, 2, h).kg).toBe(17.5)
  })
})

describe('returning after a break', () => {
  const before = [bench(0, sets(60, 8, 8, 8), '1-2'), bench(7, sets(60, 9, 9, 9), '1-2')]
  const lighter = sets(50, 8, 8, 8)
  it('does not mark a lighter comeback down', () => {
    const back = history(...before, bench(28, lighter, '1-2'))
    expect(latestScore(back)).toMatchObject({ total: 100, notes: [expect.stringContaining('good reason')] })
    expect(pointsFor(back, 'progress')).toBeUndefined()
    expect(pointsFor(history(...before, bench(14, lighter, '1-2')), 'progress')).toBe(8) // no break, so it counts
  })
  it('covers every exercise on the way back, not just the first day', () => {
    const h = history(...before, day(20, [did('squat', sets(80, 6))]), bench(22, lighter, '1-2'))
    expect(pointsFor(h, 'progress')).toBeUndefined()
  })
  it('starts counting progress and plateaus afresh', () => {
    const h = history(...before, bench(28, lighter, '1-2'), bench(35, sets(50, 9, 9, 9), '1-2'))
    expect(pointsFor(h, 'progress')).toBe(40)
    expect(adviceFor(h, 'bench-press')).toBeNull()
  })
  it('starts at the last weight, whatever was advised before', () => {
    const press = getExercise('bench-press')!
    const back = (h: Workout[], days: number) => coachedTarget(press, 3, h, addDays(h[0].date, days))
    expect(back(flat('3-4'), 7).kg).toBe(62.5)
    expect(back(flat('3-4'), 35)).toMatchObject({ kg: 60, reps: [6, 6, 6], note: expect.stringContaining('after a break') })
    expect(back([bench(0, sets(60, 10, 10, 10))], 10).kg).toBe(60) // it would have gone up
    const swapped = [21, 28, 35].map((n) => day(35 + n, [did('incline-db-press', sets(20, 8))])).toReversed()
    expect(back([...swapped, ...flat('0', 6)], 2).note).not.toContain('Swap')
  })
  it('does not treat training once a week as a break', () => {
    const other = (n: number) => day(n, [did('lat-pulldown', sets(50, 8))])
    const h = history(day(0, [did('squat', sets(80, 10, 10, 10))]), other(7), other(14))
    expect(coachedTarget(getExercise('squat')!, 3, h, addDays(START, 21)).kg).toBe(82.5)
  })
  it('covers the second workout back, and cardio during the break', () => {
    const squat = getExercise('squat')!
    const topped = day(0, [did('squat', sets(60, 10, 10, 10))])
    const other = (n: number) => day(n, [did('lat-pulldown', sets(50, 8))])
    const run: Workout = { id: 'run', kind: 'cardio', name: 'Run', date: addDays(START, 11), startedAt: ts, minutes: 30 }
    expect(coachedTarget(squat, 3, history(topped, other(2)), addDays(START, 7)).kg).toBe(62.5)
    expect(coachedTarget(squat, 3, history(topped, other(2), other(12)), addDays(START, 14)).kg).toBe(60)
    const easyBack = day(30, [did('squat', sets(30, 8))], { easy: true })
    expect(coachedTarget(squat, 3, [easyBack, topped], addDays(START, 32)).kg).toBe(60)
    expect(coachedTarget(squat, 3, [run, ...history(topped, other(2))], addDays(START, 12)).kg).toBe(60)
  })
  it('drops old advice from the coach card too', () => {
    const titles = (h: Workout[], n: number) => findingsFor(h, addDays(START, n)).map((f) => f.title).join()
    expect(titles(flat('3-4'), 16)).toContain('Bench press')
    expect(titles(flat('3-4'), 26)).not.toContain('Bench press')
    const swapped = [day(42, [did('incline-db-press', sets(20, 8))]), ...flat('0', 6)]
    expect(titles(flat('0', 6), 42)).toContain('Bench press')
    expect(titles(swapped, 43)).not.toContain('Bench press')
  })
  it('does not call a first proper session lighter', () => {
    const h = history(bench(0, sets(30, 8), undefined, { easy: true }), bench(7, sets(60, 8, 8, 8), '1-2'))
    expect(latestScore(h)!.notes).toEqual([])
  })
  it('leaves easy days unscored and out of the next target', () => {
    const h = history(...before, bench(10, sets(30, 8, 8, 8), '5+', { easy: true }))
    expect(latestScore(h)).toBeNull()
    expect(coachedTarget(getExercise('bench-press')!, 3, h)).toMatchObject({ kg: 60, reps: [10, 10, 10] })
    expect(pointsFor([bench(14, lighter, '1-2'), ...h], 'progress')).toBeUndefined()
  })
})

describe('pain', () => {
  const other = did('lat-pulldown', sets(50, 10, 10, 10), '1-2')
  const last = day(0, [other, did('bench-press', sets(60, 10, 10, 10), '1-2')])
  const stopped = day(7, [other, did('bench-press', sets(60, 10), undefined, { hurt: true })])
  it('never costs points to stop, and never earns them to carry on', () => {
    expect(latestScore(history(last, stopped))!.parts.find((p) => p.key === 'sets')!.why).toBe('3 of 3 planned sets done.')
    const pushedOn = day(7, [other, did('bench-press', sets(70, 10, 10, 10), '0', { hurt: true })])
    expect(latestScore(history(last, pushedOn))!.total).toBe(latestScore(history(last, stopped))!.total)
  })
  it('goes lighter next time, and stays out of what Claude is sent', () => {
    const h = history(last, stopped)
    expect(coachedTarget(getExercise('bench-press')!, 3, h)).toMatchObject({ kg: 57.5, reps: [6, 6, 6] })
    expect(factsFor('Gym', latestScore(h)!, findingsFor(h, addDays(START, 7))).join(' ')).not.toMatch(/hurt/i)
  })
})

describe('pain and easy days in the next target', () => {
  const press = getExercise('bench-press')!
  const hurtBench = (n: number, s: WorkoutSet[], more: Partial<StrengthWorkout> = {}) =>
    day(n, [did('bench-press', s, undefined, { hurt: true })], more)
  const easy = (n: number) => bench(n, sets(30, 8, 8), undefined, { easy: true })
  const kg = (...ws: StrengthWorkout[]) => coachedTarget(press, 3, history(...ws)).kg
  const normal = bench(0, sets(60, 10, 10, 10))

  it('survive an easy day', () => {
    expect(kg(normal, hurtBench(7, sets(60, 10)), easy(9))).toBe(57.5)
    expect(coachedTarget(press, 3, [easy(16), ...flat('0')])).toMatchObject({ kg: 55, reps: [6, 6, 6] })
  })
  it('go below the weight that last hurt, every time', () => {
    expect(kg(normal, hurtBench(7, sets(30, 5), { easy: true }))).toBe(27.5)
    expect(kg(normal, hurtBench(7, []))).toBe(57.5)
    expect(kg(normal, hurtBench(7, []), hurtBench(14, []))).toBe(55)
    expect(kg(normal, hurtBench(7, sets(50, 5)), hurtBench(14, []))).toBe(45)
    expect(kg(hurtBench(7, []))).toBeNull()
  })
  it("leave the weight blank for the owner's own exercises", () => {
    const thrust = (n: number, kg: number, hurt: boolean, easy = false) =>
      day(n, [{ ...did('custom:hip thrust', sets(kg, 8)), name: 'Hip thrust', hurt }], { easy })
    const next = (h: Workout[]) => exerciseByName('Hip thrust', h)
    expect(next(history(thrust(0, 80, false), thrust(7, 40, true, true)))).toMatchObject({ note: expect.stringContaining('lighter'), sets: [{ kg: '' }] })
    expect(next(history(thrust(0, 80, false)))).toMatchObject({ sets: [{ kg: '80' }] })
  })
  it('keep the record when a painful exercise is swapped', () => {
    const [squat] = newSession('w', PLAN[1], []).exercises
    expect(swapExercise({ ...squat, hurt: true }, 'leg-press', [])).toMatchObject([
      { exerciseId: 'squat', hurt: true, plannedSets: 0 }, { exerciseId: 'leg-press', plannedSets: 5 },
    ])
    const partDone = { ...squat, hurt: true, sets: squat.sets.map((s, i) => ({ ...s, done: i < 2 })) }
    const [, rest] = swapExercise(partDone, 'leg-press', [])
    expect(rest).toMatchObject({ plannedSets: 3, sets: { length: 3 } })
    expect(swapExercise(squat, 'leg-press', [])).toMatchObject([{ exerciseId: 'leg-press', plannedSets: 5 }])
  })
})

describe('what counts towards a score', () => {
  it('needs two of the three parts, and the parts always add up', () => {
    expect(latestScore([bench(0, sets(60, 8), undefined, { plannedSets: undefined })])).toBeNull()
    const first = latestScore([bench(0, sets(60, 8, 8, 8), '3-4')])!
    expect(first.parts.map((p) => p.max)).toEqual([50, 50])
    expect(first.total).toBe(85)
  })
  it('does not let extra sets make up for a skipped exercise', () => {
    const h = [day(0, [did('bench-press', sets(60, 8, 8, 8, 8, 8, 8), '1-2')], { plannedSets: 6 })]
    expect(latestScore(h)!.parts[0].why).toBe('3 of 6 planned sets done.')
  })
  it('counts progress and effort for less when most of the plan was left', () => {
    const cutShort = (plannedSets: number) => latestScore([
      bench(7, sets(60, 9, 9, 9), '1-2', { plannedSets }), bench(0, sets(60, 8, 8, 8), '1-2'),
    ])!
    expect(cutShort(12).parts.map((p) => p.points)).toEqual([20, 8, 15])
    expect(cutShort(12).notes).toEqual([expect.stringContaining('Less than half')])
    expect(cutShort(6).parts.map((p) => p.points)).toEqual([40, 15, 30])
  })
  it('does not let later workouts change an earlier score', () => {
    expect(scoreWorkout(improving, 'd7')).toEqual(scoreWorkout(improving.slice(2), 'd7'))
  })
  it('gets its planned sets from the plan day', () => {
    const s = newSession('w', PLAN[0], [])
    s.exercises[0].sets[0] = { kg: '50', reps: '8', done: true }
    s.exercises[1].hurt = true
    const w = toWorkout(s, new Date())
    expect(w.plannedSets).toBe(18)
    expect(w.exercises).toEqual([
      { exerciseId: 'lat-pulldown', name: 'Lat pulldown', sets: sets(50, 8), plannedSets: 3 },
      { exerciseId: 'incline-db-press', name: 'Incline dumbbell press', sets: [], plannedSets: 5, hurt: true },
    ])
  })
})

describe('links between exercises', () => {
  it('spots presses improving faster than rows', () => {
    const at = (n: number, press: number) =>
      day(n, [did('bench-press', sets(press, 8)), did('seated-row', sets(50, 8))])
    const kinds = (press: number) =>
      findingsFor(history(at(0, 60), at(40, press)), addDays(START, 40)).map((f) => f.kind)
    expect(kinds(70)).toContain('press-ahead')
    expect(kinds(62.5)).not.toContain('press-ahead')
  })
  it("guesses a weight only from the owner's own ratio", () => {
    const press = getExercise('chest-press-machine')!
    const benchOnly = [bench(100, sets(60, 8))]
    expect(guessFromSimilar(press, benchOnly)).toBeNull()
    // Machine at half the bench weight back when both were done, then left for months.
    const both = [...benchOnly, bench(7, sets(50, 8)), day(5, [did('chest-press-machine', sets(25, 8))])]
    expect(guessFromSimilar(press, both)).toEqual({ kg: 25, from: 'Bench press' })
    expect(coachedTarget(press, 3, both).note).toMatch(/^A guess from your bench press/)
  })
  it('makes no guess from something that hurt, or from before a break', () => {
    const hammer = getExercise('hammer-curl')!
    const curl = (n: number, kg: number, hurt = false) => day(n, [did('biceps-curl', sets(kg, 12), undefined, { hurt })])
    expect(guessFromSimilar(hammer, history(curl(0, 14), curl(7, 10, true)))).toBeNull()

    const press = getExercise('incline-db-press')!
    const h = history(
      day(0, [did('incline-db-press', sets(20, 10)), did('bench-press', sets(60, 8))]), bench(85, sets(65, 8)), bench(92, sets(70, 8)),
    )
    expect(coachedTarget(press, 3, h).kg).toBe(22)
    expect(coachedTarget(press, 3, h, addDays(START, 150))).toMatchObject({ kg: 20, note: expect.stringContaining('after a break') })
  })
  it('starts one size down with the same dumbbells', () =>
    expect(guessFromSimilar(getExercise('hammer-curl')!, [day(0, [did('biceps-curl', sets(10, 12))])]))
      .toEqual({ kg: 9, from: 'Dumbbell curl' }))
})

describe('plan and trends', () => {
  it('counts helping muscles as half', () => {
    expect(plannedMuscleSets()).toMatchObject({ Chest: 8, 'Front thighs': 8, Back: 11, Biceps: 12.5, Triceps: 9 })
    for (const d of PLAN) expect(estimateMinutes(d)).toBeLessThan(60)
  })
  const week = (w: number, days = PLAN) => days.map((p, i) =>
    day(w * 7 + i * 2, p.exercises.map((e) => did(e.id, sets(20, ...Array<number>(e.sets).fill(10)))), { planDay: p.id }))
  const today = addDays(START, 28)
  it('compares full weeks with the plan', () => {
    const h = history(...[0, 1, 2, 3].flatMap((w) => week(w)), bench(28, sets(60, 8)))
    expect(weeklyMuscleSets(h, today)).toEqual(plannedMuscleSets())
    expect(consistency(h, today)).toEqual({ weeks: 4, gymWeeks: 4, cardioWeeks: 0 })
    expect(neglectedMuscles(h, today)).toEqual([])
  })
  it('never calls stopping for pain skipping', () => {
    const h = history(...[0, 1, 2, 3].flatMap((w) => week(w)).map((d) => ({
      ...d,
      exercises: d.exercises.map((e) =>
        e.exerciseId === 'squat' || e.exerciseId === 'leg-press' ? { ...e, sets: [], hurt: true } : e),
    })))
    expect(neglectedMuscles(h, today)).toEqual([])
  })
  it('does not call it skipping months after it hurt either', () => {
    const noCalves = PLAN.map((d) => ({ ...d, exercises: d.exercises.filter((e) => e.id !== 'calf-raise') }))
    const weeks = [0, 1, 2, 3].flatMap((w) => week(w, noCalves))
    const calves = (hurt: boolean) => day(-40, [did('calf-raise', sets(20, 10), undefined, { hurt })])
    expect(neglectedMuscles(history(calves(true), ...weeks), today)).toEqual([])
    expect(neglectedMuscles(history(calves(false), ...weeks), today).map((m) => m.muscle)).toEqual(['Calves'])
  })
  it("allows for the owner's own exercises", () => {
    const hackSquat = PLAN.map((d) => ({
      ...d, exercises: d.exercises.map((e) => (e.id === 'squat' || e.id === 'leg-press' ? { ...e, id: 'custom:hack squat' } : e)),
    }))
    expect(neglectedMuscles(history(...[0, 1, 2, 3].flatMap((w) => week(w, hackSquat))), today)).toEqual([])
  })
  it('starts counting from the first complete week', () => {
    const saturday = bench(5, sets(60, 8))
    expect(consistency([saturday], addDays(START, 7)).weeks).toBe(0)
    expect(consistency([saturday], addDays(START, 14)).weeks).toBe(1)
  })
  it('names skipped muscles, but not after a quiet month', () => {
    const noLegs = PLAN.map((d) => ({ ...d, exercises: d.exercises.filter((e) => e.id !== 'squat' && e.id !== 'leg-press') }))
    expect(neglectedMuscles(history(...[0, 1, 2, 3].flatMap((w) => week(w, noLegs))), today).map((m) => m.muscle)).toEqual(['Front thighs'])
    expect(neglectedMuscles(history(...week(0), ...week(2)), today)).toEqual([])
  })
  // One letter per session: the plan day done, with every set of it unless left out.
  const following = (order: string, perWeek: number, skip: string[] = []) =>
    history(...[...order].map((id, i) => {
      const p = PLAN.find((d) => d.id === id)!
      return day(Math.floor(i / perWeek) * 7 + (i % perWeek) * 3, p.exercises.filter((e) => !skip.includes(e.id))
        .map((e) => did(e.id, sets(20, ...Array<number>(e.sets).fill(10)))), { planDay: p.id })
    }))
  it.each([
    ['once', 'ABCA', 1], ['once', 'BCAB', 1], ['once', 'CABC', 1],
    ['twice', 'ABCABCAB', 2], ['twice', 'BCABCABC', 2], ['twice', 'CABCABCA', 2],
  ])('finds nothing when training %s a week with nothing skipped (%s)', (_, order, perWeek) =>
    expect(neglectedMuscles(following(order, perWeek), today)).toEqual([]))
  it.each([['ABCA', 1], ['CABCABCA', 2]])('still names skipped legs (%s)', (order, perWeek) => {
    const h = following(order, perWeek, ['squat', 'leg-press'])
    expect(neglectedMuscles(h, today).map((m) => m.muscle)).toEqual(['Front thighs'])
    expect(findingsFor(h, today).map((f) => f.title)).toContain('Front thighs: falling behind')
  })
  it('does not call a light day skipping', () => {
    const cutShort = (easy: boolean) => following('ABCA', 1).map((w) =>
      w.kind === 'strength' && w.planDay === 'B' ? { ...w, easy, exercises: w.exercises.slice(0, 1) } : w)
    expect(neglectedMuscles(cutShort(true), today)).toEqual([])
    expect(neglectedMuscles(cutShort(false), today).map((m) => m.muscle)).toContain('Calves')
  })
  it('finds nothing in workouts that did not follow a plan day', () => {
    const h = history(...[0, 1, 2, 3].map((w) => bench(w * 7, sets(60, 8))))
    expect(neglectedMuscles(h, today)).toEqual([])
  })
})

describe("Claude's note", () => {
  const facts = ['Score: 86 out of 100.', 'Next time: 62.5 kg for 6 reps a set.', 'Same for 3 sessions.']
  it('passes when every number was given', () => {
    expect(checkNote(' A solid 86.\nTry 62.5 kg for six reps. ', facts)).toBe('A solid 86. Try 62.5 kg for six reps.')
  })
  it.each(['Try 65 kg.', 'Up for four sessions.', '', 'a'.repeat(501)])('rejects %#', (note) =>
    expect(checkNote(note, facts)).toBeNull())
})
