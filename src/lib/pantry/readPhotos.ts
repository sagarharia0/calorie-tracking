import { FirebaseError } from 'firebase/app'
import { readPurchase } from '../cloud'
import { addDays, todayKey } from '../dateKey'
import { isPerServing, uniqueFoods } from '../foodLibrary'
import { searchProducts } from '../openfoodfacts'
import { listFoods } from '../repo/foods'
import { toJpegs } from './photos'
import { addToDraft, matchProducts } from './purchase'

// Reading takes up to a minute, so it carries on if its screen is closed. The
// state lives here so that a reopened screen still shows it.
type ReadState = { reading: boolean; error: string | null; photos: Blob[] } // photos to try again with

const idle: ReadState = { reading: false, error: null, photos: [] }
let state = idle
const listeners = new Set<() => void>()
function set(next: ReadState) {
  state = next
  listeners.forEach((l) => l())
}

export const readState = () => state
export function onReadState(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const readFailed = (error: string) => set({ ...idle, error })
export const resetRead = () => set(idle)

function message(e: unknown): string {
  if (!navigator.onLine) return 'Reading a photo needs a signal. Try again when you have one.'
  // Messages from our own functions are written to be shown, except the generic ones.
  if (e instanceof FirebaseError) {
    return e.code === 'functions/internal' && e.message !== 'internal'
      ? e.message
      : "Couldn't read that photo. Try again."
  }
  return e instanceof Error ? e.message : "Couldn't read that photo. Try again."
}

export async function readPhotos(uid: string, photos: Blob[]): Promise<void> {
  if (state.reading || photos.length === 0) return
  set({ reading: true, error: null, photos: [] })
  try {
    const library = await listFoods(uid).catch(() => [])
    const { products, date } = await readPurchase({
      images: await toJpegs(photos),
      savedFoods: uniqueFoods(library).filter((f) => !isPerServing(f)).slice(0, 400).map((f) => f.name),
    })
    if (products.length === 0) {
      readFailed("Couldn't find any food in that. Try a clearer photo.")
      return
    }
    const rows = await matchProducts(products, library, searchProducts)
    const today = todayKey()
    addToDraft(uid, rows, date && date <= today && date >= addDays(today, -60) ? date : today)
    set(idle)
  } catch (e) {
    set({ reading: false, error: message(e), photos })
  }
}
