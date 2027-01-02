import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CoachCard } from '../components/training/CoachCard'
import { InjuryCards } from '../components/training/InjuryCard'
import { ScoreBreakdown } from '../components/training/ScoreBreakdown'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { TabBar } from '../components/ui/TabBar'
import { useAuth } from '../contexts/AuthContext'
import { useInjuries } from '../hooks/useInjuries'
import { useWorkouts } from '../hooks/useWorkouts'
import { formatPastDate, todayKey } from '../lib/dateKey'
import { deleteWorkout, newWorkoutId } from '../lib/repo/workouts'
import { adjustDay, easingFor, isActive, mustRest } from '../lib/training/injuries'
import { PLAN, estimateMinutes, getExercise } from '../lib/training/plan'
import { WEEKLY_GOAL, nextPlanDay, weekProgress } from '../lib/training/progress'
import { scoreWorkout } from '../lib/training/score'
import { formatSet, loadSession, newSession, saveSession } from '../lib/training/session'
import type { Injury, PlanDayId, Workout } from '../types/firestore'

const HISTORY_PAGE = 20
const NONE: Injury[] = []

export default function Train() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { workouts, error } = useWorkouts()
  const { injuries: loaded, error: injuriesError } = useInjuries()
  const injuries = loaded ?? NONE
  const [picked, setPicked] = useState<PlanDayId | null>(null)
  const [shown, setShown] = useState(HISTORY_PAGE)
  if (!user) return null

  const history = workouts ?? []
  const ready = (workouts !== null || error) && (loaded !== null || injuriesError)
  const inProgress = loadSession(user.uid)
  // The first day from there on with anything left to do.
  const turn = PLAN.findIndex((d) => d.id === nextPlanDay(history))
  const rotation = [...PLAN.slice(turn), ...PLAN.slice(0, turn)]
  const upNext = (rotation.find((d) => adjustDay(d, injuries).exercises.length > 0) ?? rotation[0]).id
  const day = adjustDay(PLAN.find((d) => d.id === (picked ?? upNext))!, injuries)
  const nothingLeft = day.exercises.length === 0

  const start = (planDay: PlanDayId | null) => {
    if (injuries.some(isActive)) return navigate(`/train/check-in${planDay ? `?day=${planDay}` : ''}`)
    const chosen = PLAN.find((d) => d.id === planDay) ?? null
    saveSession(user.uid, newSession(newWorkoutId(user.uid), chosen, history, injuries))
    navigate('/train/session')
  }

  return (
    <Screen label="Train">
      <div className="appbar">
        <div style={{ fontWeight: 800, fontSize: 18, letterSpacing: '-0.02em' }}>Train</div>
      </div>

      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {error && !workouts && (
          <div className="card chip-fat" role="alert" style={{ marginBottom: 14, padding: 12, fontWeight: 600 }}>
            Couldn't load your workout history, so weights won't be filled in.
          </div>
        )}

        {injuriesError && !loaded && (
          <div className="card chip-fat" role="alert" style={{ marginBottom: 14, padding: 12, fontWeight: 600 }}>
            Couldn't load what you said hurts, so the plan below isn't adjusted for it.
          </div>
        )}

        <InjuryCards uid={user.uid} injuries={injuries} workouts={history} />

        <WeekCard workouts={history} />

        {inProgress ? (
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="section-title" style={{ marginBottom: 6 }}>In progress</div>
            <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 14 }}>{inProgress.name}</div>
            <button className="btn accent" onClick={() => navigate('/train/session')}>
              {mustRest(injuries) ? 'Save or discard workout' : 'Continue workout'}
            </button>
          </div>
        ) : (
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="row spread aic" style={{ marginBottom: 12 }}>
              <div className="section-title">{day.id === upNext ? 'Up next' : 'Instead'}</div>
              <div className="row gap-6">
                {PLAN.map((d) => (
                  <button
                    key={d.id}
                    className="pill"
                    aria-label={`Day ${d.id}`}
                    aria-pressed={d.id === day.id}
                    onClick={() => setPicked(d.id)}
                    style={{
                      border: 0,
                      height: 36,
                      width: 36,
                      justifyContent: 'center',
                      cursor: 'pointer',
                      ...(d.id === day.id ? { background: 'var(--ink)', color: '#fff' } : {}),
                    }}
                  >
                    {d.id}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{day.name}</div>
            <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 12 }}>
              {nothingLeft ? 'Nothing here is safe for now. Rest, or pick another day.' : `About ${estimateMinutes(day)} min`}
            </div>
            <div className="col gap-6" style={{ marginBottom: 16 }}>
              {day.exercises.map((e) => (
                <div key={e.id} className="row spread" style={{ fontSize: 13.5, fontWeight: 600 }}>
                  <span>
                    {getExercise(e.id)?.name}
                    {(day.swapped[e.id] || easingFor(e.id, injuries, history, todayKey())?.paused) && (
                      <span className="muted" style={{ display: 'block', fontSize: 12 }}>
                        {[
                          day.swapped[e.id] && `Instead of ${getExercise(day.swapped[e.id])?.name.toLowerCase()}`,
                          easingFor(e.id, injuries, history, todayKey())?.paused && 'Lighter for now',
                        ].filter(Boolean).join('. ')}
                      </span>
                    )}
                  </span>
                  <span className="muted tnum">
                    {e.sets} × {getExercise(e.id)?.reps.join('–')}
                  </span>
                </div>
              ))}
              {day.left.length > 0 && (
                <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.45 }}>
                  Left out for now: {day.left.map((id) => getExercise(id)?.name.toLowerCase()).join(', ')}.
                </div>
              )}
            </div>
            <button className="btn accent" disabled={!ready || nothingLeft} style={{ opacity: nothingLeft ? 0.5 : 1 }} onClick={() => start(day.id)}>
              {ready ? 'Start workout' : 'Loading…'}
            </button>
          </div>
        )}

        <button className="btn ghost" style={{ marginBottom: 14, cursor: 'pointer' }} onClick={() => navigate('/train/injury')}>
          Something hurts
        </button>

        {ready && <CoachCard uid={user.uid} workouts={history} injuries={injuries} />}

        <div className="row gap-10" style={{ marginBottom: 20 }}>
          <button className="btn ghost" onClick={() => navigate('/train/cardio')}>Log cardio</button>
          {!inProgress && (
            <button className="btn ghost" disabled={!ready} onClick={() => start(null)}>
              Own workout
            </button>
          )}
        </div>

        <div className="section-title" style={{ margin: '0 4px 8px' }}>History</div>
        <div className="col gap-8">
          {history.slice(0, shown).map((w) => (
            <HistoryRow key={w.id} w={w} uid={user.uid} workouts={history} />
          ))}
          {shown < history.length && (
            <button className="btn ghost" onClick={() => setShown(shown + HISTORY_PAGE)}>Show more</button>
          )}
          {workouts?.length === 0 && (
            <div className="card muted" style={{ fontSize: 13, fontWeight: 600 }}>
              Finished workouts and cardio will show here.
            </div>
          )}
        </div>
      </div>
      <TabBar />
    </Screen>
  )
}

