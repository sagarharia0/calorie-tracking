import type { Timestamp } from 'firebase/firestore'
import type { DateKey, Diet, Food, FoodPer100g, PantryItem } from '../../types/firestore'
import type { ReadProduct } from '../cloud'
import { todayKey } from '../dateKey'
import { editDistance, findSavedFood, words } from '../foodLibrary'
import type { OffHit } from '../openfoodfacts'

// A product read from a photo, waiting to be checked. Numbers are text while
// they're being edited. Kept in localStorage so closing the app loses nothing;
// the photo itself is never kept.
export type Nutrition = Record<'kcal' | 'c_g' | 'p_g' | 'f_g', string>
export type Row = {
  key: string
  receipt: string // rows read together share this and the date
  boughtOn: DateKey
  name: string
  packs: string
  size: string
  unit: 'g' | 'ml'
  sizeEstimated: boolean
  portion: number
  pricePence?: number
  suits: Diet[]
  source:
    | { kind: 'saved'; foodId: string }
    | { kind: 'off'; name: string; barcode: string }
    | { kind: 'estimate' }
  nutrition: Nutrition // per 100 g or ml
  edited: boolean // nutrition typed in by hand
  estimate: Nutrition // to go back to when the match is wrong
  rejected?: string[] // saved foods marked as a wrong match
}
export type Draft = { rows: Row[] }

const key = (uid: string) => `macro:purchase:${uid}`

export const storedDraft = (uid: string) => localStorage.getItem(key(uid))
export function parseDraft(stored: string | null): Draft | null {
  try {
    return JSON.parse(stored ?? 'null') as Draft | null
  } catch {
    return null
  }
}
export const loadDraft = (uid: string) => parseDraft(storedDraft(uid))

