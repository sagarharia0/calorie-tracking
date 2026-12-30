import { useMemo, useState } from 'react'
import { useActiveGoal } from '../../hooks/useActiveGoal'
import { useDaysSince } from '../../hooks/useDaysSince'
import { useWeights } from '../../hooks/useWeights'
import { parseKey, todayKey } from '../../lib/dateKey'
import {
  MIN_DAYS_A_WEEK, MIN_WEEKS, besideFood, compareProtein, hasEnoughFood, type Comparison,
} from '../../lib/nutrition/beside'
import { FULL_DAY_SHARE } from '../../lib/nutrition/food'
import { weekStart } from '../../lib/training/progress'
import type { Workout } from '../../types/firestore'

const PAGE = 8
const COLUMNS = { display: 'grid', gridTemplateColumns: '1.1fr 1fr 1fr 1.1fr 0.9fr', gap: 6 } as const
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

// Food and body weight for the weeks an exercise was done. Workouts come newest first.
export function FoodBeside({ exerciseId, workouts }: { exerciseId: string; workouts: Workout[] }) {
  const today = todayKey()
  const { days, error: daysError } = useDaysSince(weekStart(workouts.at(-1)?.date ?? today))
  const { weights, error: weightsError } = useWeights()
  const { goals, loading } = useActiveGoal(today)
  const [shown, setShown] = useState(PAGE)

  const beside = useMemo(
    () => days && weights && !loading ? besideFood({ exerciseId, workouts, days, goals, weights, today }) : null,
    [exerciseId, workouts, days, goals, weights, loading, today],
  )
  if ((daysError && !days) || (weightsError && !weights)) {
    return (
      <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600 }}>
        Couldn't load your food and weight for these weeks.
      </div>
    )
  }
  if (!beside) return null

  const weeks = beside.weeks.toReversed()
  return (
    <section className="card" aria-label="Food in the same weeks" style={{ padding: 14 }}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>Food in the same weeks</div>
      <div style={{ margin: '6px 0 12px', fontSize: 13, fontWeight: 500, lineHeight: 1.5 }}>
        <ComparisonText comparison={compareProtein(beside.weeks, today)} unit={beside.unit} title={beside.title} />
      </div>
      <div role="table" aria-label="Week by week" className="tnum" style={{ fontSize: 12.5, fontWeight: 600 }}>
        <div role="row" className="muted" style={{ ...COLUMNS, fontSize: 11.5, paddingBottom: 6 }}>
          {['Week of', beside.unit === 'kg' ? 'Best kg' : 'Best reps', 'Protein', 'Calories', 'Body kg'].map((h, i) => (
            <span key={h} role="columnheader" style={{ textAlign: i === 0 ? 'left' : 'right' }}>{h}</span>
          ))}
        </div>
        {weeks.slice(0, shown).map((w) => {
          const enough = hasEnoughFood(w)
          return (
            <div key={w.start} role="row" style={{ ...COLUMNS, padding: '8px 0', borderTop: '1px solid var(--hairline)', textAlign: 'right' }}>
              <span role="cell" style={{ textAlign: 'left' }}>
                {shortDate.format(parseKey(w.start))}
                {w.start.slice(0, 4) !== today.slice(0, 4) && <Small>{w.start.slice(0, 4)}</Small>}
              </span>
              <span role="cell">{w.best}{!!w.addedKg && <Small>at {w.addedKg} kg</Small>}</span>
              {enough ? (
                <>
                  <span role="cell">{w.food.protein} g{w.food.proteinGoal !== null && <Small>of {w.food.proteinGoal}</Small>}</span>
                  <span role="cell">
                    {w.food.kcal!.toLocaleString('en-GB')}
                    {w.food.kcalGoal !== null && <Small>of {w.food.kcalGoal.toLocaleString('en-GB')}</Small>}
                  </span>
                </>
              ) : (
                <span role="cell" className="muted" style={{ gridColumn: 'span 2' }}>
                  {w.food.fullDays === 0 ? 'No full days' : `Only ${w.food.fullDays} full ${w.food.fullDays === 1 ? 'day' : 'days'}`}
                </span>
              )}
              <span role="cell">{w.bodyKg ?? '–'}</span>
            </div>
          )
        })}
      </div>
      {shown < weeks.length && (
        <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setShown(shown + PAGE)}>Show more</button>
      )}
      <div className="muted" style={{ marginTop: 8, fontSize: 12, fontWeight: 500, lineHeight: 1.45 }}>
        "Best" is your {beside.title.toLowerCase()}, without easy days{beside.unit === 'kg' ? ', and a rougher guess above 12 reps' : ', at the heaviest weight you used that week'}. Food is the average of full days, beside the target
        you had then, and needs {MIN_DAYS_A_WEEK} in the week. Days with under {FULL_DAY_SHARE * 100}% of the target logged
        are left out as probably incomplete{beside.leftOut > 0 ? ` (${beside.leftOut} so far)` : ''}.
      </div>
    </section>
  )
}

const Small = ({ children }: { children: React.ReactNode }) => (
  <span className="muted" style={{ display: 'block', fontSize: 11 }}>{children}</span>
)

function ComparisonText({ comparison: c, unit, title }: { comparison: Comparison; unit: string; title: string }) {
  if (c.kind === 'more-weeks') {
    const left = MIN_WEEKS - c.have
    return (
      <>
        {left} more {left === 1 ? 'week' : 'weeks'} needed to compare your protein with your progress. A finished week counts
        when you've done this exercise, also did it in the 3 weeks before, and logged {MIN_DAYS_A_WEEK} full days of food.
        {unit === 'reps' && ' Weeks when you change the added weight are skipped.'}
      </>
    )
  }
  if (c.kind === 'same-protein') {
    return <>Your protein was about the same every week, around {c.protein} g a day, so there's nothing to compare yet.</>
  }
  const change = (n: number) => {
    const size = Math.abs(n).toFixed(1)
    return size === '0.0' ? 'stayed the same' : `went ${n > 0 ? 'up' : 'down'} ${size} ${unit} a week`
  }
  return (
    <>
      In your {c.high.weeks} higher-protein weeks (about {c.high.protein} g a day), your {title.toLowerCase()} {change(c.high.change)} on
      average. In the {c.low.weeks} lower ones (about {c.low.protein} g), it {change(c.low.change)}.{' '}
      {{
        high: 'So far, more protein goes with faster progress here.',
        low: "So far, more protein doesn't go with faster progress here.",
        neither: "So far, there's no clear difference.",
      }[c.better]}{' '}
      It's a pattern, not proof: sleep, effort and time off count too.
    </>
  )
}
