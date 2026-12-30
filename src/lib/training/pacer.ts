import type { Cues, Tempo } from './plan'

// Where the pacer is at a given moment. Everything is worked out from the time
// since the start, so a slow or paused screen can't make it drift.

export type PhaseKind = 'count' | 'breathe' | 'brace' | 'lower' | 'lift' | 'turn' | 'settle'

type Phase = {
  kind: PhaseKind
  word: string // what to do with your breath
  move: string // what to do with your body
  rep: number // 0 before the first rep
  sec: number
  from: number // how full the lungs are at the start and end, 0 to 1
  to: number
}

export type PacerPosition = {
  index: number // changes with every phase, so it can trigger a buzz
  kind: PhaseKind
  word: string
  move: string
  rep: number
  fill: number
}

export const BREATH_SEC = 2
export const BRACE_SEC = 1
const COUNTDOWN_SEC = 5
const BRACED_COUNTDOWN_SEC = 10 // time to lift the bar off the rack and step back

export function buildPhases(tempo: Tempo, cues: Cues, reps: number): Phase[] {
  const count = tempo.brace ? BRACED_COUNTDOWN_SEC : COUNTDOWN_SEC
  const phases: Phase[] = Array.from({ length: count }, (_, i) => ({
    kind: 'count', word: String(count - i), move: 'Get set', rep: 0, sec: 1, from: 0, to: 0,
  }))
  const breathe = (rep: number): Phase =>
    ({ kind: 'breathe', word: 'In', move: 'Stay still', rep, sec: BREATH_SEC, from: 0, to: 1 })
  const lift = (rep: number): Phase =>
    ({ kind: 'lift', word: 'Out', move: cues.lift, rep, sec: tempo.liftSec, from: 1, to: 0 })
  const lower = (rep: number): Phase =>
    tempo.brace
      ? { kind: 'lower', word: 'Hold', move: cues.lower, rep, sec: tempo.lowerSec, from: 1, to: 1 }
      : { kind: 'lower', word: 'In', move: cues.lower, rep, sec: tempo.lowerSec, from: 0, to: 1 }

  // Lungs stay as the first half of the rep left them.
  const turn = (rep: number): Phase => {
    const full = tempo.first === 'lower' ? 1 : 0
    return tempo.brace
      ? { kind: 'turn', word: 'Hold', move: 'Stay tight', rep, sec: tempo.turnSec, from: full, to: full }
      : { kind: 'turn', word: 'Pause', move: 'Stay still', rep, sec: tempo.turnSec, from: full, to: full }
  }
  // When the lift comes first, "Out" is next, so the reset ends with a breath in.
  // A one-second reset is too short for that and just keeps the breath you have.
  const settle = (rep: number): Phase[] => {
    const sec = tempo.settleSec
    const reset = { kind: 'settle', word: 'Reset', move: 'Breathe easy', rep } as const
    if (tempo.first === 'lower' || tempo.brace) return [{ ...reset, sec, from: 0, to: 0 }]
    if (sec < 2) return [{ ...reset, move: 'Stay still', sec, from: 1, to: 1 }]
    const breath = sec < 4 ? 1 : BREATH_SEC
    return [{ ...reset, sec: sec - breath, from: 1, to: 0 }, { ...breathe(rep), sec: breath }]
  }

  // Starting with the lift means breathing out first, so take a breath before it.
  if (tempo.first === 'lift' && !tempo.brace) phases.push(breathe(1))
  for (let rep = 1; rep <= reps; rep++) {
    if (tempo.brace) {
      phases.push(breathe(rep), { kind: 'brace', word: 'Brace', move: 'Tighten up', rep, sec: BRACE_SEC, from: 1, to: 1 })
    }
    phases.push(
      ...(tempo.first === 'lift'
        ? [lift(rep), turn(rep), lower(rep)]
        : [lower(rep), turn(rep), lift(rep)]),
    )
    // Counted as the next rep, so the number changes while you get ready for it.
    if (rep < reps) phases.push(...settle(rep + 1))
  }
  return phases.filter((p) => p.sec > 0)
}

// Null once the last rep is finished.
export function pacerAt(phases: Phase[], elapsedMs: number): PacerPosition | null {
  const elapsed = Math.max(0, elapsedMs)
  let start = 0
  for (const [index, p] of phases.entries()) {
    const ms = p.sec * 1000
    if (elapsed < start + ms) {
      const fill = p.from + (p.to - p.from) * ((elapsed - start) / ms)
      return { index, kind: p.kind, word: p.word, move: p.move, rep: p.rep, fill }
    }
    start += ms
  }
  return null
}

const REST_IN_MS = 4000
const REST_OUT_MS = 6000

export function restBreathAt(elapsedMs: number): { word: 'In' | 'Out'; fill: number } {
  const t = Math.max(0, elapsedMs) % (REST_IN_MS + REST_OUT_MS)
  return t < REST_IN_MS
    ? { word: 'In', fill: t / REST_IN_MS }
    : { word: 'Out', fill: 1 - (t - REST_IN_MS) / REST_OUT_MS }
}
