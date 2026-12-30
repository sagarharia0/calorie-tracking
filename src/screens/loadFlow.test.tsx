// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Cb = (value: unknown) => void

// Subscriptions are captured so each test decides when data arrives.
const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  subs: {} as Record<string, (value: unknown) => void>,
  addGoal: vi.fn(async () => 'g2'),
  requestSwaps: vi.fn(),
  insightSummary: vi.fn(),
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({
  requestSwaps: h.requestSwaps, insightSummary: h.insightSummary, suggestFoods: vi.fn(),
}))
vi.mock('../lib/repo/goals', () => ({
  addGoal: h.addGoal,
  subscribeToGoals: (_uid: string, cb: Cb) => {
    h.subs.goals = cb
    return () => {}
  },
}))
vi.mock('../lib/repo/weights', () => ({ subscribeToWeights: () => () => {} }))
vi.mock('../lib/repo/workouts', () => ({ subscribeToWorkouts: () => () => {} }))
vi.mock('../lib/repo/labels', () => ({
  subscribeToLabels: (_uid: string, cb: Cb) => {
    h.subs.labels = cb
    return () => {}
  },
}))
vi.mock('../lib/repo/days', () => ({
  getDay: async () => null,
  subscribeToDays: () => () => {},
  subscribeToDay: (_uid: string, date: string, cb: Cb) => {
    h.subs[`day ${date}`] = cb
    return () => {}
  },
}))
vi.mock('../lib/repo/meals', () => ({
  listMeals: async () => [],
  subscribeToMeals: (_uid: string, date: string, cb: Cb) => {
    h.subs[`meals ${date}`] = cb
    return () => {}
  },
}))

import { useDay } from '../hooks/useDay'
import { AppRoutes } from '../routes'

const goal = () => ({
  id: 'g1', effectiveFrom: '2020-01-01', kcal: 1800, carbsPct: 40, proteinPct: 35, fatPct: 25,
})
const meals = () => [{
  id: 'm1', type: 'Lunch', kcal: 600,
  items: [{ name: 'Pie', amount: 200, unit: 'g', kcal: 600, c_g: 50, p_g: 15, f_g: 35 }],
}]
const open = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
const send = (sub: string, value: unknown) => act(async () => h.subs[sub](value))

beforeEach(() => {
  vi.clearAllMocks()
  h.subs = {}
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

it('never shows one day\'s meals under another date', async () => {
  const { result, rerender } = renderHook(({ date }) => useDay(date), {
    initialProps: { date: '2026-01-01' },
  })
  expect(result.current.loading).toBe(true)
  await send('day 2026-01-01', null)
  expect(result.current.loading).toBe(true)
  await send('meals 2026-01-01', meals())
  expect(result.current).toMatchObject({ loading: false, meals: [{ id: 'm1' }] })

  rerender({ date: '2026-01-02' })
  expect(result.current).toMatchObject({ loading: true, day: null, meals: [] })
})

it('keeps goal edits made before the current goal loads', async () => {
  open('/goals/edit')
  fireEvent.click(screen.getByRole('button', { name: '+' }))
  await send('goals', [goal()])
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(h.addGoal).toHaveBeenCalledWith('u1', expect.objectContaining({
    kcal: 2250, carbsPct: 40, proteinPct: 35, fatPct: 25,
  })))
})

it('asks for swaps once, using the real goal', async () => {
  h.requestSwaps.mockResolvedValue({ swaps: [] })
  open('/swaps/2026-01-01/m1/0')
  await send('day 2026-01-01', { totals: { kcal: 600 } })
  await send('meals 2026-01-01', meals())
  expect(h.requestSwaps).not.toHaveBeenCalled()
  await send('goals', [goal()])
  await send('meals 2026-01-01', meals())
  await send('goals', [goal()])
  expect(h.requestSwaps).toHaveBeenCalledTimes(1)
  expect(h.requestSwaps.mock.calls[0][0]).toMatchObject({
    item: { name: 'Pie' }, dailyContext: { remainingKcal: 1200 },
  })
})

it('retries failed swaps', async () => {
  h.requestSwaps.mockRejectedValueOnce(new Error('No signal')).mockResolvedValue({ swaps: [] })
  open('/swaps/2026-01-01/m1/0')
  await send('day 2026-01-01', null)
  await send('meals 2026-01-01', meals())
  await send('goals', [goal()])
  await screen.findByText(/No signal/)
  fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }))
  await screen.findByText(/No comparable swaps/)
  expect(h.requestSwaps).toHaveBeenCalledTimes(2)
})

it('asks for the weekly summary once, then reuses it', async () => {
  h.insightSummary.mockResolvedValue({ whatsWorking: 'Steady lunches', swapOpportunity: null })
  open('/insights')
  await send('goals', [goal()])
  await screen.findByText('Steady lunches')
  await send('labels', [])
  await send('goals', [goal()])

  cleanup()
  open('/insights')
  await send('goals', [goal()])
  await screen.findByText('Steady lunches')
  expect(h.insightSummary).toHaveBeenCalledTimes(1)
})
