import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { readBrowserDiary } from '../src/browser-diary'
import { createCloud, OfflineError, SignInNeeded, type Cloud } from '../src/cloud'
import { blankEntry, type Diary, type Entry } from '../src/diary'
import { moveIn } from '../src/move-in'
import { FakeSupabase, memoryStorage } from './fake-supabase'

const meal = (id: string, name = 'Fish soup'): Entry => ({ ...blankEntry('2028-07-14'), id, name, time: '12:30', cents: 0 })
const old: Diary = {
  entries: [meal('1'), meal('2'), meal('3', 'Laksa')],
  favourites: [meal('fish soup')],
  preferences: { name: 'Mei', birthday: '07-14', quiet: true },
}
let server: FakeSupabase
let cloud: Cloud
let marker: Storage
let storage: ReturnType<typeof memoryStorage>

async function keepInBrowser(diary: Diary) {
  const db = await openDB('bellyabs', 1, {
    upgrade(db) {
      db.createObjectStore('entries', { keyPath: 'id' })
      db.createObjectStore('favourites', { keyPath: 'id' })
      db.createObjectStore('preferences')
    },
  })
  for (const entry of diary.entries) await db.put('entries', entry)
  for (const entry of diary.favourites) await db.put('favourites', entry)
  await db.put('preferences', diary.preferences, 'profile')
  db.close()
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  server = new FakeSupabase()
  server.addPerson('person-a', 'mei@example.com', 'soup')
  server.addPerson('person-b', 'ravi@example.com', 'laksa')
  storage = memoryStorage()
  cloud = createCloud(server.client(storage), storage, 100)
  marker = memoryStorage() as unknown as Storage
  await cloud.signIn('mei@example.com', 'soup')
})

test('everything moves once and the browser keeps its own records', async () => {
  await keepInBrowser(old)
  assert.deepEqual(await moveIn(cloud, marker), { entries: 3, favourites: 1, feelings: 0, skipped: [] })
  assert.deepEqual(await cloud.read(), { ...old, lines: {}, feelings: [], doctorLines: {}, kowLines: {}, coachLines: {}, money: { expenses: [], bills: [], cards: [], rates: [] } })
  assert.deepEqual(await readBrowserDiary(), old)

  await cloud.removeEntry('1')
  assert.equal(await moveIn(cloud, marker), null)
  assert.deepEqual((await cloud.read()).entries.map((e) => e.id), ['2', '3']) // a deleted meal stays deleted
})

test('a browser without a diary has nothing to move', async () => {
  assert.equal(await moveIn(cloud, marker), null)
})

test('a move that breaks halfway can be finished without duplicates', async () => {
  await keepInBrowser(old)
  server.intercept = (_, path) => (path.includes('/favourites') ? new TypeError('Failed to fetch') : undefined)
  await assert.rejects(moveIn(cloud, marker), OfflineError)
  server.intercept = () => undefined
  assert.deepEqual(await moveIn(cloud, marker), { entries: 0, favourites: 1, feelings: 0, skipped: [] })
  assert.deepEqual(await cloud.read(), { ...old, lines: {}, feelings: [], doctorLines: {}, kowLines: {}, coachLines: {}, money: { expenses: [], bills: [], cards: [], rates: [] } })
  assert.equal(await moveIn(cloud, marker), null)
})

test('what is already online is kept', async () => {
  await keepInBrowser(old)
  await cloud.saveMeal(meal('1', 'Online version'))
  await cloud.savePreferences({ name: 'Mei Ling', birthday: '', quiet: false })
  assert.equal((await moveIn(cloud, marker))!.entries, 2)
  const diary = await cloud.read()
  assert.equal(diary.entries[0].name, 'Online version')
  assert.equal(diary.preferences.name, 'Mei Ling')
})

test('a refused meal is named once and the rest still move', async () => {
  await keepInBrowser({ ...old, entries: [...old.entries, meal('4', 'Refused pie')] })
  assert.deepEqual(await moveIn(cloud, marker), { entries: 3, favourites: 1, feelings: 0, skipped: ['Refused pie'] })
  assert.equal(await moveIn(cloud, marker), null)
  assert.equal((await readBrowserDiary()).entries.length, 4)
})

test('one person’s meals never move into someone else’s diary', async () => {
  await keepInBrowser(old)
  server.intercept = (_, path) => (path.includes('/favourites') ? new TypeError('Failed to fetch') : undefined)
  await assert.rejects(moveIn(cloud, marker), OfflineError) // started by A, not finished
  server.intercept = () => undefined
  await cloud.signIn('ravi@example.com', 'laksa')
  assert.equal(await moveIn(cloud, marker), null)
  assert.equal(server.people.get('person-b')!.entries.length, 0)
  await cloud.signIn('mei@example.com', 'soup')
  assert.equal((await moveIn(cloud, marker))!.favourites, 1)
  await cloud.signIn('ravi@example.com', 'laksa')
  assert.equal(await moveIn(cloud, marker), null)
})

test('switching accounts in the middle of a move sends nothing to the new one', async () => {
  await keepInBrowser(old)
  const ask = cloud.owner
  cloud.owner = async () => {
    const owner = await ask()
    if (owner === 'person-a') storage.setItem('bellyabs.session', JSON.stringify(server.session('person-b')))
    return owner
  }
  await assert.rejects(moveIn(cloud, marker))
  assert.equal(server.people.get('person-b')!.entries.length, 0)
  assert.equal(JSON.parse(marker.getItem('bellyabs.moved')!).done, false)
})

test('with nothing to move, the login is not even checked', async () => {
  cloud.owner = () => assert.fail('asked who is signed in')
  assert.equal(await moveIn(cloud, marker), null)
  await keepInBrowser(old)
  marker.setItem('bellyabs.moved', JSON.stringify({ owner: 'person-a', done: true }))
  assert.equal(await moveIn(cloud, marker), null)
})

test('nothing moves while signed out', async () => {
  await keepInBrowser(old)
  await cloud.signOut()
  await assert.rejects(moveIn(cloud, marker), SignInNeeded)
  assert.equal(marker.length ?? 0, 0)
})
