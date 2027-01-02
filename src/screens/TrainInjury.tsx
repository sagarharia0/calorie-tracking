import { Timestamp } from 'firebase/firestore'
import { useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { InjuryAdvice } from '../components/training/InjuryAdvice'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { useInjuries } from '../hooks/useInjuries'
import { useWorkouts } from '../hooks/useWorkouts'
import { todayKey } from '../lib/dateKey'
import { deleteInjury, newInjuryId, saveInjury } from '../lib/repo/injuries'
import { AREAS, MOVEMENTS, WARNING_SIGNS, areaLabel, isActive, isReturning, movementsFor } from '../lib/training/injuries'
import { adjustSaved } from '../lib/training/session'
import type { BodyArea, Injury, InjuryArea } from '../types/firestore'

export default function TrainInjury() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const id = params.get('id')
  const { injuries, error } = useInjuries()
  // Kept from when it opened, so saving or removing it doesn't change the screen.
  const [opened, setOpened] = useState<Injury | null>(null)
  const found = injuries?.find((i) => i.id === id)
  if (found && !opened) setOpened(found)
  if (!user) return null
  if (id && injuries && !found && !opened) return <Navigate to="/train" replace />

  return (
    <Screen label="Something hurts">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Train"
          onClick={() => navigate('/train')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{opened ? areaLabel(opened.area) : 'Something hurts'}</div>
        <div style={{ width: 38 }} />
      </div>
      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {!id || opened ? (
          <InjuryForm
            key={id ?? 'new'}
            uid={user.uid}
            existing={opened}
            others={(injuries ?? []).filter((i) => i.id !== id)}
            othersReady={injuries !== null || error}
          />
        ) : error ? (
          <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600 }}>
            Couldn't load this. Try again when you have signal.
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Loading…</div>
        )}
      </div>
    </Screen>
  )
}

function InjuryForm({ uid, existing, others, othersReady }: {
  uid: string
  existing: Injury | null
  others: Injury[]
  othersReady: boolean
}) {
  const navigate = useNavigate()
  const { workouts, error: workoutsError } = useWorkouts()
  // Changing a workout in progress needs the history, for the right weights.
  const ready = othersReady && (workouts !== null || workoutsError)
  const [area, setArea] = useState<BodyArea | null>(existing?.area ?? null)
  const [severity, setSeverity] = useState<InjuryArea['severity'] | null>(existing?.severity ?? null)
  const [movements, setMovements] = useState(existing?.movements ?? [])
  const [warning, setWarning] = useState(!!existing?.warning)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // Fixed once, so trying again after an error can't add it twice.
  const [id] = useState(() => existing?.id ?? newInjuryId(uid))
  const startedOn = existing?.startedOn ?? todayKey()

  // One report for each area, so one that's still sore or easing back in is updated.
  const already = !existing && !busy && others.find((i) =>
    i.area === area && i.id !== id && (isActive(i) || isReturning(i, workouts ?? [], todayKey())))
  if (already) return <Navigate to={`/train/injury?id=${encodeURIComponent(already.id)}`} replace />

  const likely = area ? movementsFor(area) : []
  const shown = MOVEMENTS.filter((m) => showAll || likely.includes(m) || movements.includes(m.id))
  // Warning signs are never mild.
  const level = warning ? 'bad' : severity

  // Any workout in progress is changed first, in case the app is closed while saving.
  const run = async (injuries: Injury[], write: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    adjustSaved(uid, workouts ?? [], injuries)
    try {
      await write()
      navigate('/train', { replace: true })
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  const onSave = () => {
    if (!area || !level) return
    const injury: Injury = { id, area, severity: level, movements, startedOn, ...(warning ? { warning } : {}) }
    run([...others.filter((i) => i.id !== id), injury], () => saveInjury(uid, injury))
  }

  return (
    <div className="col gap-14">
      {existing && isActive(existing) && (
        <button
          className="btn accent"
          disabled={busy || !ready}
          style={{ height: 52, cursor: 'pointer', opacity: ready ? 1 : 0.5 }}
          onClick={() => {
            const better = { ...existing, betterAt: Timestamp.now() }
            run([...others, better], () => saveInjury(uid, better))
          }}
        >
          It's better
        </button>
      )}
      {!existing && (
        <Question title="Where does it hurt?">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {AREAS.map((a) => (
              <Choice key={a.id} on={area === a.id} onClick={() => { setArea(a.id); setMovements([]) }}>{a.label}</Choice>
            ))}
          </div>
        </Question>
      )}

      {area && (
        <>
          <Question title="How bad is it?">
            <div className="col gap-8">
              <Choice on={level === 'mild'} disabled={warning} onClick={() => setSeverity('mild')}>Mild: I notice it, but I can move normally</Choice>
              <Choice on={level === 'bad'} onClick={() => setSeverity('bad')}>Bad: it makes me wince or stop</Choice>
            </div>
          </Question>

          <Question title="Which movements hurt?" hint="Leave blank if you're not sure.">
            <div className="col gap-8">
              {shown.map((m) => {
                const on = movements.includes(m.id)
                return (
                  <Choice
                    key={m.id}
                    on={on}
                    onClick={() => setMovements(on ? movements.filter((x) => x !== m.id) : [...movements, m.id])}
                  >
                    {m.label}
                  </Choice>
                )
              })}
              {!showAll && shown.length < MOVEMENTS.length && (
                <button className="btn ghost" style={{ height: 44, cursor: 'pointer' }} onClick={() => setShowAll(true)}>
                  Show other movements
                </button>
              )}
            </div>
          </Question>

          <Question title="Any of these?">
            <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13.5, fontWeight: 600, lineHeight: 1.55 }}>
              {WARNING_SIGNS.map((s) => <li key={s}>{s}</li>)}
            </ul>
            <Choice on={warning} onClick={() => setWarning(!warning)}>Yes, at least one</Choice>
          </Question>

          <InjuryAdvice injury={{ area, severity: level ?? 'mild', movements, warning, startedOn }} />

          {failed && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>That didn't work. Try again.</div>}
          <button
            className={existing && isActive(existing) ? 'btn' : 'btn accent'}
            disabled={!level || busy || !ready}
            style={{ height: 52, cursor: 'pointer', opacity: level && !busy && ready ? 1 : 0.5 }}
            onClick={onSave}
          >
            {busy ? 'Saving…' : existing && isActive(existing) ? 'Save changes' : 'Adjust my plan'}
          </button>
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 500, lineHeight: 1.45 }}>
            This follows fixed, cautious rules. It isn't medical advice, so stop anything that hurts.
          </div>
        </>
      )}

      {existing && (
        <button
          className="btn ghost"
          disabled={busy || !ready}
          style={{ color: 'var(--danger)', cursor: 'pointer' }}
          onClick={() => {
            if (window.confirm('Remove this? Your plan goes straight back to normal, with no lighter sessions first.')) {
              run(others, () => deleteInjury(uid, existing.id))
            }
          }}
        >
          Added by mistake
        </button>
      )}
    </div>
  )
}

function Question({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card" role="group" aria-label={title} style={{ padding: 14 }}>
      <div style={{ fontSize: 15, fontWeight: 800, marginBottom: hint ? 2 : 10 }}>{title}</div>
      {hint && <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 10 }}>{hint}</div>}
      {children}
    </section>
  )
}

function Choice({ on, disabled, onClick, children }: {
  on: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button className="choice" aria-pressed={on} disabled={disabled} onClick={onClick}>{children}</button>
  )
}
