// Har Kow's sums, shared by the app and the Claude connector so they can't disagree. Food and medical bills are
// read from the diary as it is now, never copied, so a changed meal changes the money too.
import { shiftDate, visitDay, type Entry, type Feeling, type Payment } from './diary'
import type { CardRates } from './rewards'

/** In the order the person sees them. Food and medical bills come from the diary. The rest can be logged. */
export const categories = {
  food: 'Food & drinks',
  home: 'Home & bills',
  family: 'Family & kids',
  transport: 'Transport',
  groceries: 'Groceries',
  shopping: 'Shopping',
  medical: 'Medical bills',
  fun: 'Fun',
} as const
export type CategoryId = keyof typeof categories
export const expenseCategories = ['home', 'family', 'transport', 'groceries', 'shopping', 'fun'] as const
export type ExpenseCategory = (typeof expenseCategories)[number]

/** Something spent that isn't a meal or a medical bill. */
export type Expense = Payment & {
  id: string
  name: string
  category: ExpenseCategory
  date: string
  cents: number
  note: string
}

/** A bill that comes round each month, such as rent. Each month's payment is its own expense. */
export type Bill = Payment & {
  id: string
  name: string
  category: ExpenseCategory
  cents: number
  day: number // of the month. Past the end of a month means its last day.
  from: string // the first month, YYYY-MM
  added_through?: string | null // the last month written into expenses
}

/**
 * A card is a nickname with an ID that never changes, so renaming it keeps what it paid for. A removed one stays,
 * out of the choices, so the past still says which it was.
 */
export type Card = { id: string; name: string; removed?: boolean }

export type Money = {
  expenses: Expense[]
  bills: Bill[]
  cards: Card[]
  rates?: CardRates[] // what the cards give back. Left out when it couldn't be read.
}

// How something was paid: PayNow, cash, NETS, some credit card, or one of the person's own cards as `card:` and its ID.
const PLAIN_METHODS: [method: string, label: string, said: RegExp][] = [
  ['paynow', 'PayNow', /^pay ?now$/i],
  ['cash', 'Cash', /^cash$/i],
  ['nets', 'NETS', /^nets$/i],
  ['card', 'Credit card', /^(credit )?card$/i],
]
/** The way of paying that these words name, unless they name a card of the person's own. */
export function plainMethod(text: string): string | null {
  const said = text.trim().replace(/\s+/g, ' ')
  return PLAIN_METHODS.find(([, , words]) => words.test(said))?.[0] ?? null
}
export const LONGEST_CARD = 40
export const LONGEST_MERCHANT = 100
export function paidLabel(method: string, cards: Card[] = []): string {
  const plain = PLAIN_METHODS.find(([id]) => id === method)
  if (plain) return plain[1]
  return cards.find((card) => 'card:' + card.id === method)?.name ?? 'Credit card'
}
/** A tidy nickname, or null if it can't be one. Four digits or more could be part of a card number. */
export function cardName(text: string): string | null {
  const name = text.trim().replace(/\s+/g, ' ')
  if (!name || name.length > LONGEST_CARD || name.replace(/\D/g, '').length >= 4) return null
  return plainMethod(name) ? null : name
}
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const isMethod = (value: unknown): value is string =>
  typeof value === 'string' && /^(paynow|cash|nets|card|card:[\w-]{1,80})$/.test(value)

const PRICE = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const WHOLE = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 0 })
/** S$1,721.80, or S$640 when there are no cents. */
export const dollars = (cents: number) => 'S$' + (cents % 100 ? PRICE : WHOLE).format(cents / 100)

export const monthOf = (day: string) => day.slice(0, 7)
export function shiftMonth(month: string, months: number): string {
  const [year, number] = month.split('-').map(Number)
  const index = year * 12 + number - 1 + months
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}
export const monthStart = (month: string) => month + '-01'
export const monthEnd = (month: string) => shiftDate(monthStart(shiftMonth(month, 1)), -1)
/** Weeks run from Monday to Sunday. */
export const monday = (day: string) => shiftDate(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7))

/** The first month a new bill should be added for: this one, unless its day has already passed. */
export function firstMonth(day: number, today: string): string {
  const month = monthOf(today)
  const due = Math.min(day, Number(monthEnd(month).slice(8)))
  return due >= Number(today.slice(8)) ? month : shiftMonth(month, 1)
}

/** A month's payment of a regular bill, as `add_due_bills` writes it. One logged by hand isn't marked. */
export const isBill = ({ id }: { id: string }) => id.startsWith('bill-')

/**
 * The books as Har Kow's sums show them unless asked for everything: without what the regular bills added, so the
 * first of a month doesn't open on rent. Nothing is changed or deleted.
 */
export function withoutBills<T extends Books>(books: T): T {
  const { money } = books
  return money ? { ...books, money: { ...money, expenses: money.expenses.filter((e) => !isBill(e)) } } : books
}

/** Whether any regular bill was paid in these days, which is when leaving bills out makes a difference. */
export const billsIn = (books: Books, from: string, to: string) =>
  !!books.money?.expenses.some((e) => isBill(e) && from <= e.date && e.date <= to)

export type Spend = {
  id: string
  source: 'meal' | 'feeling' | 'expense'
  name: string
  category: CategoryId
  date: string
  time: string
  cents: number
  method: string | null
  merchant?: string | null
  currency?: string | null
  online?: boolean | null
}
export type Books = { entries: Entry[]; feelings?: Feeling[]; money?: Money }

