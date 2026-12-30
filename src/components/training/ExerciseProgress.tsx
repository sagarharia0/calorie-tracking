import { useMemo, useState, type ReactNode } from 'react'
import { formatPastDate } from '../../lib/dateKey'
import { formatSet } from '../../lib/training/session'
import { exerciseHistory, metricsFor } from '../../lib/training/stats'
import type { Workout } from '../../types/firestore'
import { ProgressChart } from './ProgressChart'

const PAGE = 20

// The charts and every session for one exercise.
export function ExerciseProgress({ exerciseId, workouts, children }: {
  exerciseId: string
  workouts: Workout[]
  children?: ReactNode // goes between the charts and the sessions
}) {
  const [shown, setShown] = useState(PAGE)
  const history = useMemo(() => exerciseHistory(workouts, exerciseId), [workouts, exerciseId])
  const metrics = metricsFor(exerciseId, history).filter((m) => m.points.length > 0)

  if (history.length === 0) {
    return <div className="card muted" style={{ fontSize: 13, fontWeight: 600 }}>Log this exercise and its progress will show here.</div>
  }
  const sessions = history.toReversed()
  return (
    <div className="col gap-14">
      {history.length === 1 && (
        <div className="muted" style={{ fontSize: 13, fontWeight: 600, padding: '0 4px' }}>
          One session so far. The charts start after your next one.
        </div>
      )}
      {metrics.map((m) => <ProgressChart key={m.title} {...m} />)}
      {children}
      <div>
        <div className="section-title" style={{ margin: '6px 4px 8px' }}>
          {history.length} {history.length === 1 ? 'session' : 'sessions'}
        </div>
        <div className="card" style={{ padding: '4px 14px' }}>
          {sessions.slice(0, shown).map((s, i) => (
            <div
              key={s.workoutId}
              className="row spread gap-12"
              style={{ alignItems: 'baseline', padding: '10px 0', borderTop: i === 0 ? 0 : '1px solid var(--hairline)' }}
            >
              <span className="muted" style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 600 }}>{formatPastDate(s.date)}</span>
              <span className="tnum" style={{ fontSize: 13.5, fontWeight: 600, textAlign: 'right', lineHeight: 1.5 }}>
                {s.sets.map(formatSet).join(', ')}
              </span>
            </div>
          ))}
        </div>
        {shown < sessions.length && (
          <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setShown(shown + PAGE)}>Show more</button>
        )}
      </div>
    </div>
  )
}
