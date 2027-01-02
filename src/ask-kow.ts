// The three things Har Kow can be asked, added up the way his page does it, for the month so far.
import type { Diary } from './diary'
import { monthName } from './kow'
import {
  categories, dollars, isBill, monthOf, monthStart, ranked, share, tally, withoutBills, type Money, type Tally,
} from './money'

export type KowRow = { name: string; amount: string; more?: string }
export type KowList = { title?: string; total?: string; rows: KowRow[] }
export type KowAnswer = { lead: string; lists: KowList[]; notes: string[] }
type Books = Diary & { money: Money }
type Month = { name: string; from: string; to: string }

const noPrice = (count: number) =>
  `${count === 1 ? '1 meal has' : count + ' meals have'} no price, so this is the least it can be.`

/** What makes the figures a minimum. */
function gaps(books: Books, { unpriced }: Tally) {
  return [
    ...(unpriced ? [noPrice(unpriced)] : []),
    ...(books.feelings ? [] : ['Medical bills couldn’t be loaded, so they aren’t counted.']),
  ]
}

// Bills are never food, and a meal is the only thing that can have no price.
function food(books: Books, { name, from, to }: Month): KowAnswer {
  const { byCategory: { food: cents }, unpriced } = tally(books, from, to)
  const least = unpriced ? 'At least ' : ''
  const none = unpriced ? `No food prices in ${name} yet.` : `No food spending recorded in ${name} yet.`
  return {
    lead: cents ? `${least}${dollars(cents)} on food and drinks in ${name} so far.` : none,
    lists: [],
    notes: unpriced ? [noPrice(unpriced)] : [],
  }
}

function onCards(books: Books, { name, from, to }: Month, withBills: boolean): KowAnswer {
  const counted = tally(withBills ? books : withoutBills(books), from, to)
  const all = tally(books, from, to)
  const paid = (of: Tally, method: string | null) => of.byMethod.find((m) => m.method === method)?.cents ?? 0
  const mine = books.money.cards.filter((card) => !card.removed || paid(all, 'card:' + card.id))
  const rows = mine.map((card) => {
    const cents = paid(counted, 'card:' + card.id)
    const bills = paid(all, 'card:' + card.id) - cents
    return {
      name: card.name + (card.removed ? ' (removed)' : ''),
      amount: cents ? dollars(cents) : 'Nothing yet',
      ...(bills && { more: `+ ${dollars(bills)} in regular bills` }),
    }
  })
  if (!rows.length) return { lead: 'No cards saved yet. Add their nicknames under You.', lists: [], notes: [] }
  const unnamed = paid(counted, 'card') + paid(counted, null)
  const notes = gaps(books, counted)
  if (unnamed) notes.push(`${dollars(unnamed)} more has no card or way of paying noted, so a card may have paid more.`)
  if (rows.some((row) => row.more)) notes.push('Regular bills are left out of the card figures. Theirs are shown beside them.')
  else if (withBills && books.money.expenses.some((e) => isBill(e) && from <= e.date && e.date <= to)) {
    notes.push('Regular bills are included.')
  }
  return { lead: `On your cards in ${name} so far:`, lists: [{ rows }], notes }
}

function part(title: string, sums: Tally): KowList {
  return {
    title,
    total: sums.total ? dollars(sums.total) : 'Nothing yet',
    rows: ranked(sums).map(([id, cents]) => ({ name: categories[id], amount: dollars(cents), more: share(cents, sums.total) })),
  }
}

/** Both kinds, side by side, whatever “Include regular bills” says. */
function byCategory(books: Books, { name, from, to }: Month): KowAnswer {
  const everyday = tally(withoutBills(books), from, to)
  const bills = tally({ entries: [], money: { ...books.money, expenses: books.money.expenses.filter(isBill) } }, from, to)
  return {
    lead: `${name} so far, everyday spending and regular bills apart.`,
    lists: [part('Everyday spending', everyday), part('Regular bills', bills)],
    notes: gaps(books, everyday),
  }
}

const SHUT: KowAnswer = { lead: 'I can’t open the books just now.', lists: [], notes: [] }

export function kowQuestions(diary: Diary, today: string, withBills: boolean) {
  const month = { name: monthName(monthOf(today)), from: monthStart(monthOf(today)), to: today }
  const books = diary.money && { ...diary, money: diary.money }
  const answer = (work: (books: Books) => KowAnswer) => (books ? work(books) : SHUT)
  return [
    { question: 'How much on food this month?', answer: answer((b) => food(b, month)) },
    { question: 'How much on each card this month?', answer: answer((b) => onCards(b, month, withBills)) },
    { question: 'Where did it go, by category?', answer: answer((b) => byCategory(b, month)) },
  ]
}
