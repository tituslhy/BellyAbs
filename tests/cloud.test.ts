import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { steadyFetch, createCloud, BillGone, OfflineError, SignInNeeded, type Cloud } from '../src/cloud'
import { blankEntry, type Entry, type Feeling } from '../src/diary'
import { FakeSupabase, memoryStorage } from './fake-supabase'

const meal = (id: string, more: Partial<Entry> = {}): Entry => ({
  ...blankEntry('2028-07-14'),
  id,
  name: 'Fish soup',
  time: '12:30',
  ...more,
})
const blank = { name: '', birthday: '', quiet: false }
const cough = (id: string, more: Partial<Feeling> = {}): Feeling => ({
  id, name: 'Cough', type: 'cold', level: 'mild', date: '2028-07-10', time: null, last_day: '2028-07-12',
  over: false, medicine: '', doctor: null, mc_days: null, note: '', ...more,
})
const nothing = { entries: [], favourites: [], preferences: blank, lines: {}, feelings: [], doctorLines: {}, kowLines: {}, coachLines: {}, money: { expenses: [], bills: [], cards: [], rates: [] } }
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
  assert.deepEqual(await cloud.read(), nothing)
})

test('the lines Claude leaves for Bao come with the diary, by day, and only this person’s own', async () => {
  const line = (id: string, text: string) => ({ id, details: { line: text } })
  mine().bao_lines = [line('2028-07-14', 'Soup day!'), line('2028-07-15', '<b>Kopi</b> first.')]
  server.addPerson('person-b', 'ravi@example.com', 'laksa').bao_lines = [line('2028-07-14', 'Not yours')]
  server.links.set('person-a', 'person-b')
  assert.deepEqual((await cloud.read()).lines, { '2028-07-14': 'Soup day!', '2028-07-15': '<b>Kopi</b> first.' })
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
  assert.deepEqual(await cloud.read(), nothing)
})

test('a meal the database refuses is an error, not a lost connection', async () => {
  await assert.rejects(cloud.saveMeal(meal('1', { name: 'Refused' })), (e) => !(e instanceof OfflineError) && !(e instanceof SignInNeeded))
})

test('preferences are saved over the previous ones', async () => {
  await cloud.savePreferences({ name: 'Mei', birthday: '07-14', quiet: false })
  await cloud.savePreferences({ name: 'Mei', birthday: '07-14', quiet: true })
  assert.deepEqual((await cloud.read()).preferences, { name: 'Mei', birthday: '07-14', quiet: true })
})

test('adding what is missing never replaces what is online', async () => {
  await cloud.saveMeal(meal('1', { name: 'Online version' }))
  await cloud.savePreferences({ name: 'Mei', birthday: '07-14', quiet: true })
  const added = await cloud.addMissing({
    entries: [meal('1'), meal('2')],
    favourites: [meal('fish soup')],
    preferences: { name: 'Old name', birthday: '', quiet: false },
  }, 'person-a')
  assert.deepEqual(added, { entries: 1, favourites: 1, feelings: 0, skipped: [] })
  const diary = await cloud.read()
  assert.deepEqual(diary.entries.map((e) => e.name), ['Online version', 'Fish soup'])
  assert.equal(diary.preferences.name, 'Mei')
})

test('blank preferences are never uploaded, so a later restore can still fill them', async () => {
  await cloud.addMissing({ entries: [], favourites: [], preferences: blank }, 'person-a')
  assert.equal(mine().preferences.length, 0)
  await cloud.addMissing({ entries: [], favourites: [], preferences: { ...blank, birthday: '07-14' } }, 'person-a')
  assert.equal((await cloud.read()).preferences.birthday, '07-14')
})

