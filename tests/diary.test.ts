import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blankEntry, localDate, repeatEntry, shiftDate, summarise, type Entry } from '../src/diary'

const drink: Entry = {
  id: 'drink-1',
  name: 'Caramel ice blend',
  kind: 'drink',
  date: '2028-07-14',
  time: '15:43',
  portion: 0.5,
  cents: 850,
  kcal: 351,
  protein: 4,
  carbs: 63,
  fat: 8,
  saturated_fat: 5,
  caffeine: 75,
  fibre: 1,
  sugar: 55,
  sodium: 240,
  cholesterol: 30,
  source: 'Example label',
  note: 'Less ice',
}

test('half a drink contributes half the nutrition and caffeine but all S$8.50 paid', () => {
  assert.deepEqual(summarise([drink]), {
    kcal: { value: 175.5, missing: 0 },
    protein: { value: 2, missing: 0 },
    carbs: { value: 31.5, missing: 0 },
    fat: { value: 4, missing: 0 },
    saturated_fat: { value: 2.5, missing: 0 },
    caffeine: { value: 37.5, missing: 0 },
    fibre: { value: 0.5, missing: 0 },
    sugar: { value: 27.5, missing: 0 },
    sodium: { value: 120, missing: 0 },
    cholesterol: { value: 15, missing: 0 },
    cents: { value: 850, missing: 0 },
  })
})

test('empty dates have no known totals and no missing entries', () => {
  const totals = summarise([])
  assert.equal(Object.keys(totals).length, 11)
  for (const total of Object.values(totals)) {
    assert.deepEqual(total, { value: null, missing: 0 })
  }
})

test('a gift costs zero while an unpriced meal leaves spending incomplete', () => {
  const meal = blankEntry('2028-07-14')
  const gift = { ...drink, cents: 0, caffeine: 0 }
  assert.deepEqual(summarise([meal]).cents, { value: null, missing: 1 })
  const totals = summarise([meal, gift])
  assert.deepEqual(totals.cents, { value: 0, missing: 1 })
  assert.deepEqual(totals.caffeine, { value: 0, missing: 1 })
  assert.deepEqual(totals.kcal, { value: 175.5, missing: 1 })
  assert.deepEqual(summarise([meal, gift, drink]).kcal, { value: 351, missing: 1 })
})

test('a meal saved before a nutrient was tracked counts as missing, never as zero', () => {
  const { saturated_fat, cholesterol, ...older } = drink
  assert.deepEqual(summarise([older]).cholesterol, { value: null, missing: 1 })
  assert.deepEqual(summarise([older, drink]).saturated_fat, { value: 2.5, missing: 1 })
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
  assert.equal(drink.date, '2028-07-14')
  assert.equal(drink.time, '15:43')
})
