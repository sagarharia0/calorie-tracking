import { expect, it } from 'vitest'
import { buildPhases, pacerAt, restBreathAt } from './pacer'
import { EXERCISES, getExercise, tempoFor } from './plan'

const phasesFor = (id: string, reps: number) => {
  const ex = getExercise(id)!
  return buildPhases(tempoFor(ex), ex.cues, reps)
}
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

it('lowers first on presses, pausing halfway and resetting between reps', () => {
  expect(script('bench-press', 2)).toBe(
    '50 40 30 20 10 In1 In1 In1 Pause1 Out1 Reset2 Reset2 In2 In2 In2 Pause2 Out2',
  )
})

it('lifts first on pulls, after a breath in', () => {
  expect(script('lat-pulldown', 2)).toBe(
    '50 40 30 20 10 In1 In1 Out1 Pause1 In1 In1 In1 Reset2 In2 Out2 Pause2 In2 In2 In2',
  )
})

it('cues a breath and brace before every heavy squat rep', () => {
  const rep = (n: number) => `In${n} In${n} Brace${n} Hold${n} Hold${n} Hold${n} Out${n}`
  expect(script('squat', 2)).toBe(`100 90 80 70 60 50 40 30 20 10 ${rep(1)} Reset2 ${rep(2)}`)
  expect(tempoFor(getExercise('romanian-deadlift')!).brace).toBe(true)
  expect(tempoFor(getExercise('leg-press')!).brace).toBeUndefined()
})

it('names the movement that goes with each breath', () => {
  const at = (id: string, sec: number) => {
    const p = pacerAt(phasesFor(id, 2), sec * 1000)
    return `${p?.word}: ${p?.move}`
  }
  expect([at('lat-pulldown', 5), at('lat-pulldown', 7), at('lat-pulldown', 8), at('lat-pulldown', 9)])
    .toEqual(['In: Stay still', 'Out: Pull down', 'Pause: Stay still', 'In: Ease up'])
  expect([at('bench-press', 5), at('bench-press', 9), at('bench-press', 10)])
    .toEqual(['In: Lower', 'Out: Push up', 'Reset: Breathe easy'])
  expect([at('squat', 12), at('squat', 13), at('squat', 16)])
    .toEqual(['Brace: Tighten up', 'Hold: Go down', 'Out: Stand up'])
})

it('keeps every movement cue short, and free of the breathing words', () => {
  for (const cue of EXERCISES.flatMap((e) => [e.cues.lift, e.cues.lower])) {
    expect(cue.length).toBeLessThanOrEqual(12)
    expect(cue).not.toMatch(/\b(in|out)\b/i)
  }
})

it('breathes in before every lift-first rep, within the reset time', () => {
  const ex = getExercise('lat-pulldown')!
  const between = (settleSec: number) =>
    buildPhases({ ...tempoFor(ex), settleSec }, ex.cues, 2)
      .slice(9, -3) // after the first rep, before the second
      .map((p) => `${p.word}${p.sec} ${p.from}-${p.to}`)
  expect(between(10)).toEqual(['Reset8 1-0', 'In2 0-1'])
  expect(between(2)).toEqual(['Reset1 1-0', 'In1 0-1'])
  expect(between(1)).toEqual(['Reset1 1-1'])
  expect(between(0)).toEqual([])
})

it('leaves out pauses set to zero, and follows longer times', () => {
  const ex = getExercise('bench-press')!
  const tempo = { ...tempoFor(ex), liftSec: 2, lowerSec: 4, turnSec: 0, settleSec: 0 }
  const phases = buildPhases(tempo, ex.cues, 2)
  expect(phases.slice(5).map((p) => `${p.word}${p.sec}`)).toEqual(['In4', 'Out2', 'In4', 'Out2'])
})

it('fills on the in-breath, empties on the out-breath and holds while braced', () => {
  const press = phasesFor('bench-press', 1)
  expect(pacerAt(press, 6500)?.fill).toBeCloseTo(0.5)
  expect(pacerAt(press, 9250)?.fill).toBeCloseTo(0.75)
  expect(pacerAt(phasesFor('squat', 1), 14_000)).toMatchObject({ word: 'Hold', fill: 1 })
})

it('changes phase exactly on time and ends after the last rep', () => {
  const press = phasesFor('bench-press', 10)
  expect(pacerAt(press, 7999)?.word).toBe('In')
  expect(pacerAt(press, 8000)?.word).toBe('Pause')
  expect(pacerAt(press, 72_999- 0)).toMatchObject({ word: 'Out', rep: 10 })
  expect(pacerAt(press, 73_000)).toBeNull()
  expect(pacerAt(press, -50)?.word).toBe('5')
})

it('breathes slower at rest: in for 4 seconds, out for 6, repeating', () => {
  expect(restBreathAt(2000)).toEqual({ word: 'In', fill: 0.5 })
  expect(restBreathAt(7000)).toEqual({ word: 'Out', fill: 0.5 })
  expect(restBreathAt(12_000)).toEqual({ word: 'In', fill: 0.5 })
})
