import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useNutrition } from '../../hooks/useNutrition'
import { addDays, formatShortDate, todayKey } from '../../lib/dateKey'
import { FULL_DAY_SHARE } from '../../lib/nutrition/food'
import { AHEAD_DAYS, KCAL_PER_KG, type Opportunity, type Trajectory } from '../../lib/nutrition/forecast'
import { insights } from '../../lib/nutrition/review'
import { proteinOf } from '../../lib/nutrition/target'
import { TrajectoryChart } from './TrajectoryChart'

const kcal = (n: number) => `${n.toLocaleString('en-GB')} kcal`
const near10 = (n: number) => kcal(Math.round(n / 10) * 10)
const DRIFT_KG = 1

// Where the owner's weight is heading, and the one change that would help most.
export function TrajectoryCard() {
  const navigate = useNavigate()
  const today = todayKey()
  const { data, error } = useNutrition(today)
  const result = useMemo(() => data && insights({ ...data, today }), [data, today])

  if (error) {
    return <Card>Couldn't load your weight and food. Try again when you have signal.</Card>
  }
  if (!result) return null
  const { target, path, note, advice, showAdvice, driftFromPlanKg } = result
  const { goal } = target

  if (!goal) {
    return (
      <Card>
        Set a daily goal, and this shows where it should take your weight over the next 12 weeks.
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => navigate('/goals')}>Set a goal</button>
      </Card>
    )
  }
  return (
    <Card>
      {path ? (
        <TrajectoryChart points={path.points} weighIns={path.weighIns} today={today} />
      ) : (
        'Add your weight to see where your plan should take it, and where what you eat is really taking it. After that, once a week is enough.'
      )}
      {note?.kind === 'change' && (
        <Block title={{ up: 'Your target looks too low', down: 'Your target looks too high', same: 'Your target needs more protein' }[note.way]}>
          {{
            up: 'A bigger gap than intended costs muscle.',
            down: "It doesn't leave the small gap that loses fat slowly.",
            same: 'The calories suit you, but more protein would build more muscle.',
          }[note.way]}{' '}
          Daily goals suggests {kcal(note.to.kcal)} and {proteinOf(note.to)} g of protein.
          <button className="btn accent" style={{ marginTop: 12 }} onClick={() => navigate('/goals')}>Check your target</button>
        </Block>
      )}
      {note?.kind === 'check-log' && (
        <Block title="Check your food log">
          Your weight is holding on less food than someone your size should need, so some is probably missing. Snacks,
          drinks and cooking oil are the usual ones.
        </Block>
      )}
      {note?.kind === 'off' && (
        <Block title={`Your target may still be too ${note.way === 'up' ? 'low' : 'high'}`}>
          About {kcal(note.suits)} a day looks a better fit so far. Your next review, on{' '}
          {formatShortDate(target.nextReview!)}, will check it against your results.
        </Block>
      )}
      {advice && (showAdvice
        ? <Advice advice={advice} drift={driftFromPlanKg} />
        : advice.proteinLow && advice.kind !== 'log-more' && <Protein advice={advice} />)}
      {path && <Certainty path={path} />}
      <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => navigate('/weight')}>
        {path ? 'Weigh-ins' : 'Add your weight'}
      </button>
    </Card>
  )
}

const Card = ({ children }: { children: ReactNode }) => (
  <section className="card" aria-label="Where your weight is heading" style={{ marginBottom: 14, fontSize: 13.5, fontWeight: 500, lineHeight: 1.5 }}>
    <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>Where your weight is heading</div>
    {children}
  </section>
)

