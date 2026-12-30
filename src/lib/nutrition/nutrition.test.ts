import { describe, expect, it } from 'vitest'
import type { Day, Goal, Weight, Workout } from '../../types/firestore'
import { addDays } from '../dateKey'
import { besideFood, compareProtein, type Week } from './beside'
import { averageFood, isFullDay } from './food'
import { reviewGoal, reviewPeriod } from './review'
import { lowestKcal, maintenanceKcal, proteinOf, startingTarget, trainingDays, withKcal } from './target'
import { averageWeight, currentWeight } from './weight'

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
  it('is unknown once the last weigh-in is two weeks old', () => {
    expect(currentWeight(weights, '2026-01-24')).toBe(70.5)
    expect(currentWeight(weights, '2026-01-25')).toBeNull()
    expect(currentWeight([], '2026-01-25')).toBeNull()
  })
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
        const t = startingTarget(kg, training)
        const deficit = maintenanceKcal(kg, training) - t.kcal
        expect(deficit).toBeGreaterThan(0)
        expect(deficit).toBeLessThan(500)
        expect(t.kcal).toBeGreaterThanOrEqual(lowestKcal(kg, training) - 25)
        expect(proteinOf(t)).toBeGreaterThanOrEqual(Math.floor(kg * 1.8))
        expect(t.carbsPct + t.proteinPct + t.fatPct).toBe(100)
      }
    }
    expect(startingTarget(75, 3)).toMatchObject({ kcal: 2200, proteinPct: 25 })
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

describe('review', () => {
  const start = '2026-01-01'
  const today = '2026-01-15'
  const review = (perWeek: number, kcal: number, opts: { goalKcal?: number; fullDays?: number; weighIns?: number } = {}) =>
    reviewGoal({
      goals: [goal(start, opts.goalKcal ?? 2200)],
      weights: run(start, 14, (date, i) => ({ date, kg: 75 + (perWeek * i) / 7 })).slice(0, opts.weighIns ?? 14),
      days: run(start, 14, (d, i) => day(d, i < (opts.fullDays ?? 14) ? kcal : 400)),
      trainingDays: 3,
      today,
    })!

  it('covers the last finished fortnight of the goal', () => {
    const g = goal('2026-03-20') // across the clock change
    expect(reviewPeriod(g, '2026-04-02')).toBeNull()
    expect(reviewPeriod(g, '2026-04-03')).toEqual({ from: '2026-03-20', to: '2026-04-02' })
    expect(reviewPeriod(g, '2026-04-20')).toEqual({ from: '2026-04-03', to: '2026-04-16' })
  })
  it('leaves a slow loss or a steady weight alone, however much food was logged', () => {
    expect(review(-0.3, 2200)).toMatchObject({ verdict: 'on-track', target: null })
    expect(review(-0.3, 2200).kgPerWeek).toBeCloseTo(-0.3)
    expect(review(0, 2200, { fullDays: 0 }).verdict).toBe('on-track')
  })
  it('makes small changes when the target was followed', () => {
    expect(review(-1, 2200)).toMatchObject({ verdict: 'raise', target: { kcal: 2300 } })
    expect(review(0.5, 2200)).toMatchObject({ verdict: 'lower', target: { kcal: 2100 } })
  })
  it("doesn't move a target that isn't being followed", () => {
    expect(review(-1, 1800)).toMatchObject({ verdict: 'eat-more', target: null })
    expect(review(0.5, 2600)).toMatchObject({ verdict: 'eat-less', target: null })
    expect(review(0.5, 1900)).toMatchObject({ verdict: 'check-log', target: null })
  })
  it('never suggests eating less than now to someone losing fast', () => {
    expect(review(-1, 2600)).toMatchObject({ verdict: 'raise-from-eaten', target: { kcal: 2700 } })
  })
  it('always moves from what was eaten, even just inside the target', () => {
    expect(review(-1, 2305)).toMatchObject({ verdict: 'raise', target: { kcal: 2400 } })
    expect(review(0.5, 2480, { goalKcal: 2600 })).toMatchObject({ verdict: 'lower', target: { kcal: 2400 } })
  })
  it('never goes below a sensible amount', () => {
    const lowest = lowestKcal(75.5, 3)
    expect(review(0.5, lowest + 50, { goalKcal: lowest + 50 }).target?.kcal).toBe(lowest)
    expect(review(0.5, lowest, { goalKcal: lowest })).toMatchObject({ verdict: 'at-lowest', target: null })
    expect(review(0.5, 1500, { goalKcal: 1500 }).verdict).toBe('at-lowest')
  })
  it('asks for more when too little is logged, without counting patchy days as low ones', () => {
    expect(review(-1, 2200, { weighIns: 9 })).toMatchObject({ verdict: 'weigh-more', weighIns: [7, 2] })
    expect(review(0.5, 2200, { fullDays: 7 })).toMatchObject({ verdict: 'log-more', food: { fullDays: 7, leftOut: 7, kcal: 2200 } })
    expect(review(0.5, 2200, { fullDays: 8 }).verdict).toBe('lower')
  })
  it('sees no trend in weigh-ins bunched around the middle', () => {
    const weighedOn = (dates: number[], change: number) => reviewGoal({
      goals: [goal(start)],
      weights: dates.map((n) => ({ date: addDays(start, n), kg: n < 7 ? 75 : 75 + change })),
      days: run(start, 14, (d) => day(d, 2200)), trainingDays: 3, today,
    })
    expect(weighedOn([4, 5, 6, 7, 8, 9], 0.2)).toMatchObject({ verdict: 'weigh-more', weighIns: [3, 3], target: null })
    expect(weighedOn([0, 2, 4, 7, 9, 11], 0.1)).toMatchObject({ verdict: 'on-track' })
  })
  it('starts again when the goal changes', () => {
    expect(reviewGoal({
      goals: [goal('2026-01-10'), goal(start)], weights: [], days: [], trainingDays: 3, today,
    })).toBeNull()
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
