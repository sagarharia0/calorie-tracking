// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StrengthWorkout } from '../types/firestore'

const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  stored: new Map<string, unknown>(),
  notify: () => {},
  saveWorkouts: vi.fn(),
  deleteWorkouts: vi.fn(),
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({}))
vi.mock('../lib/repo/injuries', () => ({
  subscribeToInjuries: (_uid: string, cb: (i: unknown[]) => void) => {
    cb([])
    return () => {}
  },
}))
vi.mock('../lib/repo/workouts', () => ({
  newWorkoutId: () => 'w1',
  saveWorkouts: h.saveWorkouts,
  deleteWorkouts: h.deleteWorkouts,
  subscribeToWorkouts: (_uid: string, cb: (w: unknown[]) => void) => {
    h.notify = () => cb([...h.stored.values()].reverse())
    h.notify()
    return () => {}
  },
}))

const h2 = vi.hoisted(() => ({ days: [] as unknown[], goals: [] as unknown[], weights: [] as unknown[] }))
vi.mock('../lib/repo/days', () => ({
  subscribeToDays: (_u: string, _from: string, cb: (d: unknown[]) => void) => { cb(h2.days); return () => {} },
}))
vi.mock('../lib/repo/goals', () => ({
  subscribeToGoals: (_u: string, cb: (g: unknown[]) => void) => { cb(h2.goals); return () => {} },
}))
vi.mock('../lib/repo/weights', () => ({
  subscribeToWeights: (_u: string, cb: (w: unknown[]) => void) => { cb(h2.weights); return () => {} },
}))

import { AppRoutes } from '../routes'

const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

const csv = (days: string[]) => [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps',
  ...days.flatMap((d, i) => [
    `2025-01-${d} 10:00:00,Gym,50m,Bench Press (Barbell),1,${50 + i * 5},10`,
    `2025-01-${d} 10:00:00,Gym,50m,50/50 Hold & Press,1,10,10`,
  ]),
].join('\n')
const choose = (text: string) => {
  const file = new File([text], 'strong.csv', { type: 'text/csv' })
  file.text = () => Promise.resolve(text)
  fireEvent.change(screen.getByLabelText('Strong export file'), { target: { files: [file] } })
}

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  h.stored.clear()
  h.saveWorkouts.mockReset().mockImplementation(async (_uid: string, ws: StrengthWorkout[]) => {
    ws.forEach((w) => h.stored.set(w.id, w))
    h.notify()
  })
  h.deleteWorkouts.mockReset().mockImplementation(async (_uid: string, ids: string[]) => {
    ids.forEach((id) => h.stored.delete(id))
    h.notify()
  })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(cleanup)

it('imports, adds only new workouts next time, and can be undone', async () => {
  open('/settings/import')
  choose(csv(['01', '03']))
  await screen.findByText('2 new workouts')
  expect(screen.getByLabelText('Match Bench Press (Barbell)')).toHaveProperty('value', 'bench-press')
  click('lb')
  fireEvent.change(screen.getByLabelText('Match 50/50 Hold & Press'), { target: { value: 'incline-db-press' } })
  click('Both added up')
  h.saveWorkouts.mockRejectedValueOnce(new Error('denied'))
  click('Import 2 workouts')
  await screen.findByRole('alert')
  click('Import 2 workouts')
  await screen.findByText('2 workouts imported.')
  expect([...h.stored.values()][0]).toMatchObject({
    exercises: [{ exerciseId: 'bench-press', sets: [{ kg: 22.68, reps: 10 }] }, { exerciseId: 'incline-db-press', sets: [{ kg: 2.27, reps: 10 }] }],
  })

  choose(csv(['01', '03']))
  await screen.findByText('Nothing new to import')
  expect(screen.queryByRole('button', { name: /^Import/ })).toBeNull()

  choose(csv(['01', '03', '05']))
  await screen.findByText('1 new workout')
  click('Import 1 workout')
  await screen.findByText('1 workout imported.')
  expect(h.stored.size).toBe(3)
  // The unit, dumbbell and match choices carry over from the first import.
  expect(h.stored.get('strong-20250105-100000')).toMatchObject({
    exercises: [{ sets: [{ kg: 27.22, reps: 10 }] }, { exerciseId: 'incline-db-press', sets: [{ kg: 2.27, reps: 10 }] }],
  })

  h.stored.set('own', { ...(h.stored.get('strong-20250101-100000') as object), id: 'own' })
  h.notify()
  await waitFor(() => screen.getByRole('button', { name: 'Remove 3 imported workouts' }))
  click('Remove 3 imported workouts')
  await screen.findByText('Imported workouts removed.')
  expect([...h.stored.keys()]).toEqual(['own'])
})

