// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Day, Goal, Weight } from '../types/firestore'

const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  weights: [] as unknown[],
  goals: [] as unknown[],
  days: [] as unknown[],
  notify: new Set<() => void>(),
  addGoal: vi.fn(),
  saveWeight: vi.fn(),
}))
const live = (read: () => unknown[]) => (cb: (v: unknown[]) => void) => {
  const send = () => cb([...read()])
  h.notify.add(send)
  send()
  return () => void h.notify.delete(send)
}
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({ insightSummary: async () => ({ whatsWorking: '', swapOpportunity: null }) }))
vi.mock('../lib/repo/weights', () => ({
  saveWeight: h.saveWeight,
  deleteWeight: vi.fn(),
  subscribeToWeights: (_: string, cb: (v: unknown[]) => void) => live(() => h.weights)(cb),
}))
vi.mock('../lib/repo/goals', () => ({
  addGoal: h.addGoal,
  subscribeToGoals: (_: string, cb: (v: unknown[]) => void) => live(() => h.goals)(cb),
}))
vi.mock('../lib/repo/days', () => ({
  getDay: async () => null,
  subscribeToDay: (_: string, __: string, cb: (d: null) => void) => { cb(null); return () => {} },
  subscribeToDays: (_: string, __: string, cb: (v: unknown[]) => void) => live(() => h.days)(cb),
}))
vi.mock('../lib/repo/meals', () => ({
  listMeals: async () => [],
  subscribeToMeals: (_: string, __: string, cb: (m: unknown[]) => void) => { cb([]); return () => {} },
}))
vi.mock('../lib/repo/labels', () => ({ subscribeToLabels: (_: string, cb: (l: unknown[]) => void) => { cb([]); return () => {} } }))
vi.mock('../lib/repo/workouts', () => ({
  subscribeToWorkouts: (_: string, cb: (w: unknown[]) => void) => { cb([]); return () => {} },
}))

import { addDays, todayKey } from '../lib/dateKey'
import { AppRoutes } from '../routes'

