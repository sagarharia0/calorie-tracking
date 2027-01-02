import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCoachNote } from '../../hooks/useCoachNote'
import { formatPastDate, todayKey } from '../../lib/dateKey'
import { factsFor, findingsFor } from '../../lib/training/coach'
import { daysBetween, latestStrength, scoreWorkout } from '../../lib/training/score'
import type { Injury, Workout } from '../../types/firestore'
import { Icon } from '../ui/Icon'
import { ScoreBreakdown } from './ScoreBreakdown'

const RECENT_DAYS = 7

// How the last workout went, and the one thing most worth doing next.
export function CoachCard({ uid, workouts, injuries }: { uid: string; workouts: Workout[]; injuries: Injury[] }) {
  const navigate = useNavigate()
  const today = todayKey()
  const latest = latestStrength(workouts)
  const recent = !!latest && daysBetween(latest.date, today) < RECENT_DAYS
  const score = useMemo(() => (latest && recent ? scoreWorkout(workouts, latest.id) : null), [workouts, latest, recent])
  const findings = useMemo(() => findingsFor(workouts, today, injuries), [workouts, today, injuries])
  const note = useCoachNote(uid, latest && score ? factsFor(latest.name, score, findings) : null)
  if (!latest) return null
  const top = findings.at(0)

  return (
    <section className="card" aria-label="Coach" style={{ marginBottom: 14 }}>
      {score && (
        <>
          <div className="row spread aib" style={{ marginBottom: 12 }}>
            <div>
              <div className="section-title">Last workout</div>
              <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>
                {latest.name} · {formatPastDate(latest.date)}
              </div>
            </div>
            <div className="tnum" style={{ fontWeight: 800, fontSize: 28, whiteSpace: 'nowrap' }}>
              {score.total} <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>of 100</span>
            </div>
          </div>
          <ScoreBreakdown score={score} />
          {note && <p style={{ margin: '14px 0 0', fontSize: 13.5, fontWeight: 500, lineHeight: 1.5 }}>{note}</p>}
        </>
      )}
      {!score && recent && (
        <div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
          {latest.exercises.some((e) => e.hurt) ? 'You stopped because something hurt. That was the right call.' : latest.easy ? 'Easy day done. No score, just credit for turning up.' : latest.exercises.some((e) => e.paused) ? 'Kept light while you recover, so no score.' : 'Scores start once there are targets or past sessions to compare with.'}
        </div>
      )}
      {top && (
        <div style={{ marginTop: recent ? 14 : 0, padding: 12, borderRadius: 14, background: 'var(--accent-2)' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>{top.title}</div>
          <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.45, marginTop: 3 }}>{top.text}</div>
        </div>
      )}
      <button
        className="btn ghost"
        style={{ marginTop: recent || top ? 14 : 0, cursor: 'pointer' }}
        onClick={() => navigate('/train/coach')}
      >
        Trends and plan check <Icon name="forward" size={16} />
      </button>
    </section>
  )
}
