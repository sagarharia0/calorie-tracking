// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { BrowserRouter, MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  saveWorkout: vi.fn<(uid: string, id: string, data: object) => Promise<void>>(),
  coachNote: vi.fn<(facts: string[]) => Promise<string>>(),
  history: [] as unknown[],
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({ coachNote: h.coachNote }))
vi.mock('../lib/repo/injuries', () => ({
  subscribeToInjuries: (_uid: string, cb: (i: unknown[]) => void) => {
    cb([])
    return () => {}
  },
}))
vi.mock('../lib/repo/workouts', () => ({
  newWorkoutId: () => 'w1',
  saveWorkout: h.saveWorkout,
  deleteWorkout: vi.fn(),
  subscribeToWorkouts: (_uid: string, cb: (w: unknown[]) => void) => {
    cb(h.history)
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
  h.coachNote.mockReset().mockResolvedValue('Good work.')
  h.history = []
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
const wait = (sec: number) => act(() => vi.advanceTimersByTime(sec * 1000))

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
  expect(screen.getByText('1 of 18 sets')).toBeTruthy()

  h.saveWorkout.mockRejectedValueOnce(new Error('denied'))
  click('Finish')
  await screen.findByRole('alert')
  click('Finish')
  await screen.findByText('Up next')
  expect(h.saveWorkout).toHaveBeenLastCalledWith('u1', 'w1', expect.objectContaining({
    kind: 'strength',
    planDay: 'A',
    plannedSets: 18,
    exercises: [{ exerciseId: 'lat-pulldown', name: 'Lat pulldown', sets: [{ kg: 50, reps: 8 }], plannedSets: 3 }],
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

it('paces a set, then logs it and starts the rest', () => {
  vi.useFakeTimers()
  open('/train')
  click('Start workout')
  type('Lat pulldown set 1 weight in kg', '50')
  type('Lat pulldown set 1 reps', '2')
  click('Pace Lat pulldown')
  click('Start')
  wait(5.5)
  expect(screen.getByTestId('cue').textContent).toBe('In')
  wait(2)
  expect(screen.getByTestId('cue').textContent).toBe('Out')
  expect(screen.getByTestId('move').textContent).toBe('Pull down')
  wait(12)
  click('Log set')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('1 of 18 sets')).toBeTruthy()

  expect(screen.getByRole('timer')).toBeTruthy()
  click('Breathe')
  expect(screen.getByText('In')).toBeTruthy()
  wait(5)
  expect(screen.getByText('Out')).toBeTruthy()
})

it('logs one set when Log set is double tapped', async () => {
  // A real browser goes back a moment later, so the button is still there.
  window.history.replaceState(null, '', '/train')
  render(<BrowserRouter><AppRoutes /></BrowserRouter>)
  click('Start workout')
  type('Lat pulldown set 1 weight in kg', '50')
  type('Lat pulldown set 1 reps', '1')
  click('Pace Lat pulldown')
  vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  click('Start')
  wait(12)
  vi.useRealTimers()
  const log = screen.getByRole('button', { name: 'Log set' })
  fireEvent.click(log)
  fireEvent.click(log)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText('1 of 18 sets')).toBeTruthy()
  expect(window.location.pathname).toBe('/train/session')
})

it('lets you slow the pacer down, and remembers it', () => {
  vi.useFakeTimers()
  open('/train')
  click('Start workout')
  type('Lat pulldown set 1 reps', '1')
  click('Pace Lat pulldown')
  click('Ease up longer')
  click('Ease up longer')
  expect(screen.getByLabelText('Ease up seconds').textContent).toBe('5s')
  click('Start')
  wait(13.5) // 5 countdown, 2 breath, 1 pull, 1 pause, then 5 easing up
  expect(screen.getByTestId('move').textContent).toBe('Ease up')
  wait(1)
  expect(screen.getByText('Set done')).toBeTruthy()
  click('Close')

  click('Pace Incline dumbbell press')
  expect(screen.getByLabelText('Lower seconds').textContent).toBe('3s')
  click('Pause longer')
  click('Use these times everywhere')
  click('Close')
  click('Pace Chest-supported row')
  expect(screen.getByLabelText('Pause seconds').textContent).toBe('2s')
})

it('stopping the pacer logs nothing, and a missing weight is asked for', () => {
  vi.useFakeTimers()
  open('/train')
  click('Start workout')
  type('Lat pulldown set 1 reps', '1')
  click('Pace Lat pulldown')
  click('Start')
  wait(6)
  click('Stop')
  expect(screen.getByText('0 of 18 sets')).toBeTruthy()

  click('Pace Lat pulldown')
  click('Start')
  wait(12)
  expect(screen.getByText(/add your weight/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Log set' })).toBeNull()
})

it('paces both sides of a one-sided exercise before logging', () => {
  vi.useFakeTimers()
  open('/train')
  click('Start workout')
  type('Swap Lateral raise', 'cable-lateral-raise')
  type('Cable lateral raise set 1 weight in kg', '5')
  type('Cable lateral raise set 1 reps', '1')
  click('Pace Cable lateral raise')
  click('Start')
  wait(12)
  expect(screen.queryByRole('button', { name: 'Log set' })).toBeNull()
  click('Start side 2')
  wait(12)
  expect(screen.getByRole('button', { name: 'Log set' })).toBeTruthy()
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

it('asks about effort after the last set, then scores the workout', async () => {
  open('/train')
  click('Start workout')
  type('Lat pulldown set 1 weight in kg', '50')
  click('Lat pulldown set 1 done')
  click('Lat pulldown set 2 done')
  expect(screen.queryByText('How many more could you have done?')).toBeNull()
  click('Lat pulldown set 3 done')
  click('1–2')
  click('Incline dumbbell press hurts')
  expect(screen.getByText(/won't count against you/)).toBeTruthy()

  h.saveWorkout.mockImplementation(async (_uid, id, data) => {
    h.history = [{ ...data, id }]
  })
  click('Finish')
  const coach = within(await screen.findByRole('region', { name: 'Coach' }))
  expect(coach.getByText('3 of 13 planned sets done.')).toBeTruthy()
  expect(coach.getByText(/stopped because it hurt/)).toBeTruthy()
  expect(await coach.findByText('Good work.')).toBeTruthy()
  expect(h.coachNote.mock.calls[0][0].join(' ')).not.toMatch(/hurt/)

  cleanup()
  open('/train') // the note is remembered, not paid for again
  expect(await screen.findByText('Good work.')).toBeTruthy()
  expect(h.coachNote).toHaveBeenCalledTimes(1)

  click(/Trends and plan check/)
  expect(screen.getByText('Sets a week for each muscle')).toBeTruthy()
})

it('still shows the score without signal, and gives easy days none', async () => {
  h.coachNote.mockRejectedValue(new Error('offline'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  open('/train')
  click('Start workout')
  click('Taking it easy today')
  type('Lat pulldown set 1 weight in kg', '20')
  click('Lat pulldown set 1 done')
  h.saveWorkout.mockImplementation(async (_uid, id, data) => {
    h.history = [{ ...data, id }]
  })
  click('Finish')
  expect(await screen.findByText(/Easy day done/)).toBeTruthy()
  expect(h.coachNote).not.toHaveBeenCalled()

  cleanup()
  const [easy] = h.history as { exercises: object[] }[]
  h.history = [{ ...easy, easy: undefined, exercises: [{ ...easy.exercises[0], repsLeft: '1-2' }] }]
  open('/train')
  expect(screen.getByText('1 of 18 planned sets done.')).toBeTruthy()
})

it('can finish when something hurts before the first set, and keeps it through a swap', async () => {
  open('/train')
  click('Start workout')
  expect(screen.getByRole('button', { name: 'Finish' })).toHaveProperty('disabled', true)
  click('Lat pulldown hurts')
  type('Swap Lat pulldown', 'pull-up')
  expect(screen.getByRole('region', { name: 'Pull-up' })).toBeTruthy()
  click('Finish')
  await screen.findByText('Up next')
  expect(h.saveWorkout).toHaveBeenCalledWith('u1', 'w1', expect.objectContaining({
    exercises: [{ exerciseId: 'lat-pulldown', name: 'Lat pulldown', sets: [], hurt: true }],
  }))
})

it('keeps a note that arrives after leaving the screen', async () => {
  let answer: (note: string) => void = () => {}
  h.coachNote.mockImplementation(() => new Promise((r) => { answer = r }))
  const { Timestamp } = await import('firebase/firestore')
  const { todayKey } = await import('../lib/dateKey')
  h.history = [{
    id: 'w0', kind: 'strength', name: 'Gym', date: todayKey(), startedAt: Timestamp.now(), finishedAt: Timestamp.now(), plannedSets: 1,
    exercises: [{ exerciseId: 'squat', name: 'Squat', sets: [{ kg: 60, reps: 8 }], plannedSets: 1, repsLeft: '1-2' }],
  }]
  open('/train')
  cleanup()
  open('/train') // back before it's answered: still one request
  cleanup()
  await act(async () => answer('Strong start.'))
  open('/train')
  expect(await screen.findByText('Strong start.')).toBeTruthy()
  expect(h.coachNote).toHaveBeenCalledTimes(1)
})
