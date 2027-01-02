// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Timestamp } from 'firebase/firestore'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Injury } from '../types/firestore'

const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  injuries: [] as unknown[],
  listeners: new Set<(i: unknown[]) => void>(),
  history: [] as unknown[],
  saveInjury: vi.fn<(uid: string, injury: { id: string }) => Promise<void>>(),
  saveWorkout: vi.fn<(uid: string, id: string, data: object) => Promise<void>>(),
  blocked: false,
  loading: false, // the workout history
}))
const publish = (next: unknown[]) => {
  h.injuries = next
  h.listeners.forEach((cb) => cb(next))
}
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({ coachNote: () => Promise.resolve('') }))
vi.mock('../lib/repo/workouts', () => ({
  newWorkoutId: () => 'w1',
  saveWorkout: h.saveWorkout,
  deleteWorkout: vi.fn(),
  subscribeToWorkouts: (_uid: string, cb: (w: unknown[]) => void) => {
    if (!h.loading) cb(h.history)
    return () => {}
  },
}))
vi.mock('../lib/repo/injuries', () => ({
  newInjuryId: () => 'i1',
  saveInjury: h.saveInjury,
  deleteInjury: async (_uid: string, id: string) => publish((h.injuries as Injury[]).filter((i) => i.id !== id)),
  subscribeToInjuries: (_uid: string, cb: (i: unknown[]) => void, onError: (e: Error) => void) => {
    if (h.blocked) onError(new Error('denied'))
    else cb(h.injuries)
    h.listeners.add(cb)
    return () => h.listeners.delete(cb)
  },
}))

import { AppRoutes } from '../routes'

const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
const knee: Injury = { id: 'i1', area: 'knee', severity: 'bad', movements: [], startedOn: '2026-01-05' }

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  h.injuries = []
  h.history = []
  h.blocked = false
  h.loading = false
  h.listeners.clear()
  h.saveWorkout.mockReset().mockResolvedValue(undefined)
  h.saveInjury.mockReset().mockImplementation(async (_uid, injury) =>
    publish([...(h.injuries as Injury[]).filter((i) => i.id !== injury.id), injury]))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(cleanup)

it('adjusts the plan after a report, and restores it when removed', async () => {
  open('/train')
  await click('Day B')
  expect(screen.getByText('Barbell squat')).toBeTruthy()
  await click('Something hurts')
  await click('Knee')
  await click(/^Mild/)
  await click('Squatting or pushing with your legs')
  await click('Adjust my plan')
  expect(h.saveInjury).toHaveBeenCalledWith('u1', expect.objectContaining({ area: 'knee', severity: 'mild', movements: ['squat'] }))
  await click('Day B')
  expect(screen.queryByText('Barbell squat')).toBeNull()
  expect(screen.getByText('Left out for now: barbell squat.')).toBeTruthy()

  await click('Update knee')
  await click('Added by mistake')
  await click('Day B')
  expect(screen.getByText('Barbell squat')).toBeTruthy()
  expect(screen.queryByText(/Left out/)).toBeNull()
})

