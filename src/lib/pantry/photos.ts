// Gets photos ready to read. A shared one waits in a cache until it has been
// read or discarded, so an interrupted read can't lose it. It's then deleted,
// because screenshots can show an address.

const CACHE = 'shared-photos' // written by public/share-target.js

export type Photo = { blob: Blob; cached?: string }

// The oldest share still waiting. Keys are /shared-photo/<share>/<number>.
export async function nextShared(): Promise<Photo[]> {
  if (!('caches' in window) || !(await caches.has(CACHE))) return []
  const cache = await caches.open(CACHE)
  const paths = (await cache.keys()).map((r) => new URL(r.url).pathname).sort()
  const share = paths[0]?.split('/')[2]
  return Promise.all(
    paths
      .filter((p) => p.split('/')[2] === share)
      .map(async (cached) => ({ cached, blob: await (await cache.match(cached))!.blob() })),
  )
}

export async function forgetPhotos(photos: Photo[]): Promise<void> {
  const cached = photos.flatMap((p) => p.cached ?? [])
  if (cached.length === 0) return
  const cache = await caches.open(CACHE)
  await Promise.all(cached.map((key) => cache.delete(key)))
}

const MAX_WIDTH = 1600
const MAX_HEIGHT = 2200
const OVERLAP = 120
// Both match functions/src/readPurchase.ts.
const MAX_IMAGES = 12
const MAX_CHARS = 9_000_000
const TOO_MUCH = 'Too much to read at once. Add fewer photos at a time.'

// Long scrolling screenshots are cut into overlapping slices, as shrinking them
// to fit would make the text unreadable. Returns heights after scaling.
export function slices(width: number, height: number) {
  const scale = Math.min(1, MAX_WIDTH / width)
  const h = Math.round(height * scale)
  const count = h <= MAX_HEIGHT ? 1 : Math.ceil((h - OVERLAP) / (MAX_HEIGHT - OVERLAP))
  const sliceHeight = Math.min(h, MAX_HEIGHT)
  const step = count === 1 ? 0 : (h - sliceHeight) / (count - 1)
  return {
    scale,
    width: Math.round(width * scale),
    height: sliceHeight,
    tops: Array.from({ length: count }, (_, i) => Math.round(i * step)),
  }
}

// Base64 JPEGs, small enough to send together. Redrawing also drops metadata
// such as where a photo was taken.
export async function toJpegs(photos: Blob[]): Promise<string[]> {
  for (const quality of [0.85, 0.6]) {
    const jpegs = await draw(photos, quality)
    if (jpegs.reduce((sum, j) => sum + j.length, 0) <= MAX_CHARS) return jpegs
  }
  throw new Error(TOO_MUCH)
}

async function draw(photos: Blob[], quality: number): Promise<string[]> {
  const out: string[] = []
  for (const photo of photos) {
    const bitmap = await createImageBitmap(photo).catch(() => {
      throw new Error("Couldn't open that photo. Try a screenshot of it.")
    })
    const s = slices(bitmap.width, bitmap.height)
    if (out.length + s.tops.length > MAX_IMAGES) {
      bitmap.close()
      throw new Error(TOO_MUCH)
    }
    const canvas = document.createElement('canvas')
    canvas.width = s.width
    canvas.height = s.height
    const ctx = canvas.getContext('2d')!
    for (const top of s.tops) {
      ctx.fillStyle = '#fff' // behind transparent screenshots
      ctx.fillRect(0, 0, s.width, s.height)
      ctx.drawImage(bitmap, 0, -top, s.width, Math.round(bitmap.height * s.scale))
      out.push(canvas.toDataURL('image/jpeg', quality).split(',')[1])
    }
    bitmap.close()
  }
  return out
}
