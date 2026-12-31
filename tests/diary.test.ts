import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { blankEntry, localDate, repeatEntry, shiftDate, summarise, type Entry } from '../src/diary'
import { putEntry, putPreferences, readDiary, removeEntry, removeFavourite } from '../src/store'

const drink: Entry = {
  id: 'drink-1',
  name: 'Caramel ice blend',
  kind: 'drink',
  date: '2028-01-28',
  time: '15:43',
  portion: 0.5,
  cents: 850,
  kcal: 351,
  protein: 4,
  carbs: 63,
  fat: 8,
  caffeine: 75,
  fibre: 1,
  sugar: 55,
  sodium: 240,
  source: 'Example label',
  note: 'Less ice',
}

test('half a drink contributes half the nutrition and caffeine but all S$8.50 paid', () => {
  assert.deepEqual(summarise([drink]), {
    kcal: { value: 175.5, missing: 0 },
    protein: { value: 2, missing: 0 },
    carbs: { value: 31.5, missing: 0 },
    fat: { value: 4, missing: 0 },
    caffeine: { value: 37.5, missing: 0 },
    fibre: { value: 0.5, missing: 0 },
    sugar: { value: 27.5, missing: 0 },
    sodium: { value: 120, missing: 0 },
    cents: { value: 850, missing: 0 },
  })
})

test('empty dates have no known totals and no missing entries', () => {
  const totals = summarise([])
  assert.equal(Object.keys(totals).length, 9)
  for (const total of Object.values(totals)) {
    assert.deepEqual(total, { value: null, missing: 0 })
  }
})

test('a gift costs zero while an unpriced meal leaves spending incomplete', () => {
  const meal = blankEntry('2028-01-28')
  const gift = { ...drink, cents: 0, caffeine: 0 }
  assert.deepEqual(summarise([meal]).cents, { value: null, missing: 1 })
  const totals = summarise([meal, gift])
  assert.deepEqual(totals.cents, { value: 0, missing: 1 })
  assert.deepEqual(totals.caffeine, { value: 0, missing: 1 })
  assert.deepEqual(totals.kcal, { value: 175.5, missing: 1 })
  assert.deepEqual(summarise([meal, gift, drink]).kcal, { value: 351, missing: 1 })
})

test('local days roll over at midnight, including leap days and year boundaries', () => {
  assert.equal(localDate(new Date(2028, 0, 1, 0, 1)), '2028-01-01')
  assert.equal(localDate(new Date(2028, 0, 1, 23, 59)), '2028-01-01')
  assert.equal(shiftDate('2028-01-01', -1), '2027-12-31')
  assert.equal(shiftDate('2028-02-28', 1), '2028-02-29')
  assert.equal(shiftDate('2028-02-28', 7), '2028-03-06')
})

test('repeating a drink creates an independent entry for the selected day at the current time', (t) => {
  t.mock.method(
    globalThis,
    'Date',
    class extends Date {
      constructor() {
        super(2028, 0, 30, 8, 5)
      }
    },
  )
  const copy = repeatEntry(drink, '2028-01-29')
  assert.ok(copy.id)
  assert.notEqual(copy.id, drink.id)
  assert.deepEqual(copy, { ...drink, id: copy.id, date: '2028-01-29', time: '08:05' })
  assert.equal(drink.date, '2028-01-28')
  assert.equal(drink.time, '15:43')
})

describe('local diary', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
  })

  test('a fresh diary is empty and preferences survive a subsequent meal save', async () => {
    assert.deepEqual(await readDiary(), {
      entries: [],
      favourites: [],
      preferences: { name: '', birthday: '', quiet: false },
    })
    const preferences = { name: 'Mina', birthday: '01-28', quiet: true }
    await putPreferences(preferences)
    await putEntry(drink, false)
    assert.deepEqual(await readDiary(), { entries: [drink], favourites: [], preferences })
  })

  test('moving an entry past midnight replaces it and leaves its saved recipe intact', async () => {
    await putEntry(drink, true)
    const moved = { ...drink, date: '2028-01-29', time: '00:03', portion: 1, cents: 0 }
    await putEntry(moved, false)
    const { entries, favourites } = await readDiary()
    assert.deepEqual(entries, [moved])
    assert.deepEqual(favourites, [{ ...drink, id: 'caramel ice blend' }])
    await removeEntry(moved.id)
    const after = await readDiary()
    assert.deepEqual(after.entries, [])
    assert.deepEqual(after.favourites, favourites)
  })

  test('replacing or deleting a favourite keeps both meals independent', async () => {
    await putEntry(drink, true)
    const later = { ...drink, id: 'drink-2', name: ' caramel   ICE blend ', kcal: 310 }
    await putEntry(later, true)
    const { favourites } = await readDiary()
    assert.deepEqual(favourites, [{ ...later, id: 'caramel ice blend' }])
    await removeFavourite(favourites[0].id)
    const after = await readDiary()
    assert.deepEqual(after.favourites, [])
    assert.deepEqual(after.entries, [drink, later])
  })

  test('a failed second write rolls back both changes', async (t) => {
    await putEntry(drink, false)
    const before = await readDiary()
    const put = IDBObjectStore.prototype.put
    let count = 0
    t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, value: Entry) {
      if (++count === 2) throw new DOMException('Storage full', 'QuotaExceededError')
      return put.call(this, value)
    })
    await assert.rejects(putEntry({ ...drink, kcal: 123 }, true), { name: 'QuotaExceededError' })
    assert.deepEqual(await readDiary(), before)
  })
})
