import { expect, it } from 'vitest'
import { buildPhases, pacerAt, restBreathAt } from './pacer'
import { getExercise, tempoFor } from './plan'

const phasesFor = (id: string, reps: number) => buildPhases(tempoFor(getExercise(id)!), reps)
// The words shown at each second, with the rep each belongs to.
const script = (id: string, reps: number) => {
  const phases = phasesFor(id, reps)
  const out: string[] = []
  for (let s = 0; ; s++) {
    const at = pacerAt(phases, s * 1000)
    if (!at) return out.join(' ')
    out.push(`${at.word}${at.rep}`)
  }
}

it('lowers first on presses: in for 3 seconds, out for 1', () => {
  expect(script('bench-press', 2)).toBe('50 40 30 20 10 In1 In1 In1 Out1 In2 In2 In2 Out2')
})

it('lifts first on pulls, after a breath in', () => {
  expect(script('lat-pulldown', 2)).toBe('50 40 30 20 10 In1 In1 Out1 In1 In1 In1 Out2 In2 In2 In2')
})

it('cues a breath and brace before every heavy squat rep', () => {
  const rep = (n: number) => `In${n} In${n} Brace${n} Down${n} Down${n} Down${n} Out${n}`
  expect(script('squat', 2)).toBe(`100 90 80 70 60 50 40 30 20 10 ${rep(1)} ${rep(2)}`)
  expect(tempoFor(getExercise('romanian-deadlift')!).brace).toBe(true)
  expect(tempoFor(getExercise('leg-press')!).brace).toBeUndefined()
})

it('fills on the in-breath, empties on the out-breath and holds while braced', () => {
  const press = phasesFor('bench-press', 1)
  expect(pacerAt(press, 6500)?.fill).toBeCloseTo(0.5)
  expect(pacerAt(press, 8250)?.fill).toBeCloseTo(0.75)
  expect(pacerAt(phasesFor('squat', 1), 14_000)).toMatchObject({ word: 'Down', fill: 1 })
})

it('changes phase exactly on time and ends after the last rep', () => {
  const press = phasesFor('bench-press', 10)
  expect(pacerAt(press, 7999)?.word).toBe('In')
  expect(pacerAt(press, 8000)?.word).toBe('Out')
  expect(pacerAt(press, 44_999)).toMatchObject({ word: 'Out', rep: 10 })
  expect(pacerAt(press, 45_000)).toBeNull()
  expect(pacerAt(press, -50)?.word).toBe('5')
})

it('breathes slower at rest: in for 4 seconds, out for 6, repeating', () => {
  expect(restBreathAt(2000)).toEqual({ word: 'In', fill: 0.5 })
  expect(restBreathAt(7000)).toEqual({ word: 'Out', fill: 0.5 })
  expect(restBreathAt(12_000)).toEqual({ word: 'In', fill: 0.5 })
})
