// Every card here is made up. The sums in the comments are worked by hand.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blankEntry, type Diary, type Entry } from '../src/diary'
import { type Card, type Expense } from '../src/money'
import { readCardRates, readVersion, rewards, versionFor, whichCard, withVersion, type CardRates, type RateVersion } from '../src/rewards'

const cards: Card[] = [
  { id: 'town', name: 'Town card' },
  { id: 'flat', name: 'Plain card' },
  { id: 'sky', name: 'Sky card' },
]

const town: RateVersion = readVersion({
  from: '2028-01',
  asOf: '2028-01-05',
  kind: 'cashback',
  base: 0.5,
  minSpendCents: 50_000,
  caps: { Food: 1500, Grocer: 200, Ringgit: 1000 },
  exclude: { merchants: ['CAB', 'utilities'] },
  rules: [
    {
      name: 'Eating in ringgit', match: { categories: ['food'], currencies: ['MYR'], online: false },
      earn: [{ rate: 0.5 }, { rate: 4, cap: 'Food', needsMin: true }, { rate: 2, cap: 'Ringgit', needsMin: true }], for: ['overseas'],
    },
    { name: 'QuickBite', match: { merchants: ['QuickBite'] }, earn: [{ rate: 0.5 }, { rate: 8, cap: 'Food', needsMin: true }], for: ['delivery'] },
    { name: 'Eating out', match: { categories: ['food'], online: false }, earn: [{ rate: 0.5 }, { rate: 4, cap: 'Food', needsMin: true }] },
    { name: 'Corner Grocer', match: { merchants: ['Corner Grocer'] }, earn: [{ rate: 3, cap: 'Grocer' }], for: ['groceries'] },
  ],
})
const flat: RateVersion = readVersion({
  from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 1.4, rules: [], rounding: { spend: 'nearest', earn: 'down' },
})
const sky: RateVersion = readVersion({
  from: '2028-01', asOf: '2028-01-05', kind: 'miles', base: 1.1, fxFee: 3, rounding: { spend: 'down' },
  rules: [{ name: 'Foreign spend', match: { currencies: ['FOREIGN'] }, earn: [{ rate: 2.4 }] }],
  exclude: { merchants: ['bus', 'mrt'] },
})
const rates: CardRates[] = [
  { id: 'town', versions: [town] },
  { id: 'flat', versions: [flat] },
  { id: 'sky', versions: [sky] },
]

const meal = (id: string, date: string, cents: number, more: Partial<Entry> = {}): Entry => ({
  ...blankEntry(date), id, name: id, time: '12:00', cents, method: 'card:town', ...more,
})
const spend = (id: string, date: string, cents: number, more: Partial<Expense> = {}): Expense => ({
  id, name: id, category: 'family', date, cents, note: '', method: 'card:town', ...more,
})
const diary = (entries: Entry[] = [], expenses: Expense[] = []): Diary => ({
  entries, favourites: [], feelings: [], preferences: { name: '', birthday: '', quiet: false },
  money: { expenses, bills: [], cards },
})

const meals = [
  meal('dinner', '2028-03-02', 6_000),
  meal('supper', '2028-03-03', 4_000, { merchant: 'QuickBite', online: true }),
]
const others = [
  spend('fruit', '2028-03-04', 10_000, { category: 'groceries', merchant: 'Corner Grocer' }),
  spend('toys', '2028-03-05', 20_000),
]
const last = spend('shoes', '2028-03-06', 10_000)
const march = (books: Diary) => rewards(books, rates, '2028-03', '2028-03-31').cards.find((c) => c.card.id === 'town')!

test('just short of the minimum, only what needs none is sure', () => {
  const short = march(diary(meals, others))
  // 30 + 20 base on the meals, 200 of 300 at the grocer, 100 on the toys.
  assert.equal(short.sure, 350)
  // With the minimum met, 240 + 320 more.
  assert.equal(short.reach, 910)
  assert.deepEqual(short.min, { needed: 50_000, met: false })
  assert.equal(short.spentCents, 40_000)
  assert.deepEqual(short.caps.find((c) => c.name === 'Food'), { name: 'Food', most: 1500, used: 0, waiting: 560 })
  assert.deepEqual(short.caps.find((c) => c.name === 'Grocer'), { name: 'Grocer', most: 200, used: 200, waiting: 0 })
})

