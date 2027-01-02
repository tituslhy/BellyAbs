import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blankEntry, repeatEntry, type Diary, type Entry, type Feeling } from '../src/diary'
import { kowLine, monthLine } from '../src/kow'
import {
  biggest, cardName, firstMonth, lastWeek, monday, monthEnd, monthPicture, monthsWithSpending, origin, paidLabel, isMethod,
  shiftMonth, spends, tally, withoutBills, type Card, type Expense, type Money,
} from '../src/money'

const meal = (id: string, date: string, cents: number | null, more: Partial<Entry> = {}): Entry => ({
  ...blankEntry(date), id, name: id, time: '12:00', cents, ...more,
})
const bill = (id: string, date: string, cents: number, more: Partial<Expense> = {}): Expense => ({
  id, name: id, category: 'home', date, cents, note: '', ...more,
})
const visit = (more: Partial<Feeling> = {}): Feeling => ({
  id: 'cough', name: 'Cough', type: 'cold', level: 'mild', date: '2028-06-29', time: null, last_day: '2028-07-02',
  over: true, medicine: '', doctor: '2028-07-01', mc_days: null, cents: 4_500, note: '', ...more,
})
const money = (expenses: Expense[] = [], cards: Card[] = []): Money => ({ expenses, bills: [], cards })
const diary = (more: Partial<Diary> = {}): Diary => ({
  entries: [], favourites: [], feelings: [], preferences: { name: '', birthday: '', quiet: false }, money: money(), ...more,
})

test('meals, medical bills and expenses are each counted once, from where they are kept', () => {
  const books = diary({ entries: [meal('laksa', '2028-07-03', 800)], feelings: [visit()], money: money([bill('rent', '2028-07-01', 100_000)]) })
  const july = tally(books, '2028-07-01', '2028-07-31')
  assert.equal(july.total, 105_300)
  assert.deepEqual([july.byCategory.food, july.byCategory.medical, july.byCategory.home], [800, 4_500, 100_000])
  assert.deepEqual(july.items.map((s) => s.source).sort(), ['expense', 'feeling', 'meal'])
  // The money pages don't say what was wrong.
  assert.equal(july.items.find((s) => s.source === 'feeling')!.name, 'Clinic visit')
})

test('a changed or deleted meal changes the money with nothing else to update', () => {
  const total = (entries: Entry[]) => tally(diary({ entries }), '2028-07-01', '2028-07-31').total
  assert.equal(total([meal('laksa', '2028-07-03', 800)]), 800)
  assert.equal(total([meal('laksa', '2028-07-03', 950)]), 950)
  assert.equal(total([meal('laksa', '2028-08-03', 950)]), 0)
  assert.equal(total([]), 0)
})

test('free and unpriced meals cost nothing, and unpriced ones make the total a minimum', () => {
  const week = tally(diary({ entries: [meal('treat', '2028-07-03', 0), meal('rice', '2028-07-03', null)] }), '2028-07-01', '2028-07-31')
  assert.deepEqual([week.total, week.items.length, week.unpriced], [0, 0, 1])
})

test('a medical bill counts on the day of the visit, or the day it started without one', () => {
  assert.equal(spends(diary({ feelings: [visit()] }))[0].date, '2028-07-01')
  assert.equal(spends(diary({ feelings: [visit({ doctor: null })] }))[0].date, '2028-06-29')
})

test('how it was paid adds up, with what isn’t known last', () => {
  const books = diary({
    entries: [meal('a', '2028-07-03', 900), meal('b', '2028-07-04', 100, { method: 'paynow' })],
    money: money([bill('c', '2028-07-05', 500, { method: 'card:blue' })]),
  })
  assert.deepEqual(tally(books, '2028-07-01', '2028-07-31').byMethod, [
    { method: 'card:blue', cents: 500 },
    { method: 'paynow', cents: 100 },
    { method: null, cents: 900 },
  ])
})

test('a renamed or removed card still names what it paid for', () => {
  assert.equal(paidLabel('card:blue', [{ id: 'blue', name: 'Blue card' }]), 'Blue card')
  assert.equal(paidLabel('card:blue', [{ id: 'blue', name: 'Travel card', removed: true }]), 'Travel card')
  assert.equal(paidLabel('card:gone', []), 'Credit card')
  assert.equal(paidLabel('paynow'), 'PayNow')
  assert.deepEqual([paidLabel('cash'), paidLabel('nets'), paidLabel('card')], ['Cash', 'NETS', 'Credit card'])
  assert.deepEqual(['cash', 'nets'].map(isMethod), [true, true])
})

