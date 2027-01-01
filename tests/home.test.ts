import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blankEntry, type Entry, type Feeling } from '../src/diary'
import { bodyNow, foodToday, sickLine, week } from '../src/home'

const today = '2027-01-01' // a Friday
const meal = (date: string, values: Partial<Entry> = {}): Entry => ({ ...blankEntry(date), name: 'Toast', ...values })
const headache: Feeling = {
  id: 'head', name: 'Headache', type: 'head', level: 'meh', date: '2026-12-30', time: null, last_day: '2026-12-30',
  over: true, medicine: '', doctor: null, mc_days: null, note: '',
}

test('today’s food counts portions and finds the last caffeine', () => {
  const food = foodToday(
    [
      meal(today, { kcal: 300, portion: 0.5, caffeine: 100, time: '08:00' }),
      meal(today, { caffeine: 80, time: '09:15' }),
      meal('2026-12-31', { kcal: 900, caffeine: 100, time: '23:00' }),
    ],
    today,
  )
  assert.equal(food.count, 2)
  assert.deepEqual(food.totals.kcal, { value: 150, missing: 1 })
  assert.equal(food.lastCaffeine, '09:15')
  assert.equal(foodToday([meal(today, { caffeine: 0 })], today).lastCaffeine, undefined)
})

test('days clear count from the last day of the latest bout, and check-ups are not bouts', () => {
  const clear = { state: 'clear', days: 2, name: 'headache', when: 'on Wednesday' }
  const checkup: Feeling = { ...headache, id: 'c', type: 'checkup', date: '2026-12-31', last_day: '2026-12-31' }
  assert.deepEqual(bodyNow([headache, checkup], today), clear)
  // The cough began before the headache but ended after it, so the cough is the last one.
  const longer: Feeling = { ...headache, id: 'l', name: 'Cough', date: '2026-12-27', last_day: '2026-12-31' }
  assert.deepEqual(bodyNow([headache, longer], today), { state: 'clear', days: 1, name: 'cough', when: 'on Thursday' })
  assert.deepEqual(bodyNow([checkup], today), { state: 'none' })
  assert.deepEqual(bodyNow([], today), { state: 'none' })
  assert.deepEqual(bodyNow(undefined, today), { state: 'unreadable' })
  const old = bodyNow([{ ...headache, date: '2026-12-25', last_day: '2026-12-25' }], today)
  assert.equal(old.state === 'clear' && old.when, 'on 25 Dec')
  const ended = bodyNow([{ ...headache, last_day: today }], today)
  assert.equal(ended.state === 'clear' && `${ended.days} ${ended.when}`, '0 today')
})

test('a bout nobody marked as gone never turns into clear days', () => {
  const open = (last_day: string): Feeling => ({ ...headache, date: last_day, last_day, over: false })
  // Fourteen days without news is where it stops counting as going on.
  assert.equal(bodyNow([open('2026-12-19')], today).state, 'going')
  assert.deepEqual(bodyNow([open('2026-12-18')], today), { state: 'quiet', name: 'headache', since: '18 Dec' })
  const gone = bodyNow([{ ...open('2026-12-18'), over: true }], today)
  assert.equal(gone.state === 'clear' && gone.days, 14)
})

test('something going on shows its day number and name', () => {
  const cough: Feeling = { ...headache, id: 'cough', name: 'Cough', type: 'cold', date: '2026-12-31', last_day: today, over: false }
  assert.deepEqual(bodyNow([headache, cough], today), { state: 'going', day: 2, name: 'Cough', others: 0 })
})

test('an empty day, an unknown day and a known zero stay apart', () => {
  const { days, spent } = week(
    [meal('2026-12-30'), meal('2026-12-31', { kcal: 0, cents: 0 }), meal('2026-12-20', { kcal: 500, cents: 900 })],
    [],
    today,
  )
  assert.deepEqual([days[0].date, days[6].date], ['2026-12-26', today])
  assert.deepEqual(days.slice(4).map((d) => [d.logged, d.kcal, d.cents]), [[1, null, null], [1, 0, 0], [0, null, null]])
  assert.deepEqual(days.slice(4).map((d) => [d.kcalMissing, d.centsMissing]), [[1, 1], [0, 0], [0, 0]])
  assert.deepEqual(spent, { value: 0, missing: 1 })
})

test('the average leaves out today and days with nothing known', () => {
  const eaten = [meal('2026-12-28', { kcal: 2000 }), meal('2026-12-31', { kcal: 1000 }), meal(today, { kcal: 100 })]
  assert.equal(week(eaten, [], today).average, 1500)
  assert.equal(week([meal(today, { kcal: 100 })], [], today).average, null)
})

test('medical bills never count as money spent on food', () => {
  const { spent } = week([meal(today, { cents: 500 })], [{ ...headache, cents: 8000 }], today)
  assert.equal(spent.value, 500)
})

test('aches are counted by the bout, not by the day, and the line sums up the week', () => {
  const line = (feelings: Feeling[] | undefined) => sickLine(week([], feelings, today), today)
  assert.equal(line([headache]), 'One headache, on Wednesday.')
  assert.equal(line([{ ...headache, date: today, last_day: today }]), 'One headache, today.')
  assert.equal(line([]), 'No aches this week.')
  assert.equal(line([{ ...headache, type: 'checkup' }]), 'No aches this week.')
  assert.equal(line(undefined), 'Your feelings couldn’t be loaded.')
  const cold: Feeling = { ...headache, id: 'cold', name: 'Cold', type: 'cold', date: '2026-12-29', last_day: '2026-12-31' }
  assert.equal(week([], [headache, cold], today).aches, 2)
  assert.equal(line([headache, cold]), '2 aches this week.')
  assert.equal(line([cold]), '1 ache this week.') // one tummy ache over three days is still one
  assert.equal(line([headache, { ...headache, id: 'two' }]), '2 aches this week.')
  assert.equal(week([], undefined, today).aches, null)
  const quietCold: Feeling = { ...cold, date: '2026-12-20', last_day: '2026-12-24', over: false }
  assert.equal(line([quietCold]), 'No news on the cold this week.')
})
