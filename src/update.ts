/**
 * Keeps the app usable offline, and tells when a newer version of it is ready.
 * A new version waits until the person asks for it, so it never interrupts a meal being typed.
 * Returns the way to move to it.
 */
export function watchVersions(workers: ServiceWorkerContainer, ready: () => void, failed: () => void, reload: () => void) {
  let registration: ServiceWorkerRegistration | undefined
  let asked = false
  // On a first visit there is no older version to leave, so nothing is news.
  let running = !!workers.controller
  const look = () => {
    if (running && registration?.waiting) ready()
  }
  // Without this, an app that is left open, such as one on a phone's Home Screen, would rarely look for a new version.
  const check = () => void registration?.update().catch(() => {})
  const taken = () => {
    if (asked) reload()
    else if (running) ready() // another tab moved to the new version
    running = true
  }
  const follow = () => {
    const worker = registration?.installing
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !registration?.active) failed()
      look()
    })
  }
  workers.addEventListener('controllerchange', taken)
  workers
    .register('/sw.js')
    .then((found) => {
      registration = found
      if (!found.installing && !found.waiting && !found.active) failed()
      found.addEventListener('updatefound', follow)
      follow()
      look()
    })
    .catch(failed)
  return {
    check,
    move() {
      if (!registration?.waiting) return reload()
      asked = true
      registration.waiting.postMessage('move to this version')
    },
    stop() {
      workers.removeEventListener('controllerchange', taken)
      registration?.removeEventListener('updatefound', follow)
    },
  }
}