test('a card’s nickname can’t hold a card number or pose as a way of paying', () => {
  assert.equal(cardName('  Blue   card '), 'Blue card')
  assert.equal(cardName('365 Saver'), '365 Saver')
  // Only the whole name is taken, so a card can still have these words in it.
  assert.equal(cardName('Everyday cashback'), 'Everyday cashback')
  for (const bad of ['', '4111 1111 1111 1111', 'ends 1234', 'PayNow', 'Credit card', 'Pay Now', 'cash', '  NETS ', 'x'.repeat(41)]) assert.equal(cardName(bad), null, bad)
})

test('a repeated meal doesn’t assume it was paid the same way', () => {
  const again = repeatEntry(meal('laksa', '2028-07-03', 800, { method: 'paynow', merchant: 'Stall', currency: 'MYR', online: true }), '2028-07-05')
  assert.deepEqual([again.method, again.merchant, again.currency, again.online], [undefined, undefined, undefined, undefined])
})

test('months and weeks turn over properly', () => {
  assert.equal(shiftMonth('2028-12', 1), '2029-01')
  assert.equal(shiftMonth('2029-01', -1), '2028-12')
  assert.equal(monthEnd('2028-02'), '2028-02-29')
  assert.equal(monthEnd('2027-02'), '2027-02-28')
  assert.equal(monday('2028-07-16'), '2028-07-10') // a Sunday
  assert.equal(monday('2028-07-17'), '2028-07-17')
  // Monday 1 January looks back at the week that began in the old year.
  const week = lastWeek(diary({ entries: [meal('in', '2028-12-31', 100), meal('out', '2029-01-01', 900), meal('early', '2028-12-24', 700)] }), '2029-01-01')
  assert.deepEqual([week.from, week.to, week.total], ['2028-12-25', '2028-12-31', 100])
})

test('a new bill starts this month unless its day has passed', () => {
  assert.equal(firstMonth(15, '2028-07-14'), '2028-07')
  assert.equal(firstMonth(14, '2028-07-14'), '2028-07')
  assert.equal(firstMonth(13, '2028-07-14'), '2028-08')
  assert.equal(firstMonth(31, '2028-02-29'), '2028-02') // the month's last day
  assert.equal(firstMonth(1, '2028-12-02'), '2029-01')
})

test('the three biggest and the rest', () => {
  const week = tally(diary({ entries: [1, 2, 3, 4, 5].map((n) => meal('m' + n, '2028-07-03', n * 100)) }), '2028-07-03', '2028-07-09')
  const { top, rest } = biggest(week)
  assert.deepEqual([top.map((s) => s.cents), rest], [[500, 400, 300], 300])
})

test('money dated ahead isn’t counted yet', () => {
  const books = diary({ money: money([bill('ahead', '2028-07-20', 500), bill('now', '2028-07-02', 100)]) })
  assert.equal(monthPicture(books, '2028-07', '2028-07-14').total, 100)
  assert.deepEqual(monthsWithSpending(diary({ money: money([bill('next', '2028-08-01', 1)]) }), '2028-07-14'), [])
})

test('months are only compared when expenses were being logged in both', () => {
  const food = [meal('june', '2028-06-10', 500), meal('july', '2028-07-10', 700)]
  const july = bill('rent-july', '2028-07-01', 100_000)
  const picture = (expenses: Expense[], month = '2028-07', today = '2028-08-03') =>
    monthPicture(diary({ entries: food, money: money(expenses) }), month, today)
  assert.equal(picture([july]).before, null) // June has meals only
  assert.equal(picture([bill('late', '2028-06-20', 100), july]).before, null) // began too late in June
  assert.equal(picture([bill('june', '2028-06-07', 100), july]).before!.total, 600)
  assert.equal(picture([bill('june', '2028-06-07', 100)]).before, null) // no expenses in July
  assert.equal(picture([bill('january', '2028-01-05', 100), july]).before, null) // none in June, only an old stray one
  assert.equal(picture([bill('january', '2028-01-05', 100), bill('late', '2028-06-28', 100), july]).before, null)
  // A regular bill can write months from before anyone kept the books.
  assert.equal(picture([bill('bill-rent-2028-06', '2028-06-01', 100_000), july]).before, null)
  assert.equal(picture([bill('june', '2028-06-07', 100), bill('bill-rent-2028-07', '2028-07-01', 100_000)]).before, null)
  assert.equal(picture([bill('june', '2028-06-07', 100), july], '2028-07', '2028-07-31').before, null) // not over
})

