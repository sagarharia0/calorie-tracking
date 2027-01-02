import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useInjuries } from '../hooks/useInjuries'
import { useWorkouts } from '../hooks/useWorkouts'
import { todayKey } from '../lib/dateKey'
import { consistency, findingsFor, fourWeekProgress } from '../lib/training/coach'
import { MUSCLES, WEEKLY_SETS_GUIDE, plannedMuscleSets, weeklyMuscleSets } from '../lib/training/muscles'
import { WEEKLY_GOAL } from '../lib/training/progress'
import type { Injury, Workout } from '../types/firestore'

export default function TrainCoach() {
  const navigate = useNavigate()
  const { workouts, error } = useWorkouts()
  const { injuries, error: injuriesError } = useInjuries()
  return (
    <Screen label="Coach">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Train"
          onClick={() => navigate('/train')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Trends and plan check</div>
        <div style={{ width: 38 }} />
      </div>
      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {workouts && (injuries || injuriesError) ? (
          <Coach workouts={workouts} injuries={injuries ?? NONE} />
        ) : error ? (
          <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600 }}>
            Couldn't load your workout history. Try again when you have signal.
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Loading…</div>
        )}
      </div>
    </Screen>
  )
}

const NONE: Injury[] = []

function Coach({ workouts, injuries }: { workouts: Workout[]; injuries: Injury[] }) {
  const today = todayKey()
  const { findings, progress, weeks, actual } = useMemo(() => ({
    findings: findingsFor(workouts, today, injuries),
    progress: fourWeekProgress(workouts, today),
    weeks: consistency(workouts, today),
    actual: weeklyMuscleSets(workouts, today),
  }), [workouts, today, injuries])
  const planned = plannedMuscleSets()

  return (
    <div className="col gap-14">
      <Card title="What to work on">
        {findings.length === 0 && <Quiet>Nothing stuck and no coasting spotted. Keep following your targets.</Quiet>}
        <div className="col gap-14">
          {findings.map((f) => (
            <div key={f.title}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{f.title}</div>
              <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.45, marginTop: 2 }}>{f.text}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Last 4 weeks">
        <div className="col gap-10">
          <Row label="Exercises improving" value={progress.total > 0 ? `${progress.up} of ${progress.total}` : 'Not yet'} />
          <Row
            label={`Weeks with ${WEEKLY_GOAL.gym} gym sessions`}
            value={weeks.weeks > 0 ? `${weeks.gymWeeks} of ${weeks.weeks}` : 'Not yet'}
          />
          <Row
            label="Weeks with cardio"
            value={weeks.weeks > 0 ? `${weeks.cardioWeeks} of ${weeks.weeks}` : 'Not yet'}
          />
        </div>
        {weeks.weeks > 0 && <Quiet top>Full weeks only, so this week isn't counted yet.</Quiet>}
      </Card>

      <Card title="Sets a week for each muscle">
        <div className="col gap-12">
          <div className="row muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
            <span style={{ flex: 1 }}>Muscle</span>
            <span style={COLUMN}>Plan</span>
            <span style={COLUMN}>You</span>
          </div>
          {MUSCLES.map((m) => (
            <div key={m}>
              <div className="row tnum" style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 5 }}>
                <span style={{ flex: 1 }}>{m}</span>
                <span style={COLUMN}>{planned[m]}</span>
                <span style={COLUMN}>{actual ? actual[m] : '–'}</span>
              </div>
              <div className="bar" style={{ color: 'var(--protein)' }}>
                <i style={{ width: `${Math.min(100, (100 * planned[m]) / WEEKLY_SETS_GUIDE)}%` }} />
              </div>
            </div>
          ))}
        </div>
        <Quiet top>
          A full bar is the guide: about {WEEKLY_SETS_GUIDE} sets a week. Muscles that only help count as half, such as
          biceps in rows. Your own exercises aren't counted. The plan trades some sets for days under an hour.
        </Quiet>
        <a
          href="https://acsm.org/resistance-training-guidelines-update-2026/"
          target="_blank"
          rel="noreferrer"
          className="row"
          style={{ minHeight: 44, fontSize: 13, fontWeight: 700, color: 'var(--accent)' }}
        >
          American College of Sports Medicine, 2026
        </a>
      </Card>
    </div>
  )
}

const COLUMN = { width: 48, textAlign: 'right' } as const

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card" aria-label={title}>
      <div className="section-title" style={{ marginBottom: 12 }}>{title}</div>
      {children}
    </section>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row spread" style={{ fontSize: 13.5, fontWeight: 600 }}>
      <span>{label}</span>
      <span className="tnum" style={{ fontWeight: 800 }}>{value}</span>
    </div>
  )
}

function Quiet({ children, top }: { children: ReactNode; top?: boolean }) {
  return (
    <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.45, marginTop: top ? 12 : 0 }}>
      {children}
    </div>
  )
}