test('reaching the minimum counts the bonus on the whole month, not just what came after', () => {
  const met = march(diary(meals, [...others, last]))
  assert.equal(met.min!.met, true)
  assert.equal(met.sure, 960)
  assert.equal(met.reach, 960)
})

test('a cap holds the bonus, and the base rate carries on past it', () => {
  const capped = march(diary([...meals, meal('feast', '2028-03-07', 30_000)], [...others, last]))
  // Base 30+20+100+50+150, grocer 200, and the food bonus of 1760 held at 1500.
  assert.equal(capped.sure, 2050)
  assert.deepEqual(capped.caps.find((c) => c.name === 'Food'), { name: 'Food', most: 1500, used: 1500, waiting: 0 })
})

test('one purchase can earn under two caps', () => {
  const before = march(diary(meals, [...others, last]))
  const after = march(diary([...meals, meal('jb', '2028-03-08', 5_000, { currency: 'MYR' })], [...others, last]))
  // 25 base, 200 food bonus and 100 ringgit bonus.
  assert.equal(after.sure - before.sure, 325)
})

test('each purchase is rounded the way its card says', () => {
  const total = (id: string, cents: number) =>
    rewards(diary([], [spend('a', '2028-03-02', cents, { method: 'card:' + id })]), rates, '2028-03', '2028-03-31')
      .cards.find((c) => c.card.id === id)!.sure
  // 19.50 rounds to 20, and 19.49 to 19. The cashback is then cut, not rounded.
  assert.equal(total('flat', 1250), 18)
  assert.equal(total('flat', 1249), 16)
  // The cents are dropped, then 45 × 1.1 = 49.5 rounds to 50 miles.
  assert.equal(total('sky', 4590), 50)
})

test('what a card excludes earns nothing and doesn’t count to the minimum', () => {
  const books = diary([], [
    spend('CAB kiosk', '2028-03-02', 9_000, { category: 'home' }),
    spend('Cabbage phone', '2028-03-03', 9_000, { category: 'shopping' }),
    spend('phone bill', '2028-03-04', 1_000, { category: 'home', merchant: 'City Utilities' }),
  ])
  const found = march(books)
  assert.equal(found.spentCents, 9_000)
  assert.deepEqual(found.left, { count: 2, cents: 10_000 })
  assert.equal(found.sure, 45)
})

test('a dish’s name is not taken for a shop, and an expense’s may be', () => {
  const books = diary(
    [meal('Corner Grocer sandwich', '2028-03-02', 1_000)],
    [spend('Corner Grocer', '2028-03-03', 1_000, { category: 'groceries' })],
  )
  // 5 + 0 bonus waiting on the meal, and 30 at the grocer.
  assert.equal(march(books).sure, 35)
  assert.equal(march(books).noShop, 2)
})

test('a plain card or nothing noted is counted for no card', () => {
  const books = diary([], [
    spend('a', '2028-03-02', 500, { method: 'card' }),
    spend('b', '2028-03-02', 700, { method: null }),
    spend('c', '2028-03-02', 900, { method: 'cash' }),
    spend('later', '2028-03-20', 900, { method: null }),
  ])
  assert.equal(rewards(books, rates, '2028-03', '2028-03-10').uncounted, 1_200)
  assert.deepEqual(rewards(books, [rates[0]], '2028-03', '2028-03-10').without.map((c) => c.name), ['Plain card', 'Sky card'])
})

test('a bank’s change leaves finished months as they were', () => {
  const changed = withVersion(rates[1], 'flat', { ...flat, from: '2028-03', base: 1 })
  assert.equal(versionFor(changed, '2028-02').base, 1.4)
  assert.equal(versionFor(changed, '2028-04').base, 1)
  // Before the first version, the first is all there is to go by.
  assert.equal(versionFor(changed, '2027-06').base, 1.4)
  assert.equal(withVersion(changed, 'flat', { ...flat, from: '2028-03', base: 2 }).versions.length, 2)
})