function Advice({ advice: a, drift }: { advice: Opportunity; drift: number }) {
  const gap = Math.round(Math.abs(a.kcal - a.kcalGoal) / 10) * 10
  if (a.kind === 'log-more') {
    return (
      <Block title="What to improve">
        Log {a.daysNeeded} more full {a.daysNeeded === 1 ? 'day' : 'days'} of food on your current target, and this will
        show what would help most.
      </Block>
    )
  }
  const title = {
    over: a.weekend ? 'Weekends are the gap' : `Trim about ${gap} kcal a day`,
    under: `Eat about ${gap} kcal more a day`,
    'on-target': a.proteinLow ? 'Protein is the gap' : 'Right on plan',
  }[a.kind]
  return (
    <Block title={title}>
      {a.kind === 'over' && (a.weekend
        ? <>You average {near10(a.weekend.kcal)} at weekends and {near10(a.weekend.weekdayKcal)} on weekdays. Weekends at about {kcal(a.weekend.aim)} would close most of the gap.</>
        : <>You average {near10(a.kcal)} against a target of {kcal(a.kcalGoal)}, across the whole week.</>)}
      {a.kind === 'under' && <>You average {near10(a.kcal)} against a target of {kcal(a.kcalGoal)}. Losing weight faster than planned costs muscle.</>}
      {a.kind === 'on-target' && <>You average {near10(a.kcal)}, close to your target of {kcal(a.kcalGoal)}.{!a.proteinLow && ' Keep going.'}</>}
      {(a.kind === 'over' ? drift >= 0.5 : a.kind === 'under' && drift <= -0.5) && (
        <> From today, carrying on like this {drift > 0 ? 'adds' : 'takes off'} about {Math.abs(drift).toFixed(1)} kg compared with your plan by {formatShortDate(addDays(todayKey(), AHEAD_DAYS))}.</>
      )}
      {a.proteinLow && <Protein advice={a} />}
      {a.leftOut > 0 && (
        <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
          Leaves out {a.leftOut} {a.leftOut === 1 ? 'day' : 'days'} with under {FULL_DAY_SHARE * 100}% of the target logged, as probably incomplete.
        </div>
      )}
    </Block>
  )
}

function Protein({ advice: a }: { advice: Opportunity }) {
  const navigate = useNavigate()
  return (
    <div style={{ marginTop: 8 }}>
      Protein averages {a.protein} g of {a.proteinGoal} g. It won't move these lines, but it decides how much muscle you build.
      <button
        onClick={() => navigate('/good-foods')}
        style={{ display: 'block', minHeight: 44, padding: 0, border: 0, background: 'transparent', font: 'inherit', fontWeight: 700, color: 'var(--accent)', cursor: 'pointer' }}
      >
        Find foods that fit
      </button>
    </div>
  )
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--hairline)' }}>
    <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>{title}</div>
    {children}
  </div>
)

function Certainty({ path: { burn, driftKg } }: { path: Trajectory }) {
  const outBy = ((burn.sd * AHEAD_DAYS) / KCAL_PER_KG).toFixed(1)
  return (
    <>
      {driftKg !== null && Math.abs(driftKg) >= DRIFT_KG && (
        <div style={{ marginTop: 10 }}>
          Your weigh-ins are about {Math.abs(driftKg).toFixed(1)} kg {driftKg > 0 ? 'above' : 'below'} your line.{' '}
          {driftKg > 0 ? 'Some food may be missing from your log, or you burn less than estimated.' : 'You probably burn more than estimated.'}{' '}
          More weigh-ins will settle it.
        </div>
      )}
      <details style={{ marginTop: 4 }}>
        <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 700, color: 'var(--accent)', cursor: 'pointer' }}>
          {burn.own ? 'How sure is this?' : 'Early estimate: how sure is this?'}
        </summary>
        <p style={{ margin: '0 0 8px' }}>
          In 12 weeks your real weight could easily be {outBy} kg either side of these lines. The gap between them is more
          reliable, as it only depends on what you eat.
        </p>
        <p style={{ margin: '0 0 8px' }}>
          {burn.own
            ? `They use your own results: ${burn.weighIns} weigh-ins and ${burn.fullDays} full days of food. Each week makes them surer.`
            : 'They use a general formula for now. After about 4 weekly weigh-ins, with food logged most days, they start using your own results.'}
        </p>
        <p style={{ margin: 0 }}>They can't tell muscle from fat. If your lifts are going up, that's the better sign.</p>
      </details>
    </>
  )
}