function WeekCard({ workouts }: { workouts: Workout[] }) {
  const { gym, cardio, total } = weekProgress(workouts, todayKey())
  const goal = WEEKLY_GOAL.gym + WEEKLY_GOAL.cardio
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="row spread aib" style={{ marginBottom: 10 }}>
        <div className="section-title">This week</div>
        <div className="tnum" style={{ fontWeight: 800, fontSize: 18 }}>
          {total} <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>of {goal}</span>
        </div>
      </div>
      <div className="row gap-6" style={{ marginBottom: 10 }}>
        {Array.from({ length: goal }, (_, i) => (
          <div
            key={i}
            style={{
              flex: 1,
              height: 8,
              borderRadius: 999,
              background: i < total ? 'var(--protein)' : 'var(--surface-3)',
            }}
          />
        ))}
      </div>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>
        Gym {gym} of {WEEKLY_GOAL.gym} · Cardio {cardio} of {WEEKLY_GOAL.cardio}
      </div>
    </div>
  )
}

function HistoryRow({ w, uid, workouts }: { w: Workout; uid: string; workouts: Workout[] }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const score = useMemo(() => scoreWorkout(workouts, w.id), [workouts, w.id])
  const ms = w.kind === 'cardio' ? w.minutes * 60000 : w.finishedAt.toMillis() - w.startedAt.toMillis()
  const minutes = ms > 0 ? Math.max(1, Math.round(ms / 60000)) : 0 // 0 when unknown

  const onDelete = async () => {
    if (!window.confirm(`Delete ${w.name} from ${formatPastDate(w.date)}?`)) return
    setFailed(false)
    try {
      await deleteWorkout(uid, w.id)
    } catch {
      setFailed(true)
    }
  }

  return (
    <div className="card" style={{ padding: 0 }}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="row spread"
        style={{
          width: '100%', padding: 14, border: 0, background: 'transparent', font: 'inherit',
          color: 'inherit', textAlign: 'left', cursor: 'pointer',
        }}
      >
        <span className="col">
          <span style={{ fontWeight: 700, fontSize: 14 }}>{w.name}</span>
          <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{formatPastDate(w.date)}</span>
        </span>
        <span className="muted tnum" style={{ fontSize: 12.5, fontWeight: 600 }}>
          {minutes > 0 && `${minutes} min`}{w.kind === 'cardio' && w.distanceKm ? ` · ${w.distanceKm} km` : ''}
          {score && <span style={{ color: 'var(--ink)', fontWeight: 800 }}>{minutes > 0 && ' · '}{score.total}/100</span>}
          {w.kind === 'strength' && w.easy && `${minutes > 0 ? ' · ' : ''}Easy day`}
        </span>
      </button>
      {open && (
        <div className="col gap-8" style={{ padding: '0 14px 14px' }}>
          {score && <div style={{ paddingBottom: 6 }}><ScoreBreakdown score={score} /></div>}
          {w.kind === 'strength' &&
            w.exercises.map((e, i) => (
              <button
                key={i}
                aria-label={`${e.name} progress`}
                className="row spread gap-8"
                onClick={() => navigate(`/train/exercise?id=${encodeURIComponent(e.exerciseId)}`)}
                style={{
                  width: '100%', minHeight: 44, padding: 0, border: 0, background: 'transparent',
                  font: 'inherit', fontSize: 13, color: 'inherit', textAlign: 'left', cursor: 'pointer',
                }}
              >
                <span>
                  <span style={{ display: 'block', fontWeight: 700 }}>{e.name}</span>
                  <span className="muted tnum" style={{ fontWeight: 600 }}>{[...e.sets.map(formatSet), ...(e.hurt ? ['stopped, it hurt'] : [])].join(', ')}</span>
                </span>
                <Icon name="forward" size={16} color="var(--ink-3)" />
              </button>
            ))}
          {failed && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>Couldn't delete it. Try again.</div>}
          <button
            onClick={onDelete}
            className="pill"
            style={{ border: 0, height: 36, color: 'var(--danger)', alignSelf: 'flex-start', cursor: 'pointer' }}
          >
            <Icon name="trash" size={14} /> Delete
          </button>
        </div>
      )}
    </div>
  )
}
