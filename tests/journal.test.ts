import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { blankEntry, type Feeling } from '../src/diary'
import { journalDays, type JournalFilter } from '../src/journal'
import { Journal } from '../src/JournalView'
import type { Expense } from '../src/money'
import type { TrainingState } from '../src/training'

const today = '2028-07-14'
const meal = { ...blankEntry('2028-07-12'), name: 'Fish soup', time: '12:30', cents: 650 }
const cough: Feeling = {
  id: 'cough', name: 'Cough', type: 'cold', level: 'meh', date: '2028-07-11', time: null, last_day: '2028-07-11',
  over: true, medicine: '', doctor: null, mc_days: null, cents: 4250, note: '',
}
const shoes: Expense = { id: 'claude-shoes', name: 'New shoes', category: 'shopping', date: '2028-07-13', cents: 8900, note: '', method: 'paynow' }
const rent: Expense = { id: 'bill-rent-2028-07', name: 'Rent', category: 'home', date: '2028-07-01', cents: 100000, note: '' }
const training: TrainingState = {
  days: 1,
  today,
  workouts: [
    { date: '2028-07-13', type: 'gym', minutes_actual: 15, knee: 'good', areas: ['legs'], moves: [{ name: 'Glute bridge', sets: [{ reps: 12 }] }] },
    { date: '2028-07-10', type: 'walk', minutes_actual: null, knee: null, areas: [], moves: [] },
  ],
}
const books = { entries: [meal], feelings: [cough], expenses: [shoes, rent], workouts: training.workouts }
const dates = (filter: JournalFilter, search = '') => journalDays(books, filter, search).map((d) => d.date.slice(8))

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const render = (changes: Partial<Parameters<typeof Journal>[0]> = {}) => renderToStaticMarkup(createElement(Journal, {
  entries: [meal], feelings: [cough], expenses: [shoes, rent], training, today,
  editMeal: () => {}, editFeeling: () => {}, editExpense: () => {}, ...changes,
}))

test('every kind shares one list of days, newest first', () => {
  assert.deepEqual(dates('all'), ['13', '12', '11', '10', '01'])
  assert.deepEqual(dates('food'), ['12'])
  assert.deepEqual(dates('body'), ['11'])
  assert.deepEqual(dates('training'), ['13', '10'])
  assert.deepEqual(dates('money'), ['13', '01'])
})

test('search covers moves, areas, workout types and spending categories', () => {
  for (const word of ['glute', 'LEGS', 'gym']) assert.deepEqual(dates('all', word), ['13'], word)
  assert.deepEqual(dates('all', 'shopping'), ['13'])
  assert.deepEqual(dates('all', 'walk'), ['10'])
  assert.deepEqual(dates('food', 'rent'), [])
})

test('workouts are one line each, and open to their moves', () => {
  const page = render()
  assert.match(text(page), /Gym 15 min · knee good/)
  assert.match(text(page), /Walk \? min · knee unknown/)
  assert.match(text(page), /Legs Glute bridge 12 reps/)
  assert.equal(page.match(/<details/g)?.length, 1)
})

test('a workout with an estimate shows it beside the minutes, and one without says nothing', () => {
  const [gym, walk] = training.workouts
  const page = text(render({ training: { ...training, workouts: [{ ...gym, estimated_calories: [60, 90] }, walk] } }))
  assert.match(page, /Gym 15 min · about 60 to 90 kcal · knee good/)
  assert.match(page, /Walk \? min · knee unknown/)
  assert.doesNotMatch(text(render()), /kcal/)
})

test('older workouts are listed too, and a short history says it is short', () => {
  const earlier = [{ date: '2028-03-02', type: 'home' as const, minutes_actual: 9, knee: null, areas: ['core'], moves: [] }]
  const whole = text(render({ training: { ...training, earlier } }))
  assert.match(whole, /2 Mar 2028 Home 9 min/)
  assert.doesNotMatch(whole, /Only the last 30 days/)
  assert.match(text(render()), /Only the last 30 days of workouts loaded\./)
})

test('spending is listed once, and only what isn’t already a meal or a medical bill', () => {
  const page = text(render())
  assert.match(page, /New shoes Shopping · PayNow S\$89\.00/)
  assert.match(page, /Rent Home &amp; bills · Regular bill S\$1,?000\.00/)
  assert.equal(page.split('Fish soup').length, 2)
  assert.equal(page.split('S$42.50').length, 2)
  assert.doesNotMatch(text(render({ start: 'money' })), /Fish soup|Cough|Gym/)
})

test('what couldn’t be read is said, and never looks like nothing', () => {
  assert.match(text(render({ training: 'offline' })), /Workouts will show when you’re online\./)
  assert.doesNotMatch(text(render({ training: 'offline', start: 'training' })), /No workouts to show/)
  assert.match(text(render({ expenses: undefined, start: 'money' })), /Your spending couldn’t be loaded\./)
  assert.doesNotMatch(text(render({ expenses: undefined, start: 'money' })), /Nothing spent/)
  assert.doesNotMatch(text(render({ feelings: undefined, start: 'body' })), /Nothing about how/)
  assert.doesNotMatch(text(render({ training: 'loading', start: 'food' })), /Dad Band/)
})

test('a kind with nothing in it says so', () => {
  assert.match(text(render({ expenses: [], start: 'money' })), /Nothing spent outside meals and medical bills yet\./)
  assert.match(text(render({ training: { days: null, today, workouts: [] }, start: 'training' })), /No workouts to show\./)
})
