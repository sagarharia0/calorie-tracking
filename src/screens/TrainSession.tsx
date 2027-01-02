import { useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Pacer } from '../components/training/Pacer'
import { RestBreathing } from '../components/training/RestBreathing'
import { ProgressSheet } from '../components/training/ProgressSheet'
import { TechniqueSheet } from '../components/training/TechniqueSheet'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { useStoredFlag } from '../hooks/useStoredFlag'
import { useInjuries } from '../hooks/useInjuries'
import { useWakeLock } from '../hooks/useWakeLock'
import { useWorkouts } from '../hooks/useWorkouts'
import { saveWorkout } from '../lib/repo/workouts'
import { InjuryAdvice } from '../components/training/InjuryAdvice'
import { mustRest, statusFor } from '../lib/training/injuries'
import { EXERCISES, alternativesFor, getExercise } from '../lib/training/plan'
import { lastSetsFor } from '../lib/training/progress'
import {
  allDone, canFinish, canTick, clearSession, exerciseByName, loadSession, saveSession, swapExercise, toggleHurt, toWorkout,
  type Session, type SessionExercise, type SessionSet,
} from '../lib/training/session'
import { cueForSet, getTechnique } from '../lib/training/technique'
import type { Injury, RepsLeft, Workout } from '../types/firestore'

const DEFAULT_REST = 90

export default function TrainSession() {
  const { user } = useAuth()
  const [initial] = useState(() => (user ? loadSession(user.uid) : null))
  if (!user || !initial) return <Navigate to="/train" replace />
  return <ActiveSession uid={user.uid} initial={initial} />
}

