/// <reference types="node" />
import { Timestamp } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanPurchase } from '../../../functions/src/cleanPurchase'
import type { Food, MealItem, PantryItem } from '../../types/firestore'
import type { ReadProduct } from '../cloud'
import { searchProducts, type OffHit } from '../openfoodfacts'
import { eatNext, mealFor, nextPortion, stockChanges } from './eating'
import { forgetPhotos, nextShared, slices, toJpegs } from './photos'
import { bestMatch, isComplete, matchProducts, planPurchase, type Row } from './purchase'

const per100g = { kcal: 100, c_g: 10, p_g: 5, f_g: 1 }
const now = Timestamp.fromMillis(1)
const food = (id: string, name: string, over: Partial<Food> = {}): Food => ({
  id, name, per100g, kind: 'ingredient', source: 'manual', useCount: 1, lastUsedAt: now, ...over,
})
const product = (name: string, over: Partial<ReadProduct> = {}): ReadProduct => ({
  name, packs: 2, packSize: 400, unit: 'g', sizeEstimated: false, portion: 200,
  suits: ['vegetarian'], per100g: { kcal: 250, c_g: 1, p_g: 1, f_g: 1 }, ...over,
})
const hit = (name: string, barcode = '1'): OffHit => ({ name, barcode, per100g })
const item = (over: Partial<PantryItem> = {}): PantryItem => ({
  id: 'i1', name: 'Pie', foodId: 'f1', per100g, bought: 400, left: 400, packSize: 400, portion: 150,
  unit: 'g', suits: [], boughtOn: '2026-01-01', addedAt: now, ...over,
})
let n = 0
const plan = (rows: Row[], library: Food[] = []) =>
  planPurchase(rows, library, () => `new${++n}`, now)

afterEach(() => vi.unstubAllGlobals())

describe('matching', () => {
  it.each([
    ['Fage Total 0% Greek Yoghurt', 'Fage total 0% Greek yogurt', true],
    ['Fage Total 0% Greek Yoghurt', 'Fage Total 5% Greek Yoghurt', false],
    ['Tesco Bread', 'Tesco Finest Tiger Bread', false],
    ['Tesco Semi Skimmed Milk', 'Tesco Skimmed Milk', false],
    ['Tesco Greek Yogurt', 'Tesco Light Greek Yogurt', false],
    ['Mac and Cheese', 'Mac & Cheese', true],
    ['Bananas', 'Organic Fairtrade Bananas', false],
  ])('%s and %s: %s', (a, b, same) => expect(!!bestMatch(a, [hit(b)])).toBe(same))

  it('tries saved foods, then Open Food Facts, then the estimate', async () => {
    const library = [food('a', 'Fage Yoghurt'), food('b', 'Old Name', { barcode: '77' })]
    const search = vi.fn(async (name: string) => {
      if (name === 'Oat Bar') return [hit('Oat Bar', '77')]
      if (name === 'Bean Soup') return [hit('Bean Soup', '88')]
      throw new Error('offline')
    })
    const rows = await matchProducts(
      [product('Fage 0%', { savedName: 'Fage Yoghurt' }), product('Oat Bar'), product('Bean Soup'), product('Pie')],
      '2026-01-01',
      library,
      search,
    )
    expect(rows.map((r) => r.source)).toEqual([
      { kind: 'saved', foodId: 'a' },
      { kind: 'saved', foodId: 'b' },
      { kind: 'off', name: 'Bean Soup', barcode: '88' },
      { kind: 'estimate' },
    ])
    expect(search).toHaveBeenCalledTimes(3)
    expect(rows[3].nutrition.kcal).toBe('250')
  })

  it('searches with plain words and drops products with missing nutrition', async () => {
    const nutriments = { 'energy-kcal_100g': 90, carbohydrates_100g: 20, proteins_100g: 1, fat_100g: 0 }
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      url,
      json: async () => ({
        hits: [
          { code: '1', product_name: 'Bananas', brands: ['xx:big-shop'], nutriments },
          { code: '2', product_name: 'Big Shop Bananas', brands: ['xx:Big Shop'], nutriments },
          { code: '3', product_name: 'Bananas', nutriments: {} },
        ],
      }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    expect((await searchProducts('Bananas (5"')).map((h) => h.name)).toEqual(['big shop Bananas', 'Big Shop Bananas'])
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('q')).toBe(
      '(bananas OR 5) countries:"en:united-kingdom"',
    )
  })
})