/** Where a row came from, for its tag. Rows added by hand have none. */
export function origin({ source, id }: Pick<Spend, 'source' | 'id'>): 'diary' | 'claude' | 'bill' | null {
  if (source !== 'expense') return 'diary'
  if (id.startsWith('bill-')) return 'bill'
  return id.startsWith('claude-') ? 'claude' : null
}

/**
 * Everything that cost something, newest first. A meal or bill with no price isn't here (see `unpriced`), and nor
 * is a free one. A medical bill counts on the day of the visit, or the day it started if there was none.
 */
export function spends({ entries, feelings = [], money }: Books): Spend[] {
  const all: Spend[] = []
  const add = (spend: Omit<Spend, 'cents' | 'method'> & { cents?: number | null; method?: string | null }, how: Payment) => {
    if (!spend.cents) return
    const { merchant, currency, online } = how
    all.push({
      ...spend, cents: spend.cents, method: how.method ?? null,
      ...(merchant && { merchant }), ...(currency && { currency }), ...(online != null && { online }),
    })
  }
  for (const entry of entries) {
    const { id, name, date, time, cents } = entry
    add({ id, source: 'meal', name, category: 'food', date, time, cents }, entry)
  }
  for (const feeling of feelings) {
    const visit = visitDay(feeling)
    // The money pages don't say what was wrong.
    add({
      id: feeling.id, source: 'feeling', name: visit ? 'Clinic visit' : 'Medical bill', category: 'medical',
      date: visit ?? feeling.date, time: '', cents: feeling.cents,
    }, feeling)
  }
  for (const expense of money?.expenses ?? []) {
    const { id, name, category, date, cents } = expense
    add({ id, source: 'expense', name, category, date, time: '', cents }, expense)
  }
  return all.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || a.id.localeCompare(b.id))
}

export type Tally = {
  from: string
  to: string
  items: Spend[] // newest first
  total: number
  byCategory: Record<CategoryId, number>
  byMethod: { method: string | null; cents: number }[] // largest first, and what isn't known last
  unpriced: number // meals with no price, so the total is at least this
}

/** Both ends included. */
export function tally(books: Books, from: string, to: string): Tally {
  const inside = (day: string) => from <= day && day <= to
  const items = spends(books).filter((s) => inside(s.date))
  const byCategory = Object.fromEntries(Object.keys(categories).map((id) => [id, 0])) as Record<CategoryId, number>
  const methods = new Map<string | null, number>()
  for (const { category, method, cents } of items) {
    byCategory[category] = (byCategory[category] ?? 0) + cents
    methods.set(method, (methods.get(method) ?? 0) + cents)
  }
  return {
    from,
    to,
    items,
    total: items.reduce((sum, s) => sum + s.cents, 0),
    byCategory,
    byMethod: [...methods]
      .map(([method, cents]) => ({ method, cents }))
      .sort((a, b) => Number(a.method === null) - Number(b.method === null) || b.cents - a.cents),
    unpriced: books.entries.filter((e) => inside(e.date) && e.cents == null).length,
  }
}

/** The biggest categories first. Ones with nothing are left out. */
export const ranked = ({ byCategory }: Tally): [CategoryId, number][] =>
  (Object.entries(byCategory) as [CategoryId, number][]).filter(([, cents]) => cents > 0).sort((a, b) => b[1] - a[1])

export function share(cents: number, total: number): string {
  if (!total || !cents) return '0%'
  const percent = Math.round((100 * cents) / total)
  return percent ? percent + '%' : '<1%'
}

/** The three biggest of a week, and what is left over. */
export function biggest(week: Tally) {
  const top = [...week.items].sort((a, b) => b.cents - a.cents || b.date.localeCompare(a.date)).slice(0, 3)
  return { top, rest: week.total - top.reduce((sum, s) => sum + s.cents, 0) }
}

/** This week's Monday to Sunday, and the one before it. */
export function lastWeek(books: Books, today: string): Tally {
  const start = shiftDate(monday(today), -7)
  return tally(books, start, shiftDate(start, 6))
}

/** The months with something in them, oldest first, up to today's. */
export function monthsWithSpending(books: Books, today: string): string[] {
  return [...new Set(spends(books).filter((s) => s.date <= today).map((s) => monthOf(s.date)))].sort((a, b) => a.localeCompare(b))
}

export type MonthPicture = Tally & {
  month: string
  finished: boolean
  before: Tally | null // the month before, only when comparing with it is fair
}

/**
 * Only expenses someone logged show that the books were being kept. Meals go back further, and a regular bill can
 * write months from before anyone used the money pages. Setting either against a full month would look like a jump
 * that never happened.
 */
export const logged = (expenses: Expense[], from: string, to: string) =>
  expenses.some((e) => !e.id.startsWith('bill-') && from <= e.date && e.date <= to)

export function monthPicture(books: Books, month: string, today: string): MonthPicture {
  const end = monthEnd(month)
  const current = tally(books, monthStart(month), end < today ? end : today)
  const finished = end < today
  const previous = shiftMonth(month, -1)
  const kept = books.money?.expenses ?? []
  const fair = finished && logged(kept, monthStart(month), end) && logged(kept, monthStart(previous), previous + '-07')
  const before = fair ? tally(books, monthStart(previous), monthEnd(previous)) : null
  return { ...current, month, finished, before: before?.total ? before : null }
}
