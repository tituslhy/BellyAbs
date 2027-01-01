// Har Kow's tools: spending that isn't a meal or a medical bill, regular bills, cards and the sums.
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { Login } from './diary-login'
import { shiftDate, type Entry, type Feeling, type Payment } from '../src/diary'
import {
  biggest, cardName, categories, expenseCategories, firstMonth, LONGEST_CARD, LONGEST_MERCHANT, logged, monday, monthOf,
  monthPicture, paidLabel, plainMethod, sameName, shiftMonth, tally, type Bill, type Books, type Card, type Expense, type Spend,
} from '../src/money'
import { date, fromText, idFor, Mistake, tidy, type Correct, type Answer, type Diary } from './tools'

const MOST_EXPENSES = 100

const sgd = (cents: number) => cents / 100

/** How something was paid, as Claude sees it. Only what is known is there. */
export const paymentShown = ({ method, merchant, currency, online }: Payment, cards: Card[]) => ({
  ...(method && { paid_by: paidLabel(method, cards) }),
  ...(merchant && { merchant }),
  ...(currency && { currency }),
  ...(online != null && { online }),
})

const toExpense = ({ cents, method, merchant, currency, online, ...expense }: Expense, cards: Card[]) => ({
  ...expense,
  paid_sgd: sgd(cents),
  ...paymentShown({ method, merchant, currency, online }, cards),
})
const toBill = ({ cents, method, merchant, currency, online, added_through, ...bill }: Bill, cards: Card[]) => ({
  ...bill,
  paid_sgd: sgd(cents),
  ...paymentShown({ method, merchant, currency, online }, cards),
  added_through: added_through ?? null,
})

/** Every card, removed ones too. An empty list is a real answer, and a missing table is an error. */
/** What reading the cards needs, said by itself so that the diary's own type can't go round in a circle. */
type Asks = { owner: string; ask: Login['ask'] }

export const cardsOf = async ({ owner, ask }: Asks) =>
  (await ask<{ details: Card }[] | null>((db) => db.from('cards').select('details').eq('user_id', owner).order('id')))!.map(
    (row) => row.details,
  )

/** The cards, but only when a record needs one named. The record is still shown if they can't be read. */
export const cardsFor = async (diary: Asks, records: Payment[]): Promise<Card[]> =>
  records.some((r) => r.method?.startsWith('card:')) ? cardsOf(diary).catch(() => []) : []

const inUse = (cards: Card[]) => cards.filter((card) => !card.removed)
const named = (cards: Card[]) => inUse(cards).map((card) => card.name).sort((a, b) => a.localeCompare(b))

/** What Claude calls a way of paying, as the diary keeps it. */
export async function methodFor(paidBy: string | null, diary: Diary): Promise<string | null> {
  if (paidBy === null || paidBy === 'null') return null
  const text = paidBy.trim().replace(/\s+/g, ' ')
  const plain = plainMethod(text)
  if (plain) return plain
  const cards = await cardsOf(diary)
  const card = inUse(cards).find((c) => sameName(c.name, text))
  if (card) return 'card:' + card.id
  const theirs = named(cards).join(', ')
  const known = theirs ? `Their cards: ${theirs}.` : 'No cards are saved yet.'
  throw new Mistake(
    `Nothing was saved. No card is called that. ${known} Use PayNow, Cash, NETS, Credit card or one of their cards, or add it with add_card first.`,
  )
}