test('which card: what is sure comes first, and what the minimum would add is said beside it', () => {
  const choice = whichCard(diary(meals, others), rates, '2028-03-10', 'dining')
  assert.deepEqual(choice.anywhere.map((o) => o.card.id), ['sky', 'flat', 'town'])
  const mine = choice.anywhere.find((o) => o.card.id === 'town')!
  // 0.5% now, 4.5% once the other S$100 is spent.
  assert.deepEqual([mine.sure.earned, mine.reach.earned, mine.togo], [50, 450, 10_000])
  // 110 miles at S$0.015.
  assert.deepEqual(choice.anywhere[0].sure, { earned: 110, value: 165 })
})

test('which card: a stated amount may be the one that reaches the minimum, and fits inside the cap', () => {
  const choice = whichCard(diary(meals, others), rates, '2028-03-10', 'dining', 40_000)
  const mine = choice.anywhere.find((o) => o.card.id === 'town')!
  // 200 base, and the bonus of 1600 held to the 940 the cap has left after 560.
  assert.deepEqual([mine.togo, mine.sure.earned], [0, 200 + 940])
  assert.equal(choice.anywhere[0].card.id, 'town')
})

test('which card: a shop rule is offered apart, and a used-up cap says so', () => {
  const groceries = whichCard(diary(meals, [...others, last]), rates, '2028-03-10', 'groceries')
  // The grocer's cap is gone, so there is nothing better there than anywhere.
  assert.deepEqual(groceries.shops, [])
  const delivery = whichCard(diary(meals, [...others, last]), rates, '2028-03-10', 'delivery')
  assert.deepEqual(delivery.shops.map((o) => [o.card.id, o.shop, o.sure.earned]), [['town', 'QuickBite', 850]])
})

test('which card: abroad, the foreign fee comes off, and a miles value of your own counts', () => {
  const choice = whichCard(diary(), [rates[2]], '2028-03-10', 'overseas')
  // 240 miles at S$0.015 is 360, less the 300 fee.
  assert.deepEqual([choice.anywhere[0].fee, choice.anywhere[0].sure.value], [300, 60])
  const dearer = whichCard(diary(), [{ ...rates[2], mileValue: 0.02 }], '2028-03-10', 'overseas')
  assert.equal(dearer.anywhere[0].sure.value, 180)
  assert.equal(whichCard(diary(), [rates[2]], '2028-03-10', 'transit').anywhere[0].excluded, true)
})

