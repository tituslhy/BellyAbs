import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { steadyFetch, createCloud, OfflineError, SignInNeeded, type Cloud } from '../src/cloud'
import { blankEntry, type Entry } from '../src/diary'
import { FakeSupabase, memoryStorage } from './fake-supabase'

const meal = (id: string, more: Partial<Entry> = {}): Entry => ({
  ...blankEntry('2028-01-28'),
  id,
  name: 'Fish soup',
  time: '12:30',
  ...more,
})
const blank = { name: '', birthday: '', quiet: false }
let server: FakeSupabase
let cloud: Cloud
let storage: ReturnType<typeof memoryStorage>

beforeEach(async () => {
  server = new FakeSupabase()
  server.addPerson('person-a', 'mei@example.com', 'soup')
  storage = memoryStorage()
  cloud = createCloud(server.client(storage), storage, 50)
  assert.equal(await cloud.signIn(' Mei@Example.com ', 'soup'), 'ok')
  server.requests = []
})
const mine = () => server.people.get('person-a')!

test('signing in explains what went wrong', async () => {
  assert.equal(await cloud.signIn('mei@example.com', 'laksa'), 'wrong')
  server.intercept = () => Response.json({ error_code: 'over_request_rate_limit', msg: 'slow down' }, { status: 429 })
  assert.equal(await cloud.signIn('mei@example.com', 'soup'), 'wait')
  server.mode = 'offline'
  assert.equal(await cloud.signIn('mei@example.com', 'soup'), 'offline')
  server.mode = 'hanging'
  assert.equal(await cloud.signIn('mei@example.com', 'soup'), 'offline')
})

test('a new diary is empty, with blank preferences', async () => {
  assert.deepEqual(await cloud.read(), { entries: [], favourites: [], preferences: blank, lines: {} })
})

test('the lines Claude leaves for Bao come with the diary, by day, and only this person’s own', async () => {
  const line = (id: string, text: string) => ({ id, details: { line: text } })
  mine().bao_lines = [line('2028-01-28', 'Soup day!'), line('2028-01-29', '<b>Kopi</b> first.')]
  server.addPerson('person-b', 'ravi@example.com', 'laksa').bao_lines = [line('2028-01-28', 'Not yours')]
  server.links.set('person-a', 'person-b')
  assert.deepEqual((await cloud.read()).lines, { '2028-01-28': 'Soup day!', '2028-01-29': '<b>Kopi</b> first.' })
})

test('every meal is read when there are more than one request can carry', async () => {
  const ids = Array.from({ length: 1001 }, (_, i) => String(i).padStart(4, '0'))
  // Stored back to front: a database promises no order unless it is asked for one.
  mine().entries = ids.map((id) => ({ id, details: meal(id) })).reverse()
  assert.deepEqual((await cloud.read()).entries.map((e) => e.id), ids)
})

test('losing one page fails the whole read instead of returning part of the diary', async () => {
  mine().entries = Array.from({ length: 501 }, (_, i) => String(i).padStart(4, '0')).map((id) => ({ id, details: meal(id) }))
  server.intercept = (_, path) => (path.includes('id=gt.') ? new TypeError('Failed to fetch') : undefined)
  await assert.rejects(cloud.read(), OfflineError)
})

test('no connection, a hanging request and a server fault all count as offline', async () => {
  for (const mode of ['offline', 'hanging'] as const) {
    server.mode = mode
    await assert.rejects(cloud.read(), OfflineError)
    await assert.rejects(cloud.saveMeal(meal('1')), OfflineError)
  }
  server.mode = 'online'
  server.intercept = () => Response.json({ message: 'paused' }, { status: 540 })
  await assert.rejects(cloud.read(), OfflineError)
})

test('an ended login asks for sign-in, but only once the server has said so', async () => {
  storage.setItem('bellyabs.session', JSON.stringify(server.session('person-a', -10)))
  server.mode = 'offline'
  await assert.rejects(cloud.owner(), OfflineError)
  server.mode = 'online'
  cloud = createCloud(server.client(storage), storage, 1000) // the app is opened again
  assert.equal(await cloud.owner(), 'person-a')

  server.people.delete('person-a')
  await assert.rejects(cloud.read(), SignInNeeded)
  await cloud.signOut()
  await assert.rejects(cloud.owner(), SignInNeeded)
  await assert.rejects(cloud.saveMeal(meal('1')), SignInNeeded)
})

test('signing out forgets the login on this device even when nothing answers', async () => {
  assert.equal(cloud.savedOwner(), 'person-a')
  server.mode = 'hanging'
  await cloud.signOut()
  assert.equal(storage.getItem('bellyabs.session'), null)
  assert.equal(cloud.savedOwner(), undefined)

  // An expired login is still being renewed when the person signs out.
  server.mode = 'online'
  await cloud.signIn('mei@example.com', 'soup')
  storage.setItem('bellyabs.session', JSON.stringify(server.session('person-a', -10)))
  server.mode = 'hanging'
  const renewing = cloud.owner().catch(() => {})
  await cloud.signOut()
  await renewing
  assert.equal(storage.getItem('bellyabs.session'), null)
  await assert.rejects(cloud.owner(), SignInNeeded)

  // The renewal finally goes through, and the login still doesn't come back.
  server.mode = 'online'
  await new Promise((resolve) => setTimeout(resolve, 5000))
  assert.equal(storage.getItem('bellyabs.session'), null)
})

