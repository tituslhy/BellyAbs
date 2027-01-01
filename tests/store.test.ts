import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { readBrowserDiary } from '../src/browser-diary'
import { createCloud, OfflineError, SignInNeeded } from '../src/cloud'
import { blankEntry, type Entry, type Feeling } from '../src/diary'
import {
  putEntry,
  putFeeling,
  putPreferences,
  moveBrowserDiary,
  readDiary,
  removeEntry,
  removeFavourite,
  removeFeeling,
  signIn,
  signOut,
  useCloud,
} from '../src/store'
import { readCopy, writeCopy } from '../src/device-copy'
import { FakeSupabase, memoryStorage } from './fake-supabase'

const drink: Entry = {
  ...blankEntry('2028-07-14'),
  id: 'drink-1',
  name: 'Caramel ice blend',
  kind: 'drink',
  time: '15:43',
  portion: 0.5,
  cents: 850,
  kcal: 351,
}
const preferences = { name: 'Mina', birthday: '07-14', quiet: true }
const blank = { entries: [], favourites: [], preferences: { name: '', birthday: '', quiet: false } }
const empty = { ...blank, lines: {}, feelings: [], doctorLines: {}, kowLines: {}, coachLines: {}, money: { expenses: [], bills: [], cards: [], rates: [] } }
const headache: Feeling = {
  id: 'head-1', name: 'Headache', type: 'head', level: 'meh', date: '2028-07-14', time: '15:00', last_day: '2028-07-14',
  over: false, medicine: '', doctor: null, mc_days: null, note: '',
}
let server: FakeSupabase
let storage: ReturnType<typeof memoryStorage>

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  server = new FakeSupabase()
  server.addPerson('person-a', 'mei@example.com', 'soup')
  server.addPerson('person-b', 'ravi@example.com', 'laksa')
  storage = memoryStorage()
  globalThis.localStorage = memoryStorage() as unknown as Storage
  useCloud(createCloud(server.client(storage), storage, 100))
  assert.equal(await signIn('mei@example.com', 'soup'), 'ok')
})
const names = async () => (await readDiary()).entries.map((e) => e.name)

test('a fresh diary is empty and preferences survive a subsequent meal save', async () => {
  assert.deepEqual(await readDiary(), empty)
  await putPreferences(preferences)
  await putEntry(drink, false)
  assert.deepEqual(await readDiary(), { ...empty, entries: [drink], preferences })
})

test('moving an entry past midnight replaces it and leaves its saved recipe intact', async () => {
  await putEntry(drink, true)
  const moved = { ...drink, date: '2028-07-15', time: '00:03', portion: 1, cents: 0 }
  await putEntry(moved, false)
  const { entries, favourites } = await readDiary()
  assert.deepEqual(entries, [moved])
  assert.deepEqual(favourites, [{ ...drink, id: 'caramel ice blend' }])
  await removeEntry(moved.id)
  assert.deepEqual(await readDiary(), { ...empty, favourites })
})

test('replacing or deleting a favourite keeps both meals independent', async () => {
  await putEntry(drink, true)
  const later = { ...drink, id: 'drink-2', name: ' caramel   ICE blend ', kcal: 310 }
  await putEntry(later, true)
  const { favourites } = await readDiary()
  assert.deepEqual(favourites, [{ ...later, id: 'caramel ice blend' }])
  await removeFavourite(favourites[0].id)
  assert.deepEqual(await readDiary(), { ...empty, entries: [drink, later] })
})

test('without a connection the last full read is shown, with the time it was saved', async () => {
  await putEntry(drink, false)
  await putPreferences(preferences)
  const before = Date.now()
  await readDiary()
  for (const mode of ['offline', 'hanging'] as const) {
    server.mode = mode
    const { copySavedAt, ...diary } = await readDiary()
    assert.deepEqual(diary, { ...empty, entries: [drink], preferences })
    assert.ok(Date.parse(copySavedAt!) >= before)
  }
  server.mode = 'online'
  assert.equal('copySavedAt' in (await readDiary()), false)
})

test('Bao’s line is still there without a connection, even after a save', async () => {
  server.people.get('person-a')!.bao_lines = [{ id: '2028-07-14', details: { line: 'Soup day!' } }]
  await readDiary()
  await putEntry(drink, false)
  server.mode = 'offline'
  assert.deepEqual((await readDiary()).lines, { '2028-07-14': 'Soup day!' })
})

