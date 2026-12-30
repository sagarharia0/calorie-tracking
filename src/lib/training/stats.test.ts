import { Timestamp } from 'firebase/firestore'
import { expect, it } from 'vitest'
import type { Workout, WorkoutSet } from '../../types/firestore'
import { axisTicks, estimatedMax, exerciseHistory, exerciseName, metricsFor } from './stats'

const ts = Timestamp.fromMillis(0)
const gym = (date: string, ...exercises: [id: string, sets: WorkoutSet[]][]): Workout => ({
  id: date, kind: 'strength', name: 'x', date, startedAt: ts, finishedAt: ts,
  exercises: exercises.map(([exerciseId, sets]) => ({ exerciseId, name: exerciseId, sets })),
})
const set = (kg: number, reps: number) => ({ kg, reps })

it('estimates a one-rep max from sets of 12 reps or fewer', () => {
  expect(estimatedMax(set(60, 10))).toBeCloseTo(80)
  expect(estimatedMax(set(60, 12))).toBeCloseTo(84)
  expect(estimatedMax(set(100, 1))).toBe(100)
  expect(estimatedMax(set(60, 13))).toBeNull()
  expect(estimatedMax(set(0, 8))).toBeNull()
})

it('summarises each session, oldest first', () => {
  const history = exerciseHistory([
    gym('2026-01-08', ['bench-press', [set(60, 10), set(70, 2)]], ['squat', [set(90, 5)]]),
    gym('2026-01-05', ['squat', [set(80, 5)]]),
    { id: 's', kind: 'cardio', name: 'Swim', date: '2026-01-03', startedAt: ts, minutes: 30 },
    gym('2026-01-01', ['bench-press', [set(50, 8)]], ['bench-press', [set(50, 6)]]),
  ], 'bench-press')
  expect(history.map((h) => h.date)).toEqual(['2026-01-01', '2026-01-08'])
  expect(history[0]).toMatchObject({ topKg: 50, liftedKg: 700, bestReps: 8, totalReps: 14 })
  // The best estimate can come from a lighter set.
  expect(history[1]).toMatchObject({ topKg: 70, liftedKg: 740 })
  expect(history[1].estMax).toBeCloseTo(80)
})

it('counts both dumbbells, and both sides, in the total', () => {
  const lifted = (id: string) => exerciseHistory([gym('2026-01-01', [id, [set(10, 10)]])], id)[0].liftedKg
  expect(lifted('biceps-curl')).toBe(200)
  expect(lifted('cable-lateral-raise')).toBe(200)
  expect(lifted('squat')).toBe(100)
})

it('charts weights, or reps where your body is the weight', () => {
  const titles = (id: string, ...sets: WorkoutSet[]) =>
    metricsFor(id, exerciseHistory([gym('2026-01-01', [id, sets])], id)).map((m) => m.title)
  const reps = ['Most reps in a set', 'Total reps']
  expect(titles('squat', set(80, 5))).toEqual(['Estimated one-rep max', 'Top weight', 'Total weight lifted'])
  expect(titles('pull-up', set(0, 5))).toEqual(reps)
  expect(titles('pull-up', set(5, 5))).toEqual([...reps, 'Added weight'])
  expect(titles('custom:press up', set(0, 20))).toEqual(reps)
  expect(titles('custom:pull up (assisted)', set(20, 8))).toEqual(reps)
})

it('charts reps for a custom exercise only sometimes done with weight', () => {
  const days = [set(5, 10), set(0, 20), set(0, 18)].map((s, i) => gym(`2026-01-0${3 - i}`, ['custom:press up', [s]]))
  expect(metricsFor('custom:press up', exerciseHistory(days, 'custom:press up'))[0].title).toBe('Most reps in a set')
})

it('leaves sessions of only long sets out of the estimate', () => {
  const history = exerciseHistory([
    gym('2026-01-02', ['squat', [set(40, 20)]]), gym('2026-01-01', ['squat', [set(60, 10)]]),
  ], 'squat')
  const [max, top] = metricsFor('squat', history)
  expect(max.points).toEqual([{ date: '2026-01-01', value: 80 }])
  expect(top.points).toHaveLength(2)
})

it('picks round axis numbers that cover the data', () => {
  expect(axisTicks([52, 78])).toEqual([40, 60, 80])
  expect(axisTicks([60, 60])).toEqual([60, 62])
  for (const values of [[0, 0], [5], [1, 9], [2400, 3170], [61.2, 61.4]]) {
    const ticks = axisTicks(values)
    expect(ticks[0]).toBeLessThanOrEqual(Math.min(...values))
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(Math.max(...values))
    expect(ticks.length).toBeGreaterThan(1)
    expect(ticks.length).toBeLessThan(6)
  }
})

it('names custom exercises from the last time they were logged', () => {
  expect(exerciseName('squat', [])).toBe('Barbell squat')
  expect(exerciseName('custom:dips', [gym('2026-01-01', ['custom:dips', []])])).toBe('custom:dips')
})
