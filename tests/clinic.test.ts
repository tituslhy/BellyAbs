import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameBefore, clinicYear, doctorMessage, doctorPicture, weekdayCounts, worstLevel } from '../src/clinic'
import { blankEntry, blankFeeling, shiftDate, type Feeling } from '../src/diary'

const today = '2028-01-03'
const head: Feeling = { ...blankFeeling(today), name: 'Headache', type: 'head', level: 'meh' }
const crossing = { ...head, date: '2027-12-30', last_day: '2028-01-02' }

test('the map clips a single bout to each year and never fills in unconfirmed days', () => {
  for (const [end, expected] of [
    ['2027-12-31', ['2027-12-30', '2027-12-31']],
    [today, ['2028-01-01', '2028-01-02']],
  ] as const) {
    const { months, records } = clinicYear([crossing], end)
    assert.deepEqual(months.flat().filter(d => d.bouts.length).map(d => d.date), expected)
    assert.deepEqual(records, [crossing])
  }
  const { months } = clinicYear([head, crossing], today)
  assert.equal(months[1].length, 29)
  assert.deepEqual(months[0][2].bouts, [head])
})

test('visits stand alone and bills follow the visit or else the start, including a known zero', () => {
  const visit = { ...crossing, doctor: today, cents: 2500 }
  const checkup: Feeling = { ...head, type: 'checkup', cents: 0 }
  const diary = [visit, checkup, { ...crossing, cents: 400 }, { ...head, cents: 125 }, head, { ...head, cents: null }]
  const { bills, months } = clinicYear(diary, today)
  assert.deepEqual(bills, { cents: 2625, count: 3 })
  assert.deepEqual(months[0][2].visits, [visit, checkup])
  assert.ok(!months[0][2].bouts.includes(visit))
  assert.deepEqual(clinicYear(diary, '2027-12-31').bills, { cents: 400, count: 1 })
  assert.deepEqual(clinicYear([head], today).bills, { cents: 0, count: 0 })
})

test('a check-up counts on its own day, whatever doctor’s date came with it', () => {
  const moved: Feeling = { ...head, type: 'checkup', doctor: '2027-12-20', cents: 6000 }
  const { bills, months, records } = clinicYear([moved], today)
  assert.deepEqual(bills, { cents: 6000, count: 1 })
  assert.deepEqual(months[0][2].visits, [moved])
  assert.deepEqual(records, [moved])
  const before = clinicYear([moved], '2027-12-31')
  assert.deepEqual([before.bills.count, before.records.length], [0, 0])
})

test('weekday counts need ten starts of one type in the year and at least half on one weekday', () => {
  const starts = Array.from({ length: 10 }, (_, i) => ({ ...head, date: shiftDate(today, i * 7 + (i < 5 ? 0 : i % 2 + 1)) }))
  const counts = (list: Feeling[]) => weekdayCounts(list, '2028')
  assert.deepEqual(counts([...starts.slice(0, 9), crossing, { ...head, type: 'skin' }]), [])
  assert.deepEqual(counts(starts), [{ type: 'head', day: 'Monday', count: 5, total: 10 }])
  assert.deepEqual(counts([...starts, { ...head, date: '2028-04-04' }]), [])
  assert.deepEqual(counts(starts.map(f => ({ ...f, type: 'checkup' }))), [])
})

test('suspects include drinks and use two whole dates only when the time is unknown', () => {
  const meals = ['01 19:00', '02 08:59', '02 09:00', '03 08:59', '03 09:00', '03 19:00', '04 07:00']
    .map((stamp, i) => ({ ...blankEntry('2028-01-' + stamp.slice(0, 2)), time: stamp.slice(3), kind: i === 3 ? 'drink' as const : 'food' as const }))
  for (const type of ['head', 'tummy', 'skin'] as const) {
    assert.deepEqual(cameBefore({ ...head, type, time: '09:00' }, meals), [meals[3], meals[2]])
    assert.deepEqual(cameBefore({ ...head, type }, meals), meals.slice(1, 6).reverse())
  }
  assert.equal(cameBefore({ ...head, type: 'cold' }, meals), undefined)
})

test('Dr. Siew Mai respects missing data, quiet and a daily line before her defaults', () => {
  const says = (feelings?: Feeling[], line = '', quiet = false) => doctorMessage({
    entries: [], favourites: [], preferences: { name: '', birthday: '', quiet }, feelings, doctorLines: { [today]: line },
  }, today)
  assert.equal(says(), undefined)
  assert.equal(says([], 'Hello', true), undefined)
  assert.equal(says([head], 'Hello'), 'Hello')
  assert.match(says([])!, /good kind of boring/)
  assert.match(says([{ ...head, type: 'checkup', over: true }])!, /good kind of boring/)
  assert.match(doctorMessage({ entries: [], favourites: [], preferences: { name: '', birthday: '', quiet: false }, feelings: [] }, '2028-01-15')!, /Nobody/)
  assert.match(says([{ ...crossing, over: true }])!, /Discharged/)
  assert.match(says([head])!, /steamed/)
  const awful = { ...head, level: 'awful' as const }
  assert.equal(worstLevel([awful, head]), 'awful')
  assert.match(says([awful, head])!, /Bed/)
  assert.match(says([{ ...head, date: '2027-12-28' }, awful])!, /real doctor/)
})

test('her pose follows how the person is, whatever line was left for her', () => {
  const pose = (feelings?: Feeling[], day = today, time = '12:00') => doctorPicture({
    entries: [], favourites: [], preferences: { name: '', birthday: '', quiet: false }, feelings, doctorLines: { [day]: 'Hello' },
  }, day, new Date(`${day}T${time}:00+08:00`)).replace('/doctor-siu-mai', '').replace('.webp', '')
  assert.equal(pose([{ ...head, date: '2027-12-28' }]), '-unimpressed') // day 7
  assert.equal(pose([{ ...head, date: '2027-12-29' }]), '-soup') // day 6
  assert.equal(pose([{ ...head, level: 'awful' }]), '-soup')
  assert.equal(pose([{ ...crossing, over: true }]), '-celebrating')
  // With nothing going on, two poses take turns, one day each.
  assert.deepEqual(['2028-01-03', '2028-01-04', '2028-01-05'].map(day => pose([], day)), ['', '-clipboard', ''])
  assert.equal(pose([{ ...head, type: 'checkup', over: true }], '2028-01-04'), '-clipboard') // a check-up clears nothing
  // Feelings that couldn't load say nothing about the person, so she stands as usual on any day.
  assert.deepEqual(['2028-01-03', '2028-01-04'].map(day => pose(undefined, day)), ['', ''])
})

test('her coat is for work hours, but news of the person shows at any hour', () => {
  const at = (time: string, feelings: Feeling[] | undefined = []) => doctorPicture({
    entries: [], favourites: [], preferences: { name: '', birthday: '', quiet: false }, feelings,
  }, '2028-01-03', new Date(`2028-01-03T${time}:00+08:00`))
  assert.deepEqual(['04:59', '05:00', '10:59', '11:00', '17:59', '18:00'].map(time => at(time)), [
    '/doctor-siu-mai-night.webp', '/doctor-siu-mai-kopi.webp', '/doctor-siu-mai-kopi.webp',
    '/doctor-siu-mai.webp', '/doctor-siu-mai.webp', '/doctor-siu-mai-night.webp',
  ])
  assert.equal(at('23:00', [{ ...head, date: '2028-01-03' }]), '/doctor-siu-mai-soup.webp')
  assert.equal(at('08:00', undefined), '/doctor-siu-mai-kopi.webp')
})
