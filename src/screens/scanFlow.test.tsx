// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Timestamp } from 'firebase/firestore'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Food } from '../types/firestore'

const h = vi.hoisted(() => ({
  user: { uid: 'u1' },
  library: [] as unknown[],
  addFood: vi.fn(async () => 'new'),
  bumpFoodUse: vi.fn(async () => {}),
  addMeal: vi.fn(async () => 'm1'),
}))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user }) }))
vi.mock('../lib/repo/foods', () => ({
  addFood: h.addFood,
  bumpFoodUse: h.bumpFoodUse,
  newFoodId: () => 'new',
  listFoods: async () => h.library,
  subscribeToFoods: (_uid: string, cb: (f: unknown[]) => void) => {
    cb(h.library)
    return () => {}
  },
  markFoodAsGood: vi.fn(),
  unmarkFoodAsGood: vi.fn(),
}))
vi.mock('../lib/repo/meals', () => ({
  addMeal: h.addMeal, getMeal: vi.fn(), updateMeal: vi.fn(), deleteMeal: vi.fn(),
}))

import AddMeal from './AddMeal'
import Scanner from './Scanner'

const saved: Food = {
  id: 'saved', name: 'Fage Yoghurt', barcode: '5201054000000',
  per100g: { kcal: 54, c_g: 3, p_g: 10.3, f_g: 0 },
  defaultServing: { qty: 170, unit: 'g' },
  kind: 'ingredient', source: 'barcode', useCount: 1, lastUsedAt: Timestamp.fromMillis(1),
}
const fetchMock = vi.fn(async () => ({
  ok: true,
  json: async () => ({
    status: 1,
    product: {
      product_name: 'Yoghurt', brands: 'Fage', serving_size: '170 g',
      nutriments: { 'energy-kcal_100g': 54, carbohydrates_100g: 3, proteins_100g: 10.3, fat_100g: 0 },
    },
  }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  window.BarcodeDetector = class {
    async detect() {
      return [{ rawValue: '5201054000000', format: 'ean_13' }]
    }
  }
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [] }) },
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
})
afterEach(cleanup)

async function scanToForm() {
  render(
    <MemoryRouter initialEntries={['/scan']}>
      <Routes>
        <Route path="/scan" element={<Scanner />} />
        <Route path="/day/:date/add" element={<AddMeal />} />
        <Route path="/" element={<p>home</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByText(/Fage Yoghurt/)
  fireEvent.click(screen.getByRole('button', { name: /done/i }))
  await screen.findByDisplayValue('Fage Yoghurt')
}
async function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('home')
}

it('re-scanning a saved food reuses it', async () => {
  h.library = [saved]
  await scanToForm()
  await save()
  expect(fetchMock).not.toHaveBeenCalled()
  expect(h.addFood).not.toHaveBeenCalled()
  expect(h.bumpFoodUse).toHaveBeenCalledWith('u1', 'saved', {})
  expect(h.addMeal).toHaveBeenCalledWith('u1', expect.any(String), expect.objectContaining({
    kcal: 92, items: [expect.objectContaining({ foodId: 'saved', amount: 170 })],
  }))
})

it('correcting a re-scanned food updates the saved one', async () => {
  h.library = [saved]
  await scanToForm()
  fireEvent.change(screen.getByDisplayValue('92'), { target: { value: '170' } })
  await save()
  expect(h.addFood).not.toHaveBeenCalled()
  expect(h.bumpFoodUse).toHaveBeenCalledWith('u1', 'saved', {
    per100g: expect.objectContaining({ kcal: 100 }),
  })
})

it('a first scan looks the product up and saves it once', async () => {
  h.library = []
  await scanToForm()
  await save()
  await waitFor(() => expect(h.addFood).toHaveBeenCalledTimes(1))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(h.bumpFoodUse).not.toHaveBeenCalled()
})
