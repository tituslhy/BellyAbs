import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Clinic } from '../src/ClinicView'
import { blankEntry, blankFeeling, type Diary, type Feeling } from '../src/diary'
import { Trends } from '../src/Views'

const today = '2028-01-03'
const headache: Feeling = {
  ...blankFeeling('2027-12-31'), type: 'head', name: 'Headache', level: 'meh',
  last_day: '2028-01-02', doctor: '2028-01-01', cents: 1250,
}
const diary: Diary = {
  entries: [{ ...blankEntry(today), name: 'Toast', cents: 280 }], favourites: [],
  preferences: { name: '', quiet: false, birthday: '' }, feelings: [headache],
}
const props = { today, now: new Date(today + 'T12:00:00+08:00'), diary, viewOnly: true, save: async () => {}, edit: () => {} }
const render = (changes: Partial<Diary> = {}) => renderToStaticMarkup(createElement(Clinic, {
  ...props, diary: { ...diary, ...changes }, children: 'Clinic',
}))

test('Clinic distinguishes unreadable feelings from an empty year', () => {
  const missing = render({ feelings: undefined })
  assert.match(missing, /couldn’t be loaded/)
  assert.doesNotMatch(missing, /Nobody|Nothing marked|No entries|clinic-months/)
  const empty = render({ feelings: [] })
  assert.match(empty, /Nothing much to see yet/)
  assert.match(empty, /Nothing marked as ongoing/)
  assert.doesNotMatch(empty, /Medical bills|glow/)
  // A visit that cost nothing adds no line of zero dollars.
  assert.doesNotMatch(render({ feelings: [{ ...headache, cents: 0 }] }), /Medical bills/)
})

test('Clinic shows one bout across two confirmed days, a visit and a separate bill', () => {
  const page = render()
  assert.match(page, /doctor-siu-mai-soup.webp/)
  assert.match(page, /glow meh/)
  assert.match(page, /Medical bills · S\$12.50 across 1 entry/)
  assert.match(page, /aria-label="January, 1 entry"/)
  assert.equal(page.match(/class="clinic-month[ "]/g)?.length, 12)
  assert.equal(page.match(/class="day-symbol/g)?.length, 366)
  const january = page.slice(page.indexOf('aria-label="January'), page.indexOf('aria-label="February'))
  assert.equal(january.match(/mark head/g)?.length, 2)
  assert.equal(january.match(/mark checkup/g)?.length, 1)
  assert.equal(page.match(/<button[^>]*disabled/g)?.length, 2)
  assert.doesNotMatch(page, /S\$2.80/)
})

test('an entry that began in another year says which year', () => {
  const page = render({ feelings: [headache, { ...headache, id: 'new', name: 'Sore back', date: today, last_day: today }] })
  assert.match(page, /Headache<\/strong> · Fri 31 Dec 2027 · meh/)
  assert.match(page, /Sore back<\/strong> · Mon 3 Jan · meh/)
})

test('Dr. Siew Mai’s daily line stays plain text and quiet hides the bubble', () => {
  const doctorLines = { [today]: '<b>Take it easy.</b>' }
  assert.match(render({ doctorLines }), /&lt;b&gt;Take it easy/)
  assert.doesNotMatch(render({ doctorLines, preferences: { ...diary.preferences, quiet: true } }), /bubble|Take it easy/)
})

test('Trends is about food, with no medical spending or feelings in its review', () => {
  const page = renderToStaticMarkup(createElement(Trends, { entries: diary.entries, today, visit: () => {} }))
  assert.doesNotMatch(page, /Clinic/)
  assert.match(page, /S\$2.80/)
  assert.doesNotMatch(page, /12\.50|15\.30|Headache/)
})
