// Gets photos ready to read. They only ever live in memory: a shared one is
// deleted from the service worker's cache as soon as it's picked up, because
// screenshots can show an address.

const CACHE = 'shared-photos' // written by public/share-target.js

export async function takeSharedPhotos(): Promise<Blob[]> {
  if (!('caches' in window)) return []
  const cache = await caches.open(CACHE)
  const photos = await Promise.all(
    (await cache.keys()).map(async (key) => (await cache.match(key))!.blob()),
  )
  await caches.delete(CACHE)
  return photos
}

const MAX_WIDTH = 1600
const MAX_HEIGHT = 2200
const OVERLAP = 120
export const MAX_IMAGES = 12 // matches functions/src/readPurchase.ts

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

// Base64 JPEGs. Redrawing also drops metadata such as where a photo was taken.
export async function toJpegs(photos: Blob[]): Promise<string[]> {
  const out: string[] = []
  for (const photo of photos) {
    const bitmap = await createImageBitmap(photo).catch(() => {
      throw new Error("Couldn't open that photo. Try a screenshot of it.")
    })
    const s = slices(bitmap.width, bitmap.height)
    if (out.length + s.tops.length > MAX_IMAGES) {
      bitmap.close()
      throw new Error('Too much to read at once. Add fewer photos at a time.')
    }
    const canvas = document.createElement('canvas')
    canvas.width = s.width
    canvas.height = s.height
    const ctx = canvas.getContext('2d')!
    for (const top of s.tops) {
      ctx.fillStyle = '#fff' // behind transparent screenshots
      ctx.fillRect(0, 0, s.width, s.height)
      ctx.drawImage(bitmap, 0, -top, s.width, Math.round(bitmap.height * s.scale))
      out.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1])
    }
    bitmap.close()
  }
  return out
}
