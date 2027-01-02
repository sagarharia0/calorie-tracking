import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatPastDate, todayKey } from '../../lib/dateKey'
import { saveInjury } from '../../lib/repo/injuries'
import { areaLabel, isActive, isReturning, yourArea } from '../../lib/training/injuries'
import { adjustSaved } from '../../lib/training/session'
import type { Injury, Workout } from '../../types/firestore'
import { InjuryAdvice } from './InjuryAdvice'

// What hurts now, and what's being eased back in. Nothing once it's all normal.
export function InjuryCards({ uid, injuries, workouts }: { uid: string; injuries: Injury[]; workouts: Workout[] }) {
  const today = todayKey()
  return injuries.map((i) =>
    isActive(i) ? <Active key={i.id} injury={i} />
      : isReturning(i, workouts, today) ? <Returning key={i.id} uid={uid} injury={i} injuries={injuries} workouts={workouts} /> : null)
}

function Active({ injury }: { injury: Injury }) {
  const navigate = useNavigate()
  const name = areaLabel(injury.area)
  return (
    <section className="card col gap-10" aria-label={`${name} hurts`} style={{ marginBottom: 14, padding: 14 }}>
      <div className="row spread gap-8">
        <div>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{name}</div>
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>
            {injury.severity === 'bad' ? 'Bad' : 'Mild'}, since {formatPastDate(injury.startedOn)}. Your plan is adjusted.
          </div>
        </div>
        <button
          className="pill"
          aria-label={`Update ${name.toLowerCase()}`}
          style={{ border: 0, height: 44, padding: '0 16px', cursor: 'pointer' }}
          onClick={() => navigate(`/train/injury?id=${encodeURIComponent(injury.id)}`)}
        >
          Update
        </button>
      </div>
      <InjuryAdvice injury={injury} />
    </section>
  )
}

function Returning({ uid, injury, injuries, workouts }: {
  uid: string
  injury: Injury
  injuries: Injury[]
  workouts: Workout[]
}) {
  const [failed, setFailed] = useState(false)
  const name = areaLabel(injury.area)
  const onBack = async () => {
    setFailed(false)
    const again = { ...injury }
    delete again.betterAt
    adjustSaved(uid, workouts, injuries.map((i) => (i.id === injury.id ? again : i)))
    try {
      await saveInjury(uid, again)
    } catch {
      setFailed(true)
    }
  }
  return (
    <section className="card row spread gap-8" aria-label={`${name} is better`} style={{ marginBottom: 14, padding: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>
        Easing back in after {yourArea(injury.area)}. Two lighter sessions, then back to normal.
        {failed && <div role="alert" style={{ color: 'var(--danger)' }}>That didn't work. Try again.</div>}
      </div>
      <button
        className="pill"
        aria-label={`${name} hurts again`}
        style={{ border: 0, height: 44, padding: '0 16px', flexShrink: 0, cursor: 'pointer' }}
        onClick={onBack}
      >
        Hurts again
      </button>
    </section>
  )
}