function ActiveSession({ uid, initial }: { uid: string; initial: Session }) {
  const navigate = useNavigate()
  const { workouts } = useWorkouts()
  const history = workouts ?? []
  const injuries = useInjuries().injuries ?? []
  const rest = mustRest(injuries)
  const [session, setSession] = useState(initial)
  const [finished, setFinished] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useWakeLock()

  useEffect(() => {
    if (!finished) saveSession(uid, session)
  }, [uid, session, finished])

  const setExercise = (i: number, next: SessionExercise) =>
    setSession((s) => ({ ...s, exercises: s.exercises.map((e, j) => (j === i ? next : e)) }))

  const onTick = (i: number, setIdx: number) => {
    const ex = session.exercises[i]
    const done = !ex.sets[setIdx].done
    const sets = ex.sets.map((x, j) => (j === setIdx ? { ...x, done } : x))
    const rest = getExercise(ex.exerciseId)?.restSec ?? DEFAULT_REST
    setSession((s) => ({
      ...s,
      restEndsAt: done ? Date.now() + rest * 1000 : undefined,
      exercises: s.exercises.map((e, j) => (j === i ? { ...e, sets } : e)),
    }))
  }

  const stopRest = useCallback(() => setSession((s) => ({ ...s, restEndsAt: undefined })), [])

  // The open pacer lives in the browser history, so the phone's back button
  // closes it rather than leaving the workout.
  const location = useLocation()
  const pacing = (location.state as { pacing?: number } | null)?.pacing
  const pacedExercise = pacing === undefined ? undefined : session.exercises[pacing]
  const pacedInfo = pacedExercise && getExercise(pacedExercise.exerciseId)
  const pacedSet = pacedExercise ? nextSetToPace(pacedExercise) : -1

  // The technique guide opens the same way.
  const guideId = (location.state as { technique?: string } | null)?.technique
  const guideExercise = guideId === undefined ? undefined : getExercise(guideId)
  const guide = guideId === undefined ? undefined : getTechnique(guideId)

  // So do the progress charts, which keeps the rest timer running.
  const progressId = (location.state as { progress?: string } | null)?.progress

  // Sets dropped because it hurt aren't left to do.
  const all = session.exercises.flatMap((e) => (e.hurt ? e.sets.filter((s) => s.done) : e.sets))
  const doneCount = all.filter((s) => s.done).length

  const leave = () => {
    setFinished(true)
    clearSession(uid)
    navigate('/train', { replace: true })
  }

  const onFinish = async () => {
    const left = all.length - doneCount
    if (left > 0 && !rest && !window.confirm(`${left} unticked ${left === 1 ? "set won't" : "sets won't"} be saved. Finish?`)) return
    setSaving(true)
    setErr(null)
    try {
      await saveWorkout(uid, session.id, toWorkout(session, new Date()))
      leave()
    } catch {
      setErr("Couldn't save your workout. It's still here, so try again.")
      setSaving(false)
    }
  }

  // Worrying chest pain: save what was done, but no more sets.
  if (rest) {
    return (
      <Screen label="Workout">
        <div className="appbar">
          <div style={{ fontSize: 18, fontWeight: 800 }}>Stop here</div>
        </div>
        <div className="scroll col gap-14" style={{ flex: 1, padding: '8px 18px 24px' }}>
          {injuries.filter((i) => mustRest([i])).map((i) => <InjuryAdvice key={i.id} injury={i} />)}
          {err && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>{err}</div>}
          {canFinish(session) && (
            <button className="btn accent" disabled={saving} style={{ height: 52 }} onClick={onFinish}>
              {saving ? 'Saving…' : 'Save what I did'}
            </button>
          )}
          <button
            className="btn ghost"
            style={{ height: 52, color: 'var(--danger)' }}
            onClick={() => {
              if (window.confirm('Discard this workout? Nothing will be saved.')) leave()
            }}
          >
            Discard workout
          </button>
          <button className="btn ghost" style={{ height: 52 }} onClick={() => navigate('/train')}>Back to Train</button>
        </div>
      </Screen>
    )
  }

  return (
    <Screen label="Workout">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Train"
          onClick={() => navigate('/train')}
          style={{ border: 0, height: 40, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{session.name}</div>
          <div className="muted tnum" style={{ fontSize: 11.5, fontWeight: 600 }}>
            {doneCount} of {all.length} sets
          </div>
        </div>
        <button
          className="pill"
          disabled={!canFinish(session) || saving}
          onClick={onFinish}
          style={{
            border: 0, height: 40, background: 'transparent', fontWeight: 700, cursor: 'pointer',
            color: canFinish(session) && !saving ? 'var(--accent)' : 'var(--ink-4)',
          }}
        >
          {saving ? 'Saving…' : 'Finish'}
        </button>
      </div>

      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {err && (
          <div className="card chip-fat" role="alert" style={{ marginBottom: 14, padding: 12, fontWeight: 600 }}>{err}</div>
        )}
        <button
          className="pill"
          aria-pressed={!!session.easy}
          onClick={() => setSession((s) => ({ ...s, easy: !s.easy }))}
          style={{
            border: 0, height: 44, padding: '0 16px', marginBottom: session.easy ? 6 : 14, cursor: 'pointer',
            ...(session.easy ? { background: 'var(--ink)', color: '#fff' } : {}),
          }}
        >
          Taking it easy today
        </button>
        {session.easy && (
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.4, margin: '0 4px 14px' }}>
            Go as light as you like. Today won't be scored or change your targets.
          </div>
        )}
        <div className="col gap-14">
          {session.exercises.map((ex, i) => (
            <ExerciseCard
              key={`${i}-${ex.exerciseId}`}
              ex={ex}
              injuries={injuries}
              onChange={(next) => setExercise(i, next)}
              onTick={(setIdx) => onTick(i, setIdx)}
              onPace={() => navigate('/train/session', { state: { pacing: i } })}
              onGuide={() => navigate('/train/session', { state: { technique: ex.exerciseId } })}
              onProgress={
                lastSetsFor(history, ex.exerciseId)
                  ? () => navigate('/train/session', { state: { progress: ex.exerciseId } })
                  : undefined
              }
              onSwap={(id) =>
                setSession((s) => ({
                  ...s, exercises: s.exercises.flatMap((e, j) => (j === i ? swapExercise(e, id, history, injuries) : [e])),
                }))
              }
              onRemove={() =>
                setSession((s) => ({ ...s, exercises: s.exercises.filter((_, j) => j !== i) }))
              }
            />
          ))}
          <AddExercise
            history={history}
            injuries={injuries}
            onAdd={(e) => setSession((s) => ({ ...s, exercises: [...s.exercises, e] }))}
          />
          <button
            className="btn ghost"
            style={{ color: 'var(--danger)' }}
            onClick={() => {
              if (window.confirm('Discard this workout? Nothing will be saved.')) leave()
            }}
          >
            Discard workout
          </button>
        </div>
      </div>

      {session.restEndsAt !== undefined && (
        <RestBar
          endsAt={session.restEndsAt}
          onAdd={() => setSession((s) => ({ ...s, restEndsAt: (s.restEndsAt ?? Date.now()) + 30_000 }))}
          onStop={stopRest}
        />
      )}

      {pacing !== undefined && pacedExercise && pacedInfo && pacedSet >= 0 && (
        <Pacer
          exercise={pacedInfo}
          setNumber={pacedSet + 1}
          reps={Number(pacedExercise.sets[pacedSet].reps)}
          canLog={canTick(pacedExercise.exerciseId, pacedExercise.sets[pacedSet])}
          onStart={stopRest}
          onLog={() => {
            onTick(pacing, pacedSet)
            navigate(-1)
          }}
          onClose={() => navigate(-1)}
        />
      )}

      {guideExercise && guide && (
        <TechniqueSheet exercise={guideExercise} technique={guide} onClose={() => navigate(-1)} />
      )}

      {progressId !== undefined && (
        <ProgressSheet exerciseId={progressId} workouts={history} onClose={() => navigate(-1)} />
      )}
    </Screen>
  )
}

