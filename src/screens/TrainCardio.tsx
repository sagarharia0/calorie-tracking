import { Timestamp } from 'firebase/firestore'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useAuth } from '../contexts/AuthContext'
import { parseKey, todayKey } from '../lib/dateKey'
import { newWorkoutId, saveWorkout } from '../lib/repo/workouts'

const ACTIVITIES = ['Swim', 'Run', 'Cycle', 'Row', 'Walk', 'Other']

export default function TrainCardio() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [activity, setActivity] = useState('Swim')
  const [other, setOther] = useState('')
  const [minutes, setMinutes] = useState('')
  const [distance, setDistance] = useState('')
  const [date, setDate] = useState(todayKey)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const name = activity === 'Other' ? other.trim() : activity
  const valid = !!name && Number(minutes) > 0 && Number(distance) >= 0 && !!date && date <= todayKey()

  const onSave = async () => {
    if (!user || !valid || saving) return
    setSaving(true)
    setErr(null)
    // Past days have no real start time; midday keeps them in date order.
    const at = date === todayKey() ? new Date() : parseKey(date)
    if (date !== todayKey()) at.setHours(12)
    try {
      await saveWorkout(user.uid, newWorkoutId(user.uid), {
        kind: 'cardio',
        name,
        date,
        startedAt: Timestamp.fromDate(at),
        minutes: Math.max(1, Math.round(Number(minutes))),
        ...(Number(distance) > 0 ? { distanceKm: Number(distance) } : {}),
      })
      navigate('/train', { replace: true })
    } catch {
      setErr("Couldn't save it. Try again.")
      setSaving(false)
    }
  }

  return (
    <Screen label="Log cardio">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Train"
          onClick={() => navigate('/train')}
          style={{ border: 0, height: 40, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Log cardio</div>
        <span style={{ width: 38 }} />
      </div>
      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {err && <div className="card chip-fat" role="alert" style={{ marginBottom: 14, padding: 12, fontWeight: 600 }}>{err}</div>}
        <div className="card col gap-16">
          <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
            {ACTIVITIES.map((a) => (
              <button
                key={a}
                className="pill"
                aria-pressed={a === activity}
                onClick={() => setActivity(a)}
                style={{
                  border: 0, height: 40, padding: '0 14px', cursor: 'pointer',
                  ...(a === activity ? { background: 'var(--ink)', color: '#fff' } : {}),
                }}
              >
                {a}
              </button>
            ))}
          </div>
          {activity === 'Other' && (
            <label className="col gap-6">
              <span className="section-title">Activity</span>
              <input className="input" value={other} onChange={(e) => setOther(e.target.value)} />
            </label>
          )}
          <label className="col gap-6">
            <span className="section-title">Minutes</span>
            <input className="input" type="number" inputMode="numeric" min={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </label>
          <label className="col gap-6">
            <span className="section-title">Distance in km (optional)</span>
            <input className="input" type="number" inputMode="decimal" min={0} step="any" value={distance} onChange={(e) => setDistance(e.target.value)} />
          </label>
          <label className="col gap-6">
            <span className="section-title">Date</span>
            <input className="input" type="date" max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button className="btn accent" disabled={!valid || saving} onClick={onSave} style={{ opacity: valid && !saving ? 1 : 0.5 }}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Screen>
  )
}
