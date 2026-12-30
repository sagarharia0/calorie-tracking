import { FirebaseError } from 'firebase/app'
import { readPurchase } from '../cloud'
import { addDays, todayKey } from '../dateKey'
import { isPerServing, uniqueFoods } from '../foodLibrary'
import { searchProducts } from '../openfoodfacts'
import { listFoods } from '../repo/foods'
import { forgetPhotos, nextShared, toJpegs, type Photo } from './photos'
import { addToDraft, matchProducts } from './purchase'

// Reading takes up to a minute, so it carries on if its screen is closed. The
// state lives here so that a reopened screen still shows it.
type ReadState = { reading: boolean; error: string | null; photos: Photo[] } // photos to try again with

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

export async function discardPhotos(uid: string): Promise<void> {
  const { photos } = state
  set(idle)
  await forgetPhotos(photos).catch(() => {})
  await readShared(uid) // another share may be waiting
}

// Reads anything shared that hasn't been read yet, including from a share that
// was interrupted. False when there's nothing. `note` is a message about an
// earlier photo, to show once this one is done.
export async function readShared(uid: string, note: string | null = null): Promise<boolean> {
  if (state.reading || state.photos.length > 0) return true
  const photos = await nextShared().catch(() => [])
  if (photos.length === 0) return false
  void readPhotos(uid, photos, note)
  return true
}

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

export async function readPhotos(
  uid: string,
  photos: Photo[],
  note: string | null = null,
): Promise<void> {
  if (state.reading || photos.length === 0) return
  // Choosing another photo replaces one that failed, so don't read both later.
  const replaced = state.photos.filter((p) => !photos.includes(p))
  set({ reading: true, error: null, photos: [] })
  try {
    await forgetPhotos(replaced).catch(() => {})
    const library = await listFoods(uid).catch(() => [])
    const { products, date } = await readPurchase({
      images: await toJpegs(photos.map((p) => p.blob)),
      savedFoods: uniqueFoods(library).filter((f) => !isPerServing(f)).slice(0, 400).map((f) => f.name),
    })
    const today = todayKey()
    const boughtOn = date && date <= today && date >= addDays(today, -60) ? date : today
    addToDraft(uid, await matchProducts(products, boughtOn, library, searchProducts))
    await forgetPhotos(photos).catch(() => {})
    const next = products.length > 0 ? note : "Couldn't find any food in a photo. Try a clearer one."
    set({ ...idle, error: next })
    void readShared(uid, next) // another share may be waiting
  } catch (e) {
    set({ reading: false, error: message(e), photos })
  }
}
