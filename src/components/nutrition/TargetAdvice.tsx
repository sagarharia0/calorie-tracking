import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useDaysSince } from '../../hooks/useDaysSince'
import { useWorkouts } from '../../hooks/useWorkouts'
import { addDays, formatShortDate, todayKey } from '../../lib/dateKey'
import { activeGoalFor } from '../../lib/insightsCalc'
import { FULL_DAY_SHARE } from '../../lib/nutrition/food'
import { MIN_FULL_DAYS, MIN_WEIGH_INS, REVIEW_DAYS, reviewGoal, type Review } from '../../lib/nutrition/review'
import { markReviewSeen } from '../../lib/nutrition/reviewSeen'
import {
  PROTEIN_G_PER_KG, SOURCES, isClose, maintenanceKcal, proteinOf, startingTarget, trainingDays, type Split,
} from '../../lib/nutrition/target'
import { currentWeight } from '../../lib/nutrition/weight'
import { addGoal } from '../../lib/repo/goals'
import type { Goal, Weight } from '../../types/firestore'

const kcal = (n: number) => `${n.toLocaleString('en-GB')} kcal`

// The suggested starting target and the two-week review. Nothing changes
// until the owner taps the button.
export function TargetAdvice({ goals, weights }: { goals: Goal[]; weights: Weight[] }) {
  const { user } = useAuth()
  const today = todayKey()
  const { days, error: daysError } = useDaysSince(addDays(today, -2 * REVIEW_DAYS))
  const { workouts, error: workoutsError } = useWorkouts()

  const goal = activeGoalFor(today, goals)
  const training = trainingDays(workouts ?? [], today)
  const review = days && workouts
    ? reviewGoal({ goals, weights, days, trainingDays: training.perWeek, today })
    : null
  const uid = user?.uid
  const seen = review?.period.to
  useEffect(() => {
    if (uid && seen) markReviewSeen(uid, seen)
  }, [uid, seen])

  if ((daysError && !days) || (workoutsError && !workouts)) {
    return (
      <div className="card chip-fat" role="alert" style={{ marginBottom: 14, padding: 12, fontWeight: 600 }}>
        Couldn't load what's needed to suggest a target. Try again when you have signal.
      </div>
    )
  }
  if (!days || !workouts) return null

  const kg = currentWeight(weights, today)
  // Real results beat the formula, so it's only offered until a review has a
  // weight trend to go on, or a suggestion has been taken.
  const start = kg !== null && (!review || review.verdict === 'weigh-more') && !goals.some((g) => g.suggested)
    ? startingTarget(kg, training.perWeek)
    : null
  const fits = !!start && !!goal && isClose(goal, start)

  return (
    <>
      {kg === null && (
        <Advice title="Suggested target">
          {weights.length === 0 ? 'Add your body weight' : 'Your last weigh-in was over two weeks ago. Add a new one'} to get
          a calorie and protein target that fits your training.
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
              kcal out, so it's checked against your real weight every two weeks. It's general guidance for healthy adults,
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
  const { period, food, weighIns, kgPerWeek, target } = review
  const pace = kgPerWeek === null
    ? ''
    : Math.abs(kgPerWeek) < 0.05
      ? 'Your weight held steady.'
      : `Your weight went ${kgPerWeek < 0 ? 'down' : 'up'} about ${Math.abs(kgPerWeek).toFixed(1)} kg a week.`
  const advice = {
    'weigh-more': Math.min(...weighIns) >= MIN_WEIGH_INS
      ? 'Your weigh-ins were too close together to see a trend. Spread them across each week.'
      : `Not enough weigh-ins to see a trend: ${weighIns[0]} in the first week and ${weighIns[1]} in the second. Aim for at least ${MIN_WEIGH_INS} each week.`,
    'log-more': `${kgPerWeek !== null && kgPerWeek < 0 ? `That's faster than is good for muscle${food.kcal !== null && food.kcalGoal !== null && food.kcal >= food.kcalGoal ? '.' : ', so eat up to your target.'}` : "That's more than planned."} Only ${food.fullDays} full ${food.fullDays === 1 ? 'day' : 'days'} of food logged, and it takes ${MIN_FULL_DAYS} to say whether the target should change.`,
    'on-track': "That's a good pace for building muscle first and losing fat second. Keep your target.",
    'eat-more': `That's faster than is good for muscle. You averaged ${food.kcal && kcal(food.kcal)}, under your target of ${food.kcalGoal && kcal(food.kcalGoal)}, so eat up to it rather than changing it.`,
    'eat-less': `You averaged ${food.kcal && kcal(food.kcal)}, over your target of ${food.kcalGoal && kcal(food.kcalGoal)}. The target is fine, so aim to hit it.`,
    'at-lowest': 'Your target is already about as low as is sensible, so keep it. Another training day would help more.',
    'check-log': `You averaged ${food.kcal && kcal(food.kcal)}, under your target of ${food.kcalGoal && kcal(food.kcalGoal)}, so some food is probably missing from your log. Check that before changing your target.`,
    'raise-from-eaten': `That's faster than is good for muscle, even though you averaged ${food.kcal && kcal(food.kcal)}, over your target of ${food.kcalGoal && kcal(food.kcalGoal)}. The target is too low, so eat a little more than you have been.`,
    raise: "That's faster than is good for muscle, and you've been hitting your target. Eat a little more.",
    lower: "You've been hitting your target, so trim it slightly.",
  }[review.verdict]
  const lowProtein = food.fullDays >= MIN_FULL_DAYS && food.protein !== null && food.proteinGoal !== null
    && food.protein < food.proteinGoal * 0.9

  return (
    <Advice title="Two-week review" target={target ?? undefined} goal={goal}>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
        {formatShortDate(period.from)} to {formatShortDate(period.to)}
      </div>
      {pace} {advice}
      {lowProtein && <div style={{ marginTop: 8 }}>Protein averaged {food.protein} g of {food.proteinGoal} g. Closing that gap matters most.</div>}
      {food.leftOut > 0 && (
        <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
          {food.leftOut} {food.leftOut === 1 ? 'day' : 'days'} left out: under {FULL_DAY_SHARE * 100}% of that day's target was logged, so probably not everything.
        </div>
      )}
      <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
        Next review {formatShortDate(addDays(period.to, REVIEW_DAYS + 1))}{target ? ', if you keep your target' : ''}.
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
