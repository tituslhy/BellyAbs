import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kowQuestions } from '../src/ask-kow'
import { blankEntry, type Diary, type Entry } from '../src/diary'
import type { Card, Expense } from '../src/money'

const today = '2028-07-20'
const meal = (id: string, date: string, cents: number | null, more: Partial<Entry> = {}): Entry => ({
  ...blankEntry(date), id, name: id, time: '12:00', cents, ...more,
})
const spent = (id: string, category: Expense['category'], cents: number, more: Partial<Expense> = {}): Expense => ({
  id, name: id, category, date: '2028-07-05', cents, note: '', ...more,
})
const cards: Card[] = [
  { id: 'teal', name: 'Teal card' },
  { id: 'plum', name: 'Plum card' },
  { id: 'old', name: 'Old card', removed: true },
]
const diary: Diary = {
  entries: [
    meal('laksa', '2028-07-03', 1_000, { method: 'card:teal' }),
    meal('kopi', '2028-07-04', 200, { method: 'cash' }),
    meal('june', '2028-06-30', 9_900),
  ],
  favourites: [],
  feelings: [],
  preferences: { name: '', birthday: '', quiet: false },
  money: {
    bills: [],
    cards,
    expenses: [
      spent('bill-rent', 'home', 100_000, { method: 'paynow' }),
      spent('bill-phone', 'home', 3_000, { method: 'card:teal' }),
      spent('bus', 'transport', 800, { method: 'card:plum' }),
    ],
  },
}
const ask = (changes: Partial<Diary> = {}, withBills = false) => {
  const [food, card, breakdown] = kowQuestions({ ...diary, ...changes }, today, withBills).map((q) => q.answer)
  return { food, card, breakdown }
}
const text = (answer: unknown) => JSON.stringify(answer)

test('there are three questions', () => {
  assert.deepEqual(kowQuestions(diary, today, false).map((q) => q.question), [
    'How much on food this month?',
    'How much on each card this month?',
    'Where did it go, by category?',
  ])
})

test('food is this month’s meals, and a meal with no price makes it a minimum', () => {
  assert.equal(ask().food.lead, 'S$12 on food and drinks in July so far.')
  assert.deepEqual(ask().food.notes, [])
  assert.equal(ask({}, true).food.lead, ask().food.lead)
  const gap = ask({ entries: [...diary.entries, meal('buns', '2028-07-06', null)] }).food
  assert.equal(gap.lead, 'At least S$12 on food and drinks in July so far.')
  assert.match(gap.notes[0], /^1 meal has no price/)
})

test('each saved card has a line, and a removed one only if it paid this month', () => {
  assert.deepEqual(ask().card.lists[0].rows, [
    { name: 'Teal card', amount: 'S$10', more: '+ S$30 in regular bills' },
    { name: 'Plum card', amount: 'S$8' },
  ])
  assert.match(ask().card.notes.join(' '), /Regular bills are left out/)
  const old = ask({ entries: [meal('tea', '2028-07-02', 500, { method: 'card:old' })] }).card
  assert.deepEqual(old.lists[0].rows.at(-1), { name: 'Old card (removed)', amount: 'S$5' })
})

test('with regular bills on, a card’s line includes them', () => {
  const { card } = ask({}, true)
  assert.deepEqual(card.lists[0].rows[0], { name: 'Teal card', amount: 'S$40' })
  assert.match(card.notes.join(' '), /Regular bills are included/)
})

test('spending that names no card is said, and an unused card is not shown as unknown', () => {
  const { card } = ask({ entries: [meal('rice', '2028-07-02', 500), meal('pie', '2028-07-02', 250, { method: 'card' })] })
  assert.match(card.notes.join(' '), /S\$7\.50 more has no card or way of paying noted/)
  assert.deepEqual(card.lists[0].rows[0], { name: 'Teal card', amount: 'Nothing yet', more: '+ S$30 in regular bills' })
})

test('with no saved cards he says so', () => {
  const { card } = ask({ money: { ...diary.money!, cards: [] } })
  assert.match(card.lead, /No cards saved yet/)
  assert.deepEqual(card.lists, [])
})

test('the breakdown keeps everyday spending and regular bills apart, whatever the switch says', () => {
  const { breakdown } = ask()
  assert.deepEqual(breakdown.lists, [
    {
      title: 'Everyday spending',
      total: 'S$20',
      rows: [
        { name: 'Food & drinks', amount: 'S$12', more: '60%' },
        { name: 'Transport', amount: 'S$8', more: '40%' },
      ],
    },
    { title: 'Regular bills', total: 'S$1,030', rows: [{ name: 'Home & bills', amount: 'S$1,030', more: '100%' }] },
  ])
  assert.deepEqual(ask({}, true).breakdown, breakdown)
})

test('an empty month or a bills-only one says nothing yet rather than zero', () => {
  const none = ask({ entries: [], money: { ...diary.money!, expenses: [] } })
  assert.equal(none.food.lead, 'No food spending recorded in July yet.')
  assert.deepEqual(none.breakdown.lists.map((l) => [l.total, l.rows]), [['Nothing yet', []], ['Nothing yet', []]])
  const bills = ask({ entries: [], money: { ...diary.money!, expenses: [spent('bill-rent', 'home', 100_000)] } })
  assert.equal(bills.breakdown.lists[0].total, 'Nothing yet')
  assert.equal(bills.breakdown.lists[1].total, 'S$1,000')
})

test('what couldn’t be loaded is said, never shown as nothing', () => {
  const shut = ask({ money: undefined })
  for (const answer of Object.values(shut)) {
    assert.match(answer.lead, /can’t open the books/)
    assert.doesNotMatch(text(answer), /S\$/)
  }
  const { food, card, breakdown } = ask({ feelings: undefined })
  for (const answer of [card, breakdown]) assert.match(answer.notes.join(' '), /Medical bills couldn’t be loaded/)
  assert.doesNotMatch(text(food), /Medical/)
})
