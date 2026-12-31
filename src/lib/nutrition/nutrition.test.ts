import { describe, expect, it } from 'vitest'
import type { Day, Goal, Weight, Workout } from '../../types/firestore'
import { addDays } from '../dateKey'
import { besideFood, compareProtein, type Week } from './beside'
import { averageFood, isFullDay } from './food'
import { estimateBurn, opportunity, trajectory } from './forecast'
import { reviewGoal, insights, reviewPeriod, targetAdvice } from './review'
import {
  isClose, lowestKcal, maintenanceKcal, proteinOf, startingTarget, targetKcal, trainingDays, withKcal,
} from './target'
import { averageWeight, currentWeight, weighInDue } from './weight'

const goal = (effectiveFrom: string, kcal = 2200, proteinPct = 25): Goal => ({
  id: effectiveFrom, effectiveFrom, kcal, proteinPct, fatPct: 30, carbsPct: 70 - proteinPct,
})
const day = (date: string, kcal: number, p_g = 135): Day => ({
  id: date, date, labelIds: [],
  totals: { kcal, p_g, c_g: 0, f_g: 0, alcohol_g: 0, units: 0, mealCount: 1 },
})
const run = <T>(from: string, n: number, make: (date: string, i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(addDays(from, i), i))
const gym = (date: string, kg: number, extra = {}): Workout => ({
  id: date, kind: 'strength', date, name: 'Gym', ...extra,
  startedAt: null, finishedAt: null,
  exercises: [{ exerciseId: 'bench-press', name: 'Bench press', sets: [{ kg, reps: 1 }] }],
} as unknown as Workout)

describe('weight', () => {
  const weights: Weight[] = [
    { date: '2026-01-01', kg: 90 }, { date: '2026-01-05', kg: 71 }, { date: '2026-01-11', kg: 70 },
  ]
  it('averages the weigh-ins in the last 7 days, skipping missing ones', () => {
    expect(averageWeight(weights, '2026-01-11')).toBe(70.5)
    expect(averageWeight(weights, '2026-01-12')).toBe(70)
    expect(averageWeight(weights, '2026-01-30')).toBeNull()
  })
  it('is unknown once the last weigh-in is four weeks old', () => {
    expect(currentWeight(weights, '2026-02-07')).toBe(70.5)
    expect(currentWeight(weights, '2026-02-08')).toBeNull()
    expect(currentWeight([], '2026-01-25')).toBeNull()
  })
})

it('asks for a weigh-in weekly, but not before the first or after giving up', () => {
  const weights = [{ date: '2026-01-01', kg: 75 }]
  const due = ['2026-01-07', '2026-01-08', '2026-01-28', '2026-01-29'].map((d) => weighInDue(weights, d))
  expect(due).toEqual([false, true, true, false])
  expect(weighInDue([], '2026-01-08')).toBe(false)
})

describe('food', () => {
  it('judges each day by the goal active then', () => {
    const goals = [goal('2026-01-03', 3000), goal('2026-01-02', 2000)]
    expect(isFullDay(day('2026-01-02', 1400), goals, '2026-02-01')).toBe(true)
    expect(isFullDay(day('2026-01-03', 1400), goals, '2026-02-01')).toBe(false)
    expect(isFullDay(day('2026-01-01', 1200), goals, '2026-02-01')).toBe(true) // before any goal
    expect(isFullDay(day('2026-01-01', 1100), goals, '2026-02-01')).toBe(false)
  })
  it('leaves out incomplete days and today, and averages the goals of the days it kept', () => {
    const goals = [goal('2026-01-03', 2400), goal('2026-01-01', 2000)]
    const days = [
      day('2026-01-01', 2000, 100), day('2026-01-02', 300), day('2026-01-03', 2200, 140),
      day('2026-01-04', 0), day('2026-01-05', 2400),
    ]
    expect(averageFood(days, goals, '2026-01-05')).toEqual({
      fullDays: 2, leftOut: 1, kcal: 2100, protein: 120, kcalGoal: 2200, proteinGoal: 138,
    })
    expect(averageFood([], goals, '2026-01-05')).toMatchObject({ fullDays: 0, leftOut: 0, kcal: null })
  })
})

describe('target', () => {
  it('suggests a small deficit with enough protein', () => {
    for (const kg of [45, 60, 75, 100, 140]) {
      for (const training of [0, 3, 7]) {
        const t = startingTarget(kg, maintenanceKcal(kg, training))
        const deficit = maintenanceKcal(kg, training) - t.kcal
        expect(deficit).toBeGreaterThan(0)
        expect(deficit).toBeLessThan(500)
        expect(t.kcal).toBeGreaterThanOrEqual(lowestKcal(kg, training) - 25)
        expect(proteinOf(t)).toBeGreaterThanOrEqual(Math.floor(kg * 1.8))
        expect(t.carbsPct + t.proteinPct + t.fatPct).toBe(100)
      }
    }
    expect(startingTarget(75, maintenanceKcal(75, 3))).toMatchObject({ kcal: 2200, proteinPct: 25 })
  })
  it('keeps protein when calories change', () => {
    const t = withKcal(goal('2026-01-01', 2200, 25), 2100)
    expect(proteinOf(t)).toBeGreaterThanOrEqual(138)
    expect(t.carbsPct + t.proteinPct + t.fatPct).toBe(100)
  })
  it('counts days trained, not workouts, and uses the plan at first', () => {
    expect(trainingDays([gym('2026-01-20', 50)], '2026-01-28')).toEqual({ perWeek: 4, fromPlan: true })
    const month = [...run('2026-01-01', 28, (d, i) => (i % 3 === 0 ? [gym(d, 50), gym(d, 60)] : [])).flat(), gym('2025-12-01', 50)]
    expect(trainingDays(month, '2026-01-28')).toEqual({ perWeek: 3, fromPlan: false })
  })
})

describe('forecast', () => {
  const start = '2026-01-05' // a Monday
  // Weekly weigh-ins and daily food that fit a real burn of `burn` kcal.
  const life = (burn: number, eat: (date: string) => number, weeks: number, goalKcal = 2200) => {
    let kg = 75
    const weights: Weight[] = []
    const days: Day[] = []
    run(start, weeks * 7 + 1, (date, i) => {
      if (i % 7 === 0) weights.push({ date, kg })
      days.push(day(date, eat(date)))
      kg += (eat(date) - burn) / 7700
    })
    return { goals: [goal(start, goalKcal)], weights, days, trainingDays: 3, today: addDays(start, weeks * 7) }
  }

  it('uses the formula until there are 4 weigh-ins over 3 weeks, with food for half the days', () => {
    const early = life(2700, () => 2200, 2)
    expect(estimateBurn(early)).toMatchObject({ own: false, sd: 250, weighIns: 3 })
    expect(estimateBurn(early)!.kcal).toBeCloseTo(maintenanceKcal(early.weights.at(-1)!.kg, 3))
    const enough = life(2700, () => 2200, 3)
    expect(estimateBurn(enough)!.own).toBe(true)
    expect(estimateBurn({ ...enough, days: enough.days.slice(0, 8) })!.own).toBe(false)
    expect(estimateBurn({ ...enough, weights: [] })).toBeNull()
  })
  it('moves towards the real burn, and gets surer, as weeks add up', () => {
    const [short, long] = [4, 12].map((w) => estimateBurn(life(2900, () => 2200, w))!)
    expect(short.kcal).toBeGreaterThan(maintenanceKcal(75, 3))
    expect(long.kcal).toBeGreaterThan(short.kcal)
    expect(2900 - long.kcal).toBeLessThan((2900 - maintenanceKcal(75, 3)) / 4)
    expect(long.sd).toBeLessThan(short.sd)
  })
  it("doesn't read days barely logged as days barely eaten", () => {
    const full = life(2700, () => 2200, 6)
    const patchy = { ...full, days: full.days.map((d, i) => (i % 4 === 0 ? day(d.date, 300) : d)) }
    expect(estimateBurn(patchy)!.kcal).toBeCloseTo(estimateBurn(full)!.kcal, 0)
    const [a, b] = [full, patchy].map((x) => trajectory(x)!.points.at(-1)!.yours!)
    expect(b).toBeCloseTo(a, 1)
  })

  it('draws the plan and what was eaten from the first weigh-in to 12 weeks ahead', () => {
    const l = life(2450, () => 2450, 4)
    const t = trajectory(l)!
    expect(t.points[0]).toMatchObject({ date: start })
    expect(t.points[0].plan).toBe(t.points[0].yours)
    expect(t.points.at(-1)!.date).toBe(addDays(l.today, 84))
    expect(t.points.at(-1)!.yours! - t.points.at(-1)!.plan).toBeGreaterThan(2) // 250 a day over
    expect(t.driftKg).toBeCloseTo(0, 0)
  })
  it('matches the plan when the plan is eaten', () => {
    const last = trajectory(life(2450, () => 2200, 4))!.points.at(-1)!
    expect(last.yours).toBeCloseTo(last.plan)
  })
  it('uses the goal active on each past day', () => {
    const l = life(2450, () => 2450, 4)
    const changed = trajectory({ ...l, goals: [goal(addDays(start, 14), 2200), goal(start, 2450)] })!
    const same = trajectory(l)!
    expect(changed.points[14].plan).toBeGreaterThan(same.points[14].plan)
    const slope = (t: typeof same) => t.points[21].plan - t.points[20].plan
    expect(slope(changed)).toBeCloseTo(slope(same), 2)
  })
  it('leaves out your line without a week of full days, and needs a goal and a weight', () => {
    const l = life(2450, () => 2450, 4)
    const t = trajectory({ ...l, days: l.days.slice(-6) })!
    expect(t.points.at(-1)!.yours).toBeNull()
    expect(t.driftKg).toBeNull()
    expect(trajectory({ ...l, goals: [] })).toBeNull()
    expect(trajectory({ ...l, weights: [] })).toBeNull()
  })
  it('notices weigh-ins drifting from the line', () => {
    const l = life(2450, () => 2200, 3)
    const weights = l.weights.map((w, i) => ({ ...w, kg: 75 + i }))
    expect(trajectory({ ...l, weights })!.driftKg).toBeGreaterThan(1)
  })

  it('finds the weekends when they are the gap', () => {
    const weekend = (d: string) => [0, 6].includes(new Date(`${d}T12:00`).getDay())
    const l = life(2450, (d) => (weekend(d) ? 2900 : 2250), 4)
    expect(opportunity(l)).toMatchObject({
      kind: 'over', kcalGoal: 2200, weekend: { kcal: 2900, weekdayKcal: 2250, aim: 2200 },
    })
    // With weekdays under target, weekends can stay a little higher.
    expect(opportunity(life(2450, (d) => (weekend(d) ? 3000 : 2100), 4))?.weekend).toMatchObject({ aim: 2450 })
    // Weekends are the smaller part here.
    expect(opportunity(life(2450, (d) => (weekend(d) ? 2900 : 2500), 4))).toMatchObject({ kind: 'over', weekend: null })
  })
  it('says when eating too little, about right, or short of protein', () => {
    expect(opportunity(life(2450, () => 1900, 4))).toMatchObject({ kind: 'under', kcal: 1900 })
    expect(opportunity(life(2450, () => 2250, 4))).toMatchObject({ kind: 'on-target', proteinLow: false })
    const l = life(2450, () => 2200, 4)
    expect(opportunity({ ...l, days: l.days.map((d) => day(d.date, 2200, 100)) })).toMatchObject({ kind: 'on-target', proteinLow: true })
  })
  it("doesn't judge a new target on days from the old one", () => {
    const l = life(2450, () => 2450, 4)
    const goals = [goal(addDays(l.today, -3), 2200), goal(start, 2450)]
    expect(opportunity({ ...l, goals })).toMatchObject({ kind: 'log-more', daysNeeded: 4 })
    expect(opportunity({ ...l, goals: [] })).toBeNull()
  })

  const review = (burn: number, goalKcal: number, eaten = goalKcal, weeks = 12) => {
    const l = life(burn, () => eaten, weeks, goalKcal)
    const workouts = run(addDays(start, -40), 130, (d, i) => (i % 7 < 3 ? [gym(d, 50)] : [])).flat()
    return reviewGoal({ ...l, workouts })!
  }
  it('covers the last finished four weeks of the goal', () => {
    const g = goal('2026-03-20') // across the clock change
    expect(reviewPeriod(g, '2026-04-16')).toBeNull()
    expect(reviewPeriod(g, '2026-04-17')).toEqual({ from: '2026-03-20', to: '2026-04-16' })
    expect(reviewPeriod(g, '2026-05-20')).toEqual({ from: '2026-04-17', to: '2026-05-14' })
  })
  it('keeps a target that still fits, whether or not it was followed', () => {
    expect(review(2450, 2200)).toMatchObject({ verdict: 'keep', target: null })
    expect(review(2450, 2200, 2500)).toMatchObject({ verdict: 'keep', target: null })
  })
  it('changes one that does not, in small steps', () => {
    expect(review(2900, 2200)).toMatchObject({ verdict: 'change', target: { kcal: 2350 } })
    expect(review(2300, 2600)).toMatchObject({ verdict: 'change', target: { kcal: 2450 } })
  })
  it('never suggests less than a sensible amount', () => {
    // Steady on 1,800 logged: well below what 75 kg should burn.
    const low = (goalKcal: number) => review(1800, goalKcal, 1800)
    const lowest = lowestKcal(75, 3)
    for (const kcal of [1950, lowest, lowest + 50]) {
      expect(low(kcal)).toMatchObject({ verdict: 'at-lowest', target: null, unusuallyLow: true }) // never raised
    }
    expect(low(lowest + 100)).toMatchObject({ verdict: 'change', target: { kcal: lowest }, unusuallyLow: true })
  })
  it("bases a first suggestion on your results once there are enough, whatever the goal's age", () => {
    const at = (burn: number, eaten: number) => {
      const l = life(burn, () => eaten, 8)
      const goals = [goal(addDays(l.today, -14), 2050), goal(start, 2200)] // edited by hand
      return targetAdvice({ ...l, goals, workouts: [] })
    }
    expect(at(2850, 2850).start!.kcal).toBeGreaterThan(startingTarget(75, maintenanceKcal(75, 4)).kcal + 150)
    expect(at(1700, 1700)).toMatchObject({ start: null, logLooksShort: true }) // too low to be the whole story
  })
  it('never contradicts itself or Daily goals, whatever the target, burn and food', () => {
    const seen = new Set<string>()
    for (const burn of [1800, 2100, 2300, 2450, 2700, 3000]) {
      for (const target of [1800, 2050, 2200, 2400, 2700, 3000]) {
        for (const eaten of [1700, 2000, 2200, 2500, 2900]) {
          for (const goalAge of [10, 30, 56]) {
            for (const suggested of [true, false]) {
              const l = life(burn, () => eaten, 8)
              const goals = [{ ...goal(addDays(l.today, -goalAge), target), suggested }, goal('2025-01-01', target)]
              const r = insights({ ...l, goals, workouts: [] })
              const says = r.showAdvice ? r.advice!.kind : 'nothing'
              const offered = r.target.review?.target ?? (r.target.fits ? null : r.target.start)
              const at = JSON.stringify({ burn, target, eaten, goalAge, suggested })
              seen.add(`${r.note?.kind ?? 'none'} ${says}`)
              expect(r.note?.kind === 'change', at).toBe(!!offered)
              if (offered && offered.kcal - target > 100) expect(['under', 'nothing', 'log-more'], at).toContain(says)
              if (offered && target - offered.kcal > 100) expect(['over', 'nothing', 'log-more'], at).toContain(says)
              if (r.target.fits) expect(r.note?.kind, at).not.toBe('off')
              if (r.note?.kind === 'change' && r.note.way === 'same') {
                expect(proteinOf(r.note.to), at).toBeGreaterThan(proteinOf(r.target.goal!))
              }
              // Never pushed further from what suits, unless a review just said to keep the target.
              const suits = targetKcal(r.target.burn!.kcal)
              if (r.target.burn!.own && r.target.review?.verdict !== 'keep') {
                if (target - suits > 100) expect(says, at).not.toBe('under')
                if (suits - target > 100) expect(says, at).not.toBe('over')
                if (Math.abs(target - suits) > 100) expect(says, at).not.toBe('on-target')
              }
              if (r.target.review?.verdict === 'at-lowest') expect(r.note?.kind, at).toBe('check-log')
              if (says === 'under') expect(r.driftFromPlanKg, at).toBeLessThan(0)
              if (says === 'over') expect(r.driftFromPlanKg, at).toBeGreaterThan(0)
            }
          }
        }
      }
    }
    // Every kind of message came up, so the checks above weren't skipped.
    for (const kind of ['change', 'check-log', 'off', 'none']) {
      expect([...seen].some((s) => s.startsWith(kind)), kind).toBe(true)
    }
  })
  it("doesn't call a small difference, or extra protein, a wrong target", () => {
    const first = (proteinPct: number, eaten: number) => insights({
      goals: [goal(start, 2200, proteinPct)], weights: [{ date: addDays(start, 9), kg: 75 }],
      days: run(start, 10, (d) => day(d, eaten)), workouts: [], today: addDays(start, 10),
    })
    expect(first(30, 2700)).toMatchObject({ note: null, showAdvice: true, advice: { kind: 'over' } })
    expect(first(15, 2700)).toMatchObject({ note: { kind: 'change', way: 'same' }, showAdvice: true, advice: { kind: 'over' } })
    const suggested = startingTarget(75, maintenanceKcal(75, 4))
    expect(isClose({ ...suggested, proteinPct: 40, carbsPct: 30 }, suggested)).toBe(true)
  })
  it('agrees with Daily goals when the target is exactly at the limit', () => {
    const l = life(2700, () => 2700, 8)
    const { start: suggested } = insights({ ...l, goals: [goal(l.today)], workouts: [] }).target
    const goals = [{ ...goal(addDays(l.today, -10), suggested!.kcal - 100, 40) }]
    expect(insights({ ...l, goals, workouts: [] })).toMatchObject({ target: { fits: true }, note: null })
  })
  it('judges carrying on from today, not from weeks ago', () => {
    const l = life(2450, (d) => (d < addDays(start, 28) ? 3200 : 2080), 8)
    const r = insights({ ...l, goals: [{ ...goal(start), suggested: true }], workouts: [] })
    expect(r.advice!.kind).toBe('under')
    expect(r.driftFromPlanKg).toBeLessThan(0)
  })
  it('gives the same answer all through the next four weeks', () => {
    const l = life(2900, () => 2200, 6)
    const at = (today: string) => reviewGoal({ ...l, workouts: [], today })
    expect(at(addDays(start, 41))).toEqual(at(addDays(start, 29)))
  })
  it('asks for more before using your results', () => {
    const l = life(2450, () => 2200, 4)
    expect(reviewGoal({ ...l, workouts: [], weights: l.weights.slice(-2) })).toMatchObject({ verdict: 'need-more', target: null })
  })
})

describe('beside an exercise', () => {
  it('lines up food, goals and weight with the weeks it was done', () => {
    const b = besideFood({
      exerciseId: 'bench-press',
      workouts: [gym('2026-01-21', 40, { easy: true }), gym('2026-01-14', 62), gym('2026-01-07', 60), gym('2026-01-05', 55)],
      days: [
        ...run('2026-01-05', 7, (d, i) => day(d, i < 5 ? 2000 : 500, 100)),
        ...run('2026-01-12', 3, (d) => day(d, 2400, 150)),
      ],
      goals: [goal('2026-01-07', 2400), goal('2026-01-01', 2000)],
      weights: [{ date: '2026-01-05', kg: 71 }, { date: '2026-01-11', kg: 70 }],
      today: '2026-02-01',
    })!
    expect(b.leftOut).toBe(2)
    expect(b.weeks).toMatchObject([
      { start: '2026-01-05', best: 60, bodyKg: 70.5, food: { fullDays: 5, protein: 100, kcalGoal: 2240 } },
      { start: '2026-01-12', best: 62, bodyKg: null, food: { fullDays: 3 } },
    ])
  })

  const lift = (exerciseId: string, sessions: [number, number][][]) => {
    const workouts = sessions.map((sets, i) => ({
      ...gym(addDays('2026-01-05', i * 7), 0),
      exercises: [{ exerciseId, name: '', sets: sets.map(([kg, reps]) => ({ kg, reps })) }],
    }) as unknown as Workout).reverse()
    const days = run('2026-01-05', sessions.length * 7, (d, i) => day(d, 2200, Math.floor(i / 7) % 2 ? 150 : 100))
    return besideFood({ exerciseId, workouts, days, goals: [goal('2026-01-01')], weights: [], today: '2027-01-01' })!
  }
  it('counts weeks where every set was over 12 reps', () => {
    const b = lift('lateral-raise', [12, 13, 14, 15, 12, 13, 14, 15, 12].map((reps, i) => [[i < 4 ? 8 : 10, reps]]))
    expect(b.weeks).toHaveLength(9)
    expect(compareProtein(b.weeks, '2027-01-01').kind).toBe('compared')
  })
  it("doesn't count adding weight to a bodyweight exercise as a step back", () => {
    const b = lift('pull-up', [
      [[0, 8]], [[0, 9]], [[0, 10]], [[2.5, 5]], [[2.5, 6]], [[2.5, 7]], [[2.5, 8]], [[2.5, 9]], [[2.5, 10]], [[5, 5]],
    ])
    expect(b.weeks[3]).toMatchObject({ best: 5, atKg: 2.5 })
    expect(compareProtein(b.weeks, '2027-01-01')).toEqual({ kind: 'more-weeks', have: 7 })
  })
  it('judges bodyweight reps at the heaviest weight only', () => {
    const b = lift('pull-up', [[[5, 5], [0, 10]], [[5, 6], [5, 6]]])
    expect(b.weeks).toMatchObject([{ best: 5, atKg: 5 }, { best: 6, atKg: 5 }])
  })
  it('skips the warm-up on an assisted machine, where more weight is more help', () => {
    const b = lift('custom:pull up (assisted)', [[[40, 8], [20, 5]], [[30, 8], [20, 6]]])
    expect(b.weeks).toMatchObject([{ best: 5, atKg: 20 }, { best: 6, atKg: 20 }])
  })

  const weeks = (proteins: number[], gain: (p: number) => number): Week[] => {
    let best = 60
    return [0, ...proteins].map((protein, i) => ({
      start: addDays('2026-01-05', i * 7),
      atKg: null,
      best: i === 0 ? best : (best += gain(protein)),
      bodyKg: null,
      food: { fullDays: 5, leftOut: 0, kcal: 2200, protein, kcalGoal: 2200, proteinGoal: 140 },
    }))
  }
  const later = '2027-01-01'
  const mixed = [100, 150, 100, 150, 100, 150, 100, 150]

  it('waits for 8 finished weeks with enough food', () => {
    expect(compareProtein([], later)).toEqual({ kind: 'more-weeks', have: 0 })
    const w = weeks(mixed, () => 1)
    expect(compareProtein(w, w[8].start)).toEqual({ kind: 'more-weeks', have: 7 }) // the last isn't over
    w[3].food.fullDays = 3
    expect(compareProtein(w, later)).toEqual({ kind: 'more-weeks', have: 7 })
  })
  it('ignores the change after a long break', () => {
    const w = weeks(mixed, () => 1).map((x, i) => (i > 4 ? { ...x, start: addDays(x.start, 28) } : x))
    expect(compareProtein(w, later)).toEqual({ kind: 'more-weeks', have: 7 })
  })
  it('compares how the lift moved, not how heavy it was', () => {
    expect(compareProtein(weeks(mixed, (p) => (p > 120 ? 1 : 0)), later)).toEqual({
      kind: 'compared', better: 'high',
      high: { weeks: 4, protein: 150, change: 1 }, low: { weeks: 4, protein: 100, change: 0 },
    })
    // Steady gains, with all the higher-protein weeks at the end.
    expect(compareProtein(weeks([100, 100, 100, 100, 150, 150, 150, 150], () => 1), later)).toMatchObject({ better: 'neither' })
    expect(compareProtein(weeks(mixed, (p) => (p > 120 ? 0 : 1)), later)).toMatchObject({ better: 'low' })
  })
  it('says so when protein barely varied', () => {
    expect(compareProtein(weeks(mixed.map((p) => (p > 120 ? 124 : 120)), () => 1), later)).toEqual({ kind: 'same-protein', protein: 122 })
  })
})