const today = todayKey()
const refresh = () => h.notify.forEach((send) => send())
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.clearAllMocks()
  h.weights = []
  h.goals = []
  h.days = []
  h.addGoal.mockImplementation(async (_: string, g: Goal) => {
    h.goals = [{ ...g, id: `g${h.goals.length}` }, ...h.goals]
    act(refresh)
  })
  h.saveWeight.mockImplementation(async (_: string, w: Weight) => {
    h.weights = [...(h.weights as Weight[]).filter((x) => x.date !== w.date), w].sort((a, b) => a.date.localeCompare(b.date))
    act(refresh)
  })
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('goes from a first weigh-in to a target, only when accepted', async () => {
  h.goals = [{ id: 'g', effectiveFrom: addDays(today, -3), kcal: 3000, carbsPct: 60, proteinPct: 10, fatPct: 30, weeklyUnitsTarget: 10 }]
  open('/goals')
  expect(screen.getByText(/Add your body weight to get/)).toBeTruthy()
  click('Add your weight')
  fireEvent.change(screen.getByLabelText('Weight in kg'), { target: { value: '75' } })
  click('Save')
  await screen.findByText('Saved.')

  // A likely typo is checked first.
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: addDays(today, -1) } })
  fireEvent.change(screen.getByLabelText('Weight in kg'), { target: { value: '57' } })
  click('Save')
  expect(confirm).toHaveBeenCalled()
  expect(h.saveWeight).toHaveBeenCalledTimes(1)

  cleanup()
  open('/goals')
  const card = () => within(screen.getByRole('region', { name: 'Suggested target' }))
  expect(card().getByText(/2,250 kcal/)).toBeTruthy() // 4 planned training days
  expect(h.addGoal).not.toHaveBeenCalled()
  h.addGoal.mockRejectedValueOnce(new Error('denied'))
  fireEvent.click(card().getByRole('button', { name: 'Use this from today' }))
  await screen.findByRole('alert')
  fireEvent.click(card().getByRole('button', { name: 'Use this from today' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Suggested target' })).toBeNull())
  expect(h.addGoal).toHaveBeenLastCalledWith('u1', {
    kcal: 2250, proteinPct: 24, fatPct: 30, carbsPct: 46, effectiveFrom: today, suggested: true, weeklyUnitsTarget: 10,
  })
})

const weeks = (n: number, kcal: number, perWeek: number, start = 75) => {
  h.goals = [{ id: 'g', effectiveFrom: addDays(today, -n * 7), kcal: 2200, carbsPct: 45, proteinPct: 25, fatPct: 30 }]
  h.weights = Array.from({ length: n }, (_, i) => ({ date: addDays(today, (i - n) * 7), kg: start + i * perWeek }))
  h.days = Array.from({ length: n * 7 }, (_, i): Day => {
    const date = addDays(today, i - n * 7)
    return { id: date, date, labelIds: [], totals: { kcal: i % 10 === 0 ? 500 : kcal, p_g: 100, c_g: 0, f_g: 0, alcohol_g: 0, units: 0, mealCount: 1 } }
  })
}

it('shows where weight is heading in Insights, and what to improve', () => {
  weeks(6, 2500, 0.1)
  open('/insights')
  const card = within(screen.getByRole('region', { name: 'Where your weight is heading' }))
  const chart = card.getByRole('slider')
  expect(chart.getAttribute('aria-valuetext')).toMatch(/kg on what you've eaten, .* kg on your plan/)
  expect(card.getByText('Trim about 300 kcal a day')).toBeTruthy()
  expect(card.getByText(/Protein averages 100 g of 138 g/)).toBeTruthy()
  expect(card.getByText(/^Leaves out/)).toBeTruthy()
  const end = chart.getAttribute('aria-valuetext')
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(chart.getAttribute('aria-valuetext')).not.toBe(end)
})

it('explains what it needs before there is anything to show', () => {
  open('/insights')
  expect(screen.getByRole('button', { name: 'Set a goal' })).toBeTruthy()
  cleanup()
  weeks(1, 2200, 0)
  h.weights = []
  open('/insights')
  click('Add your weight')
  expect(screen.getByLabelText('Weight in kg')).toBeTruthy()
})

it('asks for a weigh-in on Today only when one is due', () => {
  h.goals = [{ id: 'g', effectiveFrom: today, kcal: 2200, carbsPct: 45, proteinPct: 25, fatPct: 30 }]
  const asks = (weights: Weight[]) => {
    h.weights = weights
    cleanup()
    open('/')
    return screen.queryByText('Time for your weekly weigh-in') !== null
  }
  expect(asks([])).toBe(false)
  expect(asks([{ date: addDays(today, -6), kg: 75 }])).toBe(false)
  expect(asks([{ date: addDays(today, -7), kg: 75 }])).toBe(true)
  expect(screen.queryByText('Body weight')).toBeNull()
})

it('offers the four-week review once, with one recommendation', () => {
  weeks(8, 2200, -0.6)
  h.weights = [...h.weights, { date: today, kg: 70.2 }]
  open('/')
  click('Your four-week target review is ready')
  const card = within(screen.getByRole('region', { name: 'Four-week review' }))
  expect(card.getByText(/2,350 kcal/)).toBeTruthy()
  expect(card.getByRole('button', { name: 'Use this from today' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Suggested target' })).toBeNull()
  cleanup()
  open('/')
  expect(screen.queryByText('Your four-week target review is ready')).toBeNull()

  cleanup()
  h.weights = h.weights.slice(-1) // too little to go on, so the formula still helps
  open('/goals')
  expect(screen.getByText(/you had 1/)).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Suggested target' })).toBeTruthy()
})

it('saves under the new day when left open overnight', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 5, 23) })
  try {
    open('/weight')
    vi.setSystemTime(new Date(2026, 0, 6, 7))
    fireEvent.change(screen.getByLabelText('Weight in kg'), { target: { value: '75' } })
    click('Save')
    await screen.findByText('Saved.')
    expect(h.saveWeight).toHaveBeenCalledWith('u1', { date: '2026-01-06', kg: 75 })
  } finally {
    vi.useRealTimers()
  }
})

it('locks the form while a slow save finishes, so the next entry is safe', async () => {
  let finish = () => {}
  h.saveWeight.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
  open('/weight')
  const kg = screen.getByLabelText('Weight in kg')
  const date = screen.getByLabelText('Date')
  fireEvent.change(kg, { target: { value: '75' } })
  click('Save')
  expect([kg, date].map((el) => (el as HTMLInputElement).disabled)).toEqual([true, true])
  await act(async () => finish())
  expect([kg, date].map((el) => (el as HTMLInputElement).disabled)).toEqual([false, false])
})

it('points at the target when following it would add weight', () => {
  weeks(6, 2500, 0.1)
  h.goals = [{ ...(h.goals[0] as Goal), kcal: 3000 }]
  open('/insights')
  click('Check your target')
  expect(screen.getByText('Daily goals')).toBeTruthy()
})

it("doesn't send you to change a target when there's no change on offer", () => {
  weeks(6, 2500, 0.1)
  // Just accepted a step down that isn't the whole way yet.
  h.goals = [{ ...(h.goals[0] as Goal), kcal: 2850, effectiveFrom: today, suggested: true }]
  open('/insights')
  expect(screen.queryByRole('button', { name: 'Check your target' })).toBeNull()
  expect(screen.getByText(/Your next review, on/)).toBeTruthy()
  expect(screen.getByText('What to improve')).toBeTruthy()
})

it("doesn't say to eat up to a target that's too high", () => {
  weeks(6, 2500, 0)
  const insights = (eaten: number) => {
    h.goals = [{ ...(h.goals[0] as Goal), kcal: 2850, effectiveFrom: addDays(today, -10), suggested: true }]
    h.days = (h.days as Day[]).map((d) => ({ ...d, totals: { ...d.totals, kcal: d.date < addDays(today, -10) ? 2500 : eaten } }))
    cleanup()
    open('/insights')
    return screen.getByRole('region', { name: 'Where your weight is heading' }).textContent
  }
  for (const eaten of [2500, 2850]) {
    const text = insights(eaten)
    expect(text).toContain('Your target may still be too high')
    expect(text).toContain('Protein averages')
    expect(text).not.toMatch(/kcal more a day|Right on plan|close to your target/)
  }
  expect(insights(3200)).toContain('Trim about 350 kcal a day')
})

it('says when there is enough for the next review, though not for the last one', () => {
  weeks(6, 2500, 0)
  h.weights = [28, 21, 14, 7, 0].map((n) => ({ date: addDays(today, -n), kg: 75 }))
  open('/goals')
  expect(screen.getByText(/You have enough now, so the next review will/)).toBeTruthy()
})