test('one refused meal does not hold back the rest', async () => {
  const entries = Array.from({ length: 100 }, (_, i) => meal(String(i), i === 40 ? { name: 'Refused pie' } : {}))
  const added = await cloud.addMissing({ entries, favourites: [], preferences: blank }, 'person-a')
  assert.deepEqual(added, { entries: 99, favourites: 0, feelings: 0, skipped: ['Refused pie'] })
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
  await cloud.savePreferences({ name: 'Mei', birthday: '07-14', quiet: true })
  await cloud.signOut()
  assert.equal(await cloud.signIn('claude@example.com', 'soup'), 'ok')
  assert.deepEqual(await cloud.read(), nothing)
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

test('saving, changing and removing a feeling, with a fresh time for Claude to check against', async () => {
  const before = new Date().toISOString()
  await cloud.saveFeeling(cough('1'))
  const sent = server.requests.at(-1)!.body as { user_id: string; updated_at: string }
  assert.equal(sent.user_id, 'person-a')
  assert.ok(sent.updated_at >= before)
  await cloud.saveFeeling(cough('1', { last_day: '2028-07-14', over: true }))
  assert.deepEqual((await cloud.read()).feelings, [cough('1', { last_day: '2028-07-14', over: true })])
  await cloud.removeFeeling('1')
  assert.deepEqual(await cloud.read(), nothing)
})

test('a feeling needs the right person, a connection and a database that accepts it', async () => {
  await assert.rejects(cloud.saveFeeling(cough('1'), 'person-b'), SignInNeeded)
  await assert.rejects(cloud.removeFeeling('1', 'person-b'), SignInNeeded)
  await assert.rejects(cloud.saveFeeling(cough('1', { name: 'Refused' })), (e) => !(e instanceof OfflineError) && !(e instanceof SignInNeeded))
  server.mode = 'offline'
  await assert.rejects(cloud.saveFeeling(cough('1')), OfflineError)
  assert.equal(mine().feelings.length, 0)
})

test('Claude’s lines for Doctor Siu Mai come by day, apart from Bao’s, and only this person’s own', async () => {
  const line = (id: string, text: string) => ({ id, details: { line: text } })
  mine().bao_lines = [line('2028-07-14', 'Soup day!')]
  mine().doctor_lines = [line('2028-07-14', 'Back again?')]
  server.addPerson('person-b', 'ravi@example.com', 'laksa').doctor_lines = [line('2028-07-14', 'Not yours')]
  server.links.set('person-a', 'person-b')
  const { lines, doctorLines } = await cloud.read()
  assert.deepEqual([lines, doctorLines], [{ '2028-07-14': 'Soup day!' }, { '2028-07-14': 'Back again?' }])
})

test('meals still open when feelings can’t be read, and that never looks like having none', async () => {
  await cloud.saveMeal(meal('1'))
  mine().feelings = Array.from({ length: 501 }, (_, i) => String(i).padStart(4, '0')).map((id) => ({ id, details: cough(id) }))
  const gone = () => Response.json({ code: 'PGRST205', message: 'Could not find the table' }, { status: 404 })
  const problems: [string, () => Response | Error][] = [
    ['/feelings', gone],
    ['/feelings', () => new TypeError('Failed to fetch')],
    ['id=gt.', () => new TypeError('Failed to fetch')], // a part of them is no better than none
  ]
  for (const [where, problem] of problems) {
    server.intercept = (_, path) => (path.includes(where) ? problem() : undefined)
    const diary = await cloud.read()
    assert.equal(diary.entries.length, 1)
    assert.equal(diary.feelings, undefined)
    assert.deepEqual(diary.doctorLines, {})
  }
  server.intercept = (_, path) => (path.includes('/doctor_lines') ? gone() : undefined)
  const diary = await cloud.read()
  assert.equal(diary.feelings!.length, 501)
  assert.equal(diary.doctorLines, undefined)
})

test('adding missing feelings keeps the ones online, and comes after the meals', async () => {
  await cloud.saveFeeling(cough('1', { name: 'Online version' }))
  const file = { entries: [meal('1')], favourites: [], preferences: blank, feelings: [cough('1'), cough('2'), cough('3', { name: 'Refused' })] }
  assert.deepEqual(await cloud.addMissing(file, 'person-a'), { entries: 1, favourites: 0, feelings: 1, skipped: ['Refused'] })
  assert.deepEqual((await cloud.read()).feelings!.map((f) => f.name), ['Online version', 'Cough'])
  server.intercept = (_, path) => (path.includes('/feelings') ? new TypeError('Failed to fetch') : undefined)
  await assert.rejects(cloud.addMissing({ ...file, entries: [meal('2')] }, 'person-a'), OfflineError)
  assert.equal(mine().entries.length, 2)
})

const rent = { id: 'rent', name: 'Rent', category: 'home' as const, cents: 90_000, day: 1, from: '2020-01' }

test('money comes with the diary, and a database without it says nothing rather than zero', async () => {
  await cloud.saveCard({ id: 'blue', name: 'Blue card' }, 'person-a')
  await cloud.saveExpense({ id: 'bus', name: 'Bus', category: 'transport', date: '2020-01-02', cents: 200, note: '', method: 'card:blue' }, 'person-a')
  const { money } = await cloud.read()
  assert.deepEqual([money!.expenses.map((e) => e.id), money!.cards.map((c) => c.name)], [['bus'], ['Blue card']])
  server.keepsMoney = false
  const without = await cloud.read()
  assert.equal('money' in without, false)
  assert.deepEqual(without.entries, [])
  const added = await cloud.addMissing({ ...nothing, entries: [meal('1')] }, 'person-a')
  assert.deepEqual(added.skipped, [])
})

test('restoring money fills the gaps, and doesn’t bring back a deleted month of a bill', async () => {
  await cloud.saveBill(rent, 'person-a')
  const first = (await cloud.read()).money!
  await cloud.removeExpense('bill-rent-2020-01', 'person-a')
  const backup = (await cloud.read()).money!
  assert.equal(backup.expenses.length, first.expenses.length - 1)
  server.people.get('person-a')!.expenses = []
  server.people.get('person-a')!.regular_bills = []
  const added = await cloud.addMissing({ ...nothing, money: backup }, 'person-a')
  assert.deepEqual([added.expenses, added.bills], [backup.expenses.length, 1])
  const after = (await cloud.read()).money!
  assert.deepEqual(after.expenses.map((e) => e.id).sort(), backup.expenses.map((e) => e.id).sort())
})

test('a change to a bill that was stopped meanwhile doesn’t bring it back', async () => {
  await cloud.saveBill(rent, 'person-a')
  await cloud.removeBill('rent', 'person-a')
  await assert.rejects(cloud.saveBill({ ...rent, cents: 100_000 }, 'person-a', true), BillGone)
  assert.equal(mine().regular_bills.length, 0)
})

test('restoring an old file doesn’t write a stopped bill’s months since then as paid', async () => {
  await cloud.addMissing({ ...nothing, money: { expenses: [], cards: [], bills: [{ ...rent, added_through: '2020-02' }] } }, 'person-a')
  const { money } = await cloud.read()
  // At most this month's, if its day has come.
  assert.ok(money!.expenses.length <= 1, String(money!.expenses.length))
})

test('changing a bill leaves the months it already added as they were', async () => {
  await cloud.saveBill(rent, 'person-a')
  const before = (await cloud.read()).money!
  await cloud.saveBill({ ...rent, cents: 100_000 }, 'person-a', true)
  const after = (await cloud.read()).money!
  assert.equal(after.bills[0].cents, 100_000)
  assert.equal(after.bills[0].added_through, before.bills[0].added_through)
  assert.ok(after.bills[0].added_through)
  assert.deepEqual(after.expenses.map((e) => e.cents), before.expenses.map(() => 90_000))
})

const versions = [{ from: '2020-01', asOf: '2020-01-01', kind: 'miles' as const, base: 1, rules: [] }]
const rated = () => mine().card_rates.push({ id: 'blue', details: { id: 'blue', versions } })

test('card rates come with the money, and without them the books still open', async () => {
  rated()
  await cloud.saveMileValue('blue', 0.02, 'person-a')
  assert.deepEqual((await cloud.read()).money!.rates, [{ id: 'blue', versions, mileValue: 0.02 }])
  // One that can't be used means none can be trusted.
  mine().card_rates.push({ id: 'bad', details: { id: 'bad', versions: [] } })
  const { money } = await cloud.read()
  assert.ok(money)
  assert.equal(money.rates, undefined)
  server.keepsRates = false
  assert.deepEqual((await cloud.read()).money!.expenses, [])
  assert.equal((await cloud.read()).money!.rates, undefined)
})

test('restoring card rates keeps the ones already there, and says if it can’t keep them', async () => {
  rated()
  const money = { expenses: [], bills: [], cards: [], rates: [{ id: 'blue', versions: [{ ...versions[0], base: 2 }] }, { id: 'red', versions, mileValue: 0.01 }] }
  await cloud.addMissing({ ...nothing, money }, 'person-a')
  const after = (await cloud.read()).money!.rates!
  assert.deepEqual(after.map((r) => [r.id, r.versions[0].base, r.mileValue]), [['blue', 1, undefined], ['red', 1, 0.01]])
  server.keepsRates = false
  assert.deepEqual((await cloud.addMissing({ ...nothing, money }, 'person-a')).skipped, ['your card rates'])
})

test('a line for the Coach is marked once something is logged, or confirmed, after it was left', async () => {
  const line = (id: string, updated_at: string) => ({ id, details: { line: 'Off you go.' }, updated_at })
  const felt = (id: string, created_at: string, updated_at = created_at, more: Partial<Feeling> = {}) =>
    ({ id, details: cough(id, more), created_at, updated_at })
  mine().coach_lines = [line('2028-07-14', '2028-07-14T08:00:00+00:00')]
  mine().feelings = [
    felt('before', '2028-07-14T07:00:00+00:00'),
    felt('after', '2028-07-14T09:00:00+00:00'),
    felt('still-there', '2028-07-10T07:00:00+00:00', '2028-07-14T10:00:00+00:00'),
    // “Better” changes the row too, but nothing new is wrong.
    felt('gone', '2028-07-10T07:00:00+00:00', '2028-07-14T10:00:00+00:00', { over: true }),
  ]
  const read = await cloud.read()
  assert.deepEqual(read.newerThanCoach, { '2028-07-14': ['after', 'still-there'] })
  assert.equal(read.feelings!.length, 4)
  // A newer line from Claude has the last word again.
  mine().coach_lines = [line('2028-07-14', '2028-07-14T11:00:00+00:00')]
  assert.equal((await cloud.read()).newerThanCoach, undefined)
})
