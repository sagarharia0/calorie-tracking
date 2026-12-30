// Open Food Facts barcode lookup. Public API, no key needed.
// Docs: https://openfoodfacts.github.io/openfoodfacts-server/api/
//
// We hit the v2 product endpoint by code. ~25% of OFF entries have complete
// nutrition; the rest will return null macros and we degrade gracefully —
// the user can fill in the gaps in AddMeal.

import { words } from './foodLibrary'

export type OffProduct = {
  barcode: string
  name: string
  brand: string | null
  // per-100 values (OFF stores these under "_100g" suffixes regardless of
  // whether the product is solid or liquid — for a drink, "_100g" really
  // means per-100ml).
  per100g: {
    kcal: number | null
    c_g: number | null
    p_g: number | null
    f_g: number | null
  }
  // Recommended portion as printed on the label, e.g. "30 g" or "1 cup (240ml)".
  servingSize: string | null
  // Total package size, e.g. "330 ml" or "500 g".
  quantity: string | null
}

const OFF_USER_AGENT = 'Macro-CalorieTracker/0.1 (personal use)'

// Coerce OFF's numeric fields — they sometimes come back as strings.
function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim().length > 0) {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export async function lookupBarcode(barcode: string): Promise<OffProduct | null> {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
    barcode,
  )}.json?fields=code,product_name,brands,nutriments,serving_size,quantity`
  let res: Response
  try {
    res = await fetch(url, { headers: { 'User-Agent': OFF_USER_AGENT } })
  } catch {
    throw new Error('Network error contacting Open Food Facts.')
  }
  if (!res.ok) {
    throw new Error(`Open Food Facts returned ${res.status}.`)
  }
  const data = (await res.json()) as {
    status?: number
    product?: {
      code?: string
      product_name?: string
      brands?: string
      nutriments?: Record<string, unknown>
      serving_size?: string
      quantity?: string
    }
  }
  if (data.status !== 1 || !data.product) return null
  const p = data.product
  const n = p.nutriments ?? {}
  return {
    barcode: p.code ?? barcode,
    name: (p.product_name ?? '').trim() || `Barcode ${barcode}`,
    brand: p.brands ? p.brands.split(',')[0].trim() : null,
    per100g: {
      // OFF stores kcal under either energy-kcal_100g or energy_100g (kJ).
      kcal: num(n['energy-kcal_100g']) ?? convertKjToKcal(num(n['energy_100g'])),
      c_g: num(n['carbohydrates_100g']),
      p_g: num(n['proteins_100g']),
      f_g: num(n['fat_100g']),
    },
    servingSize: p.serving_size ?? null,
    quantity: p.quantity ?? null,
  }
}

export type OffHit = {
  barcode: string
  name: string // includes the brand
  per100g: { kcal: number; c_g: number; p_g: number; f_g: number }
}

// UK products sharing any word with `query`, best first. Only those with
// complete nutrition. The caller decides whether one is really a match.
export async function searchProducts(query: string): Promise<OffHit[]> {
  // Letters and digits only: anything else is search syntax.
  const terms = words(query)
  if (terms.length === 0) return []
  const params = new URLSearchParams({
    q: `(${terms.join(' OR ')}) countries:"en:united-kingdom"`,
    page_size: '20',
    fields: 'code,product_name,brands,nutriments',
  })
  const res = await fetch(`https://search.openfoodfacts.org/search?${params}`, {
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(`Open Food Facts returned ${res.status}.`)
  const { hits = [] } = (await res.json()) as {
    hits?: {
      code?: string
      product_name?: string
      brands?: string[]
      nutriments?: Record<string, unknown>
    }[]
  }
  return hits.flatMap((h) => {
    const n = h.nutriments ?? {}
    const kcal = num(n['energy-kcal_100g'])
    const c_g = num(n['carbohydrates_100g'])
    const p_g = num(n['proteins_100g'])
    const f_g = num(n['fat_100g'])
    if (!h.code || !h.product_name || kcal === null || c_g === null || p_g === null || f_g === null) return []
    // Brands come back as "xx:Tesco" or "xx:fleurieu-milk-company".
    const brand = (h.brands?.[0] ?? '').replace(/^\w+:/, '').replace(/-/g, ' ')
    const known = new Set(words(h.product_name))
    const name = words(brand).every((w) => known.has(w)) ? h.product_name : `${brand} ${h.product_name}`
    return [{ barcode: h.code, name: name.trim(), per100g: { kcal, c_g, p_g, f_g } }]
  })
}

function convertKjToKcal(kj: number | null): number | null {
  return kj === null ? null : Math.round(kj / 4.184)
}

// Extract a numeric portion + unit from OFF's free-form quantity / serving_size
// strings. Handles "330 ml" / "35g" / "1 kg" / "1 L" / "1 piece (35g)" /
// "1 cup (240ml)". Returns null when no clear unit is present (e.g. "1/4 cup").
//
// kg → g, L → ml so the resulting unit is always 'g' or 'ml' — matching what
// our MealItem.unit field accepts.
export function parseQuantity(
  s: string | null | undefined,
): { amount: number; unit: 'g' | 'ml' } | null {
  if (!s) return null
  const m = s.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/i)
  if (!m) return null
  const value = Number(m[1])
  if (!Number.isFinite(value) || value <= 0) return null
  const unit = m[2].toLowerCase()
  if (unit === 'kg') return { amount: Math.round(value * 1000), unit: 'g' }
  if (unit === 'l') return { amount: Math.round(value * 1000), unit: 'ml' }
  if (unit === 'g') return { amount: Math.round(value), unit: 'g' }
  if (unit === 'ml') return { amount: Math.round(value), unit: 'ml' }
  return null
}
