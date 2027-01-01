// Har Kow's tools: spending that isn't a meal or a medical bill, regular bills, cards and the sums.
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { shiftDate, type Entry, type Feeling } from '../src/diary'
import {
  biggest, cardName, categories, expenseCategories, firstMonth, LONGEST_CARD, monday, monthOf, monthPicture, paidLabel,
  shiftMonth, tally, type Bill, type Books, type Expense, type Spend,
} from '../src/money'
import { date, fromText, idFor, Mistake, tidy, type Correct, type Answer, type Diary } from './tools'

const MOST_EXPENSES = 100

const sgd = (cents: number) => cents / 100

const toExpense = ({ cents, method, ...expense }: Expense) => ({
  ...expense,
  paid_sgd: sgd(cents),
  paid_by: method ? paidLabel(method) : null,
})
const toBill = ({ cents, method, added_through, ...bill }: Bill) => ({
  ...bill,
  paid_sgd: sgd(cents),
  paid_by: method ? paidLabel(method) : null,
  added_through: added_through ?? null,
})

/** The person's cards. An empty list is a real answer, and a missing table is an error. */
export const cardsOf = async ({ owner, ask }: Diary) =>
  (await ask<{ id: string }[] | null>((db) => db.from('cards').select('id').eq('user_id', owner).order('id')))!.map((card) => card.id)

/** What Claude calls a way of paying, as the diary keeps it. */
export async function methodFor(paidBy: string | null, diary: Diary): Promise<string | null> {
  if (paidBy === null || paidBy === 'null') return null
  const text = paidBy.trim().replace(/\s+/g, ' ')
  if (/^pay ?now$/i.test(text)) return 'paynow'
  if (/^(credit )?card$/i.test(text)) return 'card'
  const cards = await cardsOf(diary)
  const card = cards.find((name) => tidy(name) === tidy(text))
  if (card) return 'card:' + card
  throw new Mistake(
    `Nothing was saved. No card is called that. ${cards.length ? `Their cards: ${cards.join(', ')}.` : 'No cards are saved yet.'} Use PayNow, Credit card or one of their cards, or add it with add_card first.`,
  )
}

export const paidByField = z
  .string()
  .trim()
  .min(1)
  .max(LONGEST_CARD)
  .nullable()
  .describe('How it was paid: "PayNow", "Credit card", or a card nickname from list_cards. Only if they say. Null if unknown.')

