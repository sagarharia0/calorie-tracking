import { useEffect, useMemo, useRef, useState } from 'react'
import { useNow } from '../../hooks/useNow'
import { useStoredFlag } from '../../hooks/useStoredFlag'
import { buildPhases, pacerAt, type PhaseKind } from '../../lib/training/pacer'
import {
  LIMITS, clampTime, saveTimes, saveTimesEverywhere, timesFor, type Times,
} from '../../lib/training/pacerTimes'
import { EXERCISES, tempoFor, type Cues, type Exercise, type Tempo } from '../../lib/training/plan'
import { Icon } from '../ui/Icon'
import { BreathShape } from './BreathShape'

const COLOR: Record<PhaseKind, string> = {
  count: 'var(--ink-3)',
  breathe: 'var(--carbs)',
  brace: 'var(--fat)',
  lower: 'var(--carbs)',
  lift: 'var(--protein)',
  turn: 'var(--ink-3)',
  settle: 'var(--ink-3)',
}

// Each part of the rep in the order you do it, paired with its breath, with
// buttons to change how long it lasts.
function TimesEditor({ exercise, tempo, onChange }: {
  exercise: Exercise; tempo: Tempo; onChange: (name: keyof Times, sec: number) => void
}) {
  const lift = { name: 'liftSec', label: exercise.cues.lift, breath: 'breathe out', color: COLOR.lift } as const
  const lower = {
    name: 'lowerSec',
    label: exercise.cues.lower,
    breath: tempo.brace ? 'hold' : 'breathe in',
    color: tempo.brace ? COLOR.brace : COLOR.lower,
  } as const
  const turn = { name: 'turnSec', label: 'Pause', breath: 'halfway', color: 'var(--ink-4)' } as const
  const settle = { name: 'settleSec', label: 'Reset', breath: 'between reps', color: 'var(--ink-4)' } as const
  const rows = tempo.first === 'lift' ? [lift, turn, lower, settle] : [lower, turn, lift, settle]
  return (
    <div className="col gap-8">
      {rows.map(({ name, label, breath, color }) => {
        const sec = tempo[name]
        const [min, max] = LIMITS[name]
        return (
          <div key={name} className="row spread gap-8">
            <div style={{ textAlign: 'left', lineHeight: 1.25 }}>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{label}</div>
              <div style={{ fontSize: 14, fontWeight: 600, color }}>{breath}</div>
            </div>
            <div className="row gap-6">
              <button aria-label={`${label} shorter`} disabled={sec <= min} style={STEP} onClick={() => onChange(name, sec - 1)}>
                <Icon name="minus" size={18} color={sec <= min ? 'var(--ink-3)' : '#fff'} />
              </button>
              <span className="tnum" aria-label={`${label} seconds`} style={{ width: 40, fontSize: 20, fontWeight: 800, textAlign: 'center' }}>
                {sec}s
              </span>
              <button aria-label={`${label} longer`} disabled={sec >= max} style={STEP} onClick={() => onChange(name, sec + 1)}>
                <Icon name="plus" size={18} color={sec >= max ? 'var(--ink-3)' : '#fff'} />
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

type Props = {
  exercise: Exercise
  setNumber: number
  reps: number
  canLog: boolean // false when the set still needs a weight
  onStart: () => void
  onLog: () => void
  onClose: () => void
}

// Full-screen guide for one set, meant to be read from a phone propped nearby.
export function Pacer({ exercise, setNumber, reps, canLog, onStart, onLog, onClose }: Props) {
  const [stage, setStage] = useState<'ready' | 'running' | 'done'>('ready')
  const [side, setSide] = useState(1)
  const [vibrate, toggleVibrate] = useStoredFlag('macro:pacer-vibrate')
  const [times, setTimes] = useState(() => timesFor(exercise))
  const [shared, setShared] = useState<'unchanged' | 'offer' | 'done'>('unchanged')
  const tempo = useMemo(() => ({ ...tempoFor(exercise), ...times }), [exercise, times])
  const changeTime = (name: keyof Times, sec: number) => {
    const next = { ...times, [name]: clampTime(name, sec) }
    setTimes(next)
    saveTimes(exercise, next)
    setShared('offer')
  }
  const moreSides = !!exercise.perSide && side === 1

  // Closing goes through the browser history, which takes a moment. Ignore
  // further taps until then, or a double tap would also log the next set.
  const leaving = useRef(false)
  const leave = (then: () => void) => {
    if (leaving.current) return
    leaving.current = true
    then()
  }

  const start = () => {
    onStart()
    setStage('running')
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${exercise.name} breathing pacer`}
      className="col"
      style={{
        position: 'fixed', inset: 0, zIndex: 20, background: 'var(--ink)', color: '#fff',
        padding: '16px 18px max(16px, env(safe-area-inset-bottom))',
      }}
    >
      <div style={{ textAlign: 'center', fontSize: 16, fontWeight: 700 }}>
        {exercise.name} · set {setNumber}
        {exercise.perSide && ` · side ${side} of 2`}
      </div>

      {stage === 'ready' && (
        <>
          <div className="scroll" style={{ flex: 1, minHeight: 0, display: 'flex', textAlign: 'center' }}>
            <div className="col gap-14" style={{ margin: 'auto', width: '100%', padding: '12px 0' }}>
              <div style={{ fontSize: 32, fontWeight: 800 }}>{reps} {reps === 1 ? 'rep' : 'reps'}</div>
              {tempo.brace && (
                <div style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.5 }}>
                  Before each rep, breathe in and brace: tighten your stomach as if someone were about to poke it.
                </div>
              )}
              <TimesEditor exercise={exercise} tempo={tempo} onChange={changeTime} />
              {!tempo.brace && shared === 'offer' && (
                <button
                  className="btn"
                  style={QUIET}
                  onClick={() => {
                    saveTimesEverywhere(times, EXERCISES)
                    setShared('done')
                  }}
                >
                  Use these times everywhere
                </button>
              )}
              {!tempo.brace && shared === 'done' && (
                <div role="status" style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.45 }}>
                  Saved for every exercise except the barbell squat and Romanian deadlift, which keep their own.
                </div>
              )}
              {tempo.brace && (
                <div className="card chip-fat" style={{ padding: 14, fontSize: 14, fontWeight: 600, lineHeight: 1.45 }}>
                  If you have high blood pressure, don't hold your breath. Breathe steadily instead: in on the way down, out on the way up.
                </div>
              )}
              <button className="btn" aria-pressed={vibrate} onClick={toggleVibrate} style={QUIET}>
                Vibrate on each change: {vibrate ? 'on' : 'off'}
              </button>
            </div>
          </div>
          <div className="col gap-8">
            <button className="btn accent" style={BIG} onClick={start}>Start</button>
            <button className="btn" style={QUIET} onClick={() => leave(onClose)}>Close</button>
          </div>
        </>
      )}

      {stage === 'running' && (
        <>
          <Running key={side} tempo={tempo} cues={exercise.cues} reps={reps} vibrate={vibrate} onDone={() => setStage('done')} />
          <button className="btn" style={QUIET} onClick={() => leave(onClose)}>Stop</button>
        </>
      )}

      {stage === 'done' && (
        <>
          <div className="col center gap-16" style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.05 }}>
              {moreSides ? 'Switch sides' : 'Set done'}
            </div>
            {!moreSides && (
              <div style={{ fontSize: 17, lineHeight: 1.5 }}>
                {canLog
                  ? 'Missed any reps? Close this and change the number first.'
                  : 'Close this and add your weight to log the set.'}
              </div>
            )}
          </div>
          <div className="col gap-8">
            {moreSides ? (
              <button className="btn accent" style={BIG} onClick={() => { setSide(2); start() }}>
                Start side 2
              </button>
            ) : (
              canLog && <button className="btn accent" style={BIG} onClick={() => leave(onLog)}>Log set</button>
            )}
            <button className="btn" style={QUIET} onClick={() => leave(onClose)}>Close</button>
          </div>
        </>
      )}
    </div>
  )
}

const BIG = { height: 64, fontSize: 20, cursor: 'pointer' } as const
const STEP = {
  width: 44, height: 44, border: 0, borderRadius: 14, background: 'rgba(255,255,255,.14)', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
} as const
const QUIET = { background: 'rgba(255,255,255,.14)', cursor: 'pointer' } as const

function Running({ tempo, cues, reps, vibrate, onDone }: {
  tempo: Tempo; cues: Cues; reps: number; vibrate: boolean; onDone: () => void
}) {
  const [startedAt] = useState(() => Date.now())
  const phases = useMemo(() => buildPhases(tempo, cues, reps), [tempo, cues, reps])
  const at = pacerAt(phases, useNow() - startedAt)
  const index = at?.index ?? -1

  useEffect(() => {
    if (vibrate) navigator.vibrate?.(index === -1 ? [200, 100, 200] : 60)
  }, [index, vibrate])

  useEffect(() => {
    if (index === -1) onDone()
  }, [index, onDone])

  if (!at) return null
  return (
    <div className="col aic" style={{ flex: 1, justifyContent: 'space-evenly', minHeight: 0 }}>
      <div data-testid="cue" style={{ fontSize: 'min(30vw, 18vh)', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.03em' }}>
        {at.word}
      </div>
      <div data-testid="move" style={{ fontSize: 'min(12vw, 7.5vh)', fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap' }}>
        {at.move}
      </div>
      <BreathShape fill={at.fill} color={at.word === 'Hold' ? COLOR.brace : COLOR[at.kind]} size="min(58vw, 28vh)" />
      <div className="tnum" style={{ fontSize: 'min(20vw, 12vh)', fontWeight: 800, lineHeight: 1 }}>
        {at.rep === 0 ? 'Ready' : <>{at.rep}<span style={{ opacity: 0.6 }}> of {reps}</span></>}
      </div>
    </div>
  )
}
