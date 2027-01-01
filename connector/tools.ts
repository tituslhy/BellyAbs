import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type Entry, type Feeling, feelingTypes, shiftDate, summarise, unpaid, visitDay } from '../src/diary'
import { DiaryError, type Login } from './diary-login'
import type { Bill, Card, Expense } from '../src/money'
import { cardsFor, methodFor, paymentFields, paymentShown, registerMoneyTools } from './money-tools'
import { registerRewardTools } from './rewards-tools'

const PAGE = 500
const MOST_MEALS = 100
const MOST_FEELINGS = 100
const STILL_GOING = 14 // days without news before a bout no longer counts as going on
const PATIENCE = 3000 // how long a meal's reply waits for feelings
const LONGEST_LINE = 160
const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'saturated_fat', 'fibre', 'sugar', 'sodium', 'cholesterol', 'caffeine'] as const

/** Something Claude can put right. Its message is shown to Claude. */
export class Mistake extends Error {}

// The app can't restore a backup that has the year 0000 in it.
export const date = z.iso.date().refine((day) => day >= '0001', 'Use a real year').describe('YYYY-MM-DD, in Singapore')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, 24-hour').describe('HH:MM, 24-hour, in Singapore')
const id = z.string().min(1).max(200).describe('The meal’s ID, from another tool’s reply')

/** A chat that was opened before a field existed sends its numbers as text. Other text is still refused. */
export const fromText = (value: unknown) => {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text === 'null') return null
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : value
}
const amount = (what: string) =>
  z.preprocess(fromText, z.number().min(0).max(100_000).nullable()).describe(`${what} Null if unknown.`)

// No defaults here: a correction uses the same fields, and must leave the ones it doesn't name alone.
const mealFields = () => ({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['food', 'drink']),
  portion: z.preprocess(fromText, z.number().min(0.01).max(1)).describe('How much of a full serving the person had. 0.5 is half.'),
  paid_sgd: amount('What the person paid, in Singapore dollars. Never scaled by portion. 0 is a treat.'),
  kcal: amount('Calories in a full serving.'),
  protein: amount('Grams in a full serving.'),
  carbs: amount('Grams in a full serving.'),
  fat: amount('Grams in a full serving.'),
  saturated_fat: amount('Grams in a full serving. Part of fat, so never more than it.'),
  fibre: amount('Grams in a full serving.'),
  sugar: amount('Grams in a full serving.'),
  sodium: amount('Milligrams in a full serving.'),
  cholesterol: amount('Milligrams in a full serving. Only foods from animals have it.'),
  caffeine: amount('Milligrams in a full serving.'),
  source: z.string().trim().max(300).describe('Where the numbers come from, such as a menu or your own estimate'),
  note: z.string().trim().max(1500),
  ...paymentFields,
})
type Fields = z.infer<z.ZodObject<ReturnType<typeof mealFields>>>

// No defaults here either, for the same reason.
const bodyFields = () => ({
  name: z.string().trim().min(1).max(200).describe('In the person’s own words, such as "Sore throat"'),
  type: z
    .enum(feelingTypes)
    .describe('cold covers colds, flu, fever, cough and sore throat. ache is muscles, joints and back. skin includes allergies. checkup is a visit with nothing wrong, such as a dentist.'),
  level: z.enum(['mild', 'meh', 'awful']).nullable().describe('At its worst. Null if unknown.'),
  over: z.boolean().describe('True once it has gone.'),
  last_day: date.describe('The last day it was known to be there, YYYY-MM-DD in Singapore'),
  medicine: z.string().trim().max(300).describe('What they took, in their words'),
  doctor: date.nullable().describe('The date they saw a doctor about it. Null if they didn’t.'),
  mc_days: z.preprocess(fromText, z.number().int().min(0).max(365).nullable()).describe('Days of medical leave. Null if none or unknown.'),
  paid_sgd: amount('What the person paid for it in all, in Singapore dollars, after subsidies and claims. Only if they say. For a second bill, send the new total. Never part of food spending. 0 is a free visit.'),
  note: z.string().trim().max(1500),
  ...paymentFields,
})

/** One line for Bao to say. */
const spoken = z
  .string()
  .transform((text) => text.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(LONGEST_LINE))

/** Why a notification didn't go out, for Claude to pass on. */
const unsent: Record<string, string> = {
  off: 'Notifications are off, so nothing was sent. The person can switch them on in BellyAbs on their phone, under You.',
  old: 'Nothing was sent. The person’s phone needs the latest BellyAbs first: tap Update now, then open You once.',
  refused: 'The phone’s push service refused it, so nothing was shown.',
  unsure: 'It may or may not have arrived. Ask the person before you send it again.',
}
unsent.gone = unsent.off