test('a phone that knows it is offline shows the copy without waiting for a request', async (t) => {
  await putEntry(drink, false)
  await readDiary()
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
  t.after(() => delete (navigator as { onLine?: boolean }).onLine)
  server.requests = []
  assert.ok((await readDiary()).copySavedAt)
  assert.equal(server.requests.length, 0)
})

test('a meal deleted on another device disappears from the copy too', async () => {
  await putEntry(drink, false)
  await readDiary()
  server.people.get('person-a')!.entries = []
  await readDiary()
  server.mode = 'offline'
  assert.deepEqual(await names(), [])
})

test('with no connection and no copy, the diary says it is offline', async () => {
  server.mode = 'offline'
  await assert.rejects(readDiary(), OfflineError)
})

test('an incomplete read leaves the previous copy alone', async () => {
  await putEntry(drink, false)
  await readDiary()
  server.people.get('person-a')!.entries = []
  server.intercept = (_, path) => (path.includes('/preferences') ? new TypeError('Failed to fetch') : undefined)
  assert.deepEqual(await names(), ['Caramel ice blend'])
})

test('an ended login never shows the copy or an empty diary', async () => {
  await putEntry(drink, false)
  await readDiary()
  server.people.delete('person-a')
  await assert.rejects(readDiary(), SignInNeeded)
})

test('a save without a connection fails and changes nothing on the device', async () => {
  await putEntry(drink, false)
  const before = await readDiary()
  server.mode = 'offline'
  await assert.rejects(putEntry({ ...drink, name: 'Changed' }, true), OfflineError)
  await assert.rejects(removeEntry(drink.id), OfflineError)
  await assert.rejects(putPreferences(preferences), OfflineError)
  const { copySavedAt, ...after } = await readDiary()
  assert.deepEqual(after, before)
})

test('saving again after a lost reply does not create a second meal', async () => {
  server.intercept = (method, path) => {
    if (!path.includes('save_meal')) return
    server.intercept = () => undefined
    server.people.get('person-a')!.entries.push({ id: drink.id, details: drink })
    return new TypeError('Failed to fetch')
  }
  await assert.rejects(putEntry(drink, false), OfflineError)
  await putEntry(drink, false)
  assert.deepEqual(await names(), ['Caramel ice blend'])
})

test('a change that was saved is still there when the next read fails', async () => {
  await readDiary()
  await putEntry(drink, true)
  await putPreferences(preferences)
  server.mode = 'offline'
  const saved = await readDiary()
  assert.deepEqual(saved.entries, [drink])
  assert.deepEqual(saved.favourites, [{ ...drink, id: 'caramel ice blend' }])
  assert.deepEqual(saved.preferences, preferences)
  server.mode = 'online'
  await removeEntry(drink.id)
  await removeFavourite('caramel ice blend')
  server.mode = 'offline'
  const removed = await readDiary()
  assert.deepEqual([removed.entries, removed.favourites], [[], []])
})

test('a slow read that began before a save cannot put the old diary back in the copy', async () => {
  await readDiary()
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const answer = server.answer.bind(server)
  server.answer = ((request: Request, url: URL, body: unknown) => {
    const reply = answer(request, url, body)
    return url.pathname.endsWith('/entries') && request.method === 'GET' ? held.then(() => reply) : reply
  }) as typeof server.answer
  server.requests = []
  const slow = readDiary()
  while (server.requests.length < 3) await new Promise((resolve) => setTimeout(resolve, 1))
  await putEntry(drink, false)
  release()
  await slow
  server.mode = 'offline'
  assert.deepEqual(await names(), ['Caramel ice blend'])
})

test('signing out, even offline, removes the copy and the login', async () => {
  await putEntry(drink, false)
  await readDiary()
  server.mode = 'offline'
  await signOut()
  await assert.rejects(readDiary(), SignInNeeded)
  server.mode = 'online'
  await assert.rejects(readDiary(), SignInNeeded)
})

test('a refresh that starts while signing out cannot leave a copy behind', async () => {
  await putEntry(drink, false)
  await readDiary()
  await Promise.all([signOut(), readDiary().catch(() => {}), readDiary().catch(() => {})])
  assert.equal(await readCopy(), undefined)
})

test('a sign-out in another tab stops this tab from saving a copy', async () => {
  server.intercept = (_, path) => {
    if (path.includes('/preferences')) storage.removeItem('bellyabs.session')
    return undefined
  }
  await readDiary().catch(() => {})
  assert.equal(await readCopy(), undefined)
})

