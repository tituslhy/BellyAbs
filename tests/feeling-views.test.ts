import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { blankEntry, type Feeling } from '../src/diary'
import { DayList, feelingDetails, Ongoing } from '../src/FeelingList'
import { Journal } from '../src/JournalView'

const today = '2028-07-14'
const cough: Feeling = {
  id: 'same-id', name: 'Cough', type: 'cold', level: 'meh', date: '2028-07-12', time: '21:15', last_day: '2028-07-13',
  over: false, medicine: '', doctor: null, mc_days: null, note: '',
}
const soup = { ...blankEntry('2028-07-12'), id: 'same-id', name: 'Fish soup', time: '12:30', cents: 650 }
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

test('one line says when it began, how bad it was, and whether it is still there', () => {
  assert.equal(feelingDetails(cough, '2028-07-12', today), '9:15 pm · meh · still going')
  assert.equal(feelingDetails({ ...cough, over: true }, '2028-07-12', today), '9:15 pm · meh · until Thu 13 Jul')
  assert.equal(feelingDetails(cough, '2028-07-13', today), 'day 2 · meh')
  // Forgotten, so it ends at the last day somebody mentioned it.
  assert.equal(feelingDetails(cough, '2028-07-12', '2028-09-01'), '9:15 pm · meh · until Thu 13 Jul')
  const dentist = { ...cough, type: 'checkup' as const, level: null, time: null, last_day: cough.date, over: true }
  assert.equal(feelingDetails(dentist, cough.date, today), 'Check-up')
})

test('a day shows meals and feelings together, and a bill only when there is one', () => {
  const list = (feeling: Feeling) => text(renderToStaticMarkup(createElement(DayList, {
    meals: [soup], feelings: [feeling], day: cough.date, today, editMeal: () => {}, editFeeling: () => {},
  })))
  assert.equal(list(cough), 'Cough 9:15 pm · meh · still going Fish soup 12:30 pm S$6.50')
  assert.match(list({ ...cough, cents: 4250 }), /still going S\$42\.50 Fish soup/)
  assert.match(list({ ...cough, cents: 0 }), /still going S\$0\.00 Fish soup/)
})

test('Journal opens with feelings alone, and lists each bout once', () => {
  const journal = (feelings?: Feeling[]) => text(renderToStaticMarkup(createElement(Journal, {
    entries: [], feelings, expenses: [], training: 'loading', today, editMeal: () => {}, editFeeling: () => {}, editExpense: () => {},
  })))
  assert.match(journal(), /couldn’t be loaded/)
  assert.doesNotMatch(journal([]), /couldn’t be loaded/)
  assert.match(journal([]), /Your meals will appear here/)
  const page = journal([cough, { ...cough, id: 'back', name: 'Sore back', date: '2028-07-13' }])
  assert.doesNotMatch(page, /will appear here/)
  assert.ok(page.indexOf('13 Jul 2028') < page.indexOf('12 Jul 2028'))
  assert.equal(page.split('Cough').length, 2)
})

test('nothing can be answered from the saved copy', () => {
  const buttons = (viewOnly: boolean) => renderToStaticMarkup(createElement(Ongoing, {
    feelings: [cough], today, viewOnly, save: async () => {}, edit: () => {},
  })).match(/<button[^>]*disabled/g)?.length ?? 0
  assert.deepEqual([buttons(false), buttons(true)], [0, 2])
})