it('asks before each session, and starts an adjusted one', async () => {
  h.injuries = [knee]
  open('/train')
  await click('Day B')
  await click('Start workout')
  expect(screen.getByText('How is your knee today?')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Start workout' })).toHaveProperty('disabled', true)
  await click('Still there')
  await click('Start workout')
  expect(screen.getByRole('region', { name: 'Romanian deadlift' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Barbell squat' })).toBeNull()
  expect(h.saveInjury).not.toHaveBeenCalled()
})

it('marks it better from the check-in, and can take that back', async () => {
  h.injuries = [knee]
  const old = Timestamp.fromMillis(Date.now() - 5 * 86_400_000)
  h.history = [{
    id: 'w0', kind: 'strength', name: 'Gym', date: '2026-01-01', startedAt: old, finishedAt: old, planDay: 'A',
    exercises: [{ exerciseId: 'squat', name: 'Squat', sets: [{ kg: 100, reps: 8 }] }],
  }]
  open('/train')
  await click('Start workout')
  await click('All better')
  await click('Start workout')
  const squat = within(screen.getByRole('region', { name: 'Barbell squat' }))
  expect(squat.getByLabelText('Barbell squat set 1 weight in kg')).toHaveProperty('value', '70')
  expect(squat.getByText(/Easing back in after your knee/)).toBeTruthy()

  await click('Back to Train')
  await click('Knee hurts again')
  expect(h.injuries).toEqual([knee])
})

it('advises stopping when it gets worse', async () => {
  h.injuries = [{ ...knee, severity: 'mild' }]
  open('/train/check-in?day=A')
  await click('Worse')
  expect(screen.getByRole('note').textContent).toMatch(/see a professional/)
  await click("Don't train today")
  await waitFor(() => expect(screen.getByText('Up next')).toBeTruthy())
  expect(h.injuries).toEqual([{ ...knee, severity: 'bad', warning: true }])
})

it('offers no way to train through a worrying chest pain', async () => {
  h.injuries = [{ ...knee, area: 'chest' }]
  open('/train/check-in?day=B')
  await click('Worse')
  expect(screen.queryByRole('button', { name: /Train everything else|Start workout/ })).toBeNull()
  expect(screen.getByText(/Call 999/)).toBeTruthy()
})

it('changes a workout already under way', async () => {
  open('/train')
  await click('Day B')
  await click('Start workout')
  await click('Back to Train')
  await click('Something hurts')
  await click('Knee')
  await click(/^Bad/)
  await click('Adjust my plan')
  await click('Continue workout')
  expect(screen.queryByRole('region', { name: 'Barbell squat' })).toBeNull()
  expect(screen.getByRole('region', { name: 'Hammer curl' })).toBeTruthy()
})

it('keeps the form after a failed save, and says when it cannot load', async () => {
  h.saveInjury.mockRejectedValueOnce(new Error('denied'))
  open('/train/injury')
  await click('Knee')
  await click(/^Mild/)
  await click('Adjust my plan')
  expect(screen.getByRole('alert').textContent).toMatch(/Try again/)
  await click('Adjust my plan')
  expect(h.injuries).toHaveLength(1)

  cleanup()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.blocked = true
  open('/train')
  expect(screen.getByRole('alert').textContent).toMatch(/isn't adjusted/)
  expect(screen.getByRole('button', { name: 'Start workout' })).toHaveProperty('disabled', false)
})

it('takes exercises out of a workout under way when it hurts again, and puts them back after a mistake', async () => {
  const old = Timestamp.fromMillis(Date.now() - 5 * 86_400_000)
  h.injuries = [{ ...knee, betterAt: Timestamp.fromMillis(Date.now() - 86_400_000) }]
  h.history = [{
    id: 'w0', kind: 'strength', name: 'Gym', date: '2026-01-01', startedAt: old, finishedAt: old, planDay: 'A',
    exercises: [{ exerciseId: 'squat', name: 'Squat', sets: [{ kg: 100, reps: 8 }] }],
  }]
  open('/train')
  await click('Start workout')
  expect(screen.getByRole('region', { name: 'Barbell squat' })).toBeTruthy()
  await click('Back to Train')
  await click('Knee hurts again')
  await click('Continue workout')
  expect(screen.queryByRole('region', { name: 'Barbell squat' })).toBeNull()

  await click('Back to Train')
  await click('Update knee')
  await click('Added by mistake')
  await click('Continue workout')
  expect(screen.getByRole('region', { name: 'Barbell squat' })).toBeTruthy()
})

it('has changed the workout even if the app closes while saving', async () => {
  open('/train')
  await click('Day B')
  await click('Start workout')
  await click('Back to Train')
  await click('Something hurts')
  await click('Knee')
  await click(/^Bad/)
  h.saveInjury.mockImplementation(() => new Promise(() => {}))
  await click('Adjust my plan')
  cleanup()
  open('/train/session')
  expect(screen.queryByRole('region', { name: 'Barbell squat' })).toBeNull()
})

it('stops a workout under way for a worrying chest pain, but saves what was done', async () => {
  open('/train')
  await click('Start workout')
  fireEvent.change(screen.getByLabelText('Lat pulldown set 1 weight in kg'), { target: { value: '50' } })
  await click('Lat pulldown set 1 done')
  await click('Back to Train')
  await click('Something hurts')
  await click('Chest')
  await click('Yes, at least one')
  await click('Adjust my plan')
  await click('Save or discard workout')
  expect(screen.getByText(/Call 999/)).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Lat pulldown' })).toBeNull()
  await click('Save what I did')
  expect(h.saveWorkout).toHaveBeenCalledWith('u1', 'w1', expect.objectContaining({
    exercises: [expect.objectContaining({ exerciseId: 'lat-pulldown', sets: [{ kg: 50, reps: 8 }] })],
  }))
})

it('updates an area that already hurts instead of adding it twice', async () => {
  h.injuries = [{ ...knee, id: 'i0', severity: 'mild' }]
  open('/train')
  await click('Something hurts')
  await click('Knee')
  expect(screen.getByRole('button', { name: /^Mild/ }).getAttribute('aria-pressed')).toBe('true')
  await click(/^Bad/)
  await click('Save changes')
  expect(h.injuries).toEqual([{ ...knee, id: 'i0' }])
})

it('waits for past workouts before changing anything', () => {
  h.injuries = [knee]
  h.loading = true
  open('/train/injury?id=i1')
  for (const name of ["It's better", 'Save changes', 'Added by mistake']) {
    expect(screen.getByRole('button', { name })).toHaveProperty('disabled', true)
  }
})

it('reopens an area still easing back in instead of adding it twice', async () => {
  const old = Timestamp.fromMillis(Date.now() - 5 * 86_400_000)
  h.injuries = [{ ...knee, id: 'i0', betterAt: Timestamp.fromMillis(Date.now() - 86_400_000) }]
  h.history = [{
    id: 'w0', kind: 'strength', name: 'Gym', date: '2026-01-01', startedAt: old, finishedAt: old, planDay: 'A',
    exercises: [{ exerciseId: 'squat', name: 'Squat', sets: [{ kg: 100, reps: 8 }] }],
  }]
  open('/train')
  await click('Something hurts')
  await click('Knee')
  expect(screen.queryByRole('button', { name: "It's better" })).toBeNull()
  await click('Adjust my plan')
  expect(h.injuries).toEqual([{ ...knee, id: 'i0' }])
})
