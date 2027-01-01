import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseBackup } from '../src/backup'
import { createCloud, OfflineError, SESSION_KEY, SignInNeeded } from '../src/cloud'
import { readCopy } from '../src/device-copy'
import { blankEntry, type Diary, type Entry, type Feeling } from '../src/diary'
import { putEntry, putFeeling, putPreferences, readDiary, restoreDiary, signIn, useCloud } from '../src/store'
import { Settings } from '../src/Views'
import { FakeSupabase, memoryStorage } from './fake-supabase'

const drink: Entry = {
  ...blankEntry('2028-08-15'), id: 'kopi', name: 'Kopi', kind: 'drink', time: '00:00',
  portion: 0.5, cents: 0, caffeine: 80.5, note: 'A gift', source: 'Cafe menu',
}
const meal: Entry = { ...blankEntry('0001-01-01'), id: 'rice', name: 'Chicken rice', time: '23:59' }
const preferences = { name: 'Jo', birthday: '02-29', quiet: true }
const migraine: Feeling = {
  id: 'migraine', name: 'Migraine', type: 'head', level: 'awful', date: '2028-02-28', time: '00:00', last_day: '2028-02-29',
  over: true, medicine: 'Two tablets', doctor: '2028-02-29', mc_days: 1, cents: 4250, note: 'After a late night',
}
const dentist: Feeling = {
  ...migraine, id: 'dentist', name: 'Dentist', type: 'checkup', level: null, date: '2028-03-01', time: null, last_day: '2028-03-01',
  medicine: '', doctor: null, mc_days: null, cents: 0, note: '',
}
const diary: Diary = { entries: [drink, meal], favourites: [drink], preferences, feelings: [dentist, migraine] }
const noMoney = { expenses: [], bills: [], cards: [], rates: [] }
let server: FakeSupabase
let storage: ReturnType<typeof memoryStorage>

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  server = new FakeSupabase()
  server.addPerson('jo', 'jo@example.test', 'fictional')
  storage = memoryStorage()
  useCloud(createCloud(server.client(storage), storage))
  assert.equal(await signIn('jo@example.test', 'fictional'), 'ok')
  server.requests = []
})

test('a download keeps unknown values, a free drink and a leap birthday', async () => {
  await putEntry(drink, true)
  await putEntry(meal, false)
  await putPreferences(preferences)
  await putFeeling(dentist)
  await putFeeling(migraine)
  const html = renderToStaticMarkup(createElement(Settings, {
    diary: await readDiary(), viewOnly: false, restore: restoreDiary, save: putPreferences,
    signOut: () => {}, remove: async () => {}, saveCard: async () => {},
  }))
  const download = html.match(/href="data:application\/json[^,]*,([^"]+)"/)
  assert.ok(download)
  assert.deepEqual(parseBackup(decodeURIComponent(download[1])), { ...diary, money: { expenses: [], bills: [], cards: [], rates: [] } })
})

test('only diary fields survive, even inside meals, favourites and preferences', () => {
  const extra = { ...drink, user_id: 'other' }
  assert.deepEqual(parseBackup(JSON.stringify({
    entries: [extra, meal], favourites: [extra], preferences: { ...preferences, extra: true },
    feelings: [dentist, { ...migraine, user_id: 'other' }], doctorLines: { '2028-08-15': 'Back again?' },
    copySavedAt: '2028-08-15', extra: 'unknown',
  })), diary)
})

test('accepts the app’s date range, Unicode favourite ids, blank preferences and zero portions', () => {
  const file = {
    entries: [meal, { ...drink, date: '9999-12-31', portion: 0 }],
    favourites: [{ ...meal, id: '🍚'.repeat(200), portion: 1.5 }],
    preferences: { name: '', birthday: '', quiet: false },
  }
  assert.deepEqual(parseBackup(JSON.stringify(file)), file)
})

test('a file downloaded before saturated fat and cholesterol were tracked still opens, with both unknown', () => {
  const older = ({ saturated_fat, cholesterol, ...entry }: Entry) => entry
  const file = { ...diary, entries: diary.entries.map(older), favourites: diary.favourites.map(older) }
  assert.deepEqual(parseBackup(JSON.stringify(file)), diary)
})

