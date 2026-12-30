import { beforeEach, expect, it, vi } from 'vitest'
import { clampTime, saveTimes, saveTimesEverywhere, timesFor } from './pacerTimes'
import { EXERCISES, getExercise } from './plan'

const bench = getExercise('bench-press')!
const row = getExercise('seated-row')!
const squat = getExercise('squat')!
const slow = { liftSec: 2, lowerSec: 5, turnSec: 2, settleSec: 4 }
const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  })
})

it('remembers times for one exercise only', () => {
  saveTimes(bench, slow)
  expect(timesFor(bench)).toEqual(slow)
  expect(timesFor(row)).toEqual({ liftSec: 1, lowerSec: 3, turnSec: 1, settleSec: 2 })
})

it('applies times everywhere except braced lifts', () => {
  saveTimes(row, { ...slow, lowerSec: 8 })
  saveTimes(squat, { ...slow, turnSec: 1 })
  saveTimesEverywhere(slow, EXERCISES)
  expect(timesFor(bench)).toEqual(slow)
  expect(timesFor(row)).toEqual(slow)
  expect(timesFor(squat)).toEqual({ ...slow, turnSec: 1 })
  expect(timesFor(getExercise('romanian-deadlift')!)).toMatchObject({ turnSec: 0, settleSec: 1 })
})

it('ignores damaged saved times and keeps them in range', () => {
  store.set('macro:pacer-times', '{oops')
  expect(timesFor(bench).lowerSec).toBe(3)
  store.set('macro:pacer-times', JSON.stringify({ 'bench-press': { liftSec: 0, lowerSec: 'x', settleSec: 99 } }))
  expect(timesFor(bench)).toEqual({ liftSec: 1, lowerSec: 3, turnSec: 1, settleSec: 10 })
  expect(clampTime('turnSec', -1)).toBe(0)
})
