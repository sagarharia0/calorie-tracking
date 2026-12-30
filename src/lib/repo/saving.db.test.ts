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

import { db } from '../firebase'
import { getDay } from './days'
import { addFood, bumpFoodUse, getFood } from './foods'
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
