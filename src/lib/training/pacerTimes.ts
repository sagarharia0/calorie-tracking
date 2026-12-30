import { tempoFor, type Exercise, type Tempo } from './plan'

// Your own pacer timings, kept on this phone. EVERYWHERE applies to any
// exercise without its own, except braced lifts: pausing at the bottom of a
// heavy squat should always be a deliberate choice.
export type Times = Pick<Tempo, 'liftSec' | 'lowerSec' | 'turnSec' | 'settleSec'>
type Saved = Record<string, Partial<Times>>

const KEY = 'macro:pacer-times'
const EVERYWHERE = '*'

export const LIMITS: Record<keyof Times, [min: number, max: number]> = {
  liftSec: [1, 5],
  lowerSec: [1, 8],
  turnSec: [0, 3],
  settleSec: [0, 10],
}

export function clampTime(name: keyof Times, sec: number): number {
  const [min, max] = LIMITS[name]
  return Math.min(max, Math.max(min, Math.round(sec)))
}

function load(): Saved {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null) ?? {}
  } catch {
    return {}
  }
}

export function timesFor(ex: Exercise): Times {
  const usual = tempoFor(ex)
  const saved = load()
  const own = saved[ex.id] ?? (usual.brace ? undefined : saved[EVERYWHERE])
  const pick = (name: keyof Times) => {
    const sec = own?.[name]
    return typeof sec === 'number' && Number.isFinite(sec) ? clampTime(name, sec) : usual[name]
  }
  return {
    liftSec: pick('liftSec'), lowerSec: pick('lowerSec'), turnSec: pick('turnSec'), settleSec: pick('settleSec'),
  }
}

export const saveTimes = (ex: Exercise, times: Times) =>
  localStorage.setItem(KEY, JSON.stringify({ ...load(), [ex.id]: times }))

// Replaces every exercise's own timings, but leaves braced lifts alone.
export function saveTimesEverywhere(times: Times, all: Exercise[]) {
  const saved = load()
  const braced = all.filter((e) => tempoFor(e).brace && saved[e.id]).map((e) => [e.id, saved[e.id]])
  localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(braced), [EVERYWHERE]: times }))
}