export const paymentFields = {
  paid_by: z
    .string()
    .trim()
    .min(1)
    .max(LONGEST_CARD)
    .nullable()
    .describe('How it was paid: "PayNow", "Cash", "NETS", "Credit card", or a card nickname from list_cards. Pass it when they say. Never guess. Null if unknown.'),
  merchant: z
    .string()
    .trim()
    .min(1)
    .max(LONGEST_MERCHANT)
    .nullable()
    .describe('The shop or company paid. Pass it when they say it. Never guess. Null if unknown.'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter code such as USD')
    .transform((code) => (code === 'SGD' ? null : code))
    .nullable()
    .describe('Only if it was charged in another currency, such as USD. paid_sgd is still what they were charged in Singapore dollars.'),
  online: z.boolean().nullable().describe('True if paid over the internet or in an app, false if in person. Only if they say or it is plain from what they said. Otherwise leave it out.'),
}

function monthPeriod(books: Books, month: string, today: string) {
  const picture = monthPicture(books, month, today)
  return { picture, before: picture.before }
}

/** A week so far, and the one before it when comparing them is fair. */
function weekPeriod(books: Books, expenses: Expense[], start: string, today: string) {
  const sunday = shiftDate(start, 6)
  const since = shiftDate(start, -7)
  const picture = tally(books, start, sunday < today ? sunday : today)
  const fair = sunday < today && logged(expenses, start, sunday) && logged(expenses, since, shiftDate(since, 6))
  const previous = fair ? tally(books, since, shiftDate(since, 6)) : null
  return { picture, before: previous?.total ? previous : null }
}

/** Writes the months that have come due. The database adds each one only once, whoever asks. */
export const addDue = async ({ owner, ask, today }: Diary) =>
  (await ask<number | null>((db) => db.rpc('add_due_bills', { for_user: owner, today: today.date }))) ?? 0

export function registerMoneyTools(server: McpServer, answer: Answer, correct: Correct): void {
  const name = z.string().trim().min(1).max(200)
  const meanings = expenseCategories.map((id) => id + ' is ' + categories[id]).join(', ')
  const category = z
    .enum(expenseCategories)
    .describe(
      `${meanings}. Food and medical bills aren't here: they come from log_meal and log_feeling.`,
    )
  const price = z.preprocess(fromText, z.number().min(0.01).max(10_000_000)).describe('What they paid, in Singapore dollars. For a shared bill, only their share.')
  const note = z.string().trim().max(1500)
  const day = z.preprocess(fromText, z.number().int().min(1).max(31)).describe('The day of the month it is paid. Past the end of a month means its last day.')
  const requestId = z.string().min(8).max(200).describe('A new random UUID for each one. Use the same one only when trying the same one again.')
  const expenseId = z.string().min(1).max(200).describe('The expense’s ID, from another tool’s reply')
  const billId = z.string().min(1).max(150).describe('The regular bill’s ID, from another tool’s reply')
  const noExpense = () => new Mistake('No expense has that ID. Use find_expenses to look it up.')
  const noBill = () => new Mistake('No regular bill has that ID. Use list_regular_bills to look it up.')
  const writes = { readOnlyHint: false, openWorldHint: false }
  const reads = { readOnlyHint: true, openWorldHint: false }
  const cents = (paid: number) => Math.round(paid * 100)

  const billsOf = async ({ owner, ask }: Diary) =>
    (await ask<{ details: Bill; added_through: string | null }[] | null>((db) =>
      db.from('regular_bills').select('details,added_through').eq('user_id', owner).order('id'),
    ))!.map(({ details, added_through }) => ({ ...details, added_through }))

  server.registerTool(
    'log_expense',
    {
      title: 'Log something spent',
      description:
        'Saves spending that isn’t a meal or a medical bill: those are already counted from log_meal and log_feeling, so never log them here too. For a shared bill, log only the person’s share. The reply’s status is "saved", "already_saved" (this request_id was used before) or "possible_duplicate" (nothing was saved, because the same amount and name is there that day, or a regular bill of that name has added this month’s or is still going to). Ask before sending it again with a new request_id and allow_duplicate.',
      inputSchema: z.strictObject({
        request_id: requestId,
        name: name.describe('In a few words, such as "Power and water bill"'),
        category,
        paid_sgd: price,
        date: date.optional().describe('YYYY-MM-DD, in Singapore. Today if left out.'),
        ...z.object(paymentFields).partial().shape,
        note: note.optional(),
        allow_duplicate: z.boolean().default(false),
      }),
      annotations: { ...writes, destructiveHint: false, idempotentHint: true },
    },
    answer('log_expense', async ({ request_id, allow_duplicate, paid_by, paid_sgd, ...given }, diary) => {
      const { find, between, add, today } = diary
      const id = await idFor(request_id)
      const shown = async (status: string, found: Expense) => ({ status, expense: toExpense(found, await cardsFor(diary, [found])) })
      const earlier = await find('expenses', id)
      if (earlier) return shown('already_saved', earlier.details)
      const expense: Expense = {
        id,
        name: given.name,
        category: given.category,
        date: given.date ?? today.date,
        cents: cents(paid_sgd),
        method: paid_by === undefined ? null : await methodFor(paid_by, diary),
        merchant: given.merchant ?? null,
        currency: given.currency ?? null,
        online: given.online ?? null,
        note: given.note ?? '',
      }
      await addDue(diary)
      if (!allow_duplicate) {
        const month = monthOf(expense.date)
        const twin = (await between('expenses', month + '-01', month + '-31')).find(
          (e) => tidy(e.name) === tidy(expense.name) && (e.id.startsWith('bill-') || (e.date === expense.date && e.cents === expense.cents)),
        )
        if (twin) return shown('possible_duplicate', twin)
        const coming = (await billsOf(diary)).find(
          (b) => tidy(b.name) === tidy(expense.name) && month >= b.from && (!b.added_through || b.added_through < month),
        )
        if (coming)
          return { status: 'possible_duplicate', regular_bill: toBill(coming, await cardsFor(diary, [coming])) }
      }
      const added = await add('expenses', expense)
      if (added) return shown('saved', added)
      const other = await find('expenses', id)
      if (!other) throw new Mistake('It wasn’t saved. Try again.')
      return shown('already_saved', other.details)
    }),
  )

  server.registerTool(
    'find_expenses',
    {
      title: 'Find spending',
      description: `Lists logged expenses, including the months that regular bills added, newest first. Meals and medical bills aren’t listed here: get_money counts them. Covers the last 60 days unless you give dates. Returns at most ${MOST_EXPENSES}, and more is true if there are others.`,
      inputSchema: z.strictObject({ from: date.optional(), to: date.optional(), name: name.optional().describe('Part of the name'), category: category.optional() }),
      annotations: reads,
    },
    answer('find_expenses', async ({ from, to, name: part, category: wanted }, diary) => {
      const last = to ?? diary.today.date
      const first = from ?? shiftDate(last, -60)
      if (first > last) throw new Mistake('from must not be after to.')
      await addDue(diary)
      const found = (await diary.between('expenses', first, last))
        .filter((e) => (!part || tidy(e.name).includes(tidy(part))) && (!wanted || e.category === wanted))
        .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      const cards = await cardsFor(diary, found)
      return { from: first, to: last, expenses: found.slice(0, MOST_EXPENSES).map((e) => toExpense(e, cards)), more: found.length > MOST_EXPENSES }
    }),
  )

  server.registerTool(
    'update_expense',
    {
      title: 'Correct an expense',
      description: 'Changes only the fields you give. Correcting a month a regular bill added changes that month only.',
      inputSchema: z.strictObject({
        id: expenseId,
        ...z.object({ name, category, paid_sgd: price, date, ...paymentFields, note }).partial().shape,
      }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('update_expense', async ({ id, paid_by, paid_sgd, ...given }, diary) => {
      const changes: Partial<Expense> = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined))
      if (paid_sgd !== undefined) changes.cents = cents(paid_sgd)
      if (paid_by !== undefined) changes.method = await methodFor(paid_by, diary)
      if (!Object.keys(changes).length) throw new Mistake('Give at least one field to change.')
      const after = await correct(diary, 'expenses', id, (before) => ({ ...before, ...changes }), noExpense)
      return { expense: toExpense(after, await cardsFor(diary, [after])) }
    }),
  )

  server.registerTool(
    'delete_expense',
    {
      title: 'Delete an expense',
      description:
        'Deletes one expense for good and returns it, so it can be logged again. A month that a regular bill added stays deleted. Make sure it is the right one first.',
      inputSchema: z.strictObject({ id: expenseId }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('delete_expense', async ({ id }, diary) => {
      const gone = await diary.remove('expenses', id)
      if (!gone) throw noExpense()
      return { deleted: toExpense(gone, await cardsFor(diary, [gone])) }
    }),
  )

  server.registerTool(
    'add_regular_bill',
    {
      title: 'Set up a regular bill',
      description:
        'For rent, a phone plan and other things paid every month. Each month’s payment then adds itself on its day, so don’t log it with log_expense as well. For a shared bill, give only the person’s share. first_month is this month if the day hasn’t passed, otherwise next month, so nothing already paid is doubled. If they want an earlier month included, say so with first_month. The reply’s added says how many payments were written straight away. "possible_duplicate" means nothing was saved: either a bill of that name exists, or a month it would cover already has a payment of that name, so ask whether to start after it.',
      inputSchema: z.strictObject({
        request_id: requestId,
        name,
        category,
        paid_sgd: price,
        day,
        ...z.object(paymentFields).partial().shape,
        first_month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional(),
        allow_duplicate: z.boolean().default(false),
      }),
      annotations: { ...writes, destructiveHint: false, idempotentHint: true },
    },
    answer('add_regular_bill', async ({ request_id, allow_duplicate, paid_by, paid_sgd, first_month, ...given }, diary) => {
      const { owner, ask, today } = diary
      const id = await idFor(request_id)
      const existing = await billsOf(diary)
      const shown = async (bill: Bill) => toBill(bill, await cardsFor(diary, [bill]))
      const earlier = existing.find((bill) => bill.id === id)
      if (earlier) return { status: 'already_saved', bill: await shown(earlier), added: await addDue(diary) }
      const twin = existing.find((bill) => tidy(bill.name) === tidy(given.name))
      if (twin && !allow_duplicate) return { status: 'possible_duplicate', bill: await shown(twin) }
      const from = first_month ?? firstMonth(given.day, today.date)
      if (from < shiftMonth(monthOf(today.date), -24)) throw new Mistake('first_month can’t be more than two years back.')
      if (!allow_duplicate) {
        // Every month it would write, and the first one if that is still ahead.
        const upTo = from > monthOf(today.date) ? from : monthOf(today.date)
        const paid = (await diary.between('expenses', from + '-01', upTo + '-31')).find((e) => tidy(e.name) === tidy(given.name))
        if (paid) return { status: 'possible_duplicate', expense: toExpense(paid, await cardsFor(diary, [paid])) }
      }
      const bill: Bill = {
        id,
        name: given.name,
        category: given.category,
        cents: cents(paid_sgd),
        day: given.day,
        from,
        method: paid_by === undefined ? null : await methodFor(paid_by, diary),
        merchant: given.merchant ?? null,
        currency: given.currency ?? null,
        online: given.online ?? null,
      }
      await ask((db) =>
        db.from('regular_bills').upsert({ user_id: owner, id, details: bill }, { onConflict: 'user_id,id', ignoreDuplicates: true }),
      )
      const added = await addDue(diary)
      const saved = (await billsOf(diary)).find((b) => b.id === id)
      return { status: 'saved', bill: await shown(saved ?? bill), added }
    }),
  )

  server.registerTool(
    'list_regular_bills',
    {
      title: 'List regular bills',
      description: 'Lists the bills that add themselves each month, with added_through saying the last month written.',
      inputSchema: z.strictObject({}),
      annotations: reads,
    },
    answer('list_regular_bills', async (_: object, diary) => {
      await addDue(diary)
      const bills = await billsOf(diary)
      const cards = await cardsFor(diary, bills)
      return { bills: bills.map((bill) => toBill(bill, cards)) }
    }),
  )

  server.registerTool(
    'update_regular_bill',
    {
      title: 'Change a regular bill',
      description:
        'Changes only the fields you give, for months not added yet. To correct a month that was already added, use update_expense.',
      inputSchema: z.strictObject({
        id: billId,
        ...z.object({ name, category, paid_sgd: price, day, ...paymentFields }).partial().shape,
      }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('update_regular_bill', async ({ id, paid_by, paid_sgd, ...given }, diary) => {
      const changes: Partial<Bill> = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined))
      if (paid_sgd !== undefined) changes.cents = cents(paid_sgd)
      if (paid_by !== undefined) changes.method = await methodFor(paid_by, diary)
      if (!Object.keys(changes).length) throw new Mistake('Give at least one field to change.')
      await addDue(diary) // months already due keep the old details
      const after = await correct(diary, 'regular_bills', id, (before) => ({ ...before, ...changes }), noBill)
      const saved = (await billsOf(diary)).find((b) => b.id === id) ?? after
      return { bill: toBill(saved, await cardsFor(diary, [saved])) }
    }),
  )

  server.registerTool(
    'delete_regular_bill',
    {
      title: 'Stop a regular bill',
      description: 'Stops a bill from adding itself and returns it. Months already added stay in the books.',
      inputSchema: z.strictObject({ id: billId }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('delete_regular_bill', async ({ id }, diary) => {
      await addDue(diary)
      const before = (await billsOf(diary)).find((bill) => bill.id === id)
      const gone = await diary.remove('regular_bills', id)
      if (!gone) throw noBill()
      const stopped = { ...gone, added_through: before?.added_through }
      return { deleted: toBill(stopped, await cardsFor(diary, [stopped])) }
    }),
  )

  server.registerTool(
    'get_money',
    {
      title: 'See a month or a week of spending',
      description:
        'Adds up everything spent in one calendar month or one Monday to Sunday week: meals, medical bills and logged expenses, each counted once. The total is a minimum when meals_without_price is above 0 or medical_bills_included is false. compared_with is null unless the period is over and the one before was tracked too, so don’t compare without it.',
      inputSchema: z.strictObject({
        period: z.enum(['month', 'week']).default('month'),
        date: date.optional().describe('Any day in the month or week, YYYY-MM-DD. Today if left out.'),
      }),
      annotations: reads,
    },
    answer('get_money', async ({ period, date: given }, diary) => {
      const today = diary.today.date
      const chosen = given ?? today
      if (chosen > today) throw new Mistake(`That hasn’t happened yet. Today is ${today}.`)
      await addDue(diary)
      const start = period === 'week' ? monday(chosen) : monthOf(chosen) + '-01'
      const since = period === 'week' ? shiftDate(start, -7) : shiftMonth(monthOf(chosen), -1) + '-01'
      const [entries, feelings, expenses, cards] = await Promise.all([
        diary.between('entries', since, today),
        // Everything, because a visit can fall outside the days it bothered them.
        diary.between('feelings', '0001-01-01', '9999-12-31').catch(() => undefined),
        diary.between('expenses', '0001-01-01', '9999-12-31'),
        cardsOf(diary),
      ])
      const books: Books = { entries: entries as Entry[], feelings: feelings as Feeling[] | undefined, money: { expenses, bills: [], cards } }
      const { picture, before } =
        period === 'month' ? monthPeriod(books, monthOf(chosen), today) : weekPeriod(books, expenses, start, today)
      const { top, rest } = biggest(picture)
      const inCategories = (byCategory: Record<string, number>) =>
        Object.fromEntries(
          Object.entries(byCategory).filter(([, amount]) => amount).map(([id, amount]) => [categories[id as keyof typeof categories], sgd(amount)]),
        )
      const shown = ({ name: what, category: kind, date: when, cents: amount, method }: Spend) =>
        ({ name: what, category: categories[kind], date: when, paid_sgd: sgd(amount), ...paymentShown({ method }, cards) })
      // Added up by what they are called, so nothing is lost if two share a name.
      const methods = new Map<string, number>()
      for (const { method, cents: amount } of picture.byMethod) {
        const label = method ? paidLabel(method, cards) : 'Not noted'
        methods.set(label, (methods.get(label) ?? 0) + amount)
      }
      return {
        period,
        from: picture.from,
        to: picture.to,
        total_sgd: sgd(picture.total),
        by_category: inCategories(picture.byCategory),
        paid_by: Object.fromEntries([...methods].map(([label, amount]) => [label, sgd(amount)])),
        biggest: top.map(shown),
        rest_sgd: sgd(rest),
        meals_without_price: picture.unpriced,
        medical_bills_included: !!feelings,
        compared_with: before && { from: before.from, to: before.to, total_sgd: sgd(before.total), by_category: inCategories(before.byCategory), meals_without_price: before.unpriced },
        cards: named(cards),
      }
    }),
  )

  server.registerTool(
    'list_cards',
    {
      title: 'List cards',
      description: 'Lists the nicknames of the person’s credit cards, for paid_by.',
      inputSchema: z.strictObject({}),
      annotations: reads,
    },
    answer('list_cards', async (_: object, diary) => ({ cards: named(await cardsOf(diary)) })),
  )

  const nickname = z.string().max(200).describe(`A nickname of up to ${LONGEST_CARD} characters. Never a card number or any part of one.`)
  const tidied = (text: string) => {
    const card = cardName(text)
    if (plainMethod(text)) throw new Mistake('Nothing was saved. That is already a way to pay, so pass it as paid_by. A card needs a nickname of its own.')
    if (!card) throw new Mistake(`Nothing was saved. Use a short nickname of up to ${LONGEST_CARD} characters with no card number in it.`)
    return card
  }
  const findCard = (cards: Card[], text: string) => {
    const card = inUse(cards).find((c) => sameName(c.name, text))
    if (!card) throw new Mistake('No card is called that. Use list_cards to look.')
    return card
  }
  const saveCard = ({ owner, ask }: Diary, card: Card) =>
    ask((db) =>
      db
        .from('cards')
        .upsert({ user_id: owner, id: card.id, details: card, updated_at: new Date().toISOString() }, { onConflict: 'user_id,id' }),
    )

  server.registerTool(
    'add_card',
    {
      title: 'Add a card',
      description: 'Saves the nickname of one of the person’s credit cards, so spending can name it. Only nicknames they give.',
      inputSchema: z.strictObject({ name: nickname }),
      annotations: { ...writes, destructiveHint: false, idempotentHint: true },
    },
    answer('add_card', async ({ name: text }, diary) => {
      const name = tidied(text)
      const cards = await cardsOf(diary)
      const same = cards.find((c) => sameName(c.name, name))
      // A removed card comes back as it was, with what it paid for.
      if (!same || same.removed) await saveCard(diary, { id: same?.id ?? crypto.randomUUID(), name })
      return { cards: named(await cardsOf(diary)) }
    }),
  )

  server.registerTool(
    'rename_card',
    {
      title: 'Rename a card',
      description: 'Changes a card’s nickname. What it paid for stays with it.',
      inputSchema: z.strictObject({ name: nickname.describe('Its name now'), new_name: nickname }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('rename_card', async ({ name: text, new_name }, diary) => {
      const name = tidied(new_name)
      const cards = await cardsOf(diary)
      const done = inUse(cards).some((c) => c.name === name)
      if (!done || inUse(cards).some((c) => sameName(c.name, text))) {
        const card = findCard(cards, text)
        if (cards.some((c) => c.id !== card.id && sameName(c.name, name)))
          throw new Mistake('Nothing was changed. That name is taken by another card, or by one that was removed.')
        await saveCard(diary, { ...card, name })
      }
      return { cards: named(await cardsOf(diary)) }
    }),
  )

  server.registerTool(
    'remove_card',
    {
      title: 'Remove a card',
      description: 'Takes a card off the list. What was paid with it still says so.',
      inputSchema: z.strictObject({ name: nickname }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('remove_card', async ({ name: text }, diary) => {
      await saveCard(diary, { ...findCard(await cardsOf(diary), text), removed: true })
      return { cards: named(await cardsOf(diary)) }
    }),
  )
}
