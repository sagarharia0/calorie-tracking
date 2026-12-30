import { useEffect, useMemo, useRef, useState } from 'react'
import { useNow } from '../../hooks/useNow'
import { useStoredFlag } from '../../hooks/useStoredFlag'
import { buildPhases, pacerAt, type PhaseKind } from '../../lib/training/pacer'
import { tempoFor, type Exercise, type Tempo } from '../../lib/training/plan'
import { BreathShape } from './BreathShape'

const COLOR: Record<PhaseKind, string> = {
  count: 'var(--ink-3)',
  breathe: 'var(--carbs)',
  brace: 'var(--fat)',
  lower: 'var(--carbs)',
  lift: 'var(--protein)',
}

const seconds = (n: number) => `${n} second${n === 1 ? '' : 's'}`

const howTo = (t: Tempo) => {
  if (t.brace) {
    return 'Before each rep, breathe in and brace: tighten your stomach as if someone were about to poke it. Stay tight on the way down, then breathe out as you stand up.'
  }
  return t.first === 'lift'
    ? `Breathe out for ${seconds(t.liftSec)} on the effort, then in for ${seconds(t.lowerSec)} on the way back.`
    : `Breathe in for ${seconds(t.lowerSec)} on the way down, then out for ${seconds(t.liftSec)} on the effort.`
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
  const tempo = tempoFor(exercise)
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
          <div className="col center gap-16" style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: 44, fontWeight: 800 }}>{reps} {reps === 1 ? 'rep' : 'reps'}</div>
            <div style={{ fontSize: 17, lineHeight: 1.5 }}>{howTo(tempo)}</div>
            {tempo.brace && (
              <div className="card chip-fat" style={{ padding: 14, fontSize: 14, fontWeight: 600, lineHeight: 1.45 }}>
                If you have high blood pressure, don't hold your breath. Breathe steadily instead: in on the way down, out on the way up.
              </div>
            )}
            <button className="btn" aria-pressed={vibrate} onClick={toggleVibrate} style={QUIET}>
              Vibrate on each change: {vibrate ? 'on' : 'off'}
            </button>
          </div>
          <div className="col gap-8">
            <button className="btn accent" style={BIG} onClick={start}>Start</button>
            <button className="btn" style={QUIET} onClick={() => leave(onClose)}>Close</button>
          </div>
        </>
      )}

      {stage === 'running' && (
        <>
          <Running key={side} tempo={tempo} reps={reps} vibrate={vibrate} onDone={() => setStage('done')} />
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
const QUIET = { background: 'rgba(255,255,255,.14)', cursor: 'pointer' } as const

function Running({ tempo, reps, vibrate, onDone }: {
  tempo: Tempo; reps: number; vibrate: boolean; onDone: () => void
}) {
  const [startedAt] = useState(() => Date.now())
  const phases = useMemo(() => buildPhases(tempo, reps), [tempo, reps])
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
      <BreathShape fill={at.fill} color={COLOR[at.kind]} size="min(64vw, 34vh)" />
      <div className="tnum" style={{ fontSize: 'min(20vw, 12vh)', fontWeight: 800, lineHeight: 1 }}>
        {at.rep === 0 ? 'Ready' : <>{at.rep}<span style={{ opacity: 0.6 }}> of {reps}</span></>}
      </div>
    </div>
  )
}
