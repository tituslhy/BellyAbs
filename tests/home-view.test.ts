import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { blankEntry, type Diary, type Feeling } from '../src/diary'
import { Clinic } from '../src/ClinicView'
import { baoNow } from '../src/friends'
import { Home, WeekTotals } from '../src/HomeView'

const today = '2027-01-01'
const now = new Date('2027-01-01T04:00:00Z') // noon in Singapore
const headache: Feeling = {
  id: 'head', name: 'Headache', type: 'head', level: 'meh', date: '2026-12-30', time: null, last_day: '2026-12-30',
  over: true, medicine: '', doctor: null, mc_days: null, cents: 8000, note: '',
}
const diary: Diary = {
  entries: [{ ...blankEntry(today), name: 'Toast', time: '09:00', kcal: 400, cents: 280, caffeine: 100 }],
  favourites: [], preferences: { name: '', birthday: '', quiet: false }, feelings: [headache],
  money: { expenses: [], bills: [], cards: [] },
}
const cough: Feeling = { ...headache, id: 'cough', name: 'Cough', type: 'cold', date: today, last_day: today, over: false }
const nothing = () => {}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const home = (changes: Partial<Diary> = {}) => renderToStaticMarkup(createElement(Home, {
  diary: { ...diary, ...changes }, today, now, notices: null, nav: null, goHome: nothing,
  openFood: nothing, openBody: nothing, openMoney: nothing, openWeek: nothing,
}))

test('Home shows today, the days clear and this month’s money', () => {
  const page = text(home())
  assert.match(page, /400 kcal today Caffeine 100 mg, last at 9:00 am/)
  assert.match(page, /2 days clear Last headache on Wednesday/)
  assert.match(page, /S\$2\.80 this month Food S\$2\.80/)
  assert.match(page, /One headache, on Wednesday\./)
  assert.match(page, /S\$3 total/)
  assert.doesNotMatch(page, /\$80|Couldn’t/) // December's bill isn't in January
})

test('a partly known average is marked, and a few cents are not shown as free', () => {
  const yesterday = { ...blankEntry('2026-12-31'), name: 'Kopi', kcal: 100, cents: 40 }
  const page = text(home({ entries: [yesterday, { ...blankEntry('2026-12-31'), name: 'Mystery' }] }))
  assert.match(page, /100 kcal a day\*/)
  assert.match(page, /S&lt;\$1\* total/)
})

test('a bout with no news is never shown as clear days or as a week without sick days', () => {
  const page = (last_day: string) => home({ feelings: [{ ...cough, date: last_day, last_day }] })
  assert.match(text(page('2026-12-10')), /No news on the cough since 10 Dec/)
  // Long quiet, or still going on with no day in this week: neither is a well week.
  for (const day of ['2026-12-10', '2026-12-22']) {
    assert.match(text(page(day)), /No news on the cough this week\..*Body No news/)
    assert.doesNotMatch(page(day), /days clear|No sick days|0 sick days/)
  }
})

test('feelings that could not be loaded never look like being well', () => {
  const page = text(home({ feelings: undefined }))
  assert.match(page, /Your feelings couldn’t be loaded/)
  assert.match(page, /Couldn’t load your feelings/)
  assert.doesNotMatch(page, /days clear|Nothing to report|No sick days|0 sick/)
  // Today's column is marked in every row, with or without feelings.
  for (const markup of [home(), home({ feelings: undefined })]) assert.equal(markup.match(/ today"/g)?.length, 4)
  assert.match(renderToStaticMarkup(createElement(WeekTotals, { diary: { ...diary, feelings: undefined }, today })), /<td>\?<\/td>/)
})

test('a meal with unknown amounts is shown as unknown, not as zero', () => {
  const page = text(home({ entries: [{ ...blankEntry(today), name: 'Mystery' }] }))
  assert.match(page, /— kcal today/)
  assert.match(page, /1 entry logged today/)
  assert.match(page, /\? means not known/)
  assert.match(page, /No prices yet/)
  assert.doesNotMatch(page, /\$0/)
})

test('Bao on Home is Bao on the food page, and the doctor is not drawn twice', () => {
  const poorly = { ...diary, feelings: [cough], lines: { [today]: 'Soup is on.' } }
  assert.deepEqual(baoNow(poorly, today, today, now), { picture: '/bao-unwell.webp', line: 'Soup is on.' })
  const page = home(poorly)
  assert.match(page, /Soup is on\./)
  assert.equal(page.split('src="/bao-unwell.webp"').length, 2) // one picture, whatever React preloads
  assert.doesNotMatch(page, /doctor-siu-mai/)
  assert.match(page, /Hear from Bao/)
  assert.match(page, /Hear from Dr. Siew Mai/)
  // A birthday keeps Bao in the party mood.
  const birthday = { ...poorly, preferences: { ...diary.preferences, birthday: '01-01' } }
  assert.equal(baoNow(birthday, today, today, now).picture, '/bao.webp')
  assert.match(home(birthday), /doctor-siu-mai/)
  // A past day on the food page says nothing about today's cough.
  assert.doesNotMatch(baoNow({ ...diary, feelings: [cough] }, '2026-12-31', today, now).line, /cough|Rest up/i)
})

test('money that couldn’t be read is never shown as nothing spent', () => {
  const page = text(home({ money: undefined }))
  assert.match(page, /Your money records couldn’t be loaded/)
  assert.doesNotMatch(page, /this month|Nothing recorded this month/)
})

test('a bout that cleared the day it began has her celebrating on Home and at the clinic, beside a line left for her', () => {
  const cleared = { ...diary, feelings: [{ ...cough, over: true }], doctorLines: { [today]: 'Well, that was quick.' } }
  const clinic = renderToStaticMarkup(createElement(Clinic, {
    diary: cleared, today, viewOnly: true, save: async () => {}, edit: nothing, children: 'Clinic',
  }))
  for (const page of [home(cleared), clinic]) assert.match(page, /src="\/doctor-siu-mai-celebrating\.webp"/)
  assert.match(clinic, /Well, that was quick\./)
})
