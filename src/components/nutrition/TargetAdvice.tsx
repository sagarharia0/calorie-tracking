import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useNutrition } from '../../hooks/useNutrition'
import { addDays, formatShortDate, todayKey } from '../../lib/dateKey'
import { activeGoalFor } from '../../lib/insightsCalc'
import { MIN_WEIGH_INS } from '../../lib/nutrition/forecast'
import { REVIEW_DAYS, reviewGoal, type Review } from '../../lib/nutrition/review'
import { markReviewSeen } from '../../lib/nutrition/reviewSeen'
import {
  PROTEIN_G_PER_KG, SOURCES, isClose, maintenanceKcal, proteinOf, startingTarget, trainingDays, type Split,
} from '../../lib/nutrition/target'
import { currentWeight } from '../../lib/nutrition/weight'
import { addGoal } from '../../lib/repo/goals'
import type { Goal } from '../../types/firestore'

const kcal = (n: number) => `${n.toLocaleString('en-GB')} kcal`

// The suggested starting target and the four-week review. Nothing changes
// until the owner taps the button.
export function TargetAdvice() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const today = todayKey()
  const { data, error } = useNutrition(today)
  const review = data && reviewGoal({ ...data, today })
  const uid = user?.uid
  const seen = review?.period.to
  useEffect(() => {
    if (uid && seen) markReviewSeen(uid, seen)
  }, [uid, seen])

  if (error) {
    return (
      <div className="card chip-fat" role="alert" style={{ marginBottom: 14, padding: 12, fontWeight: 600 }}>
        Couldn't load what's needed to suggest a target. Try again when you have signal.
      </div>
    )
  }
  if (!data) return null

  const { goals, weights, workouts } = data
  const goal = activeGoalFor(today, goals)
  const training = trainingDays(workouts, today)
  const kg = currentWeight(weights, today)
  // Real results beat the formula, so it's only offered until a review has
  // enough to go on, or a suggestion has been taken.
  const start = kg !== null && (!review || review.verdict === 'need-more') && !goals.some((g) => g.suggested)
    ? startingTarget(kg, training.perWeek)
    : null
  const fits = !!start && !!goal && isClose(goal, start)

  return (
    <>
      {kg === null && (
        <Advice title="Suggested target">
          {weights.length === 0 ? 'Add your body weight' : 'Your last weigh-in was over four weeks ago. Add a new one'} to get
          a calorie and protein target that fits your training.
          <button className="btn ghost" onClick={() => navigate('/weight')} style={{ marginTop: 12 }}>Add your weight</button>
        </Advice>
      )}
      {review && <ReviewCard key={review.period.to} review={review} goal={goal!} />}
      {start && kg !== null && (
        <Advice title="Suggested target" target={fits ? undefined : start} goal={goal}>
          {fits
            ? 'Your current target already suits building muscle while slowly losing fat.'
            : `Enough protein to build muscle, with a small calorie gap to lose fat slowly. Based on ${kg.toFixed(1)} kg and ${training.perWeek} training ${training.perWeek === 1 ? 'day' : 'days'} a week, ${training.fromPlan ? 'as planned' : 'your average over the last 4 weeks'}.`}
          <details style={{ marginTop: 8 }}>
            <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 700, color: 'var(--accent)', cursor: 'pointer' }}>How this is worked out</summary>
            <p style={{ margin: '0 0 8px' }}>
              You burn roughly {kcal(Math.round(maintenanceKcal(kg, training.perWeek) / 50) * 50)} a day, and the suggestion
              is 10% less. Protein is {PROTEIN_G_PER_KG} g per kg of body weight. It's an estimate that can be a few hundred
              kcal out, so it's checked against your own results every four weeks. It's general guidance for healthy adults,
              not medical advice.
            </p>
            {SOURCES.map((s) => (
              <a key={s.url} href={s.url} target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', minHeight: 44, color: 'var(--accent)', fontWeight: 600 }}>
                {s.title}
              </a>
            ))}
          </details>
        </Advice>
      )}
    </>
  )
}

function ReviewCard({ review, goal }: { review: Review; goal: Goal }) {
  const { period, burn, target, verdict } = review
  const nextReview = formatShortDate(addDays(period.to, REVIEW_DAYS + 1))
  return (
    <Advice title="Four-week review" target={target ?? undefined} goal={goal}>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
        {formatShortDate(period.from)} to {formatShortDate(period.to)}
      </div>
      {verdict === 'need-more' ? (
        <>
          Not enough to check your target against your own results yet. It needs {MIN_WEIGH_INS} weekly weigh-ins (you
          have {burn?.weighIns ?? 0}) and full days of food for at least half the time.
        </>
      ) : (
        <>
          Your weigh-ins and food suggest you burn about {kcal(Math.round(burn!.kcal / 50) * 50)} a day.{' '}
          {verdict === 'keep'
            ? 'Your target leaves the right small gap to build muscle first and lose fat second, so keep it.'
            : `This ${target!.kcal > goal.kcal ? 'raises your target, as a bigger gap than intended costs muscle' : 'brings back the small gap that loses fat slowly without costing muscle'}.`}
        </>
      )}
      <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
        Next review {nextReview}{target ? ', if you keep your target' : ''}.
      </div>
    </Advice>
  )
}

function Advice({ title, target, goal, children }: {
  title: string
  target?: Split
  goal?: Goal | null
  children: ReactNode
}) {
  const { user } = useAuth()
  const [state, setState] = useState<'saving' | 'failed' | null>(null)

  const accept = async () => {
    if (!user || !target || state === 'saving') return
    setState('saving')
    try {
      await addGoal(user.uid, {
        ...target,
        effectiveFrom: todayKey(),
        suggested: true,
        ...(goal?.weeklyUnitsTarget !== undefined ? { weeklyUnitsTarget: goal.weeklyUnitsTarget } : {}),
      })
      setState(null)
    } catch {
      setState('failed')
    }
  }

  return (
    <section className="card" aria-label={title} style={{ marginBottom: 14 }}>
      <div className="section-title" style={{ marginBottom: 10 }}>{title}</div>
      {target && (
        <div style={{ marginBottom: 10 }}>
          <div className="tnum" style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em' }}>
            {kcal(target.kcal)} · {proteinOf(target)} g protein
          </div>
          {goal && (
            <div className="muted tnum" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>
              Now {kcal(goal.kcal)} · {proteinOf(goal)} g protein
            </div>
          )}
        </div>
      )}
      <div style={{ fontSize: 13.5, fontWeight: 500, lineHeight: 1.5 }}>{children}</div>
      {target && (
        <>
          <button className="btn accent" disabled={state === 'saving'} onClick={accept} style={{ marginTop: 14 }}>
            {state === 'saving' ? 'Saving…' : 'Use this from today'}
          </button>
          {state === 'failed' && <div role="alert" style={{ marginTop: 8, color: 'var(--danger)', fontWeight: 600 }}>Couldn't save it. Try again.</div>}
        </>
      )}
    </section>
  )
}
