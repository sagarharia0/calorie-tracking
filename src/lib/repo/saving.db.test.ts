/// <reference types="node" />
// Runs against the local Firestore emulator: npm run test:db
import {
  Timestamp, connectFirestoreEmulator, disableNetwork, enableNetwork, terminate,
  waitForPendingWrites,
} from 'firebase/firestore'
import { afterAll, afterEach, expect, it, vi } from 'vitest'

vi.mock('../firebase', async () => {
  const { initializeApp } = await import('firebase/app')
  const { getFirestore } = await import('firebase/firestore')
  return { db: getFirestore(initializeApp({ projectId: 'demo-macro' })) }
})

import type { Day, Goal, Injury, PantryItem, Weight } from '../../types/firestore'
import { db } from '../firebase'
import { getDay, subscribeToDays } from './days'
import { addFood, bumpFoodUse, getFood } from './foods'
import { addGoal, subscribeToGoals } from './goals'
import { deleteInjury, newInjuryId, saveInjury, subscribeToInjuries } from './injuries'
import { deleteWeight, saveWeight, subscribeToWeights } from './weights'
import { removeItem, savePurchase, subscribeToPantry } from './pantry'
import { deleteWorkout, deleteWorkouts, saveWorkout, saveWorkouts, subscribeToWorkouts } from './workouts'
import { addMeal, deleteMeal, listMeals, updateMeal } from './meals'

const uid = 'test-user'
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST!.split(':')
connectFirestoreEmulator(db, host, Number(port), {
  mockUserToken: { sub: uid, email: 'sagarharia@gmail.com' },
})

const meal = (kcal: number) => ({
  type: 'Lunch' as const, time: Timestamp.now(), kcal, c_g: 1, p_g: 2, f_g: 3, items: [],
})
const setOnline = (onLine: boolean) => vi.stubGlobal('navigator', { onLine })

afterEach(() => vi.unstubAllGlobals())
afterAll(() => terminate(db))

it('keeps day totals right through add, edit and delete', async () => {
  setOnline(true)
  const id = await addMeal(uid, '2026-01-01', meal(100))
  await addMeal(uid, '2026-01-01', meal(50))
  await updateMeal(uid, '2026-01-01', id, meal(120))
  expect(await getDay(uid, '2026-01-01')).toMatchObject({
    date: '2026-01-01', labelIds: [], totals: { kcal: 170, p_g: 4, units: 0, mealCount: 2 },
  })
  await deleteMeal(uid, '2026-01-01', id)
  expect((await getDay(uid, '2026-01-01'))?.totals).toMatchObject({ kcal: 50, mealCount: 1 })
})

it('saves offline to a new day without hanging, then syncs', async () => {
  setOnline(false)
  await disableNetwork(db)
  const started = Date.now()
  await addMeal(uid, '2026-01-02', meal(300))
  expect(Date.now() - started).toBeLessThan(1000)
  await enableNetwork(db)
  await waitForPendingWrites(db)
  expect((await getDay(uid, '2026-01-02'))?.totals).toMatchObject({ kcal: 300, mealCount: 1 })
  expect(await listMeals(uid, '2026-01-02')).toHaveLength(1)
})

