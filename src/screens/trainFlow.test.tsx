// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  saveWorkout: vi.fn<(uid: string, id: string, data: object) => Promise<void>>(),
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({}))
vi.mock('../lib/repo/workouts', () => ({
  newWorkoutId: () => 'w1',
  saveWorkout: h.saveWorkout,
  deleteWorkout: vi.fn(),
  subscribeToWorkouts: (_uid: string, cb: (w: unknown[]) => void) => {
    cb([])
    return () => {}
  },
}))

import { AppRoutes } from '../routes'

const open = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  h.saveWorkout.mockReset()
  h.saveWorkout.mockResolvedValue(undefined)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(cleanup)

it('logs a workout, survives closing the app, and saves only ticked sets', async () => {
  open('/train')
  click('Start workout')
  type('Lat pulldown set 1 weight in kg', '50')
  expect(screen.getByLabelText('Lat pulldown set 3 weight in kg')).toHaveProperty('value', '50')
  click('Lat pulldown set 1 done')
  expect(screen.getByRole('timer').textContent).toContain('2:00')

  cleanup()
  open('/train')
  click('Continue workout')
  expect(screen.getByText('1 of 16 sets')).toBeTruthy()

  h.saveWorkout.mockRejectedValueOnce(new Error('denied'))
  click('Finish')
  await screen.findByRole('alert')
  click('Finish')
  await screen.findByText('Up next')
  expect(h.saveWorkout).toHaveBeenLastCalledWith('u1', 'w1', expect.objectContaining({
    kind: 'strength',
    planDay: 'A',
    exercises: [{ exerciseId: 'lat-pulldown', name: 'Lat pulldown', sets: [{ kg: 50, reps: 8 }] }],
  }))
})

it('swaps a busy machine and adds an exercise by name', () => {
  open('/train')
  click('Start workout')
  type('Swap Lat pulldown', 'pull-up')
  expect(screen.getByRole('region', { name: 'Pull-up' })).toBeTruthy()
  type('Add an exercise', 'Hip thrust')
  click('Add')
  expect(within(screen.getByRole('region', { name: 'Hip thrust' })).getAllByRole('spinbutton')).toHaveLength(6)
})

it('logs a swim', async () => {
  open('/train/cardio')
  type('Minutes', '30')
  click('Save')
  await waitFor(() =>
    expect(h.saveWorkout).toHaveBeenCalledWith('u1', 'w1', expect.objectContaining({
      kind: 'cardio', name: 'Swim', minutes: 30,
    })),
  )
})

it('shows a cue for each set and opens the full guide', async () => {
  open('/train')
  click('Start workout')
  const card = within(screen.getByRole('region', { name: 'Lat pulldown' }))
  expect(card.getByRole('button', { name: /^Set-up:/ })).toBeTruthy()
  type('Lat pulldown set 1 weight in kg', '50')
  click('Lat pulldown set 1 done')
  fireEvent.click(card.getByRole('button', { name: /^Grip:/ }))

  const guide = within(screen.getByRole('dialog', { name: 'How to do Lat pulldown' }))
  expect(guide.getByRole('img', { name: /start and halfway/ })).toBeTruthy()
  const closeButton = guide.getByRole('button', { name: 'Close' })
  fireEvent.click(closeButton)
  fireEvent.click(closeButton) // a double tap must not leave the workout
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByLabelText('Lat pulldown set 1 weight in kg')).toHaveProperty('value', '50')
})

it('shows cues without a picture when none passed the check, and nothing for custom exercises', () => {
  open('/train')
  click('Start workout')
  type('Swap Lateral raise', 'cable-lateral-raise')
  fireEvent.click(within(screen.getByRole('region', { name: 'Cable lateral raise' })).getByRole('button', { name: /See how/ }))
  expect(within(screen.getByRole('dialog')).queryByRole('img')).toBeNull()
  expect(screen.getByText(/No picture yet/)).toBeTruthy()

  type('Add an exercise', 'Hip thrust')
  click('Add')
  expect(within(screen.getByRole('region', { name: 'Hip thrust' })).queryByRole('button', { name: /See how/ })).toBeNull()
})
