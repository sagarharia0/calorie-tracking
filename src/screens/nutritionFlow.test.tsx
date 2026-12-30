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
vi.mock('../lib/cloud', () => ({}))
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
const fortnight = <T,>(make: (date: string, i: number) => T) =>
  Array.from({ length: 14 }, (_, i) => make(addDays(today, i - 14), i))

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
  click(/^Body weight/)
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

it('offers the two-week review once, and explains left out days', async () => {
  h.goals = [{ id: 'g', effectiveFrom: addDays(today, -14), kcal: 2200, carbsPct: 45, proteinPct: 25, fatPct: 30, suggested: true }]
  h.weights = fortnight((date, i) => ({ date, kg: 75 - i * 0.2 }))
  h.days = fortnight((date, i): Day => ({
    id: date, date, labelIds: [],
    totals: { kcal: i < 2 ? 500 : 2200, p_g: 100, c_g: 0, f_g: 0, alcohol_g: 0, units: 0, mealCount: 1 },
  }))
  open('/')
  click('Your two-week food review is ready')
  const card = within(screen.getByRole('region', { name: 'Two-week review' }))
  expect(card.getByText(/down about 1.4 kg a week/)).toBeTruthy()
  expect(card.getByText(/2,300 kcal/)).toBeTruthy()
  expect(card.getByText(/^2 days left out/)).toBeTruthy()
  expect(card.getByText(/Protein averaged 100 g of 138 g/)).toBeTruthy()
  cleanup()
  open('/')
  expect(screen.queryByText('Your two-week food review is ready')).toBeNull()
})

it('gives one recommendation once a review has a weight trend', () => {
  h.goals = [{ id: 'g', effectiveFrom: addDays(today, -14), kcal: 2600, carbsPct: 45, proteinPct: 25, fatPct: 30 }]
  h.weights = fortnight((date) => ({ date, kg: 75 }))
  open('/goals')
  expect(screen.getByText(/Keep your target/)).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Suggested target' })).toBeNull()

  cleanup()
  h.weights = h.weights.slice(-2) // no trend yet, so the formula still helps
  open('/goals')
  expect(screen.getByText(/Not enough weigh-ins/)).toBeTruthy()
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

it('never tells someone eating over their target to eat up to it', () => {
  h.goals = [{ id: 'g', effectiveFrom: addDays(today, -14), kcal: 2200, carbsPct: 45, proteinPct: 25, fatPct: 30 }]
  h.weights = fortnight((date, i) => ({ date, kg: 75 - i * 0.2 }))
  const eat = (kcal: number) => {
    h.days = fortnight((date, i) => ({ id: date, date, labelIds: [], totals: { kcal: i < 7 ? kcal : 0, p_g: 140 } }))
    cleanup()
    open('/goals')
    return screen.getByRole('region', { name: 'Two-week review' }).textContent
  }
  expect(eat(2600)).toContain('good for muscle. Only 7 full days')
  expect(eat(1900)).toContain('so eat up to your target. Only 7 full days')
})
