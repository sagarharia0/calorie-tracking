import { addDays, daysBetween } from '../dateKey'
import { activeGoalFor } from '../insightsCalc'
import type { DateKey, Goal, Workout } from '../../types/firestore'
import {
  estimateBurn, opportunity, trajectory, type Burn, type Inputs, type Opportunity,
} from './forecast'
import {
  TOLERANCE_KCAL, isClose, lowestKcal, startingTarget, targetKcal, trainingDays, withKcal, type Split,
} from './target'
import { currentWeight } from './weight'

export const REVIEW_DAYS = 28
const LARGEST_STEP = 150
const SMALLEST_STEP = 100 // less than this is within the error

export type Period = { from: DateKey; to: DateKey }

// The last finished four weeks of the goal, counted from the day it started. A
// new goal starts the count again. Null during its first four weeks.
export function reviewPeriod(goal: Goal, today: DateKey): Period | null {
  const done = Math.floor(daysBetween(goal.effectiveFrom, today) / REVIEW_DAYS)
  if (done < 1) return null
  const from = addDays(goal.effectiveFrom, (done - 1) * REVIEW_DAYS)
  return { from, to: addDays(from, REVIEW_DAYS - 1) }
}

export type Review = {
  period: Period
  burn: Burn | null
  // at-lowest: the results call for less than is sensible, so food is probably missing from the log
  verdict: 'need-more' | 'keep' | 'change' | 'at-lowest'
  unusuallyLow: boolean // the sensible minimum decided it, not the owner's results
  target: Split | null // only for change
}

// Whether the target still leaves the intended small deficit, given what the
// owner's own results say they burn. Judged as of the end of the period, so
// the answer doesn't shift from day to day. Whether the target is being
// followed doesn't matter here, as the estimate uses what was really eaten.
export function reviewGoal(inputs: Omit<Inputs, 'trainingDays'> & { workouts: Workout[] }): Review | null {
  const goal = activeGoalFor(inputs.today, inputs.goals)
  const period = goal && reviewPeriod(goal, inputs.today)
  if (!period) return null
  const asOf = addDays(period.to, 1)
  const { perWeek } = trainingDays(inputs.workouts, asOf)
  const burn = estimateBurn({ ...inputs, trainingDays: perWeek, today: asOf })
  const kg = currentWeight(inputs.weights, asOf)
  if (!burn?.own || kg === null) return { period, burn, verdict: 'need-more', target: null, unusuallyLow: false }

  const wanted = targetKcal(burn.kcal)
  const lowest = lowestKcal(kg, perWeek)
  const unusuallyLow = wanted < lowest
  // The minimum limits how far a target is lowered. It never raises one.
  if (unusuallyLow && goal.kcal - lowest < SMALLEST_STEP) {
    return { period, burn, verdict: 'at-lowest', target: null, unusuallyLow }
  }
  const ideal = Math.max(wanted, lowest)
  const next = Math.min(goal.kcal + LARGEST_STEP, Math.max(goal.kcal - LARGEST_STEP, ideal))
  return Math.abs(next - goal.kcal) < SMALLEST_STEP
    ? { period, burn, verdict: 'keep', target: null, unusuallyLow }
    : { period, burn, verdict: 'change', target: withKcal(goal, next), unusuallyLow }
}

// What Daily goals has to say about the target. Insights uses it too, so it
// never sends the owner there for a change that isn't on offer.
export function targetAdvice(inputs: Omit<Inputs, 'trainingDays'> & { workouts: Workout[] }) {
  const { goals, weights, workouts, today } = inputs
  const goal = activeGoalFor(today, goals)
  const review = reviewGoal(inputs)
  const training = trainingDays(workouts, today)
  const kg = currentWeight(weights, today)
  // The same estimate as the forecast, so the two can't disagree. Offered until
  // a review has enough to go on, or a suggestion has been taken. Not when it
  // would be below the sensible minimum, as food is probably missing from the log.
  const burn = estimateBurn({ ...inputs, trainingDays: training.perWeek })
  const start = burn && kg !== null && (!review || review.verdict === 'need-more') && !goals.some((g) => g.suggested)
    && targetKcal(burn.kcal) >= lowestKcal(kg, training.perWeek)
    ? startingTarget(kg, burn.kcal)
    : null
  const fits = !!start && !!goal && isClose(goal, start)
  return {
    goal, review, training, kg, burn, start, fits,
    // Weight is holding on less food than anyone this size should need.
    logLooksShort: review?.verdict === 'at-lowest'
      || (!!burn?.own && kg !== null && targetKcal(burn.kcal) < lowestKcal(kg, training.perWeek)),
    nextReview: goal && addDays(review?.period.to ?? addDays(goal.effectiveFrom, -1), REVIEW_DAYS + 1),
  }
}

const FORMULA_TOLERANCE_KCAL = 300 // the formula alone is too rough to question a target over less

export type TargetNote =
  | { kind: 'change'; to: Split; way: 'up' | 'down' | 'same' } // Daily goals has a new target to offer
  | { kind: 'check-log' }
  | { kind: 'off'; way: 'up' | 'down'; suits: number } // but the next review has to confirm it
  | null

// Everything Insights says, decided in one place so it can't contradict itself
// or Daily goals. The target comes first: advice on following it is dropped
// when it would push the other way.
export function insights(inputs: Omit<Inputs, 'trainingDays'> & { workouts: Workout[] }) {
  const { today } = inputs
  const target = targetAdvice(inputs)
  const path = trajectory({ ...inputs, trainingDays: target.training.perWeek })
  const to = target.review?.target ?? (target.fits ? null : target.start)

  let note: TargetNote = null
  if (to && target.goal) {
    const step = to.kcal - target.goal.kcal
    // A first suggestion can be about protein alone. Reviews only change calories.
    const same = !target.review?.target && Math.abs(step) <= TOLERANCE_KCAL
    note = { kind: 'change', to, way: same ? 'same' : step > 0 ? 'up' : 'down' }
  } else if (target.logLooksShort) {
    note = { kind: 'check-log' }
  } else if (target.goal && target.burn && !target.fits && target.review?.verdict !== 'keep') {
    // Such as part way through several steps, or edited by hand.
    const suits = targetKcal(target.burn.kcal)
    const step = suits - target.goal.kcal
    if (Math.abs(step) >= (target.burn.own ? TOLERANCE_KCAL : FORMULA_TOLERANCE_KCAL)) {
      note = { kind: 'off', way: step > 0 ? 'up' : 'down', suits }
    }
  }

  const advice = opportunity(inputs)
  const way = note && note.kind !== 'check-log' ? note.way : null
  const allowed: Opportunity['kind'][] =
    note?.kind === 'check-log' ? ['log-more']
      : way === 'up' ? ['log-more', 'under']
        : way === 'down' ? ['log-more', 'over']
          : ['log-more', 'under', 'over', 'on-target']

  // What carrying on as now does from here, leaving out any gap already there.
  const gap = (date: DateKey) => {
    const p = path?.points.find((x) => x.date === date)
    return p && p.yours !== null ? p.yours - p.plan : 0
  }
  return {
    target, path, note, advice,
    showAdvice: !!advice && allowed.includes(advice.kind),
    driftFromPlanKg: path ? gap(path.points.at(-1)!.date) - gap(today) : 0,
  }
}