export function registerMoneyTools(server: McpServer, answer: Answer, correct: Correct): void {
  const name = z.string().trim().min(1).max(200)
  const category = z
    .enum(expenseCategories)
    .describe(
      `${expenseCategories.map((id) => `${id} is ${categories[id]}`).join(', ')}. Food and medical bills aren't here: they come from log_meal and log_feeling.`,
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

  /** Writes the months that have come due. The database adds each one only once, whoever asks. */
  const addDue = async ({ owner, ask, today }: Diary) =>
    (await ask<number | null>((db) => db.rpc('add_due_bills', { for_user: owner, today: today.date }))) ?? 0

  const billsOf = async ({ owner, ask }: Diary) =>
    (await ask<{ details: Bill; added_through: string | null }[] | null>((db) =>
      db.from('regular_bills').select('details,added_through').eq('user_id', owner).order('id'),
    ))!.map(({ details, added_through }) => ({ ...details, added_through }))

  server.registerTool(
    'log_expense',
    {
      title: 'Log something spent',
      description:
        'Saves spending that isn’t a meal or a medical bill: those are already counted from log_meal and log_feeling, so never log them here too. For a shared bill, log only the person’s share. The reply’s status is "saved", "already_saved" (this request_id was used before) or "possible_duplicate" (nothing was saved, because the same amount and name is there that day, or a regular bill of that name already added this month’s). Ask before sending it again with a new request_id and allow_duplicate.',
      inputSchema: z.strictObject({
        request_id: requestId,
        name: name.describe('In a few words, such as "Power and water bill"'),
        category,
        paid_sgd: price,
        date: date.optional().describe('YYYY-MM-DD, in Singapore. Today if left out.'),
        paid_by: paidByField.optional(),
        note: note.optional(),
        allow_duplicate: z.boolean().default(false),
      }),
      annotations: { ...writes, destructiveHint: false, idempotentHint: true },
    },
    answer('log_expense', async ({ request_id, allow_duplicate, paid_by, paid_sgd, ...given }, diary) => {
      const { find, between, add, today } = diary
      const id = await idFor(request_id)
      const earlier = await find('expenses', id)
      if (earlier) return { status: 'already_saved', expense: toExpense(earlier.details) }
      const expense: Expense = {
        id,
        name: given.name,
        category: given.category,
        date: given.date ?? today.date,
        cents: cents(paid_sgd),
        method: paid_by === undefined ? null : await methodFor(paid_by, diary),
        note: given.note ?? '',
      }
      await addDue(diary)
      if (!allow_duplicate) {
        const month = monthOf(expense.date)
        const twin = (await between('expenses', month + '-01', month + '-31')).find(
          (e) => tidy(e.name) === tidy(expense.name) && (e.id.startsWith('bill-') || (e.date === expense.date && e.cents === expense.cents)),
        )
        if (twin) return { status: 'possible_duplicate', expense: toExpense(twin) }
      }
      const added = await add('expenses', expense)
      if (added) return { status: 'saved', expense: toExpense(added) }
      const other = await find('expenses', id)
      if (!other) throw new Mistake('It wasn’t saved. Try again.')
      return { status: 'already_saved', expense: toExpense(other.details) }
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
      return { from: first, to: last, expenses: found.slice(0, MOST_EXPENSES).map(toExpense), more: found.length > MOST_EXPENSES }
    }),
  )

  server.registerTool(
    'update_expense',
    {
      title: 'Correct an expense',
      description: 'Changes only the fields you give. Correcting a month a regular bill added changes that month only.',
      inputSchema: z.strictObject({
        id: expenseId,
        ...z.object({ name, category, paid_sgd: price, date, paid_by: paidByField, note }).partial().shape,
      }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('update_expense', async ({ id, paid_by, paid_sgd, ...given }, diary) => {
      const changes: Partial<Expense> = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined))
      if (paid_sgd !== undefined) changes.cents = cents(paid_sgd)
      if (paid_by !== undefined) changes.method = await methodFor(paid_by, diary)
      if (!Object.keys(changes).length) throw new Mistake('Give at least one field to change.')
      return { expense: toExpense(await correct(diary, 'expenses', id, (before) => ({ ...before, ...changes }), noExpense)) }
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
    answer('delete_expense', async ({ id }, { remove }) => {
      const gone = await remove('expenses', id)
      if (!gone) throw noExpense()
      return { deleted: toExpense(gone) }
    }),
  )

  server.registerTool(
    'add_regular_bill',
    {
      title: 'Set up a regular bill',
      description:
        'For rent, a phone plan and other things paid every month. Each month’s payment then adds itself on its day, so don’t log it with log_expense as well. For a shared bill, give only the person’s share. first_month is this month if the day hasn’t passed, otherwise next month, so nothing already paid is doubled. If they want an earlier month included, say so with first_month. The reply’s added says how many payments were written straight away.',
      inputSchema: z.strictObject({
        request_id: requestId,
        name,
        category,
        paid_sgd: price,
        day,
        paid_by: paidByField.optional(),
        first_month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Use YYYY-MM').optional(),
        allow_duplicate: z.boolean().default(false),
      }),
      annotations: { ...writes, destructiveHint: false, idempotentHint: true },
    },
    answer('add_regular_bill', async ({ request_id, allow_duplicate, paid_by, paid_sgd, first_month, ...given }, diary) => {
      const { owner, ask, today } = diary
      const id = await idFor(request_id)
      const existing = await billsOf(diary)
      const earlier = existing.find((bill) => bill.id === id)
      if (earlier) return { status: 'already_saved', bill: toBill(earlier), added: await addDue(diary) }
      const twin = existing.find((bill) => tidy(bill.name) === tidy(given.name))
      if (twin && !allow_duplicate) return { status: 'possible_duplicate', bill: toBill(twin) }
      const from = first_month ?? firstMonth(given.day, today.date)
      if (from < shiftMonth(monthOf(today.date), -24)) throw new Mistake('first_month can’t be more than two years back.')
      const bill: Bill = {
        id,
        name: given.name,
        category: given.category,
        cents: cents(paid_sgd),
        day: given.day,
        from,
        method: paid_by === undefined ? null : await methodFor(paid_by, diary),
      }
      await ask((db) =>
        db.from('regular_bills').upsert({ user_id: owner, id, details: bill }, { onConflict: 'user_id,id', ignoreDuplicates: true }),
      )
      const added = await addDue(diary)
      const saved = (await billsOf(diary)).find((b) => b.id === id)
      return { status: 'saved', bill: toBill(saved ?? bill), added }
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
      return { bills: (await billsOf(diary)).map(toBill) }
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
        ...z.object({ name, category, paid_sgd: price, day, paid_by: paidByField }).partial().shape,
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
      return { bill: toBill((await billsOf(diary)).find((b) => b.id === id) ?? after) }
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
      const gone = await diary.remove('regular_bills', id)
      if (!gone) throw noBill()
      return { deleted: toBill(gone) }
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
      let picture
      let before: ReturnType<typeof tally> | null
      if (period === 'month') {
        picture = monthPicture(books, monthOf(chosen), today)
        before = picture.before
      } else {
        const sunday = shiftDate(start, 6)
        picture = tally(books, start, sunday < today ? sunday : today)
        const fair = sunday < today && picture.items.some((s) => s.source === 'expense') && expenses.some((e) => e.date <= since)
        const previous = fair ? tally(books, since, shiftDate(since, 6)) : null
        before = previous?.total ? previous : null
      }
      const { top, rest } = biggest(picture)
      const named = (byCategory: Record<string, number>) =>
        Object.fromEntries(
          Object.entries(byCategory).filter(([, amount]) => amount).map(([id, amount]) => [categories[id as keyof typeof categories], sgd(amount)]),
        )
      const shown = ({ name: what, category: kind, date: when, cents: amount, method }: Spend) =>
        ({ name: what, category: categories[kind], date: when, paid_sgd: sgd(amount), paid_by: method ? paidLabel(method) : null })
      return {
        period,
        from: picture.from,
        to: picture.to,
        total_sgd: sgd(picture.total),
        by_category: named(picture.byCategory),
        paid_by: Object.fromEntries(picture.byMethod.map(({ method, cents: amount }) => [method ? paidLabel(method) : 'Not noted', sgd(amount)])),
        biggest: top.map(shown),
        rest_sgd: sgd(rest),
        meals_without_price: picture.unpriced,
        medical_bills_included: !!feelings,
        compared_with: before && { from: before.from, to: before.to, total_sgd: sgd(before.total), by_category: named(before.byCategory) },
        cards,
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
    answer('list_cards', async (_: object, diary) => ({ cards: await cardsOf(diary) })),
  )

  const nickname = z.string().max(200).describe(`A nickname of up to ${LONGEST_CARD} characters. Never a card number or any part of one.`)
  const tidied = (text: string) => {
    const card = cardName(text)
    if (!card) throw new Mistake(`Nothing was saved. Use a short nickname of up to ${LONGEST_CARD} characters with no card number in it.`)
    return card
  }

  server.registerTool(
    'add_card',
    {
      title: 'Add a card',
      description: 'Saves the nickname of one of the person’s credit cards, so spending can name it. Only nicknames they give.',
      inputSchema: z.strictObject({ name: nickname }),
      annotations: { ...writes, destructiveHint: false, idempotentHint: true },
    },
    answer('add_card', async ({ name: text }, diary) => {
      const card = tidied(text)
      const cards = await cardsOf(diary)
      if (!cards.some((c) => tidy(c) === tidy(card)))
        await diary.ask((db) => db.from('cards').upsert({ user_id: diary.owner, id: card }, { onConflict: 'user_id,id', ignoreDuplicates: true }))
      return { cards: await cardsOf(diary) }
    }),
  )

  server.registerTool(
    'remove_card',
    {
      title: 'Remove a card',
      description: 'Takes a card off the list. What was paid with it keeps its name.',
      inputSchema: z.strictObject({ name: nickname }),
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
    },
    answer('remove_card', async ({ name: text }, diary) => {
      const card = (await cardsOf(diary)).find((c) => tidy(c) === tidy(text))
      if (!card) throw new Mistake('No card is called that. Use list_cards to look.')
      await diary.ask((db) => db.from('cards').delete().eq('user_id', diary.owner).eq('id', card))
      return { cards: await cardsOf(diary) }
    }),
  )
}