test('saving, changing and removing a meal and its favourite', async () => {
  await cloud.saveMeal(meal('1'))
  await cloud.saveMeal(meal('1', { cents: 0 }), 'fish soup')
  const diary = await cloud.read()
  assert.deepEqual(diary.entries, [meal('1', { cents: 0 })])
  assert.deepEqual(diary.favourites, [meal('fish soup', { cents: 0 })])
  await cloud.removeEntry('1')
  await cloud.removeFavourite('fish soup')
  assert.deepEqual(await cloud.read(), { entries: [], favourites: [], preferences: blank, lines: {} })
})

test('a meal the database refuses is an error, not a lost connection', async () => {
  await assert.rejects(cloud.saveMeal(meal('1', { name: 'Refused' })), (e) => !(e instanceof OfflineError) && !(e instanceof SignInNeeded))
})

test('preferences are saved over the previous ones', async () => {
  await cloud.savePreferences({ name: 'Mei', birthday: '01-28', quiet: false })
  await cloud.savePreferences({ name: 'Mei', birthday: '01-28', quiet: true })
  assert.deepEqual((await cloud.read()).preferences, { name: 'Mei', birthday: '01-28', quiet: true })
})

test('adding what is missing never replaces what is online', async () => {
  await cloud.saveMeal(meal('1', { name: 'Online version' }))
  await cloud.savePreferences({ name: 'Mei', birthday: '01-28', quiet: true })
  const added = await cloud.addMissing({
    entries: [meal('1'), meal('2')],
    favourites: [meal('fish soup')],
    preferences: { name: 'Old name', birthday: '', quiet: false },
  }, 'person-a')
  assert.deepEqual(added, { entries: 1, favourites: 1, skipped: [] })
  const diary = await cloud.read()
  assert.deepEqual(diary.entries.map((e) => e.name), ['Online version', 'Fish soup'])
  assert.equal(diary.preferences.name, 'Mei')
})

test('blank preferences are never uploaded, so a later restore can still fill them', async () => {
  await cloud.addMissing({ entries: [], favourites: [], preferences: blank }, 'person-a')
  assert.equal(mine().preferences.length, 0)
  await cloud.addMissing({ entries: [], favourites: [], preferences: { ...blank, birthday: '01-28' } }, 'person-a')
  assert.equal((await cloud.read()).preferences.birthday, '01-28')
})

test('one refused meal does not hold back the rest', async () => {
  const entries = Array.from({ length: 100 }, (_, i) => meal(String(i), i === 40 ? { name: 'Refused pie' } : {}))
  const added = await cloud.addMissing({ entries, favourites: [], preferences: blank }, 'person-a')
  assert.deepEqual(added, { entries: 99, favourites: 0, skipped: ['Refused pie'] })
  assert.equal(mine().entries.length, 99)
})

test('adding what is missing stops when the connection drops', async () => {
  server.mode = 'offline'
  await assert.rejects(cloud.addMissing({ entries: [meal('1')], favourites: [], preferences: blank }, 'person-a'), OfflineError)
})

test('the connector’s login never mixes the diary it helps with into its own', async () => {
  server.addPerson('helper', 'claude@example.com', 'soup')
  server.links.set('helper', 'person-a')
  await cloud.saveMeal(meal('1'), 'fish soup')
  await cloud.savePreferences({ name: 'Mei', birthday: '01-28', quiet: true })
  await cloud.signOut()
  assert.equal(await cloud.signIn('claude@example.com', 'soup'), 'ok')
  assert.deepEqual(await cloud.read(), { entries: [], favourites: [], preferences: blank, lines: {} })
  await cloud.removeEntry('1')
  assert.equal(mine().entries.length, 1)
})

test('a sign-in that gets lost on the way is sent once more, and nothing else is', async () => {
  const signIn = 'https://example.test/auth/v1/token?grant_type=password'
  let sent = 0
  const lose = (times: number, how: 'dropped' | 'silent') => steadyFetch(async (_input, init) => {
    if (++sent > times) return new Response('ok')
    if (how === 'dropped') throw new TypeError('Failed to fetch')
    return new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)))
  }, 20)
  const awake = setTimeout(() => {}, 1000) // the timers of abort signals don't keep the test running
  for (const how of ['dropped', 'silent'] as const) {
    sent = 0
    assert.equal(await (await lose(1, how)(signIn, { method: 'POST' })).text(), 'ok')
    assert.equal(sent, 2)
    sent = 0
    await assert.rejects(lose(2, how)(signIn, { method: 'POST' }))
    assert.equal(sent, 2)
  }
  clearTimeout(awake)
  sent = 0
  await assert.rejects(lose(1, 'dropped')('https://example.test/rest/v1/rpc/save_meal', { method: 'POST' }))
  assert.equal(sent, 1)
})
