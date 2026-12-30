import { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import type { PlanDayId, Workout, WorkoutSet } from '../../types/firestore'
import { PLAN, alternativesFor, estimateMinutes, getExercise } from './plan'
import { lastSetsFor, nextPlanDay, nextTarget, weekProgress } from './progress'
import { canTick, exerciseByName } from './session'

const ts = Timestamp.fromMillis(0)
const gym = (date: string, planDay?: PlanDayId, id = 'bench-press', sets: WorkoutSet[] = []): Workout => ({
  id: date, kind: 'strength', name: 'x', date, startedAt: ts, finishedAt: ts,
  ...(planDay ? { planDay } : {}), exercises: [{ exerciseId: id, name: id, sets }],
})
const swim = (date: string): Workout => ({
  id: date, kind: 'cardio', name: 'Swim', date, startedAt: ts, minutes: 30,
})
const sets = (kg: number, ...reps: number[]) => reps.map((r) => ({ kg, reps: r }))
const bench = getExercise('bench-press')! // 6–10 reps, 2.5 kg steps

describe('plan', () => {
  it.each(PLAN)('day $id fits in an hour and every exercise can be swapped', (day) => {
    expect(estimateMinutes(day)).toBeLessThanOrEqual(60)
    for (const e of day.exercises) expect(alternativesFor(e.id).length).toBeGreaterThan(0)
  })
})

it('estimates session length from the pace of each exercise', () => {
  expect(PLAN.map(estimateMinutes)).toEqual([59, 58, 58])
})

describe('nextTarget', () => {
  it('asks for a weight the first time', () =>
    expect(nextTarget(bench, 3, null)).toMatchObject({ kg: null, reps: [6, 6, 6] }))
  it('raises the weight once every set hits the top', () =>
    expect(nextTarget(bench, 3, sets(60, 10, 10, 10))).toMatchObject({ kg: 62.5, reps: [6, 6, 6] }))
  it('adds a rep per set otherwise', () =>
    expect(nextTarget(bench, 3, sets(60, 10, 9, 8))).toMatchObject({ kg: 60, reps: [10, 10, 9] }))
  it('does not raise the weight after a cut-short session', () =>
    expect(nextTarget(bench, 3, sets(60, 10, 10)).kg).toBe(60))
  it('ignores lighter warm-up sets', () =>
    expect(nextTarget(bench, 3, [...sets(40, 10), ...sets(60, 10, 10, 10)]).kg).toBe(62.5))
  it('backs off when every set was below the range', () =>
    expect(nextTarget(bench, 3, sets(60, 5, 4, 4)).kg).toBe(57.5))
})

describe('history', () => {
  it('continues the rotation after cardio and own workouts', () => {
    expect(nextPlanDay([])).toBe('A')
    expect(nextPlanDay([swim('2026-01-09'), gym('2026-01-08'), gym('2026-01-07', 'B')])).toBe('C')
    expect(nextPlanDay([gym('2026-01-07', 'C')])).toBe('A')
  })
  it('finds the latest session containing an exercise', () => {
    const list = [
      gym('2026-01-03', 'B', 'squat', sets(80, 6)),
      gym('2026-01-02', 'A', 'bench-press', sets(60, 8)),
      gym('2026-01-01', 'A', 'bench-press', sets(50, 8)),
    ]
    expect(lastSetsFor(list, 'bench-press')).toEqual(sets(60, 8))
  })
  it('counts a Monday-to-Sunday week, cardio included', () => {
    const list = [gym('2026-01-11'), swim('2026-01-07'), gym('2026-01-05'), gym('2026-01-04')]
    expect(weekProgress(list, '2026-01-11')).toEqual({ gym: 2, cardio: 1, total: 3 })
  })
})

describe('session entries', () => {
  it('needs a weight only where one makes sense', () => {
    const blank = { kg: '', reps: '8', done: false }
    expect(canTick('bench-press', blank)).toBe(false)
    expect(canTick('pull-up', blank)).toBe(true)
    expect(canTick('custom:hip thrust', blank)).toBe(true)
    expect(canTick('pull-up', { ...blank, reps: '' })).toBe(false)
  })
  it('recognises catalogue names and remembers custom ones', () => {
    expect(exerciseByName(' bench press ', []).exerciseId).toBe('bench-press')
    const past = [gym('2026-01-01', undefined, 'custom:hip thrust', sets(70, 9))]
    expect(exerciseByName('Hip Thrust', past).sets).toEqual([{ kg: '70', reps: '9', done: false }])
  })
})