test('rules that would mislead are refused', () => {
  const good = { from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 1, rules: [] }
  assert.ok(readVersion(good))
  const rule = (more: object) => ({ ...good, rules: [{ name: 'x', match: { online: true }, earn: [{ rate: 1 }], ...more }] })
  assert.throws(() => readVersion({ ...good, minspend: 1 }), /can't have “minspend”/)
  assert.throws(() => readVersion(rule({ match: {} })), /what it fits/)
  assert.throws(() => readVersion(rule({ earn: [{ rate: 1, cap: 'Nope' }] })), /caps doesn't list/)
  assert.throws(() => readVersion(rule({ earn: [{ rate: 1, needsMin: true }] })), /minSpendCents/)
  assert.throws(() => readVersion({ ...good, base: 150 }), /base/)
  assert.throws(() => readCardRates({ id: 'town', versions: [] }))
  assert.throws(() => readCardRates({ id: 'town', versions: [good, good] }), /own month/)
})

test('a purchase that reaches the minimum is ranked with what it releases', () => {
  const near: RateVersion = readVersion({
    from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 0.5, minSpendCents: 50_000, caps: { F: 1000 },
    rules: [{ name: 'All shopping', match: { categories: ['shopping'] }, earn: [{ rate: 5, cap: 'F', needsMin: true }] }],
  })
  const plainer: RateVersion = readVersion({ from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 1, rules: [] })
  const books = diary([], [spend('before', '2028-03-02', 45_000, { category: 'shopping' })])
  const choice = whichCard(books, [{ id: 'town', versions: [near] }, { id: 'flat', versions: [plainer] }], '2028-03-10', 'online', 5_000)
  assert.equal(choice.anywhere[0].card.id, 'town')
  assert.equal(choice.anywhere[0].sure.earned, 0) // the cap is already full of what waited
  assert.equal(choice.anywhere[0].releases, 1000)
  assert.equal(choice.anywhere[0].sure.value, 1000)
  assert.deepEqual(choice.anywhere[0].waitingFull, ['F'])
  assert.deepEqual(choice.anywhere[0].usedUp, [])
})

test('a finished month has nothing waiting, and a price not noted makes the figures minimums', () => {
  const books = diary([meal('lunch', '2028-03-02', 2_000), { ...meal('unpriced', '2028-03-03', 0), cents: null }])
  const past = rewards(books, rates, '2028-03', '2028-06-01').cards.find((c) => c.card.id === 'town')!
  assert.equal(past.over, true)
  assert.equal(past.reach, past.sure)
  assert.ok(past.caps.every((cap) => cap.waiting === 0))
  assert.equal(past.unpriced, 1)
})

test('a rule’s smallest purchase never inflates the amount, and a worse shop isn’t offered', () => {
  const big: RateVersion = readVersion({
    from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 0.5,
    rules: [{ name: 'Big Shop', match: { merchants: ['Big Shop'], minCents: 15_000 }, earn: [{ rate: 3 }], for: ['other'] }],
  })
  const better: RateVersion = readVersion({ from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 4, rules: [] })
  assert.deepEqual(whichCard(diary(), [{ id: 'town', versions: [big] }], '2028-03-10', 'other', 1_000).shops, [])
  assert.equal(whichCard(diary(), [{ id: 'town', versions: [big] }], '2028-03-10', 'other', 20_000).shops.length, 1)
  const both = [{ id: 'town', versions: [big] }, { id: 'flat', versions: [better] }]
  assert.deepEqual(whichCard(diary(), both, '2028-03-10', 'other', 20_000).shops, [])
})

test('one rule naming a cap twice stays within it, and unclear rules are refused', () => {
  const twice: RateVersion = readVersion({
    from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 0, caps: { One: 500 },
    rules: [{ name: 'Online', match: { online: true }, earn: [{ rate: 5, cap: 'One' }, { rate: 5, cap: 'One' }] }],
  })
  assert.equal(whichCard(diary(), [{ id: 'town', versions: [twice] }], '2028-03-10', 'online').anywhere[0].sure.earned, 500)
  const good = { from: '2028-01', asOf: '2028-01-05', kind: 'cashback', base: 1, rules: [] }
  assert.throws(() => readVersion({ ...good, asOf: '2028-02-30' }), /real date/)
  assert.throws(() => readVersion({ ...good, asOf: '2028-13-01' }), /real date/)
  assert.throws(() => readVersion({ ...good, base: 1.125 }), /two decimals/)
  assert.throws(() => readVersion({ ...good, rules: [{ name: 'x', match: { merchants: [], online: true }, earn: [] }] }), /empty/)
})

test('a very long history drops its oldest months rather than failing to save', () => {
  const long = (month: string) => readVersion({
    from: month, asOf: '2028-01-05', kind: 'cashback', base: 1,
    rules: Array.from({ length: 40 }, (_, i) => ({
      name: 'rule ' + i, match: { merchants: Array.from({ length: 20 }, (_, j) => `a shop with a long name ${j}`) }, earn: [{ rate: 1 }],
    })),
  })
  let saved: CardRates | undefined
  for (let month = 1; month <= 12; month++) saved = withVersion(saved, 'town', long(`2028-${String(month).padStart(2, '0')}`))
  assert.ok(JSON.stringify(saved!.versions).length <= 100_000)
  assert.equal(saved!.versions.at(-1)!.from, '2028-12')
})