test('a file downloaded before feelings were tracked still restores, and says nothing about them', async () => {
  const { feelings, ...older } = diary
  const file = parseBackup(JSON.stringify(older))
  assert.deepEqual(file, older)
  assert.ok(!('feelings' in file))
  assert.deepEqual(await restoreDiary(file), { entries: 2, favourites: 1, feelings: 0, skipped: [] })
})

test('a file says so when it leaves out feelings that couldn’t be read', () => {
  const page = (shown: Diary) => renderToStaticMarkup(createElement(Settings, {
    diary: shown, viewOnly: false, restore: restoreDiary, save: putPreferences, signOut: () => {}, remove: async () => {}, saveCard: async () => {},
  }))
  const warning = /feelings couldn’t be loaded/
  assert.doesNotMatch(page(diary), warning)
  const { feelings, ...partly } = diary
  assert.match(page(partly), warning)
})

test('a feeling without a bill restores with the bill unknown, never as zero', () => {
  const { cents, ...claudes } = migraine
  const file = parseBackup(JSON.stringify({ ...diary, feelings: [claudes, dentist] }))
  assert.deepEqual(file.feelings!.map((f) => f.cents), [null, 0])
})

function refused(value: unknown) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  assert.throws(() => parseBackup(text), (error) =>
    error instanceof Error && error.name === 'Error' && error.message.length > 0, text)
  assert.deepEqual(server.requests, [])
}

test('refuses broken JSON and incomplete diaries before sending anything', () => {
  for (const value of ['{', null, [], {}, { ...diary, entries: [null] }, { ...diary, favourites: [42] }])
    refused(value)
  for (const key of ['entries', 'favourites', 'preferences']) {
    for (const value of [undefined, null, false, key === 'preferences' ? [] : {}])
      refused({ ...diary, [key]: value })
  }
})

test('checks every meal and favourite, including the last one', () => {
  const invalid: Record<string, unknown[]> = {
    id: [undefined, null, 1, '', '  ', 'a'.repeat(201)],
    name: [undefined, false, '', '  '],
    kind: [undefined, 'snack'],
    date: [undefined, 20280101, '0000-12-31', '2027-02-29', '1900-02-29', '2028-04-31', '2028-00-01', '2028-1-1'],
    time: [undefined, 1234, '9:00', '24:00', '12:60', '12:00:00'],
    portion: [null, undefined, '1', -0.1],
    source: [undefined, false],
    note: [undefined, null],
  }
  const numbers = ['cents', 'kcal', 'protein', 'carbs', 'fat', 'caffeine', 'fibre', 'sugar', 'sodium', 'saturated_fat', 'cholesterol']
  for (const field of numbers) {
    invalid[field] = [false, '0', -1]
    if (!['saturated_fat', 'cholesterol'].includes(field)) invalid[field].push(undefined)
  }
  invalid.cents.push(1.5)
  for (const list of ['entries', 'favourites']) {
    refused({ ...diary, [list]: [drink, { ...meal, id: drink.id }] })
    for (const [key, values] of Object.entries(invalid)) {
      for (const value of values) refused({ ...diary, [list]: [drink, { ...meal, [key]: value }] })
    }
    // JSON.stringify turns Infinity into null. A large exponent overflows when parsed.
    for (const key of ['portion', ...numbers]) {
      refused(JSON.stringify({ ...diary, [list]: [drink, { ...meal, [key]: 'overflow' }] }).replace('"overflow"', '1e999'))
    }
  }
})

