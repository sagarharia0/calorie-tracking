// Loaded by the service worker. Android's share menu POSTs photos to
// /share-target, which only the service worker can receive. They wait in a
// cache until the app has read them, then it deletes them (src/lib/pantry/photos.ts).
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/share-target') return
  event.respondWith(
    (async () => {
      try {
        const photos = (await request.formData()).getAll('photos').filter((f) => f instanceof File)
        const share = Date.now()
        const cache = await caches.open('shared-photos')
        await Promise.all(photos.map((file, i) => cache.put(`/shared-photo/${share}/${i}`, new Response(file))))
      } catch {
        // The app opens without a photo and asks for one.
      }
      return Response.redirect(new URL('/whats-in/add?shared', self.location.href), 303)
    })(),
  )
})