// The next unticked set, or -1 if there isn't one with a sensible rep count.
function nextSetToPace(ex: SessionExercise): number {
  const i = ex.sets.findIndex((s) => !s.done)
  const reps = Number(ex.sets[i]?.reps)
  return Number.isInteger(reps) && reps > 0 ? i : -1
}

function ExerciseCard({
  ex, injuries, onChange, onTick, onPace, onGuide, onProgress, onSwap, onRemove,
}: {
  ex: SessionExercise
  injuries: Injury[]
  onChange: (next: SessionExercise) => void
  onTick: (setIdx: number) => void
  onPace: () => void
  onGuide: () => void
  onProgress?: () => void // absent until it's been logged once
  onSwap: (id: string) => void
  onRemove: () => void
}) {
  const info = getExercise(ex.exerciseId)
  const untouched = ex.sets.every((s) => !s.done)
  const alternatives = alternativesFor(ex.exerciseId).filter((a) => statusFor(a.id, injuries) !== 'avoid')
  const technique = getTechnique(ex.exerciseId)
  const cue = technique && cueForSet(technique, ex.sets.filter((s) => s.done).length)

  // A new weight carries down to the remaining sets that had the old one.
  const editSet = (idx: number, patch: Partial<SessionSet>) => {
    const oldKg = ex.sets[idx].kg
    onChange({
      ...ex,
      sets: ex.sets.map((s, j) => {
        if (j === idx) return { ...s, ...patch }
        if (patch.kg !== undefined && j > idx && !s.done && s.kg === oldKg) return { ...s, kg: patch.kg }
        return s
      }),
    })
  }
  const last = ex.sets.at(-1) // none if it hurt before the first set

  return (
    <section className="card" aria-label={ex.name} style={{ padding: 14 }}>
      <div className="row spread gap-8" style={{ marginBottom: 4 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{ex.name}</div>
        {ex.sets.length > 0 && (untouched || (ex.hurt && !allDone(ex))) && (
          <div className="row gap-6">
            {alternatives.length > 0 && (
              <select
                aria-label={`Swap ${ex.name}`}
                value=""
                onChange={(e) => onSwap(e.target.value)}
                className="pill"
                style={{ border: 0, height: 36, width: 88, font: 'inherit', fontSize: 12.5, fontWeight: 600 }}
              >
                <option value="" disabled>Swap</option>
                {alternatives.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            )}
            {!ex.hurt && (
              <button
                className="pill"
                aria-label={`Remove ${ex.name}`}
                onClick={onRemove}
                style={{ border: 0, height: 36, cursor: 'pointer' }}
              >
                <Icon name="trash" size={14} />
              </button>
            )}
          </div>
        )}
      </div>
      {info && <div className="muted" style={{ fontSize: 12.5, fontWeight: 500, lineHeight: 1.4 }}>{info.what}</div>}
      {cue && (
        <button
          className="row spread gap-8"
          onClick={onGuide}
          style={{
            width: '100%', minHeight: 44, marginTop: 8, padding: '8px 12px', border: 0, borderRadius: 14,
            background: 'var(--accent-2)', color: 'var(--ink)', font: 'inherit', textAlign: 'left', cursor: 'pointer',
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.35 }}>
            <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{cue.part}:</span> {cue.text}
          </span>
          <span style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 700, color: 'var(--accent)' }}>See how</span>
        </button>
      )}
      {(ex.note || onProgress) && (
        <div className="row spread gap-8" style={{ marginTop: 6 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--accent)' }}>{ex.note}</div>
          {onProgress && (
            <button
              className="pill"
              aria-label={`${ex.name} progress`}
              onClick={onProgress}
              style={{ border: 0, height: 44, flexShrink: 0, cursor: 'pointer' }}
            >
              <Icon name="trend-up" size={14} /> Progress
            </button>
          )}
        </div>
      )}

      <div className="col gap-8" style={{ marginTop: 12 }}>
        <div className="muted" style={{ ...GRID, fontSize: 11, fontWeight: 700 }}>
          <span>Set</span><span>kg</span><span>Reps</span><span />
        </div>
        {ex.sets.map((s, i) => (
          <div key={i} style={GRID}>
            <span className="tnum" style={{ fontWeight: 700 }}>{i + 1}</span>
            <input
              className="input tnum"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              aria-label={`${ex.name} set ${i + 1} weight in kg`}
              value={s.kg}
              disabled={s.done}
              onFocus={(e) => e.target.select()}
              onChange={(e) => editSet(i, { kg: e.target.value })}
            />
            <input
              className="input tnum"
              type="number"
              inputMode="numeric"
              min={1}
              aria-label={`${ex.name} set ${i + 1} reps`}
              value={s.reps}
              disabled={s.done}
              onFocus={(e) => e.target.select()}
              onChange={(e) => editSet(i, { reps: e.target.value })}
            />
            <button
              aria-label={`${ex.name} set ${i + 1} done`}
              aria-pressed={s.done}
              disabled={!s.done && !canTick(ex.exerciseId, s)}
              onClick={() => onTick(i)}
              style={{
                height: 44, borderRadius: 14, border: 0, cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: s.done ? 'var(--protein)' : 'var(--surface-3)',
                opacity: s.done || canTick(ex.exerciseId, s) ? 1 : 0.4,
              }}
            >
              <Icon name="check" size={20} stroke={2.6} color={s.done ? '#fff' : 'var(--ink-3)'} />
            </button>
          </div>
        ))}
      </div>

      {allDone(ex) && !ex.hurt && !ex.paused && (
        <EffortQuestion
          name={ex.name}
          value={ex.repsLeft}
          onAnswer={(repsLeft) => onChange({ ...ex, repsLeft })}
        />
      )}

      {ex.hurt && (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 14, background: 'var(--surface-2)', fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>
          Stop here and move on, or swap it. This one won't count against you. If it's still sore later, tap “Something hurts” on the Train tab.
        </div>
      )}

      <div className="row gap-8" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <button
          className="pill"
          style={{ border: 0, height: 36, cursor: 'pointer' }}
          onClick={() => onChange({ ...ex, repsLeft: undefined, sets: [...ex.sets, { kg: last?.kg ?? '', reps: last?.reps ?? '', done: false }] })}
        >
          <Icon name="plus" size={13} /> Set
        </button>
        {last && ex.sets.length > 1 && !last.done && (
          <button
            className="pill"
            style={{ border: 0, height: 36, cursor: 'pointer' }}
            onClick={() => onChange({ ...ex, sets: ex.sets.slice(0, -1) })}
          >
            <Icon name="minus" size={13} /> Set
          </button>
        )}
        <button
          className="pill"
          aria-label={`${ex.name} hurts`}
          aria-pressed={!!ex.hurt}
          style={{
            border: 0, height: 44, padding: '0 14px', cursor: 'pointer',
            ...(ex.hurt ? { background: 'var(--ink)', color: '#fff' } : {}),
          }}
          onClick={() => onChange(toggleHurt(ex))}
        >
          It hurts
        </button>
        {info && !ex.hurt && nextSetToPace(ex) >= 0 && (
          <button
            className="pill"
            aria-label={`Pace ${ex.name}`}
            style={{
              border: 0, height: 44, padding: '0 16px', marginLeft: 'auto', cursor: 'pointer',
              background: 'var(--accent-2)', color: 'var(--accent)',
            }}
            onClick={onPace}
          >
            Pace my breathing
          </button>
        )}
      </div>
    </section>
  )
}

const EFFORT: { value: RepsLeft; label: string }[] = [
  { value: '0', label: '0' },
  { value: '1-2', label: '1–2' },
  { value: '3-4', label: '3–4' },
  { value: '5+', label: '5+' },
]

// Optional. Tapping the answer again takes it back.
function EffortQuestion({ name, value, onAnswer }: {
  name: string
  value?: RepsLeft
  onAnswer: (value?: RepsLeft) => void
}) {
  return (
    <div role="group" aria-label={`${name}: how many more could you have done?`} style={{ marginTop: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>How many more could you have done?</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        {EFFORT.map((e) => (
          <button
            key={e.value}
            className="tnum"
            aria-pressed={value === e.value}
            onClick={() => onAnswer(value === e.value ? undefined : e.value)}
            style={{
              height: 48, border: 0, borderRadius: 14, font: 'inherit', fontSize: 15, fontWeight: 700, cursor: 'pointer',
              background: value === e.value ? 'var(--accent)' : 'var(--surface-3)',
              color: value === e.value ? '#fff' : 'var(--ink)',
            }}
          >
            {e.label}
          </button>
        ))}
      </div>
    </div>
  )
}

const GRID = {
  display: 'grid',
  gridTemplateColumns: '24px 1fr 1fr 56px',
  gap: 8,
  alignItems: 'center',
} as const

function AddExercise({ history, injuries, onAdd }: { history: Workout[]; injuries: Injury[]; onAdd: (e: SessionExercise) => void }) {
  const [name, setName] = useState('')
  const past = history.flatMap((w) => (w.kind === 'strength' ? w.exercises.map((e) => e.name) : []))
  const names = [...new Set([...EXERCISES.map((e) => e.name), ...past])].sort()
  return (
    <form
      className="card"
      style={{ padding: 14 }}
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        onAdd(exerciseByName(name, history, injuries))
        setName('')
      }}
    >
      <label htmlFor="add-exercise" className="section-title">Add an exercise</label>
      <div className="row gap-8" style={{ marginTop: 10 }}>
        <input
          id="add-exercise"
          className="input"
          list="exercise-names"
          autoComplete="off"
          placeholder="Pick one or type any name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <datalist id="exercise-names">
          {names.map((n) => <option key={n} value={n} />)}
        </datalist>
        <button className="btn" style={{ width: 'auto', height: 44 }} disabled={!name.trim()}>Add</button>
      </div>
    </form>
  )
}

const REST_BTN = { border: 0, height: 44, cursor: 'pointer' } as const

function RestBar({ endsAt, onAdd, onStop }: { endsAt: number; onAdd: () => void; onStop: () => void }) {
  const [now, setNow] = useState(() => Date.now())
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000))
  const [breathing, toggleBreathing] = useStoredFlag('macro:rest-breathing')

  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now())
      if (Date.now() < endsAt) return
      // Only buzz if it ended just now, not if the app was reopened later.
      if (Date.now() - endsAt < 2000) navigator.vibrate?.([200, 100, 200])
      onStop()
    }, 250)
    return () => clearInterval(t)
  }, [endsAt, onStop])

  return (
    <div
      style={{
        padding: '12px 18px max(12px, env(safe-area-inset-bottom))',
        background: 'var(--ink)', color: '#fff', flexShrink: 0,
      }}
    >
      {breathing && <RestBreathing />}
      <div className="row spread">
        <div role="timer" aria-label="Rest">
          <span style={{ fontSize: 12.5, fontWeight: 600, opacity: 0.75, marginRight: 10 }}>Rest</span>
          <span className="tnum" style={{ fontSize: 28, fontWeight: 800 }}>
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </span>
        </div>
        <div className="row gap-8">
          <button className="pill" aria-pressed={breathing} style={REST_BTN} onClick={toggleBreathing}>
            {breathing ? 'Hide' : 'Breathe'}
          </button>
          <button className="pill" style={REST_BTN} onClick={onAdd}>+30s</button>
          <button className="pill" style={REST_BTN} onClick={onStop}>Skip</button>
        </div>
      </div>
    </div>
  )
}