test('a copy that belongs to someone else is never shown or changed', async () => {
  const theirs = { owner: 'person-b', savedAt: '2028-07-14T00:00:00Z', diary: { ...empty, entries: [drink] } }
  await writeCopy(theirs)
  await putEntry({ ...drink, id: 'drink-2' }, false)
  assert.deepEqual(await readCopy(), theirs)
  server.mode = 'offline'
  await assert.rejects(readDiary(), OfflineError)
})

test('a paused project shows the copy even after the login has expired', async () => {
  await putEntry(drink, false)
  await readDiary()
  for (const status of [540, 402, 429]) {
    storage.setItem('bellyabs.session', JSON.stringify(server.session('person-a', -10)))
    useCloud(createCloud(server.client(storage), storage, 300)) // the app is opened again
    server.intercept = () => Response.json({ message: 'paused' }, { status })
    const shown = await readDiary()
    assert.ok(shown.copySavedAt, String(status))
    assert.deepEqual(shown.entries, [drink])
    assert.ok(storage.getItem('bellyabs.session'))
  }
  server.intercept = () => undefined
  useCloud(createCloud(server.client(storage), storage, 300))
  assert.equal((await readDiary()).copySavedAt, undefined) // it woke up, and nobody had to sign in again
})

test('what was deleted before the move could finish stays deleted', async () => {
  const db = await openDB('bellyabs', 1, {
    upgrade(db) {
      for (const name of ['entries', 'favourites']) db.createObjectStore(name, { keyPath: 'id' })
      db.createObjectStore('preferences')
    },
  })
  const second = { ...drink, id: 'drink-2', name: 'Teh' }
  await db.put('entries', drink)
  await db.put('entries', second)
  await db.put('favourites', { ...drink, id: 'caramel ice blend' })
  await db.put('favourites', { ...second, id: 'teh' })
  await db.put('preferences', preferences, 'profile')
  db.close()

  server.intercept = (_, path) => (path.includes('/preferences') ? new TypeError('Failed to fetch') : undefined)
  await assert.rejects(moveBrowserDiary(), OfflineError)
  server.intercept = () => undefined
  await readDiary()
  await removeEntry(drink.id)
  await removeFavourite('teh')
  assert.deepEqual(await moveBrowserDiary(), { entries: 0, favourites: 0, feelings: 0, skipped: [] })
  const { entries, favourites } = await readDiary()
  assert.deepEqual(entries, [second])
  assert.deepEqual(favourites.map((f) => f.id), ['caramel ice blend'])
  assert.equal(await moveBrowserDiary(), null)
})

test('a meal deleted while the move is still running stays deleted', async () => {
  const db = await openDB('bellyabs', 1, {
    upgrade(db) {
      for (const name of ['entries', 'favourites']) db.createObjectStore(name, { keyPath: 'id' })
      db.createObjectStore('preferences')
    },
  })
  await db.put('entries', drink)
  db.close()
  await putEntry(drink, false)
  const moving = moveBrowserDiary()
  await removeEntry(drink.id)
  await moving
  assert.deepEqual((await readDiary()).entries, [])
})

test('a meal never lands in another diary when the account changes during a login renewal', async () => {
  await readDiary()
  const renewing = () => {
    storage.setItem('bellyabs.session', JSON.stringify(server.session('person-a', -10)))
    server.intercept = (_, path) => {
      if (path.includes('refresh_token')) storage.setItem('bellyabs.session', JSON.stringify(server.session('person-b')))
      return undefined
    }
  }
  const other = structuredClone(server.people.get('person-b'))
  for (const change of [
    () => putEntry(drink, true),
    () => removeEntry(drink.id),
    () => removeFavourite('teh'),
    () => putPreferences(preferences),
  ]) {
    renewing()
    await assert.rejects(change(), SignInNeeded)
  }
  assert.deepEqual(server.people.get('person-b'), other)
})

test('signing in works even when this browser cannot keep a copy', async () => {
  await signOut()
  globalThis.indexedDB = { open() { throw new DOMException('no', 'InvalidStateError') } } as unknown as IDBFactory
  assert.equal(await signIn('mei@example.com', 'soup'), 'ok')
  assert.deepEqual(await readDiary(), empty)
})