it('explains when the file is something else', async () => {
  open('/settings/import')
  choose('Item,Price\nTea,2')
  expect((await screen.findByRole('alert')).textContent).toContain("doesn't look like a Strong export")
})

const seed = async () => {
  open('/settings/import')
  choose(csv(['01', '03']))
  await screen.findByText('2 new workouts')
  click('Import 2 workouts')
  await screen.findByText('2 workouts imported.')
}

it('shows food and weight beside the same weeks', async () => {
  h2.goals = [{ id: 'g', effectiveFrom: '2024-01-01', kcal: 2000, carbsPct: 40, proteinPct: 30, fatPct: 30 }]
  const day = (d: string, kcal: number) => ({ id: d, date: d, labelIds: [], totals: { kcal, p_g: 120 } })
  h2.days = [...['01', '02', '03', '04'].map((d) => day(`2025-01-${d}`, 2100)), day('2025-01-05', 300)]
  h2.weights = [{ date: '2025-01-02', kg: 70.4 }]
  await seed()
  click('Go to Train')
  fireEvent.click(screen.getAllByRole('button', { name: /^Gym/ })[0])
  click('Bench press progress')
  const food = within(screen.getByRole('region', { name: 'Food in the same weeks' }))
  const row = food.getAllByRole('row')[1].textContent
  expect(row).toContain('120 gof 150')
  expect(row).toContain('2,100of 2,000')
  expect(row).toContain('70.4')
  expect(food.getByText(/8 more weeks needed/)).toBeTruthy()
  expect(food.getByText(/\(1 so far\)/)).toBeTruthy()
})

it('opens progress from history, custom names included', async () => {
  await seed()
  click('Go to Train')
  fireEvent.click(screen.getAllByRole('button', { name: /^Gym/ })[0])
  click('Bench press progress')
  const max = within(screen.getByRole('region', { name: 'Estimated one-rep max' }))
  expect(max.getByText(/Up 6.6 kg/)).toBeTruthy() // 50 → 55 kg for 10
  fireEvent.keyDown(max.getByRole('slider'), { key: 'ArrowLeft' })
  expect(max.getByRole('slider').getAttribute('aria-valuetext')).toBe('66.7 kg, 1 Jan 2025')
  expect(screen.getByText('2 sessions')).toBeTruthy()

  click('Back to Train')
  fireEvent.click(screen.getAllByRole('button', { name: /^Gym/ })[0])
  click('50/50 Hold & Press progress')
  expect(screen.getByText('2 sessions')).toBeTruthy()
})

it('opens progress over a workout without losing it', async () => {
  await seed()
  click('Go to Train')
  click('Day C')
  click('Start workout')
  expect(screen.queryByRole('button', { name: 'Leg press progress' })).toBeNull() // never done
  click('Bench press progress')
  const sheet = within(screen.getByRole('dialog', { name: 'Bench press progress' }))
  expect(sheet.getByText('2 sessions')).toBeTruthy()
  fireEvent.click(sheet.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText(/of 17 sets/)).toBeTruthy()
})
