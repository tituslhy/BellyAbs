import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blankEntry, summarise, type Feeling } from '../src/diary'
import { covers, dayNumber, isGoing, midSentence, needsLastDay, ongoing, timeline, toAskAbout } from '../src/feelings'

const cough: Feeling = {
  id: 'cough', name: 'Cough', type: 'cold', level: 'meh', date: '2028-07-10', time: null, last_day: '2028-07-12',
  over: false, medicine: '', doctor: null, mc_days: null, note: '',
}

test('something counts as going on until it is over, or for 14 days without news', () => {
  assert.ok(isGoing(cough, '2028-07-12'))
  assert.ok(isGoing(cough, '2028-07-25'))
  assert.ok(!isGoing(cough, '2028-07-26'))
  assert.ok(!isGoing({ ...cough, over: true }, '2028-07-12'))
  assert.ok(!isGoing({ ...cough, type: 'checkup' }, '2028-07-12'))
  assert.deepEqual(ongoing(undefined, '2028-07-12'), [])
  const newer = { ...cough, id: 'newer', date: '2028-07-12', time: '09:00' }
  assert.deepEqual(ongoing([cough, { ...newer, id: 'gone', over: true }, newer], '2028-07-12').map((f) => f.id), ['newer', 'cough'])
})

test('the first day is day 1, across months and leap days', () => {
  assert.equal(dayNumber(cough, '2028-07-10'), 1)
  assert.equal(dayNumber(cough, '2028-07-12'), 3)
  assert.equal(dayNumber({ ...cough, date: '2028-02-28' }, '2028-03-01'), 3)
})

test('a bout covers only the days somebody said it was there', () => {
  assert.deepEqual(['2028-07-09', '2028-07-10', '2028-07-12', '2028-07-13'].map((day) => covers(cough, day)), [false, true, true, false])
})

test('Better asks for the last day only when it is more than a day ago', () => {
  assert.deepEqual(['2028-07-12', '2028-07-13', '2028-07-14'].map((today) => needsLastDay(cough, today)), [false, false, true])
})

test('Bao asks once a day, stops when answered, and gives up after a week', () => {
  const asks = (today: string, feeling = cough) => toAskAbout([feeling], today)?.id
  assert.equal(asks('2028-07-12'), undefined)
  assert.equal(asks('2028-07-13'), 'cough')
  assert.equal(asks('2028-07-13', { ...cough, last_day: '2028-07-13' }), undefined)
  assert.equal(asks('2028-07-19'), 'cough')
  assert.equal(asks('2028-07-20'), undefined)
  assert.equal(asks('2028-07-13', { ...cough, over: true }), undefined)
})

test('a name fits inside a sentence', () => {
  assert.deepEqual(['Sore throat', 'IBS flare', 'bloated', 'Épuisement'].map(midSentence), ['sore throat', 'IBS flare', 'bloated', 'épuisement'])
})

test('meals and feelings share one list by time, and food totals never see a medical bill', () => {
  const meal = (id: string, time: string) => ({ ...blankEntry('2028-07-10'), id, name: 'Soup', time, cents: 500 })
  const meals = [meal('dinner', '19:00'), meal('breakfast', '08:00')]
  const headache = { ...cough, id: 'headache', time: '15:00', cents: 4200 }
  const ids = (day: string) => timeline(meals, [cough, headache], day).map((m) => (m.meal ?? m.feeling)!.id)
  assert.deepEqual(ids('2028-07-10'), ['dinner', 'headache', 'breakfast', 'cough'])
  assert.deepEqual(ids('2028-07-11'), ['dinner', 'breakfast', 'cough', 'headache']) // it started the day before
  const eaten = timeline(meals, [headache], '2028-07-10').flatMap((m) => m.meal ?? [])
  assert.deepEqual(summarise(eaten).cents, { value: 1000, missing: 0 })
})