const listeners = new Set<() => void>()
export function onDraftChange(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
// A draft with no rows is removed.
export function saveDraft(uid: string, d: Draft): void {
  if (d.rows.length > 0) localStorage.setItem(key(uid), JSON.stringify(d))
  else localStorage.removeItem(key(uid))
  listeners.forEach((l) => l())
}

export function addToDraft(uid: string, rows: Row[]): void {
  saveDraft(uid, { rows: [...(loadDraft(uid)?.rows ?? []), ...rows] })
}

// Takes out only these rows, so any that arrived meanwhile are kept.
export function removeFromDraft(uid: string, rows: Row[]): void {
  const d = loadDraft(uid)
  const gone = new Set(rows.map((r) => r.key))
  if (d) saveDraft(uid, { rows: d.rows.filter((r) => !gone.has(r.key)) })
}

export const toText = (p: FoodPer100g): Nutrition => {
  const text = (n: number) => String(Math.round(n * 10) / 10)
  return { kcal: text(p.kcal), c_g: text(p.c_g), p_g: text(p.p_g), f_g: text(p.f_g) }
}

const sameWord = (a: string, b: string) =>
  a === b || (a.length >= 5 && b.length >= 5 && !/\d/.test(a + b) && editDistance(a, b) <= 1)

// The search returns anything sharing a word. One different word can mean a
// different product (semi, light, 0%), so every word has to match both ways.
export function bestMatch(name: string, hits: OffHit[]): OffHit | undefined {
  const parts = (s: string) => words(s).filter((w) => !['and', 'the', 'of'].includes(w))
  const wanted = parts(name)
  const covers = (a: string[], b: string[]) => b.every((w) => a.some((x) => sameWord(w, x)))
  return hits.find((hit) => {
    const got = parts(hit.name)
    return wanted.length > 0 && covers(got, wanted) && covers(wanted, got)
  })
}

async function toRow(
  p: ReadProduct,
  receipt: Pick<Row, 'receipt' | 'boughtOn'>,
  library: Food[],
  search: (name: string) => Promise<OffHit[]>,
): Promise<Row> {
  const row: Row = {
    key: crypto.randomUUID(),
    ...receipt,
    name: p.name,
    packs: String(p.packs),
    size: p.packSize > 0 ? String(p.packSize) : '',
    unit: p.unit,
    sizeEstimated: p.sizeEstimated,
    portion: p.portion,
    ...(p.pricePence ? { pricePence: p.pricePence } : {}),
    suits: p.suits,
    source: { kind: 'estimate' },
    nutrition: toText(p.per100g),
    edited: false,
    estimate: toText(p.per100g),
  }
  const fromSaved = (f: Food): Row => ({
    ...row, source: { kind: 'saved', foodId: f.id }, nutrition: toText(f.per100g),
  })
  const saved =
    (p.savedName ? findSavedFood(library, { name: p.savedName }) : undefined) ??
    findSavedFood(library, { name: p.name })
  if (saved) return fromSaved(saved)

  const hit = bestMatch(p.name, await search(p.name).catch(() => []))
  if (!hit) return row
  const sameBarcode = findSavedFood(library, hit)
  if (sameBarcode) return fromSaved(sameBarcode)
  return {
    ...row,
    source: { kind: 'off', name: hit.name, barcode: hit.barcode },
    nutrition: toText(hit.per100g),
  }
}

// Saved foods first, then Open Food Facts, then Claude's estimate.
export async function matchProducts(
  products: ReadProduct[],
  boughtOn: DateKey,
  library: Food[],
  search: (name: string) => Promise<OffHit[]>,
): Promise<Row[]> {
  const rows: Row[] = []
  const receipt = { receipt: crypto.randomUUID(), boughtOn }
  // A few at a time, to be polite to a free service.
  for (let i = 0; i < products.length; i += 4) {
    rows.push(...(await Promise.all(products.slice(i, i + 4).map((p) => toRow(p, receipt, library, search)))))
  }
  return rows
}

// The saved food a row will use. Checked again after a rename.
export function savedFoodFor(row: Row, library: Food[]): Food | undefined {
  const { source, rejected = [] } = row
  const allowed = library.filter((f) => !rejected.includes(f.id))
  const linked = source.kind === 'saved' ? allowed.find((f) => f.id === source.foodId) : undefined
  return (
    linked ??
    findSavedFood(allowed, {
      name: row.name,
      ...(source.kind === 'off' ? { barcode: source.barcode } : {}),
    })
  )
}

export const boughtAmount = (row: Row) => Math.round(Number(row.packs) * Number(row.size)) || 0

export function isComplete(row: Row): boolean {
  const n = row.nutrition
  return (
    row.name.trim() !== '' &&
    row.boughtOn !== '' &&
    row.boughtOn <= todayKey() &&
    Number(row.packs) > 0 &&
    boughtAmount(row) > 0 &&
    Object.values(n).every((v) => v.trim() !== '' && Number(v) >= 0)
  )
}

export type PurchasePlan = {
  foods: { id: string; food: Omit<Food, 'id'> }[]
  corrections: { id: string; changes: Pick<Food, 'per100g' | 'estimated'> }[]
  items: { id: string; item: Omit<PantryItem, 'id'> }[]
}

// Everything to write for a checked purchase. Each product reuses a saved food
// where there is one, including one added by an earlier row. Items take their
// row's key as id, so saving the same list again can't add them twice.
export function planPurchase(
  rows: Row[],
  library: Food[],
  newId: () => string,
  now: Timestamp,
): PurchasePlan {
  const known = [...library]
  const plan: PurchasePlan = { foods: [], corrections: [], items: [] }
  for (const row of rows) {
    const name = row.name.trim()
    const typed = {
      kcal: Number(row.nutrition.kcal),
      c_g: Number(row.nutrition.c_g),
      p_g: Number(row.nutrition.p_g),
      f_g: Number(row.nutrition.f_g),
    }
    let food = savedFoodFor(row, known)
    if (food && row.edited) {
      const changes = { per100g: { ...food.per100g, ...typed }, estimated: false }
      plan.corrections.push({ id: food.id, changes })
      food = { ...food, ...changes }
    } else if (!food) {
      const { source } = row
      const estimated = source.kind !== 'off' && !row.edited
      const data: Omit<Food, 'id'> = {
        name,
        ...(source.kind === 'off' ? { barcode: source.barcode } : {}),
        per100g: typed,
        ...(estimated ? { estimated } : {}),
        defaultServing: { qty: row.portion, unit: row.unit },
        kind: 'ingredient',
        source: row.edited ? 'manual' : source.kind === 'off' ? 'barcode' : 'llm-suggested',
        useCount: 0,
        lastUsedAt: now,
      }
      food = { id: newId(), ...data }
      plan.foods.push({ id: food.id, food: data })
      known.push(food)
    }
    const bought = boughtAmount(row)
    plan.items.push({
      id: row.key,
      item: {
        name,
        foodId: food.id,
        per100g: food.per100g,
        ...(food.estimated ? { estimated: true } : {}),
        bought,
        left: bought,
        packSize: Math.max(1, Math.round(Number(row.size))),
        portion: row.portion,
        unit: row.unit,
        ...(row.pricePence ? { pricePence: row.pricePence } : {}),
        suits: row.suits,
        boughtOn: row.boughtOn,
        addedAt: now,
      },
    })
  }
  return plan
}
