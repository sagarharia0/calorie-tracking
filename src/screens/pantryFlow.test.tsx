// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Meal, PantryItem } from '../types/firestore'
import type { PurchasePlan } from '../lib/pantry/purchase'

// A tiny in-memory stand-in for Firestore, so the whole flow can run.
const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  items: [] as unknown[],
  library: [] as unknown[],
  saved: Promise.resolve(),
  notify: () => {},
  photos: [] as { blob: Blob }[],
  readPurchase: vi.fn(),
  addMeal: vi.fn(),
  deleteMeal: vi.fn(),
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, diet: 'vegetarian' }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({ readPurchase: h.readPurchase }))
vi.mock('../lib/openfoodfacts', () => ({ searchProducts: async () => [] }))
vi.mock('../lib/pantry/photos', () => ({
  nextShared: async () => h.photos.slice(0, 1),
  forgetPhotos: async (done: { blob: Blob }[]) => { h.photos = h.photos.filter((p) => !done.includes(p)) },
  toJpegs: async (p: Blob[]) => p.map(() => 'jpeg'),
}))
vi.mock('../lib/repo/foods', () => ({
  bumpFoodUse: vi.fn(async () => {}),
  newFoodId: () => 'food1',
  listFoods: async () => h.library,
  subscribeToFoods: (_: string, cb: (f: unknown[]) => void) => { cb(h.library); return () => {} },
}))
vi.mock('../lib/repo/meals', () => ({ addMeal: h.addMeal, deleteMeal: h.deleteMeal }))
vi.mock('../lib/repo/pantry', () => ({
  savePurchase: async (_: string, plan: PurchasePlan) => {
    h.items = plan.items.map((i, n) => ({ ...i.item, id: `i${n}` }))
    await h.saved
  },
  removeItem: vi.fn(),
  subscribeToPantry: (_: string, cb: (i: unknown[]) => void) => {
    h.notify = () => cb((h.items as PantryItem[]).filter((i) => i.left > 0))
    h.notify()
    return () => {}
  },
}))

import { resetRead } from '../lib/pantry/readPhotos'
import { AppRoutes } from '../routes'

const product = {
  name: 'Veggie Pie', packs: 1, packSize: 400, unit: 'g', sizeEstimated: false, portion: 250,
  suits: ['vegetarian'], per100g: { kcal: 200, c_g: 20, p_g: 5, f_g: 10 },
}
const open = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const takeStock = (meal: Pick<Meal, 'items'>, sign: number) =>
  act(() => {
    h.items = (h.items as PantryItem[]).map((i) => ({
      ...i, left: i.left + sign * (meal.items.find((m) => m.pantryId === i.id)?.amount ?? 0),
    }))
    h.notify()
  })

beforeEach(() => {
  vi.clearAllMocks()
  h.items = []
  h.photos = []
  h.library = []
  h.saved = Promise.resolve()
  resetRead()
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  h.readPurchase.mockResolvedValue({ products: [product] })
  h.addMeal.mockImplementation(async (_u: string, _d: string, meal: Meal) => { takeStock(meal, -1); return 'm1' })
  h.deleteMeal.mockImplementation(async (_u: string, _d: string, _id: string, meal: Meal) => takeStock(meal, 1))
})
afterEach(cleanup)

it('share, confirm, eat half, eat the rest, and undo', async () => {
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  await screen.findByDisplayValue('Veggie Pie')
  expect(screen.getByText('Estimated nutrition')).toBeTruthy()
  expect(h.readPurchase).toHaveBeenCalledTimes(1)
  expect(h.items).toEqual([]) // nothing saved before confirming

  click('Save 1 item')
  await screen.findByText(/400 g left/)
  click('Other amount')
  click('Half · 200 g')
  await screen.findByText(/200 g left of 400/)
  expect(h.addMeal).toHaveBeenLastCalledWith('u1', expect.any(String), expect.objectContaining({
    kcal: 400, items: [expect.objectContaining({ pantryId: 'i0', amount: 200 })],
  }))

  await screen.findByText(/200 g added to/)
  click('I ate the rest · 200 g')
  await screen.findByText(/Nothing here yet/)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', false))
  click('Undo')
  await screen.findByText(/200 g left of 400/)
})

