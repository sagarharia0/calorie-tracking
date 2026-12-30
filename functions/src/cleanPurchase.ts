// Checks what Claude read before it reaches the app. Pure, so the app's tests
// cover it (src/lib/pantry/cleanPurchase.test.ts).

const DIETS = ['vegetarian', 'vegan', 'pescatarian'] as const
type Diet = (typeof DIETS)[number]

type ReadProduct = {
  name: string
  packs: number
  packSize: number
  unit: 'g' | 'ml'
  sizeEstimated: boolean
  portion: number
  pricePence?: number
  savedName?: string
  suits: Diet[]
  per100g: { kcal: number; c_g: number; p_g: number; f_g: number }
}

export type ReadPurchaseOutput = { products: ReadProduct[]; date?: string }

const between = (v: unknown, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min
const round1 = (n: number) => Math.round(n * 10) / 10

export function cleanPurchase(input: unknown, savedFoods: string[]): ReadPurchaseOutput {
  const raw = (input ?? {}) as { products?: unknown; purchase_date?: unknown }
  const list = (Array.isArray(raw.products) ? raw.products : []) as (Record<string, unknown> | null)[]
  const date = raw.purchase_date
  return {
    ...(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}),
    products: list.slice(0, 100).flatMap((p) => {
      const name = typeof p?.name === 'string' ? p.name.trim().slice(0, 120) : ''
      if (!p || !name) return []
      const packSize = Math.round(between(p.pack_size, 0, 20_000))
      const pence = Math.round(between(p.line_price_gbp, 0, 1000) * 100)
      const suits = Array.isArray(p.suits) ? p.suits : []
      return [{
        name,
        packs: Math.round(between(p.packs, 1, 100)),
        packSize,
        unit: p.unit === 'ml' ? ('ml' as const) : ('g' as const),
        sizeEstimated: p.size_estimated !== false,
        portion: Math.round(between(p.portion, 0, 2000)) || packSize,
        ...(pence > 0 ? { pricePence: pence } : {}),
        ...(typeof p.saved_name === 'string' && savedFoods.includes(p.saved_name)
          ? { savedName: p.saved_name }
          : {}),
        suits: DIETS.filter((d) => suits.includes(d)),
        per100g: {
          kcal: Math.round(between(p.kcal, 0, 900)),
          c_g: round1(between(p.c_g, 0, 100)),
          p_g: round1(between(p.p_g, 0, 100)),
          f_g: round1(between(p.f_g, 0, 100)),
        },
      }]
    }),
  }
}
