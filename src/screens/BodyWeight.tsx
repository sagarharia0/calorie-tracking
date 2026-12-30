import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ProgressChart } from '../components/training/ProgressChart'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { TabBar } from '../components/ui/TabBar'
import { useAuth } from '../contexts/AuthContext'
import { useWeights } from '../hooks/useWeights'
import { daysBetween, formatPastDate, todayKey } from '../lib/dateKey'
import { averageWeight, round1 } from '../lib/nutrition/weight'
import { deleteWeight, saveWeight } from '../lib/repo/weights'
import type { DateKey } from '../types/firestore'

const PAGE = 14
const BIG_JUMP_KG = 5

export default function BodyWeight() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { weights, error } = useWeights()
  const today = todayKey()
  const [kg, setKg] = useState('')
  // Only a date that was picked is kept, so a screen left open overnight moves on.
  const [picked, setPicked] = useState<DateKey | null>(null)
  const date = picked ?? today
  const [status, setStatus] = useState<'saving' | 'saved' | 'failed' | null>(null)
  const [shown, setShown] = useState(PAGE)
  if (!user) return null

  const all = weights ?? []
  const last = all.at(-1)
  const average = last ? averageWeight(all, last.date) : null
  const existing = all.find((w) => w.date === date)
  const value = round1(Number(kg))
  const valid = value >= 30 && value <= 300 && date !== '' && date <= today

  const onSave = async () => {
    if (!valid || status === 'saving') return
    const nearest = all
      .filter((w) => w.date !== date)
      .toSorted((a, b) => Math.abs(daysBetween(a.date, date)) - Math.abs(daysBetween(b.date, date)))[0]
    if (nearest && Math.abs(nearest.kg - value) > BIG_JUMP_KG
      && !window.confirm(`You weighed ${nearest.kg} kg on ${formatPastDate(nearest.date)}. Save ${value} kg?`)) return
    setStatus('saving')
    try {
      await saveWeight(user.uid, { date, kg: value })
      setKg('')
      setPicked(null)
      setStatus('saved')
    } catch {
      setStatus('failed')
    }
  }

  const onDelete = async (day: DateKey) => {
    if (!window.confirm(`Delete your weight from ${formatPastDate(day)}?`)) return
    setStatus(null)
    try {
      await deleteWeight(user.uid, day)
    } catch {
      setStatus('failed')
    }
  }

  return (
    <Screen label="Body weight">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back"
          onClick={() => navigate(-1)}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Body weight</div>
        <div style={{ width: 38 }} />
      </div>

      <div className="scroll col gap-14" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {error && (
          <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600 }}>
            Couldn't load your weights. Try again when you have signal.
          </div>
        )}
        <form
          className="card col gap-12"
          onSubmit={(e) => {
            e.preventDefault()
            onSave()
          }}
        >
          <div className="row gap-10">
            <label className="col gap-6" style={{ flex: 1, minWidth: 0 }}>
              <span className="section-title">Weight in kg</span>
              <input
                className="input" disabled={status === 'saving'} type="number" inputMode="decimal" step="any" value={kg}
                placeholder={last ? String(last.kg) : ''}
                onChange={(e) => { setKg(e.target.value); setStatus(null) }}
              />
            </label>
            <label className="col gap-6" style={{ flex: 1, minWidth: 0 }}>
              <span className="section-title">Date</span>
              <input
                className="input" disabled={status === 'saving'} type="date" max={today} value={date}
                onChange={(e) => { setPicked(e.target.value); setStatus(null) }}
              />
            </label>
          </div>
          {existing && kg !== '' && (
            <div className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>Replaces {existing.kg} kg on that day.</div>
          )}
          <button className="btn accent" disabled={!valid || status === 'saving'} style={{ opacity: valid && status !== 'saving' ? 1 : 0.5 }}>
            {status === 'saving' ? 'Saving…' : 'Save'}
          </button>
          {status === 'saved' && <div role="status" style={{ fontSize: 13, fontWeight: 600 }}>Saved.</div>}
          {status === 'failed' && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>That didn't work. Try again.</div>}
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 500, lineHeight: 1.45 }}>
            Best first thing in the morning, before eating. Three or more times a week is enough.
          </div>
        </form>

        {last && average !== null && (
          <>
            <ProgressChart
              title="7-day average"
              unit="kg"
              points={all.map((w) => ({ date: w.date, value: round1(averageWeight(all, w.date)!) }))}
              note="Each point averages the 7 days up to it, because food and water can move one reading by a kilo or more."
            />
            <div>
              <div className="section-title" style={{ margin: '6px 4px 8px' }}>Weigh-ins</div>
              <div className="card" style={{ padding: '4px 4px 4px 14px' }}>
                {all.toReversed().slice(0, shown).map((w, i) => (
                  <div key={w.date} className="row spread" style={{ borderTop: i === 0 ? 0 : '1px solid var(--hairline)' }}>
                    <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>{formatPastDate(w.date)}</span>
                    <span className="row gap-4">
                      <span className="tnum" style={{ fontSize: 13.5, fontWeight: 700 }}>{w.kg} kg</span>
                      <button
                        aria-label={`Delete ${formatPastDate(w.date)}`}
                        onClick={() => onDelete(w.date)}
                        style={{ width: 44, height: 44, border: 0, background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer' }}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
              {shown < all.length && (
                <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setShown(shown + PAGE)}>Show more</button>
              )}
            </div>
          </>
        )}
        {weights?.length === 0 && (
          <div className="card muted" style={{ fontSize: 13, fontWeight: 600 }}>
            Your average and chart will show here.
          </div>
        )}
      </div>
      <TabBar />
    </Screen>
  )
}