it('keeps an unchecked list when the app closes, and saves corrections', async () => {
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  fireEvent.change(await screen.findByLabelText('How many'), { target: { value: '3' } })

  cleanup()
  open('/whats-in')
  click('Finish checking 1 item')
  expect(screen.getByLabelText('How many')).toHaveProperty('value', '3')
  click('Save 1 item')
  await screen.findByText(/1200 g left/)
  expect(screen.getByRole('button', { name: 'Add from a photo' })).toBeTruthy()
})

it('can try again when a photo could not be read', async () => {
  h.readPurchase.mockRejectedValueOnce(new Error('No luck'))
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  expect((await screen.findByRole('alert')).textContent).toBe('No luck')
  click('Try again')
  await screen.findByDisplayValue('Veggie Pie')
})

it('says so when a shared photo is missing', async () => {
  open('/whats-in/add?shared')
  expect((await screen.findByRole('alert')).textContent).toContain("didn't arrive")
})

it('is not offered again when the app closes while saving, but is if the save is rejected', async () => {
  let reject: (e: Error) => void = () => {}
  h.saved = new Promise((_, r) => { reject = r })
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  await screen.findByDisplayValue('Veggie Pie')
  click('Save 1 item')
  await waitFor(() => expect(h.items).toHaveLength(1))
  expect(screen.getByRole('status').textContent).toBe('Saving…')

  cleanup()
  open('/whats-in')
  expect(screen.getByRole('button', { name: 'Add from a photo' })).toBeTruthy()
  await act(async () => reject(new Error('denied')))
  click('Finish checking 1 item')
  expect(screen.getByDisplayValue('Veggie Pie')).toBeTruthy()
})

it('shows a second photo that finishes after its screen was closed', async () => {
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  await screen.findByDisplayValue('Veggie Pie')
  let finish: (r: object) => void = () => {}
  h.readPurchase.mockReturnValueOnce(new Promise((r) => { finish = r }))
  fireEvent.change(screen.getByLabelText(/Add another photo/), { target: { files: [new File(['y'], 'y.png')] } })
  await waitFor(() => expect(h.readPurchase).toHaveBeenCalledTimes(2))

  cleanup()
  open('/whats-in')
  click('Reading your photo…')
  expect(screen.getByRole('button', { name: 'Save 1 item' })).toHaveProperty('disabled', true)
  await act(async () => finish({ products: [{ ...product, name: 'Soup' }] }))
  await screen.findByDisplayValue('Soup')
  click('Save 2 items')
  await waitFor(() => expect(h.items).toHaveLength(2))
})

it('"Wrong match" drops a saved food with the same name', async () => {
  h.library = [{
    id: 'old', name: 'Veggie Pie', per100g: { kcal: 99, c_g: 1, p_g: 1, f_g: 1 }, kind: 'ingredient',
    source: 'manual', useCount: 1, lastUsedAt: { toMillis: () => 1 },
  }]
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  await screen.findByText('Saved food: Veggie Pie')
  click('Wrong match')
  expect(screen.queryByText('Saved food: Veggie Pie')).toBeNull()
  expect(screen.getByText(/^200 kcal/)).toBeTruthy()
  click('Save 1 item')
  await waitFor(() => expect(h.items).toMatchObject([{ foodId: 'food1' }]))
})

it('keeps a shared photo until it is read, then reads the next one', async () => {
  h.photos = [{ blob: new Blob(['x']) }, { blob: new Blob(['y']) }]
  h.readPurchase.mockRejectedValueOnce(new Error('No luck'))
  open('/whats-in/add?shared')
  await screen.findByText('No luck')
  expect(h.photos).toHaveLength(2)

  // The app is closed, losing everything in memory, then opened again.
  cleanup()
  resetRead()
  open('/whats-in')
  click(await screen.findByText(/Finish checking 2 items/).then((b) => b.textContent!))
  expect(h.photos).toEqual([])
})

it('does not vouch for the diet of a renamed product', async () => {
  h.photos = [{ blob: new Blob(['x']) }]
  open('/whats-in/add?shared')
  fireEvent.change(await screen.findByDisplayValue('Veggie Pie'), { target: { value: 'Pork Pie' } })
  click('Save 1 item')
  await waitFor(() => expect(h.items).toMatchObject([{ name: 'Pork Pie', suits: [] }]))
})