test('rows say where they came from', () => {
  const books = diary({
    entries: [meal('laksa', '2028-07-03', 800)],
    money: money([bill('bill-rent-2028-07', '2028-07-01', 1), bill('claude-1', '2028-07-02', 1), bill('by-hand', '2028-07-02', 1)]),
  })
  assert.deepEqual(Object.fromEntries(spends(books).map((s) => [s.id, origin(s)])), {
    laksa: 'diary', 'bill-rent-2028-07': 'bill', 'claude-1': 'claude', 'by-hand': null,
  })
})

test('Har Kow keeps quiet when asked, wishes a happy birthday, and claims only what is there', () => {
  const books = diary({ entries: [meal('Laksa', '2028-07-05', 800)] })
  const with_ = (preferences: Partial<Diary['preferences']>) => ({ ...books, preferences: { ...books.preferences, ...preferences } })
  for (const line of [kowLine(with_({ quiet: true }), '2028-07-10'), kowLine(with_({ birthday: '07-10' }), '2028-07-10')])
    assert.doesNotMatch(line, /S\$/)
  assert.equal(kowLine(books, '2028-07-10'), 'Monday again. Last week S$8 walked out. Laksa led the way.')
  assert.equal(kowLine(books, '2028-07-11'), 'Last week S$8 walked out. Laksa led the way.')
  assert.match(kowLine({ ...books, entries: [...books.entries, meal('rice', '2028-07-05', null)] }, '2028-07-11'), /at least S\$8/)
  assert.match(kowLine({ ...books, feelings: undefined }, '2028-07-11'), /at least/)
  assert.match(kowLine({ ...books, money: undefined }, '2028-07-11'), /can’t open the books/)
  assert.match(monthLine(monthPicture(books, '2028-06', '2028-07-11'), { ...books, money: undefined }, '2028-07-11'), /can’t open the books/)
  assert.match(kowLine(diary(), '2028-07-11'), /Nothing in the books/)
  assert.match(monthLine(monthPicture(books, '2028-07', '2028-07-11'), books, '2028-07-11'), /month isn’t over/)
  assert.match(monthLine(monthPicture(diary(), '2028-06', '2028-07-11'), books, '2028-07-11'), /Nothing in the books for June/)
})

test('regular bills are left out unless asked for, and he doesn’t call a month of them empty', () => {
  const rent = (month: string) => bill(`bill-rent-${month}`, month + '-01', 100_000)
  const books = diary({
    entries: [meal('laksa', '2028-07-03', 800)],
    money: money([rent('2028-06'), rent('2028-07'), bill('by-hand', '2028-07-02', 500)]),
  })
  const july = (of: Diary) => tally(of, '2028-07-01', '2028-07-14')
  // One logged by hand isn't marked as a regular bill, so it still counts.
  assert.equal(july(withoutBills(books)).total, 1_300)
  assert.equal(july(books).total, 101_300)
  assert.equal(books.money!.expenses.length, 3) // nothing is taken from the books themselves

  const onlyBills = diary({ money: money([rent('2028-07')]) })
  assert.equal(kowLine(onlyBills, '2028-07-02'), 'Only regular bills so far this month. I’ve set them aside.')
  assert.match(kowLine(onlyBills, '2028-07-02', true), /S\$1,000 noted so far/)
  const picture = monthPicture(withoutBills(onlyBills), '2028-07', '2028-07-14')
  assert.equal(picture.total, 0)
  assert.equal(monthLine(picture, onlyBills, '2028-07-14'), 'Only regular bills in July. I’ve set them aside.')
  // A bill doesn't lead last week's line unless bills are counted.
  const week = diary({ entries: [meal('laksa', '2028-07-03', 800)], money: money([bill('bill-rent-2028-07', '2028-07-04', 100_000)]) })
  assert.match(kowLine(week, '2028-07-10'), /Last week S\$8 walked out. laksa led/)
  assert.match(kowLine(week, '2028-07-10', true), /Last week S\$1,008 walked out. bill-rent/)
})
