// The build prepends cacheName and the integrity hash for each public asset.
self.addEventListener('install', (event) => {
  const requests = Object.entries(assets).map(
    ([path, integrity]) => new Request(path, { cache: 'reload', integrity }),
  )
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)))
})

// Let existing tabs finish with their version before deleting its cache.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('bellyabs-shell-') && key !== cacheName) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!Object.hasOwn(assets, path)) return
  event.respondWith(caches.match(path, { cacheName }).then((hit) => hit || fetch(request)))
})
