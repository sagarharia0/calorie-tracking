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
  notify: () => {},
  photos: [] as Blob[],
  readPurchase: vi.fn(),
  addMeal: vi.fn(),
  deleteMeal: vi.fn(),
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, diet: 'vegetarian' }) }))
vi.mock('../lib/firebase', () => ({}))
vi.mock('../lib/cloud', () => ({ readPurchase: h.readPurchase }))
vi.mock('../lib/openfoodfacts', () => ({ searchProducts: async () => [] }))
vi.mock('../lib/pantry/photos', () => ({
  takeSharedPhotos: async () => h.photos.splice(0),
  toJpegs: async (p: Blob[]) => p.map(() => 'jpeg'),
}))
vi.mock('../lib/repo/foods', () => ({
  bumpFoodUse: vi.fn(async () => {}),
  newFoodId: () => 'food1',
  listFoods: async () => [],
  subscribeToFoods: (_: string, cb: (f: unknown[]) => void) => { cb([]); return () => {} },
}))
vi.mock('../lib/repo/meals', () => ({ addMeal: h.addMeal, deleteMeal: h.deleteMeal }))
vi.mock('../lib/repo/pantry', () => ({
  savePurchase: async (_: string, plan: PurchasePlan) => {
    h.items = plan.items.map((i, n) => ({ ...i, id: `i${n}` }))
  },
  removeItem: vi.fn(),
  subscribeToPantry: (_: string, cb: (i: unknown[]) => void) => {
    h.notify = () => cb((h.items as PantryItem[]).filter((i) => i.left > 0))
    h.notify()
    return () => {}
  },
}))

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
  h.photos = [new Blob(['x'])]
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
  h.photos = [new Blob(['x'])]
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
  h.photos = [new Blob(['x'])]
  open('/whats-in/add?shared')
  expect((await screen.findByRole('alert')).textContent).toBe('No luck')
  click('Try again')
  await screen.findByDisplayValue('Veggie Pie')
})

it('says so when a shared photo is missing', async () => {
  open('/whats-in/add?shared')
  expect((await screen.findByRole('alert')).textContent).toContain("didn't arrive")
})