describe('planning a purchase', () => {
  const rowsFor = (...p: ReadProduct[]) => matchProducts(p, '2026-01-01', [], async () => [])

  it('adds an estimated food once, however many rows use it', async () => {
    const { foods, items } = plan(await rowsFor(product('Pie', { pricePence: 350 }), product('pie')))
    expect(foods).toHaveLength(1)
    expect(foods[0].food).toMatchObject({ name: 'Pie', estimated: true, source: 'llm-suggested' })
    expect(items).toMatchObject([
      { item: { foodId: foods[0].id, bought: 800, left: 800, packSize: 400, pricePence: 350, estimated: true } },
      { item: { foodId: foods[0].id } },
    ])
  })

  it('reuses a saved food, and corrects it only when numbers were typed in', async () => {
    const library = [food('a', 'Pie', { estimated: true })]
    const [row] = await matchProducts([product('Pie')], '2026-01-01', library, async () => [])
    expect(plan([row], library)).toMatchObject({ foods: [], corrections: [], items: [{ item: { foodId: 'a', estimated: true } }] })

    const edited = { ...row, edited: true, nutrition: { ...row.nutrition, kcal: '300' } }
    const p = plan([edited], library)
    expect(p.corrections).toEqual([{ id: 'a', changes: { per100g: { ...per100g, kcal: 300 }, estimated: false } }])
    expect(p.items[0].item.per100g.kcal).toBe(300)
    expect(p.items[0].item.estimated).toBeUndefined()
  })

  it('leaves a rejected saved food alone, even with the same name', async () => {
    const library = [food('a', 'Pie')]
    const [row] = await matchProducts([product('Pie')], '2026-01-01', library, async () => [])
    const wrong: Row = { ...row, source: { kind: 'estimate' }, rejected: ['a'], edited: true }
    const p = plan([wrong, { ...wrong, key: 'second' }], library)
    expect(p.foods).toHaveLength(1)
    expect(p.items.map((i) => i.item.foodId)).toEqual([p.foods[0].id, p.foods[0].id])
    expect(p.corrections.some((c) => c.id === 'a')).toBe(false)
  })

  it('gives the same item ids when a list is saved again', async () => {
    const rows = await rowsFor(product('Pie'), product('Soup'))
    expect(plan(rows).items.map((i) => i.id)).toEqual(plan(rows).items.map((i) => i.id))
    expect(new Set(plan(rows).items.map((i) => i.id)).size).toBe(2)
  })

  it('needs a name, a size and nutrition', async () => {
    const [row] = await rowsFor(product('Pie'))
    expect(isComplete(row)).toBe(true)
    for (const patch of [{ name: ' ' }, { boughtOn: '' }, { boughtOn: '2999-01-01' }, { size: '' }, { packs: '0' }, { nutrition: { ...row.nutrition, kcal: '' } }]) {
      expect(isComplete({ ...row, ...patch })).toBe(false)
    }
  })
})

describe('eating', () => {
  it('offers the usual amount, or whatever is left', () => {
    expect(nextPortion(item(), undefined)).toBe(150)
    expect(nextPortion(item(), food('f1', 'Pie', { defaultServing: { qty: 90, unit: 'g' } }))).toBe(90)
    expect(nextPortion(item(), food('f1', 'Pie', { defaultServing: { qty: 1, unit: 'serving' } }))).toBe(150)
    expect(nextPortion(item({ left: 60 }), undefined)).toBe(60)
  })

  it("uses the saved food's nutrition, or the item's own if that's gone", () => {
    const corrected = food('f1', 'Pie', { per100g: { ...per100g, kcal: 200 } })
    expect(mealFor(item(), corrected, 150, 'Lunch', now).kcal).toBe(300)
    expect(mealFor(item(), undefined, 150, 'Lunch', now)).toMatchObject({
      kcal: 150, items: [{ pantryId: 'i1', pantryAmount: 150, pantryFoodId: 'f1', foodId: 'f1', amount: 150, unit: 'g', kcal: 150 }],
    })
  })

  it('suggests the oldest item that fits the diet', () => {
    const items = [
      item({ id: 'new', boughtOn: '2026-01-05', suits: ['vegetarian'] }),
      item({ id: 'meat', boughtOn: '2026-01-01' }),
      item({ id: 'veg', boughtOn: '2026-01-02', suits: ['vegetarian'] }),
    ]
    expect(eatNext(items, 'vegetarian', '2026-01-05')?.id).toBe('veg')
    expect(eatNext(items, undefined, '2026-01-05')?.id).toBe('meat')
    expect(eatNext(items, 'vegan', '2026-01-05')).toBeUndefined()
    expect(eatNext([items[0]], undefined, '2026-01-05')).toBeUndefined()
  })

  it('works out stock changes from what a meal gained and lost', () => {
    const eaten = (pantryId: string | undefined, amount: number): MealItem => ({
      name: 'x', ...(pantryId ? { pantryId, pantryAmount: amount } : {}), amount, unit: 'g', kcal: 1, c_g: 0, p_g: 0, f_g: 0,
    })
    expect([...stockChanges([], [eaten('a', 200), eaten(undefined, 50)])]).toEqual([['a', -200]])
    expect([...stockChanges([eaten('a', 200)], [eaten('a', 150)])]).toEqual([['a', 50]])
    expect([...stockChanges([eaten('a', 200)], [eaten('a', 200)])]).toEqual([])
    expect([...stockChanges([eaten('a', 200)], [])]).toEqual([['a', 200]])
  })
})