test('checks every feeling, including the last one', () => {
  const invalid: Record<string, unknown[]> = {
    id: [undefined, '', 'a'.repeat(201)],
    name: [undefined, 5, ' '],
    type: [undefined, 'mood'],
    level: [undefined, 'dreadful', 3],
    date: [undefined, '2028-02-30'],
    time: [undefined, '24:00'],
    last_day: [undefined, null, '2028-02-27', '2028-02-30'],
    over: [undefined, 'yes'],
    medicine: [undefined, null],
    doctor: [undefined, 'Tuesday'],
    mc_days: [undefined, -1, 0.5, '2'],
    cents: [-1, 10.5, '42'],
    note: [undefined, null],
  }
  refused({ ...diary, feelings: {} })
  refused({ ...diary, feelings: null })
  refused({ ...diary, feelings: [dentist, { ...migraine, id: dentist.id }] })
  for (const [key, values] of Object.entries(invalid))
    for (const value of values) refused({ ...diary, feelings: [dentist, { ...migraine, [key]: value }] })
})

test('refuses invalid preferences after valid meals', () => {
  for (const change of [
    { name: undefined }, { name: 5 }, { quiet: undefined }, { quiet: 'false' },
    ...[undefined, null, 1231, '2-03', '02-30', '04-31', '13-01', '12-00', '2028-08-15'].map(birthday => ({ birthday })),
  ]) refused({ ...diary, preferences: { ...preferences, ...change } })
})

test('restore fills gaps once and keeps online meals, favourites and preferences', async () => {
  const online = { ...drink, cents: 220 }
  const profile = { ...preferences, quiet: false }
  await putEntry(online, true)
  await putPreferences(profile)
  const file = { ...diary, favourites: [drink, meal] }
  assert.deepEqual(await restoreDiary(file), { entries: 1, favourites: 1, feelings: 2, skipped: [] })
  assert.deepEqual(await restoreDiary(file), { entries: 0, favourites: 0, feelings: 0, skipped: [] })
  assert.deepEqual(await readDiary(), { entries: [online, meal], favourites: [online, meal], preferences: profile, lines: {}, feelings: [dentist, migraine], doctorLines: {}, kowLines: {}, coachLines: {}, money: noMoney })
})

test('cash and NETS survive a download and restore', async () => {
  const entries = [{ ...drink, method: 'cash' }, { ...meal, method: 'nets' }]
  await restoreDiary({ ...diary, entries })
  assert.deepEqual((await readDiary()).entries.map((entry) => entry.method).sort(), ['cash', 'nets'])
})

test('one refused meal is named and the rest are added', async () => {
  const refusedMeal = { ...meal, id: 'pie', name: 'Refused pie' }
  const file = { ...diary, entries: [drink, refusedMeal, meal] }
  assert.deepEqual(await restoreDiary(file), { entries: 2, favourites: 1, feelings: 2, skipped: ['Refused pie'] })
  assert.deepEqual(await readDiary(), { ...diary, lines: {}, doctorLines: {}, kowLines: {}, coachLines: {}, money: noMoney })
})

test('a missing or switched login blocks restore before sending anything', async () => {
  await readDiary()
  server.requests = []
  storage.removeItem(SESSION_KEY)
  await assert.rejects(restoreDiary(diary), SignInNeeded)
  storage.setItem(SESSION_KEY, JSON.stringify(server.session('someone-else')))
  await assert.rejects(restoreDiary(diary), SignInNeeded)
  assert.deepEqual(server.requests, [])
})

test('a lost connection partway through can be retried safely', async () => {
  server.intercept = (_, path) => path.includes('/favourites') ? new TypeError('Failed to fetch') : undefined
  await assert.rejects(restoreDiary(diary), OfflineError)
  server.intercept = () => undefined
  assert.deepEqual(await restoreDiary(diary), { entries: 0, favourites: 1, feelings: 2, skipped: [] })
  assert.deepEqual(await readDiary(), { ...diary, lines: {}, doctorLines: {}, kowLines: {}, coachLines: {}, money: noMoney })
})

test('an older read cannot overwrite the copy refreshed after restore', async () => {
  const cloud = createCloud(server.client(storage), storage)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const old = await readDiary()
  useCloud({ ...cloud, read: async () => { await held; return old } })
  const slow = readDiary()
  await restoreDiary(diary)
  useCloud(cloud)
  await readDiary()
  release()
  await slow
  assert.deepEqual((await readCopy())?.diary, { ...diary, lines: {}, doctorLines: {}, kowLines: {}, coachLines: {}, money: noMoney })
})