/** The date and time in Singapore, whatever clock the server uses. */
function singapore(now: Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Singapore',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/** Hides what the request was called, and gives a repeat the same ID. */
export async function idFor(request: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request)))
  return 'claude-' + Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100)
export const tidy = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

function toMeal({ cents, method, merchant, currency, online, ...entry }: Entry, cards: Card[] = []) {
  const nutrition = Object.fromEntries(NUTRIENTS.map((n) => [n, entry[n] ?? null]))
  return {
    id: entry.id,
    name: entry.name,
    kind: entry.kind,
    date: entry.date,
    time: entry.time,
    portion: entry.portion,
    paid_sgd: cents === null ? null : cents / 100,
    ...paymentShown({ method, merchant, currency, online }, cards),
    ...nutrition,
    source: entry.source,
    note: entry.note,
  }
}

/** A feeling as Claude sees it. Those from before bills were tracked have none. */
const toFeeling = ({ cents, method, merchant, currency, online, ...feeling }: Feeling, cards: Card[] = []) => ({
  ...feeling,
  paid_sgd: cents == null ? null : cents / 100,
  ...paymentShown({ method, merchant, currency, online }, cards),
})

/** Changes from Claude's fields to the app's. Only the fields given are included. */
function toStored<T extends { paid_sgd?: number | null }>({ paid_sgd, ...rest }: T) {
  const given = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined))
  return paid_sgd === undefined ? given : { ...given, cents: paid_sgd === null ? null : Math.round(paid_sgd * 100) }
}
const toEntry = (given: Partial<Fields & { date: string; time: string }>): Partial<Entry> => toStored(given)

/** Refuses dates that can't be right, and keeps a check-up to its day. */
function sound(feeling: Feeling, today: string): Feeling {
  if (feeling.type === 'checkup') feeling = { ...feeling, level: null, last_day: feeling.date, over: true }
  const { date: first, last_day, doctor } = feeling
  if ([first, last_day, doctor ?? ''].some((day) => day > today)) throw new Mistake(`No date can be in the future. Today is ${today}.`)
  if (last_day < first) throw new Mistake('last_day must not be before the date it started.')
  return feeling
}

function totals(entries: Entry[]) {
  const { cents, ...sums } = summarise(entries)
  return {
    paid_sgd: { value: cents.value === null ? null : round(cents.value / 100), missing: cents.missing },
    ...Object.fromEntries(NUTRIENTS.map((n) => [n, { value: round(sums[n].value), missing: sums[n].missing }])),
  }
}

type Moment = ReturnType<typeof singapore>

/** What to do when a request may have been cut off halfway. */
function retry(tool: string, started: Moment): string {
  if (tool === 'log_expense' || tool === 'add_regular_bill')
    return ` It’s safe to try ${tool} again with the same request_id. If you left out the date, send date ${started.date}.`
  if (/^(update|delete)_expense$/.test(tool)) return ' The change may or may not have gone through. Check with find_expenses before trying again.'
  if (/^(update|delete)_regular_bill$/.test(tool)) return ' The change may or may not have gone through. Check with list_regular_bills before trying again.'
  if (tool === 'log_meal')
    return ` It’s safe to try log_meal again with the same request_id. If you left out the date or time, send date ${started.date} and time ${started.time}, so that it stays when it was.`
  if (tool === 'log_feeling')
    return ` It’s safe to try log_feeling again with the same request_id. If you left out the date, send date ${started.date} and time ${started.time}, or the time you gave, so that it stays when it was. If you gave a date but no time, leave the time out again.`
  const changed = /^(?:update|delete)_(meal|feeling)$/.exec(tool)
  if (changed) return ` The change may or may not have gone through. Check with find_${changed[1]}s before trying again.`
  if (tool === 'send_nudge') return ` ${unsent.unsure}`
  return ''
}