it('reports a rejected save', async () => {
  setOnline(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(addMeal('someone-else', '2026-01-01', meal(1))).rejects.toThrow()
})

it('reusing a food bumps it and applies corrections', async () => {
  const per100g = { kcal: 100, c_g: 1, p_g: 1, f_g: 1 }
  const id = await addFood(uid, {
    name: 'Bar', barcode: '1', per100g, kind: 'ingredient', source: 'barcode', useCount: 1,
    lastUsedAt: Timestamp.now(),
  })
  await bumpFoodUse(uid, id, { per100g: { ...per100g, kcal: 150 } })
  expect(await getFood(uid, id)).toMatchObject({ name: 'Bar', useCount: 2, per100g: { kcal: 150 } })
})

it('saves, lists newest first and deletes workouts, for the owner only', async () => {
  setOnline(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const swim = (ms: number) => ({
    kind: 'cardio' as const, name: 'Swim', date: '2026-01-01', minutes: 30,
    startedAt: Timestamp.fromMillis(ms),
  })
  const ids = () =>
    new Promise<string[]>((resolve, reject) => {
      const stop = subscribeToWorkouts(uid, (w) => { resolve(w.map((x) => x.id)); queueMicrotask(() => stop()) }, reject)
    })
  await saveWorkout(uid, 'old', swim(1))
  await saveWorkout(uid, 'new', swim(2))
  expect(await ids()).toEqual(['new', 'old'])
  await deleteWorkout(uid, 'new')
  expect(await ids()).toEqual(['old'])
  await expect(saveWorkout('someone-else', 'x', swim(1))).rejects.toThrow()
})

it('saves a purchase, and keeps stock in step with meals, offline included', async () => {
  setOnline(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const per100g = { kcal: 100, c_g: 10, p_g: 5, f_g: 1 }
  const now = Timestamp.now()
  const plan = {
    foods: [{ id: 'pie', food: {
      name: 'Pie', per100g, kind: 'ingredient' as const, source: 'manual' as const, useCount: 0, lastUsedAt: now,
    } }],
    corrections: [],
    items: [{ id: 'pie-1', item: {
      name: 'Pie', foodId: 'pie', per100g, bought: 400, left: 400, packSize: 400, portion: 200,
      unit: 'g' as const, suits: [], boughtOn: '2026-01-01', addedAt: now,
    } }],
  }
  const stock = () =>
    new Promise<PantryItem[]>((resolve, reject) => {
      const stop = subscribeToPantry(uid, (i) => { resolve(i); queueMicrotask(() => stop()) }, reject)
    })
  const eat = (pantryId: string, amount: number) => ({
    ...meal(amount), items: [{ name: 'Pie', pantryId, pantryAmount: amount, amount, unit: 'g' as const, kcal: amount, c_g: 1, p_g: 2, f_g: 3 }],
  })
  const day = '2026-01-03'

  await savePurchase(uid, plan)
  await savePurchase(uid, plan) // saving again doesn't add it twice
  expect(await getFood(uid, 'pie')).toMatchObject({ name: 'Pie' })
  expect(await stock()).toHaveLength(1)
  const [{ id }] = await stock()

  // Corrections are queued at once too, so closing the app mid-save on a weak
  // signal (online, but nothing confirmed) keeps them.
  await disableNetwork(db)
  const saving = savePurchase(uid, {
    foods: [], items: [], corrections: [{ id: 'pie', changes: { per100g: { ...per100g, kcal: 300 }, estimated: false } }],
  })
  expect(await getFood(uid, 'pie')).toMatchObject({ per100g: { kcal: 300 } })
  await enableNetwork(db)
  await saving

  // Eat half offline, then the rest, then undo the rest.
  setOnline(false)
  await disableNetwork(db)
  await addMeal(uid, day, eat(id, 200))
  expect(await stock()).toMatchObject([{ left: 200 }])
  const rest = await addMeal(uid, day, eat(id, 200))
  expect(await stock()).toEqual([])
  await deleteMeal(uid, day, rest, eat(id, 200))
  expect(await stock()).toMatchObject([{ left: 200 }])
  await enableNetwork(db)
  await waitForPendingWrites(db)
  setOnline(true)
  expect(await stock()).toMatchObject([{ left: 200 }])
  expect((await getDay(uid, day))?.totals).toMatchObject({ kcal: 200, mealCount: 1 })

  // Correcting the logged amount corrects the stock.
  const [logged] = await listMeals(uid, day)
  await updateMeal(uid, day, logged.id, eat(id, 150))
  expect(await stock()).toMatchObject([{ left: 250 }])

  // A meal still saves, and can be deleted, when its item was removed.
  await removeItem(uid, id)
  await deleteMeal(uid, day, await addMeal(uid, day, eat(id, 50)))
  await deleteMeal(uid, day, logged.id)
  expect(await stock()).toEqual([])

  await expect(savePurchase('someone-else', plan)).rejects.toThrow()
})

it('imports more than one batch, twice without duplicates, and offline', async () => {
  setOnline(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const list = Array.from({ length: 450 }, (_, i) => ({
    id: `strong-${i}`, kind: 'strength' as const, name: 'Gym', date: '2025-01-01',
    startedAt: Timestamp.fromMillis(i + 10), finishedAt: Timestamp.fromMillis(i + 20), exercises: [],
  }))
  const imported = () =>
    new Promise<number>((resolve, reject) => {
      const stop = subscribeToWorkouts(uid, (w) => {
        resolve(w.filter((x) => x.id.startsWith('strong-')).length)
        queueMicrotask(() => stop())
      }, reject)
    })
  await saveWorkouts(uid, list)
  await saveWorkouts(uid, list)
  await waitForPendingWrites(db)
  expect(await imported()).toBe(450)
  await deleteWorkouts(uid, list.map((w) => w.id))
  await waitForPendingWrites(db)
  expect(await imported()).toBe(0)

  setOnline(false)
  await disableNetwork(db)
  const started = Date.now()
  await saveWorkouts(uid, list)
  expect(Date.now() - started).toBeLessThan(1000)
  await enableNetwork(db)
  await waitForPendingWrites(db)
  expect(await imported()).toBe(450)

  setOnline(true)
  await expect(saveWorkouts('someone-else', list.slice(0, 1))).rejects.toThrow()
})

const first = <T>(subscribe: (cb: (value: T) => void, fail: (e: Error) => void) => () => void) =>
  new Promise<T>((resolve, reject) => {
    const stop = subscribe((v) => { resolve(v); queueMicrotask(() => stop()) }, reject)
  })

it('keeps one weight a day, offline included, for the owner only', async () => {
  setOnline(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const all = () => first<Weight[]>((cb, fail) => subscribeToWeights(uid, cb, fail))
  await saveWeight(uid, { date: '2026-01-02', kg: 70 })
  await saveWeight(uid, { date: '2026-01-01', kg: 71 })
  setOnline(false)
  await disableNetwork(db)
  const started = Date.now()
  await saveWeight(uid, { date: '2026-01-02', kg: 70.5 })
  expect(Date.now() - started).toBeLessThan(1000)
  await enableNetwork(db)
  await waitForPendingWrites(db)
  setOnline(true)
  expect(await all()).toEqual([{ date: '2026-01-01', kg: 71 }, { date: '2026-01-02', kg: 70.5 }])
  await deleteWeight(uid, '2026-01-01')
  expect(await all()).toHaveLength(1)
  await expect(saveWeight('someone-else', { date: '2026-01-01', kg: 70 })).rejects.toThrow()
  await expect(first((cb, fail) => subscribeToWeights('someone-else', cb, fail))).rejects.toThrow()
})

it('keeps injuries offline, marks them better, and shows them to the owner only', async () => {
  setOnline(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const all = () => first<Injury[]>((cb, fail) => subscribeToInjuries(uid, cb, fail))
  const knee: Injury = { id: newInjuryId(uid), area: 'knee', severity: 'mild', movements: ['squat'], startedOn: '2026-01-02' }
  setOnline(false)
  await disableNetwork(db)
  const started = Date.now()
  await saveInjury(uid, knee)
  expect(Date.now() - started).toBeLessThan(1000)
  await enableNetwork(db)
  await waitForPendingWrites(db)
  setOnline(true)
  expect(await all()).toEqual([knee])
  const betterAt = Timestamp.fromMillis(1_767_500_000_000)
  await saveInjury(uid, { ...knee, betterAt })
  expect(await all()).toEqual([{ ...knee, betterAt }])
  await saveInjury(uid, knee) // it came back
  expect(await all()).toEqual([knee])
  await deleteInjury(uid, knee.id)
  expect(await all()).toEqual([])
  await expect(saveInjury('someone-else', knee)).rejects.toThrow()
  await expect(first((cb, fail) => subscribeToInjuries('someone-else', cb, fail))).rejects.toThrow()
})

it('saves goals offline, and the last one made on a day wins', async () => {
  setOnline(false)
  await disableNetwork(db)
  const goal = { effectiveFrom: '2026-02-01', carbsPct: 40, proteinPct: 30, fatPct: 30 }
  const started = Date.now()
  for (const kcal of [2000, 2100, 2200]) {
    await addGoal(uid, { ...goal, kcal })
    await new Promise((r) => setTimeout(r, 5))
  }
  await addGoal(uid, { ...goal, kcal: 1900, effectiveFrom: '2026-01-01' })
  expect(Date.now() - started).toBeLessThan(1000)
  await enableNetwork(db)
  await waitForPendingWrites(db)
  setOnline(true)
  expect((await first<Goal[]>((cb) => subscribeToGoals(uid, cb))).map((g) => g.kcal)).toEqual([2200, 2100, 2000, 1900])
})

it('lists days from a date', async () => {
  setOnline(true)
  await addMeal(uid, '2026-03-02', meal(100))
  await addMeal(uid, '2026-03-01', meal(100))
  const days = await first<Day[]>((cb, fail) => subscribeToDays(uid, '2026-03-01', cb, fail))
  expect(days.map((d) => d.date)).toEqual(['2026-03-01', '2026-03-02'])
})
