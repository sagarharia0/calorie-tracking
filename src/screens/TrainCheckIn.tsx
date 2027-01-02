import { Timestamp } from 'firebase/firestore'
import { useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { InjuryAdvice } from '../components/training/InjuryAdvice'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { useInjuries } from '../hooks/useInjuries'
import { useWorkouts } from '../hooks/useWorkouts'
import { saveInjury } from '../lib/repo/injuries'
import { newWorkoutId } from '../lib/repo/workouts'
import { adjustDay, isActive, mustRest, yourArea } from '../lib/training/injuries'
import { PLAN } from '../lib/training/plan'
import { loadSession, newSession, saveSession } from '../lib/training/session'
import type { Injury } from '../types/firestore'

type Feeling = 'better' | 'same' | 'worse'
const FEELINGS: { value: Feeling; label: string }[] = [
  { value: 'better', label: 'All better' },
  { value: 'same', label: 'Still there' },
  { value: 'worse', label: 'Worse' },
]

function afterFeeling(injury: Injury, feeling?: Feeling): Injury {
  if (feeling === 'better') return { ...injury, betterAt: Timestamp.now() }
  return feeling === 'worse' ? { ...injury, severity: 'bad', warning: true } : injury
}

// Asked before each session while something hurts.
export default function TrainCheckIn() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const day = PLAN.find((d) => d.id === params.get('day')) ?? null
  const { workouts, error: workoutsError } = useWorkouts()
  const { injuries, error: injuriesError } = useInjuries()
  const [feelings, setFeelings] = useState<Record<string, Feeling>>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!user) return null

  const ready = (workouts || workoutsError) && injuries
  const asked = (injuries ?? []).filter(isActive)
  const nothingToAsk = injuries ? asked.length === 0 : injuriesError
  if (!busy && (nothingToAsk || loadSession(user.uid))) return <Navigate to="/train" replace />

  const answered = asked.every((i) => feelings[i.id])
  const preview = (injuries ?? []).map((i) => (isActive(i) ? afterFeeling(i, feelings[i.id]) : i))
  const rest = mustRest(preview)
  const empty = !!day && adjustDay(day, preview).exercises.length === 0
  const stopping = rest || empty || asked.some((i) => feelings[i.id] === 'worse')

  const finish = async (train: boolean) => {
    if (busy || !injuries) return
    setBusy(true)
    setFailed(false)
    const next = injuries.map((i) => (isActive(i) ? afterFeeling(i, feelings[i.id]) : i))
    try {
      await Promise.all(next.filter((i, n) => i !== injuries[n]).map((i) => saveInjury(user.uid, i)))
      if (train) saveSession(user.uid, newSession(newWorkoutId(user.uid), day, workouts ?? [], next))
      navigate(train ? '/train/session' : '/train', { replace: true })
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <Screen label="Before you start">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Train"
          onClick={() => navigate('/train')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Before you start</div>
        <div style={{ width: 38 }} />
      </div>
      <div className="scroll col gap-14" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {asked.map((i) => (
          <section key={i.id} className="card col gap-10" role="group" aria-label={`How is ${yourArea(i.area)} today?`}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>How is {yourArea(i.area)} today?</div>
            {FEELINGS.map((f) => (
              <button
                key={f.value}
                className="choice"
                aria-pressed={feelings[i.id] === f.value}
                disabled={busy}
                onClick={() => setFeelings({ ...feelings, [i.id]: f.value })}
              >
                {f.label}
              </button>
            ))}
            {feelings[i.id] === 'better' ? (
              <div className="muted" style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>
                Good. The exercises it affected come back lighter for two sessions.
              </div>
            ) : (
              feelings[i.id] && <InjuryAdvice injury={afterFeeling(i, feelings[i.id])} />
            )}
          </section>
        ))}
        {answered && empty && !rest && (
          <div className="card" style={{ padding: 14, fontSize: 13.5, fontWeight: 600, lineHeight: 1.45 }}>
            Nothing in this workout is safe to do today. Rest, or pick another day.
          </div>
        )}
        {failed && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>That didn't work. Try again.</div>}
        {answered && stopping && (
          <button className="btn accent" disabled={busy} style={{ height: 52, cursor: 'pointer' }} onClick={() => finish(false)}>
            Don't train today
          </button>
        )}
        {!(answered && (rest || empty)) && (
          <button
            className={answered && stopping ? 'btn ghost' : 'btn accent'}
            disabled={!answered || !ready || busy}
            style={{ height: 52, cursor: 'pointer', opacity: answered && ready && !busy ? 1 : 0.5 }}
            onClick={() => finish(true)}
          >
            {busy ? 'Starting…' : answered && stopping ? 'Train everything else' : 'Start workout'}
          </button>
        )}
      </div>
    </Screen>
  )
}
