import assert from 'node:assert/strict'
import { test } from 'node:test'
import { watchVersions } from '../src/update'

class Worker extends EventTarget {
  sent: unknown[] = []
  constructor(public state: string) {
    super()
  }
  postMessage(message: unknown) {
    this.sent.push(message)
  }
  become(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}
class Registration extends EventTarget {
  installing: Worker | null = null
  waiting: Worker | null = null
  active: Worker | null = null
  update = async () => {}
}

/** A browser whose current version is running, or one that has never opened the app. */
async function open(before: 'returning' | 'first visit', prepare = (_: Registration) => {}) {
  const registration = new Registration()
  if (before === 'returning') registration.active = new Worker('activated')
  prepare(registration)
  const container = Object.assign(new EventTarget(), {
    controller: registration.active,
    register: async () => registration,
  })
  const seen: string[] = []
  const note = (what: string) => () => void seen.push(what)
  const versions = watchVersions(container as never, note('ready'), note('failed'), note('reload'))
  await new Promise(setImmediate)
  const install = (worker = new Worker('installing')) => {
    registration.installing = worker
    registration.dispatchEvent(new Event('updatefound'))
    return worker
  }
  const wait = (worker: Worker) => {
    registration.installing = null
    registration.waiting = worker
    worker.become('installed')
  }
  const take = () => container.dispatchEvent(new Event('controllerchange'))
  return { registration, seen, versions, install, wait, take }
}

test('a new version is announced once it is ready, and used only when asked for', async () => {
  const { seen, versions, install, wait, take } = await open('returning')
  const worker = install()
  assert.deepEqual(seen, [])
  wait(worker)
  assert.deepEqual(seen, ['ready'])
  assert.deepEqual(worker.sent, [])
  versions.move()
  assert.equal(worker.sent.length, 1)
  assert.deepEqual(seen, ['ready'])
  take()
  assert.deepEqual(seen, ['ready', 'reload'])
})

test('a version that was already waiting is announced', async () => {
  const { seen } = await open('returning', (r) => void (r.waiting = new Worker('installed')))
  assert.deepEqual(seen, ['ready'])
})

test('the first visit has no news', async () => {
  const { registration, seen, wait, take } = await open('first visit', (r) => void (r.installing = new Worker('installing')))
  wait(registration.installing!)
  take()
  assert.deepEqual(seen, [])
})

test('updating in one tab never reloads another, which may hold a half-typed meal', async () => {
  const { seen, versions, take } = await open('returning')
  take()
  assert.deepEqual(seen, ['ready'])
  versions.move()
  assert.deepEqual(seen, ['ready', 'reload'])
})

test('a failed update keeps the working version, and a failed first install is reported', async () => {
  const later = await open('returning')
  later.install().become('redundant')
  assert.deepEqual(later.seen, [])
  const first = await open('first visit', (r) => void (r.installing = new Worker('installing')))
  first.registration.installing!.become('redundant')
  assert.deepEqual(first.seen, ['failed'])
})