test('switching accounts while a meal is saving leaves the new person’s copy alone', async () => {
  const theirs = { owner: 'person-b', savedAt: '2028-07-14T00:00:00Z', diary: empty }
  server.intercept = (_, path) => {
    if (path.includes('save_meal')) storage.setItem('bellyabs.session', JSON.stringify(server.session('person-b')))
    return undefined
  }
  await writeCopy(theirs)
  await putEntry(drink, false)
  assert.deepEqual(await readCopy(), theirs)
})

test('a tab still showing one diary cannot change another person’s after a switch elsewhere', async () => {
  await putEntry(drink, true)
  await readDiary()
  storage.setItem('bellyabs.session', JSON.stringify(server.session('person-b')))
  const other = structuredClone(server.people.get('person-b'))
  await assert.rejects(putEntry(drink, true), SignInNeeded)
  await assert.rejects(removeEntry(drink.id), SignInNeeded)
  await assert.rejects(removeFavourite('caramel ice blend'), SignInNeeded)
  await assert.rejects(putPreferences(preferences), SignInNeeded)
  assert.deepEqual(server.people.get('person-b'), other)
  assert.deepEqual((await readDiary()).entries, []) // a fresh read shows the new person's own diary
  await putEntry(drink, false)
})

test('someone else signing in never sees the previous diary', async () => {
  await putEntry(drink, false)
  await readDiary()
  assert.equal(await signIn('ravi@example.com', 'laksa'), 'ok')
  server.mode = 'offline'
  await assert.rejects(readDiary(), OfflineError)
})

test('the original browser diary can be read, and nothing here changes it', async () => {
  assert.deepEqual(await readBrowserDiary(), blank)
  assert.deepEqual((await indexedDB.databases()).filter((d) => d.name === 'bellyabs'), [])

  const old = await openDB('bellyabs', 1, {
    upgrade(db) {
      db.createObjectStore('entries', { keyPath: 'id' })
      db.createObjectStore('favourites', { keyPath: 'id' })
      db.createObjectStore('preferences')
    },
  })
  await old.put('entries', drink)
  await old.put('preferences', preferences, 'profile')
  old.close()
  await putEntry({ ...drink, id: 'drink-2' }, true)
  await readDiary()
  await signOut()
  assert.deepEqual(await readBrowserDiary(), { entries: [drink], favourites: [], preferences })
})

test('feelings can be looked back on without a connection, but not changed', async () => {
  server.people.get('person-a')!.doctor_lines = [{ id: '2028-07-14', details: { line: 'Back again?' } }]
  await readDiary()
  await putFeeling(headache)
  await putFeeling({ ...headache, over: true })
  server.mode = 'offline'
  const { copySavedAt, feelings, doctorLines } = await readDiary()
  assert.ok(copySavedAt)
  assert.deepEqual([feelings, doctorLines], [[{ ...headache, over: true }], { '2028-07-14': 'Back again?' }])
  await assert.rejects(putFeeling(headache), OfflineError)
  await assert.rejects(removeFeeling(headache.id), OfflineError)
  server.mode = 'online'
  await removeFeeling(headache.id)
  server.mode = 'offline'
  assert.deepEqual((await readDiary()).feelings, [])
})

test('a read that misses the feelings doesn’t wipe them from the copy', async () => {
  await putFeeling(headache)
  await readDiary()
  await putEntry(drink, false)
  server.intercept = (_, path) => (/feelings|doctor_lines/.test(path) ? new Response(null, { status: 503 }) : undefined)
  const shown = await readDiary()
  assert.deepEqual([shown.entries, shown.feelings], [[drink], undefined])
  server.mode = 'offline'
  const copy = await readDiary()
  assert.deepEqual([copy.entries, copy.feelings, copy.doctorLines], [[drink], [headache], {}])
})

test('saving a feeling doesn’t make a copy that has never held any look complete', async () => {
  server.intercept = (method, path) => (method === 'GET' && path.includes('/feelings') ? new Response(null, { status: 503 }) : undefined)
  await readDiary()
  await putFeeling(headache)
  server.mode = 'offline'
  assert.equal((await readDiary()).feelings, undefined)
})

test('nobody’s feelings reach the next person’s copy', async () => {
  await putFeeling(headache)
  await readDiary()
  await signIn('ravi@example.com', 'laksa')
  server.intercept = (_, path) => (path.includes('/feelings') ? new Response(null, { status: 503 }) : undefined)
  await readDiary()
  assert.equal((await readCopy())!.diary.feelings, undefined)
})
