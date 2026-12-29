import { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import type { Food } from '../types/firestore'
import { findByBarcode, findSavedFood, matchesSaved, portionFor, searchFoods } from './foodLibrary'

let n = 0
const food = (name: string, over: Partial<Food> = {}): Food => ({
  id: `f${++n}`,
  name,
  per100g: { kcal: 200, c_g: 20, p_g: 10, f_g: 5 },
  defaultServing: { qty: 50, unit: 'g' },
  kind: 'ingredient',
  source: 'manual',
  useCount: 1,
  lastUsedAt: Timestamp.fromMillis(n),
  ...over,
})
const serving = { qty: 1, unit: 'serving' } as const
const names = (foods: Food[], q: string) => searchFoods(foods, q, 8).map((f) => f.name)

describe('searchFoods', () => {
  const foods = [food('Fage Greek Yoghurt 0%'), food("Kellogg's Crème Bar"), food('Rice')]

  it.each([
    ['yoghurt', 'a later word'],
    ['yoghurt fage', 'words in any order'],
    ['ghurt', 'the middle of a word'],
    ['yogurt', 'a missing letter'],
    ['yohg', 'swapped letters while typing'],
  ])('finds %s (%s)', (q) => expect(names(foods, q)).toEqual(['Fage Greek Yoghurt 0%']))

  it('ignores accents, apostrophes and case', () =>
    expect(names(foods, 'KELLOGGS creme')).toEqual(["Kellogg's Crème Bar"]))

  it('needs every term to match', () => expect(names(foods, 'fage rice')).toEqual([]))

  it('ranks better matches first, then most used', () => {
    const list = [food('Licorice', { useCount: 99 }), food('Brown Rice'), food('Rice', { useCount: 5 })]
    expect(names(list, 'rice')).toEqual(['Rice', 'Brown Rice', 'Licorice'])
  })

  it('shows recents for an empty query, with unconfirmed writes newest', () => {
    const pending = food('Just added', { lastUsedAt: null as unknown as Timestamp })
    expect(names([pending, ...foods], '')[0]).toBe('Just added')
  })

  it('shows repeated scans once, but keeps different products', () => {
    const list = [
      food('Bar', { barcode: '111' }),
      food('Bar', { barcode: '111' }),
      food('Bar', { barcode: '222' }),
    ]
    expect(searchFoods(list, 'bar', 8).map((f) => f.barcode).sort()).toEqual(['111', '222'])
  })
})

describe('matching saved foods', () => {
  it('matches a barcode after a rename, and across UPC/EAN forms', () => {
    const f = food('My name for it', { barcode: '0012345678905' })
    expect(findByBarcode([f], '012345678905')).toBe(f)
    expect(findSavedFood([f], { name: 'Shop name', barcode: '012345678905' })).toBe(f)
  })
  it('matches a retyped name but not a different barcode', () => {
    const f = food('Oat Milk', { barcode: '111' })
    expect(findSavedFood([f], { name: ' oat  milk' })).toBe(f)
    expect(findSavedFood([f], { name: 'Oat Milk', barcode: '222' })).toBeUndefined()
  })
  it('never matches a per-serving food', () =>
    expect(
      findSavedFood([food('Soup', { defaultServing: serving })], { name: 'Soup' }),
    ).toBeUndefined())
  it('spots corrected macros', () => {
    const f = food('x')
    expect(matchesSaved(f, 50, { kcal: 100, c_g: 10, p_g: 5, f_g: 3 })).toBe(true)
    expect(matchesSaved(f, 50, { kcal: 120, c_g: 10, p_g: 5, f_g: 3 })).toBe(false)
  })
})

describe('portionFor', () => {
  const perServing = food('Soup', { defaultServing: serving })
  it('does not scale per-serving foods by typed grams', () =>
    expect(portionFor(perServing, { amount: 150, unit: 'g' })).toMatchObject({
      amount: 1, unit: 'serving', kcal: 200,
    }))
  it('multiplies servings', () =>
    expect(portionFor(perServing, { amount: 2, unit: 'serving' }).kcal).toBe(400))
  it('scales weighed foods, ignoring a serving count', () => {
    expect(portionFor(food('x'), { amount: 150, unit: 'g' }).kcal).toBe(300)
    expect(portionFor(food('x'), { amount: 2, unit: 'serving' })).toMatchObject({
      amount: 50, unit: 'g', kcal: 100,
    })
  })
})