function explain(error: unknown, tool: string, started: Moment): string {
  if (error instanceof Mistake) return error.message
  const { problem, detail } = error instanceof DiaryError ? error : new DiaryError('error')
  return {
    settings: `The connector isn’t fully set up. Missing: ${detail}. These are secrets of the Supabase function.`,
    login:
      'The connector couldn’t sign in to the diary. Check BELLYABS_CONNECTOR_EMAIL and BELLYABS_CONNECTOR_PASSWORD in the Supabase function’s secrets.',
    unlinked:
      'The connector’s login isn’t linked to a diary, so nothing was read or saved. The BellyAbs README says how to link it.',
    offline:
      'The diary can’t be reached right now. Tell the person, and offer to try again in a few minutes. There’s no need to investigate. If it lasts for hours, its free Supabase project may be paused, and they can wake it from the Supabase dashboard.' +
      retry(tool, started),
    refused: 'The diary refused this. Nothing was changed. Check the values.',
    missing:
      'The database isn’t set up for this yet, so nothing was read or saved. It needs a database update applied. Tell the person it is unavailable, and never report it as zero or empty.',
    error: 'Something went wrong. Check the diary before trying again.',
  }[problem]
}

/** What may be logged about a problem: a code, never what the person wrote. */
const codeOf = (error: unknown) => (error instanceof DiaryError ? `${error.problem} ${error.detail}`.trim() : 'error')

/** The earliest last day that still counts as news. */
const newsSince = (today: string) => shiftDate(today, 1 - STILL_GOING)

type Tables = { entries: Entry; feelings: Feeling; expenses: Expense; regular_bills: Bill }
type Table = keyof Tables
type Details<T extends Table> = Tables[T]
type Row<T extends Table = 'entries'> = { id: string; details: Details<T> }
type Rows<T extends Table = 'entries'> = Row<T>[]
type Dated<T extends Table> = Row<T> & { updated_at: string }

/** Looks up the link each time, so that removing it stops the connector at once and clearly. */
async function openDiary(diary: Login) {
  const linked = async () =>
    (await diary.ask<{ owner_id: string }[] | null>((db) => db.from('diary_helpers').select('owner_id')))?.[0]?.owner_id
  let owner = await linked()
  if (!owner) {
    await diary.register() // the first call with this key, or one after it was cut off
    owner = await linked()
  }
  if (!owner) throw new DiaryError('unlinked')

  // Every query names the owner.
  /** Everything from these dates. A bout counts if any of its days do. */
  async function between<T extends Table>(table: T, from: string, to: string): Promise<Details<T>[]> {
    const found: Details<T>[] = []
    for (let last = ''; ; ) {
      const rows = await diary.ask<Rows<T> | null>((db) => {
        const page = db
          .from(table)
          .select('id,details')
          .eq('user_id', owner)
          .gte(table === 'feelings' ? 'last_day' : 'day', from)
          .lte('day', to)
          .order('id')
          .limit(PAGE)
        return last ? page.gt('id', last) : page
      })
      found.push(...rows!.map((row) => row.details))
      if (rows!.length < PAGE) return found
      last = rows![rows!.length - 1].id
    }
  }
  const meals = async (entries: Entry[]) => {
    const cards = await cardsFor({ owner, ask: diary.ask }, entries)
    return entries.map((e) => toMeal(e, cards))
  }
  const bouts = async (feelings: Feeling[]) => {
    const cards = await cardsFor({ owner, ask: diary.ask }, feelings)
    return feelings.map((f) => toFeeling(f, cards))
  }
  return {
    owner,
    ask: diary.ask,
    between,
    meals,
    meal: async (entry: Entry) => (await meals([entry]))[0],
    bouts,
    bout: async (feeling: Feeling) => (await bouts([feeling]))[0],
    find: async <T extends Table>(table: T, id: string) =>
      (
        await diary.ask<Dated<T>[] | null>((db) =>
          db.from(table).select('id,details,updated_at').eq('user_id', owner).eq('id', id),
        )
      )?.[0],
    /** Adds a row unless its ID is taken, and returns it only if it is new. */
    add: async <T extends Table>(table: T, details: Details<T>) =>
      (
        await diary.ask<Rows<T> | null>((db) =>
          db
            .from(table)
            .upsert({ user_id: owner, id: details.id, details }, { onConflict: 'user_id,id', ignoreDuplicates: true })
            .select('id,details'),
        )
      )?.[0]?.details,
    remove: async <T extends Table>(table: T, id: string) =>
      (
        await diary.ask<Rows<T> | null>((db) =>
          db.from(table).delete().eq('user_id', owner).eq('id', id).select('id,details'),
        )
      )?.[0]?.details,
    // The meal itself is done by now, so a problem with either of these must not look like a failure.
    dayTotals: (day: string) => between('entries', day, day).then(totals, () => null),
    /** What is bothering the person now, so that Claude sees it beside the meal. The meal doesn't wait long for it. */
    feelingNow(today: string): Promise<ReturnType<typeof toFeeling>[] | null> {
      let timer: ReturnType<typeof setTimeout>
      const late = new Promise<null>((done) => (timer = setTimeout(done, PATIENCE, null)))
      const read = between('feelings', newsSince(today), today).then(
        (all) => bouts(all.filter((f) => !f.over)),
        (error) => {
          console.error(`feeling_now: ${codeOf(error)}`)
          return null
        },
      )
      return Promise.race([read, late]).finally(() => clearTimeout(timer))
    },
  }
}
export type Diary = Awaited<ReturnType<typeof openDiary>> & { today: Moment }
/** Wraps a tool's work with the diary opened and any problem explained. */
export type Answer = <A>(
  tool: string,
  work: (args: A, diary: Diary) => Promise<unknown>,
) => (args: A) => Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }>
export type Correct = <T extends Table>(
  diary: Diary,
  table: T,
  id: string,
  change: (before: Details<T>) => Details<T>,
  gone: () => Mistake,
) => Promise<Details<T>>

