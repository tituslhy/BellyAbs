// The build prepends cacheName and the integrity hash for each public asset.
self.addEventListener('install', (event) => {
  const requests = Object.entries(assets).map(
    ([path, integrity]) => new Request(path, { cache: 'reload', integrity }),
  )
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)))
})

// A new version waits until the person asks for it, or until every tab with the old one is closed.
self.addEventListener('message', (event) => {
  // Only this app's own pages can reach the worker. Some browsers may leave the origin empty.
  if (event.origin && event.origin !== self.location.origin) return
  if (event.data === 'move to this version') self.skipWaiting()
})

// Words that Claude wrote arrive sealed, and only this device can open them. Otherwise a meal reminder arrives
// empty from supabase/functions/reminders, and the words are picked here. No food, no numbers, no swearing and no telling off: others can see a lock screen.
const reminders = {
  breakfast: [
    'Did breakfast happen? I was too sleepy to see.',
    'Kopi counts. Toast counts. What was breakfast?',
    'I smelled kaya toast. Was that you?',
    'My steamer is warm and your breakfast page is empty. Coincidence?',
    'Quick one before the day runs off: what was breakfast?',
    'Breakfast, or just vibes this morning? Either is fine.',
    'Good morning from inside the steamer. Any breakfast news?',
  ],
  lunch: [
    'Lunch left no clues. I checked for crumbs.',
    'What did lunch taste like? Asking as a professional bun.',
    'Detective Bao here. Somebody ate lunch and told nobody.',
    'Cai fan? Noodles? Sad desk sandwich? No judging. I’m a bun.',
    'I saved lunch a seat in the diary. It’s still empty.',
    'Ten seconds to log lunch, then back to pretending to read email.',
    'Lunch called. It would like to be remembered.',
  ],
  dinner: [
    'The soup and I were wondering about dinner.',
    'One last bit of gossip before bed: what was dinner?',
    'Tell me about dinner and I’ll put my pyjamas on.',
    'Leftovers count. Standing at the fridge counts too.',
    'Dinner o’clock came and went. What did I miss?',
    'If dinner was supper in disguise, I can keep a secret.',
    'The diary has a dinner-shaped hole. I fit, but it’s not the same.',
  ],
}
self.addEventListener('push', (event) => {
  const words = event.data?.text()
  if (words) {
    event.waitUntil(self.registration.showNotification('Bao', { body: words, icon: '/icon-192.png' }))
    return
  }
  const now = new Date(Date.now() + 8 * 3600_000) // read as UTC, this is the clock in Singapore
  const time = now.toISOString().slice(11, 16)
  // The times a person can choose keep each meal's reminder inside these hours, even when it arrives an hour late.
  let meal = 'dinner'
  if (time >= '08:00' && time < '13:00') meal = 'breakfast'
  else if (time >= '13:00' && time < '18:30') meal = 'lunch'
  const lines = reminders[meal]
  const body = lines[Math.floor(now.getTime() / 86_400_000) % lines.length]
  event.waitUntil(self.registration.showNotification('Bao', { body, icon: '/icon-192.png', tag: 'meal' }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(([open]) => (open ? open.focus() : self.clients.openWindow('/'))),
  )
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