describe('reading photos', () => {
  it('cuts long screenshots into overlapping slices that cover everything', () => {
    expect(slices(3000, 4000)).toMatchObject({ width: 1600, height: 2133, tops: [0] })
    const { height, tops, scale } = slices(1080, 9000)
    expect(scale).toBe(1)
    expect(tops[0]).toBe(0)
    expect(tops.at(-1)! + height).toBe(9000)
    tops.slice(1).forEach((top, i) => expect(tops[i] + height - top).toBeGreaterThanOrEqual(119))
  })

  it('lowers the quality of photos too large to send, then gives up before uploading', async () => {
    let chars = 0
    const qualities: number[] = []
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1600, height: 2000, close: () => {} }))
    vi.stubGlobal('document', { createElement: () => ({
      getContext: () => ({ fillRect: () => {}, drawImage: () => {} }),
      toDataURL: (_: string, quality: number) => {
        qualities.push(quality)
        return `data:,${'x'.repeat(quality > 0.8 ? chars : chars / 2)}`
      },
    }) })
    const photos = [new Blob(), new Blob()]
    chars = 5_000_000
    expect((await toJpegs(photos)).map((j) => j.length)).toEqual([2_500_000, 2_500_000])
    expect(qualities).toEqual([0.85, 0.85, 0.6, 0.6])
    chars = 10_000_000
    await expect(toJpegs(photos)).rejects.toThrow('fewer photos')
  })

  it('keeps shared photos until told to forget them, one share at a time', async () => {
    const stored = new Map(['/shared-photo/2/0', '/shared-photo/1/0', '/shared-photo/1/1'].map((k) => [k, k]))
    const caches = {
      has: async () => true,
      open: async () => ({
        keys: async () => [...stored.keys()].map((k) => ({ url: `https://macro.test${k}` })),
        match: async (k: string) => new Response(stored.get(k)),
        delete: async (k: string) => stored.delete(k),
      }),
    }
    vi.stubGlobal('window', { caches })
    vi.stubGlobal('caches', caches)
    const first = await nextShared()
    expect(first.map((p) => p.cached)).toEqual(['/shared-photo/1/0', '/shared-photo/1/1'])
    expect(await nextShared()).toHaveLength(2)
    await forgetPhotos(first)
    expect((await nextShared()).map((p) => p.cached)).toEqual(['/shared-photo/2/0'])
  })

  it("checks Claude's answer before using it", () => {
    const raw = {
      name: ' Pie ', packs: 2, pack_size: 400.4, unit: 'oz', size_estimated: false, portion: 0,
      line_price_gbp: 3.5, saved_name: 'Not saved', suits: ['vegan', 'keto'], kcal: 5000, c_g: -1, p_g: 'x', f_g: 1.26,
    }
    expect(cleanPurchase({ purchase_date: '2026-01-01', products: [raw, null, { name: '' }] }, ['Pie'])).toEqual({
      date: '2026-01-01',
      products: [{
        name: 'Pie', packs: 2, packSize: 400, unit: 'g', sizeEstimated: false, portion: 400, pricePence: 350,
        suits: ['vegan'], per100g: { kcal: 900, c_g: 0, p_g: 0, f_g: 1.3 },
      }],
    })
    expect(cleanPurchase('nonsense', [])).toEqual({ products: [] })
  })
})

describe('share menu', () => {
  type FetchEvent = { request: Request; respondWith: (r: Promise<Response>) => void }
  async function post(path: string, body?: FormData) {
    let onFetch: (e: FetchEvent) => void = () => {}
    const stored = new Map<string, Response>()
    const self = {
      location: { href: 'https://macro.test/sw.js' },
      addEventListener: (_: string, fn: typeof onFetch) => { onFetch = fn },
    }
    const caches = {
      delete: async () => stored.clear(),
      open: async () => ({ put: async (k: string, r: Response) => void stored.set(k, r) }),
    }
    new Function('self', 'caches', readFileSync('public/share-target.js', 'utf8'))(self, caches)
    let response: Promise<Response> | undefined
    onFetch({
      request: new Request(`https://macro.test${path}`, body ? { method: 'POST', body } : {}),
      respondWith: (r) => { response = r },
    })
    return { response: await response, stored }
  }

  it('keeps shared photos for the app and opens it', async () => {
    const form = new FormData()
    form.append('photos', new File(['a'], 'a.png', { type: 'image/png' }))
    form.append('photos', new File(['b'], 'b.png', { type: 'image/png' }))
    const { response, stored } = await post('/share-target', form)
    expect(response?.status).toBe(303)
    expect(response?.headers.get('location')).toBe('https://macro.test/whats-in/add?shared')
    const keys = [...stored.keys()]
    expect(keys).toEqual([expect.stringMatching(/^\/shared-photo\/\d+\/0$/), expect.stringMatching(/\/1$/)])
    expect(await stored.get(keys[1])!.text()).toBe('b')
  })

  it('leaves every other request alone', async () => {
    expect((await post('/share-target')).response).toBeUndefined()
    expect((await post('/other', new FormData())).response).toBeUndefined()
  })
})