export function registerTools(server: McpServer, diary: Login, now: () => Date): void {
  const fields = mealFields()
  const feelingFields = bodyFields()
  /** Logs only the tool's name and a code. */
  const answer =
    <A>(tool: string, work: (args: A, diary: Diary) => Promise<unknown>) =>
    async (args: A) => {
      const today = singapore(now()) // once, so a call that runs past midnight keeps its day
      try {
        const reply = await work(args, { ...(await openDiary(diary)), today })
        return { content: [{ type: 'text' as const, text: JSON.stringify(reply) }] }
      } catch (error) {
        if (!(error instanceof Mistake)) console.error(`${tool}: ${codeOf(error)}`)
        return { content: [{ type: 'text' as const, text: explain(error, tool, today) }], isError: true }
      }
    }
  const noMeal = () => new Mistake('No meal has that ID. Use find_meals to look it up.')
  const noFeeling = () => new Mistake('Nothing has that ID. Use find_feelings to look it up.')

  /** Changes a row only if it is still the version that was read, and reads it again if it isn't. */
  async function correct<T extends Table>(
    { owner, find }: Diary,
    table: T,
    id: string,
    change: (before: Details<T>) => Details<T>,
    gone: () => Mistake,
  ): Promise<Details<T>> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await find(table, id)
      if (!before) throw gone()
      const { details, updated_at } = before
      // Give the write a fresh version even if two edits share a clock tick.
      const next = new Date(Math.max(now().getTime(), Date.parse(updated_at) + 1)).toISOString()
      const rows = await diary.ask<Rows<T> | null>((db) =>
        db
          .from(table)
          .update({ details: change(details), updated_at: next })
          .eq('user_id', owner)
          .eq('id', id)
          .eq('updated_at', updated_at)
          .select('id,details'),
      )
      if (rows?.length) return rows[0].details
    }
    if (!(await find(table, id))) throw gone()
    throw new Mistake('It changed meanwhile. Nothing was saved. Try again.')
  }

  server.registerTool(
    'log_meal',
    {
      title: 'Log a meal or drink',
      description:
        'Saves one meal or drink. The reply’s status is "saved", "already_saved" (this request_id was used before, so check that it is the meal you meant) or "possible_duplicate" (nothing was saved, because a meal with the same date, time and name exists). That check can miss meals sent at the same moment, so send each meal once. For a real second helping, ask the person, then send it with a new request_id and allow_duplicate. day_totals is null if the meal was saved but the totals couldn’t be read. feeling_now lists anything physical that is bothering the person now, or is null if that couldn’t be read.',
      inputSchema: z.strictObject({
        request_id: z
          .string()
          .min(8)
          .max(200)
          .describe('A new random UUID for each meal. Use the same one only when trying the same meal again.'),
        name: fields.name,
        kind: fields.kind,
        date: date.optional().describe('YYYY-MM-DD, in Singapore. Defaults to today. Required if the given time is later than now in Singapore.'),
        time: time.optional().describe('HH:MM, 24-hour, in Singapore. Defaults to now for today. Give a date if this time is later than now in Singapore.'),
        portion: fields.portion.default(1),
        ...z.object(fields).omit({ name: true, kind: true, portion: true }).partial().shape,
        allow_duplicate: z.boolean().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    answer('log_meal', async ({ request_id, allow_duplicate, date: day, time: at, paid_by, ...given }, opened) => {
      const { find, between, add, dayTotals, feelingNow, today } = opened
      if (day && day !== today.date && !at) throw new Mistake('Give a time as well, because the date isn’t today.')
      if (!day && at && at > today.time) throw new Mistake('Give the date, because this meal may have been yesterday.')
      const meal = await idFor(request_id)
      const entry: Entry = {
        id: meal,
        name: given.name,
        kind: given.kind,
        date: day ?? today.date,
        time: at ?? today.time,
        portion: given.portion,
        cents: null,
        kcal: null,
        protein: null,
        carbs: null,
        fat: null,
        saturated_fat: null,
        caffeine: null,
        fibre: null,
        sugar: null,
        sodium: null,
        cholesterol: null,
        source: NUTRIENTS.some((n) => given[n] != null) ? 'Estimated by Claude' : '',
        note: '',
        ...toEntry(given),
      }
      const reply = async (status: string, saved: Entry) => {
        const [day_totals, feeling_now] = await Promise.all([dayTotals(saved.date), feelingNow(today.date)])
        return { status, meal: await opened.meal(saved), day_totals, feeling_now }
      }

      // First, or trying again after a lost reply would look like a second helping.
      const earlier = await find('entries', meal)
      if (earlier) return reply('already_saved', earlier.details)
      // After that check, so a repeat still works if the card has since been removed.
      if (paid_by !== undefined) entry.method = await methodFor(paid_by, opened)
      if (!allow_duplicate) {
        const twin = (await between('entries', entry.date, entry.date)).find(
          (e) => e.time === entry.time && tidy(e.name) === tidy(entry.name),
        )
        if (twin) return reply('possible_duplicate', twin)
      }
      const added = await add('entries', entry)
      if (added) return reply('saved', added)
      const other = await find('entries', meal)
      if (!other) throw new DiaryError('error')
      return reply('already_saved', other.details)
    }),
  )

  server.registerTool(
    'find_meals',
    {
      title: 'Find meals',
      description: `Lists meals and drinks, newest first. Covers the last 30 days unless you give dates. Returns at most ${MOST_MEALS}, and more is true if there are others. feeling_now lists anything physical that is bothering the person now, or is null if that couldn’t be read.`,
      inputSchema: z.strictObject({
        from: date.optional(),
        to: date.optional(),
        name: z.string().trim().min(1).max(200).optional().describe('Part of the name'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    answer('find_meals', async ({ from, to, name }, { between, feelingNow, today, meals: shown }) => {
      const last = to ?? today.date
      const first = from ?? shiftDate(last, -30)
      if (first > last) throw new Mistake('from must not be after to.')
      const [entries, feeling_now] = await Promise.all([between('entries', first, last), feelingNow(today.date)])
      const meals = entries
        .filter((e) => !name || tidy(e.name).includes(tidy(name)))
        .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1))
      return { from: first, to: last, meals: await shown(meals.slice(0, MOST_MEALS)), more: meals.length > MOST_MEALS, feeling_now }
    }),
  )

  server.registerTool(
    'update_meal',
    {
      title: 'Correct a meal',
      description:
        'Changes only the fields you give. Null makes a number unknown again. If you change nutrition, give its source too, or it is marked as your estimate.',
      inputSchema: z.strictObject({ id, ...z.object({ ...fields, date, time }).partial().shape }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('update_meal', async ({ id: meal, paid_by, ...given }, diary) => {
      const changes = toEntry(given)
      if (paid_by !== undefined) changes.method = await methodFor(paid_by, diary)
      if (given.source === undefined && NUTRIENTS.some((n) => given[n] != null)) changes.source = 'Estimated by Claude'
      if (!Object.keys(changes).length) throw new Mistake('Give at least one field to change.')
      const after = await correct(diary, 'entries', meal, (before) => ({ ...before, ...changes }), noMeal)
      return { meal: await diary.meal(after), day_totals: await diary.dayTotals(after.date) }
    }),
  )

  server.registerTool(
    'delete_meal',
    {
      title: 'Delete a meal',
      description:
        'Deletes one meal for good and returns it, so it can be logged again. Make sure it is the right one first.',
      inputSchema: z.strictObject({ id }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('delete_meal', async ({ id: meal }, { remove, dayTotals, meal: shown }) => {
      const gone = await remove('entries', meal)
      if (!gone) throw noMeal()
      return { deleted: await shown(gone), day_totals: await dayTotals(gone.date) }
    }),
  )

  server.registerTool(
    'get_totals',
    {
      title: 'Add up a day or a period',
      description:
        'Adds up spending and nutrition for the dates given, both included. BellyAbs weeks run from Monday to Sunday. For each total, missing counts the meals with no value, so a total with missing above 0 is a minimum. A null value means nothing is known. feeling_now lists anything physical that is bothering the person now, which matters when they ask what to eat. It is null if that couldn’t be read.',
      inputSchema: z.strictObject({
        from: date.optional().describe('YYYY-MM-DD, in Singapore. The same as to if left out.'),
        to: date.optional().describe('YYYY-MM-DD, in Singapore. Today if left out.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    answer('get_totals', async ({ from: first, to: last }, { between, feelingNow, today }) => {
      const to = last ?? today.date
      const from = first ?? to
      if (from > to) throw new Mistake('from must not be after to.')
      const [entries, feeling_now] = await Promise.all([between('entries', from, to), feelingNow(today.date)])
      return { from, to, meals: entries.length, totals: totals(entries), feeling_now }
    }),
  )

  server.registerTool(
    'log_feeling',
    {
      title: 'Log how the body feels',
      description:
        'Saves one bout of something physical, such as a headache, a stomachache or a cold, or a check-up. Not moods, such as a bad day. One bout runs from start to finish, so a cough that lasts five days is logged once and then kept up to date with update_feeling. The reply’s status is "saved", "already_saved" (this request_id was used before) or "possible_duplicate" (nothing was saved, because something of the same type is still going or was there on the same days). If it is the same bout, use update_feeling. If it is a new one, send it with a new request_id and allow_duplicate, and if the old one has gone, set its over to true.',
      inputSchema: z.strictObject({
        request_id: z
          .string()
          .min(8)
          .max(200)
          .describe('A new random UUID for each bout. Use the same one only when trying the same bout again.'),
        name: feelingFields.name,
        type: feelingFields.type,
        date: date.optional().describe('When it started, YYYY-MM-DD in Singapore. Today if left out. For an earlier day, give over as well.'),
        time: time.optional().describe('When it started, HH:MM, 24-hour, in Singapore. If you leave out the date as well, it is now. With a date and no time, the time stays unknown.'),
        ...z.object(feelingFields).omit({ name: true, type: true }).partial().shape,
        allow_duplicate: z.boolean().default(false),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    answer('log_feeling', async ({ request_id, allow_duplicate, date: day, time: at, paid_by, ...given }, opened) => {
      const { find, between, add, today } = opened
      if (!day && at && at > today.time) throw new Mistake('Give the date, because this may have started yesterday.')
      const bout = await idFor(request_id)
      const first = day ?? today.date
      const over = given.over ?? false
      const feeling = sound(
        {
          id: bout,
          name: given.name,
          type: given.type,
          level: given.level ?? null,
          date: first,
          time: at ?? (day ? null : today.time),
          last_day: given.last_day ?? (over ? first : today.date),
          over,
          medicine: given.medicine ?? '',
          doctor: given.doctor ?? null,
          mc_days: given.mc_days ?? null,
          cents: null,
          note: given.note ?? '',
          ...toStored({ paid_sgd: given.paid_sgd, merchant: given.merchant, currency: given.currency, online: given.online }),
        },
        today.date,
      )
      const earlier = await find('feelings', bout)
      if (earlier) return { status: 'already_saved', feeling: await opened.bout(earlier.details) }
      if (paid_by !== undefined) feeling.method = await methodFor(paid_by, opened)
      // Guessing that it is still there would fill the days since with something nobody said.
      if (feeling.type !== 'checkup' && first < today.date && given.over === undefined && given.last_day !== today.date)
        throw new Mistake('Is it still there? Nothing was saved. Send it again with over false if it is, or over true if it has gone, and last_day if they said when it ended. If you can’t tell, ask the person.')
      if (!allow_duplicate) {
        const recent = newsSince(today.date)
        const near = await between('feelings', feeling.date < recent ? feeling.date : recent, today.date)
        const twins = near.filter(
          (f) =>
            f.type === feeling.type &&
            (f.type === 'checkup'
              ? f.date === feeling.date
              : (!f.over && f.last_day >= recent) || (f.date <= feeling.last_day && f.last_day >= feeling.date)),
        )
        const twin = twins.find((f) => tidy(f.name) === tidy(feeling.name)) ?? twins[0]
        if (twin) return { status: 'possible_duplicate', feeling: await opened.bout(twin) }
      }
      const added = await add('feelings', feeling)
      if (added) return { status: 'saved', feeling: await opened.bout(added) }
      const other = await find('feelings', bout)
      if (!other) throw new DiaryError('error')
      return { status: 'already_saved', feeling: await opened.bout(other.details) }
    }),
  )

  server.registerTool(
    'update_feeling',
    {
      title: 'Update how the body feels',
      description:
        'Changes only the fields you give. Still there today: set last_day to today. Gone: set over to true, and last_day only if they say when it last bothered them. Worse than before: raise the level. A bill: set paid_sgd to what they have paid for it in all. Null makes level, doctor, mc_days or paid_sgd unknown again.',
      inputSchema: z.strictObject({
        id: z.string().min(1).max(200).describe('The bout’s ID, from another tool’s reply'),
        ...z.object({ ...feelingFields, date, time: time.nullable() }).partial().shape,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('update_feeling', async ({ id: bout, paid_by, ...given }, diary) => {
      const changes: Partial<Feeling> = toStored(given)
      if (paid_by !== undefined) changes.method = await methodFor(paid_by, diary)
      if (!Object.keys(changes).length) throw new Mistake('Give at least one field to change.')
      const change = (before: Feeling) => {
        const after = { ...before, ...changes }
        // A corrected start takes the last day with it, unless they gave that too.
        if (!changes.last_day && after.last_day < after.date) after.last_day = after.date
        return sound(after, diary.today.date)
      }
      return { feeling: await diary.bout(await correct(diary, 'feelings', bout, change, noFeeling)) }
    }),
  )

  server.registerTool(
    'find_feelings',
    {
      title: 'Find how the body felt',
      description: `Lists headaches, colds, check-ups and so on that were there, or had a doctor’s visit, on any of the dates, newest first. Covers the last year unless you give dates. Returns at most ${MOST_FEELINGS}, and more is true if there are others. counts covers all of them, by type. medical_bills adds up what was paid in those dates, by the day of the visit, or the day it started if there was none, and says how many have a bill. It is null if none has one. Keep it apart from food spending. To see what came before one, use find_meals for that day and the day before. A few meals before a stomachache are suspects, not proof, and a day with nothing logged isn’t proof that the person was well.`,
      inputSchema: z.strictObject({
        from: date.optional(),
        to: date.optional(),
        type: z.enum(feelingTypes).optional(),
        name: z.string().trim().min(1).max(200).optional().describe('Part of the name'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    answer('find_feelings', async ({ from, to, type, name }, { between, today, bouts: shown }) => {
      const last = to ?? today.date
      const first = from ?? shiftDate(last, -365)
      if (first > last) throw new Mistake('from must not be after to.')
      const start = (f: Feeling) => f.date + (f.time ?? '')
      const inside = (day: string) => first <= day && day <= last
      // Everything, because a visit can fall outside the days it bothered them.
      const feelings = (await between('feelings', '0001-01-01', '9999-12-31'))
        .filter((f) => (f.date <= last && f.last_day >= first) || inside(visitDay(f) ?? ''))
        .filter((f) => (!type || f.type === type) && (!name || tidy(f.name).includes(tidy(name))))
        .sort((a, b) => (start(a) < start(b) ? 1 : -1))
      const counts: Partial<Record<Feeling['type'], number>> = {}
      for (const f of feelings) counts[f.type] = (counts[f.type] ?? 0) + 1
      const bills = feelings.filter((f) => f.cents != null && inside(visitDay(f) ?? f.date))
      const paid_sgd = bills.reduce((sum, f) => sum + (f.cents ?? 0), 0) / 100
      return {
        from: first,
        to: last,
        feelings: await shown(feelings.slice(0, MOST_FEELINGS)),
        more: feelings.length > MOST_FEELINGS,
        counts,
        medical_bills: bills.length ? { paid_sgd, entries: bills.length } : null,
      }
    }),
  )

  server.registerTool(
    'delete_feeling',
    {
      title: 'Delete how the body felt',
      description:
        'Deletes one bout for good and returns it, so it can be logged again. For something that has gone away, use update_feeling instead. Make sure it is the right one first.',
      inputSchema: z.strictObject({ id: z.string().min(1).max(200).describe('The bout’s ID, from another tool’s reply') }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('delete_feeling', async ({ id: bout }, { remove, bout: shown }) => {
      const gone = await remove('feelings', bout)
      if (!gone) throw noFeeling()
      return { deleted: await shown(gone) }
    }),
  )

  server.registerTool(
    'list_favourites',
    {
      title: 'List favourites',
      description: 'Lists the person’s saved favourites, with their usual cost and nutrition. Change favourites in BellyAbs.',
      inputSchema: z.strictObject({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    answer('list_favourites', async (_: object, { owner }) => {
      const rows = await diary.ask<Rows | null>((db) =>
        db.from('favourites').select('id,details').eq('user_id', owner).order('id'),
      )
      const favourites = rows!.map(({ details }) => {
        // How a usual meal was paid last time says nothing about next time.
        const { id: _, date: __, time: ___, ...usual } = toMeal(unpaid(details))
        return usual
      })
      return { favourites }
    }),
  )

  const speakers = [
    ['set_bao_line', 'bao_lines', 'Leave a line for Bao', 'a short, kind line for Bao, the BellyAbs mascot,', ''],
    [
      'set_doctor_line',
      'doctor_lines',
      'Leave a line for Dr. Siew Mai',
      'a short line for Dr. Siew Mai, the gruff but kind dumpling who looks after the page about how the body feels,',
      ' On days without one she uses her own lines. She may tease, but she never diagnoses or advises on medicine. For anything worrying she sends the person to a real doctor.',
    ],
    [
      'set_kow_line',
      'kow_lines',
      'Leave a line for Har Kow, CPA',
      'a short, dry line for Har Kow, the dumpling accountant who looks after the money page,',
      ' On days without one he uses his own lines. It shows on the home screen, so leave exact amounts and prices out of it. No telling off.',
    ],
    [
      'set_coach_line',
      'coach_lines',
      'Leave a line for Coach Cheong Fun',
      'a short line for Coach Cheong Fun, the dry-humoured coach who keeps an eye on Dad Band workouts,',
      ' On days without one he uses his own lines. He may miss the person, but never guilt-trips: no telling off, no counting days missed, and no pushing through illness or pain.',
    ],
  ] as const
  for (const [tool, table, title, what, rules] of speakers)
    server.registerTool(
      tool,
      {
        title,
        description:
          `Stores ${what} for one date. At most ${LONGEST_LINE} characters. Each date has one line, and a new one replaces it.` + rules,
        inputSchema: z.strictObject({
          text: spoken,
          date: date.optional().describe('YYYY-MM-DD, in Singapore. Today if left out.'),
        }),
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      },
      answer(tool, async ({ text, date: given }: { text: string; date?: string }, { owner, today }) => {
        const day = given ?? today.date
        await diary.ask((db) =>
          db
            .from(table)
            .upsert({ user_id: owner, day, line: text, updated_at: now().toISOString() }, { onConflict: 'user_id,day' })
            .select('day,line'),
        )
        return { date: day, text }
      }),
    )

  server.registerTool(
    'send_nudge',
    {
      title: 'Send a notification now',
      description: `Sends one notification from Bao to the person’s phone, straight away. Only when they ask for it. At most ${LONGEST_LINE} characters. Others can see a lock screen, so leave out food, health and spending details unless the person gave you the words.`,
      inputSchema: z.strictObject({ text: spoken }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    answer('send_nudge', async ({ text }) => {
      const result = await diary.nudge(text)
      if (result !== 'sent') throw new Mistake(unsent[result] ?? unsent.unsure)
      return { status: 'sent', text }
    }),
  )

  server.registerTool(
    'edit_nudge_lines',
    {
      title: 'Change Bao’s reminder lines',
      description: `Adds or removes lines for the notification Bao sends 2 hours after a meal time when that meal isn’t logged, and returns all of that meal’s lines. With neither add nor remove, it only lists them. Bao uses one a day, in turn. While a meal has none, he uses the lines built into the app. Keep them funny and kind, never pushy, with no swearing, food details or numbers, because others can see a lock screen. At most ${LONGEST_LINE} characters each.`,
      inputSchema: z.strictObject({
        meal: z.enum(['breakfast', 'lunch', 'dinner']),
        add: z.array(spoken).max(20).default([]),
        remove: z.array(z.uuid()).max(100).default([]).describe('IDs from an earlier reply'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('edit_nudge_lines', async ({ meal, add, remove }, { owner }) => {
      if (add.length)
        await diary.ask((db) =>
          db.from('nudge_lines').upsert(
            [...new Set(add)].map((line) => ({ user_id: owner, meal, line })),
            { onConflict: 'user_id,meal,line', ignoreDuplicates: true },
          ),
        )
      if (remove.length)
        await diary.ask((db) => db.from('nudge_lines').delete().eq('user_id', owner).eq('meal', meal).in('id', remove))
      const lines = await diary.ask<{ id: string; line: string }[] | null>((db) =>
        db.from('nudge_lines').select('id,line').eq('user_id', owner).eq('meal', meal).order('id'),
      )
      return { meal, lines: lines!.map(({ id: line, line: text }) => ({ id: line, text })) }
    }),
  )

  registerMoneyTools(server, answer, correct)
  registerRewardTools(server, answer)
}
