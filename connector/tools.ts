import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type Entry, shiftDate, summarise } from '../src/diary'
import { DiaryError, type Login } from './diary-login'

const PAGE = 500
const MOST_MEALS = 100
const LONGEST_LINE = 160
const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'saturated_fat', 'fibre', 'sugar', 'sodium', 'cholesterol', 'caffeine'] as const

/** Something Claude can put right. Its message is shown to Claude. */
class Mistake extends Error {}

// The app can't restore a backup that has the year 0000 in it.
const date = z.iso.date().refine((day) => day >= '0001', 'Use a real year').describe('YYYY-MM-DD, in Singapore')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, 24-hour').describe('HH:MM, 24-hour, in Singapore')
const id = z.string().min(1).max(200).describe('The meal’s ID, from another tool’s reply')

/** A chat that was opened before a field existed sends its numbers as text. Other text is still refused. */
const fromText = (value: unknown) => {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text === 'null') return null
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : value
}
const amount = (what: string) =>
  z.preprocess(fromText, z.number().min(0).max(100_000).nullable()).describe(`${what} Null if unknown.`)

// No defaults here: a correction uses the same fields, and must leave the ones it doesn't name alone.
const fields = {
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
}
type Fields = z.infer<z.ZodObject<typeof fields>>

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
async function idFor(request: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request)))
  return 'claude-' + Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100)
const tidy = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

function toMeal({ cents, ...entry }: Entry) {
  const nutrition = Object.fromEntries(NUTRIENTS.map((n) => [n, entry[n] ?? null]))
  return {
    id: entry.id,
    name: entry.name,
    kind: entry.kind,
    date: entry.date,
    time: entry.time,
    portion: entry.portion,
    paid_sgd: cents === null ? null : cents / 100,
    ...nutrition,
    source: entry.source,
    note: entry.note,
  }
}

/** Changes from Claude's fields to the app's. Only the fields given are included. */
function toEntry({ paid_sgd, ...rest }: Partial<Fields & { date: string; time: string }>): Partial<Entry> {
  const given = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined))
  return paid_sgd === undefined ? given : { ...given, cents: paid_sgd === null ? null : Math.round(paid_sgd * 100) }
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
  if (tool === 'log_meal')
    return ` It’s safe to try log_meal again with the same request_id. If you left out the date or time, send date ${started.date} and time ${started.time}, so that it stays when it was.`
  if (tool === 'update_meal' || tool === 'delete_meal')
    return ' The change may or may not have gone through. Check with find_meals before trying again.'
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
    error: 'Something went wrong. Check the diary before trying again.',
  }[problem]
}

type Rows = { id: string; details: Entry }[]
type MealRow = Rows[number] & { updated_at: string }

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
  async function between(from: string, to: string): Promise<Entry[]> {
    const found: Entry[] = []
    for (let last = ''; ; ) {
      const rows = await diary.ask<Rows | null>((db) => {
        const page = db
          .from('entries')
          .select('id,details')
          .eq('user_id', owner)
          .gte('day', from)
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
  return {
    owner,
    between,
    find: async (meal: string) =>
      (
        await diary.ask<MealRow[] | null>((db) =>
          db.from('entries').select('id,details,updated_at').eq('user_id', owner).eq('id', meal),
        )
      )?.[0],
    /** The change itself is done by now, so a problem here must not look like a failure. */
    dayTotals: (day: string) => between(day, day).then(totals, () => null),
  }
}
type Diary = Awaited<ReturnType<typeof openDiary>> & { today: Moment }

export function registerTools(server: McpServer, diary: Login, now: () => Date): void {
  /** Logs only the tool's name and a code. */
  const answer =
    <A>(tool: string, work: (args: A, diary: Diary) => Promise<unknown>) =>
    async (args: A) => {
      const today = singapore(now()) // once, so a call that runs past midnight keeps its day
      try {
        const reply = await work(args, { ...(await openDiary(diary)), today })
        return { content: [{ type: 'text' as const, text: JSON.stringify(reply) }] }
      } catch (error) {
        if (!(error instanceof Mistake))
          console.error(`${tool}: ${error instanceof DiaryError ? `${error.problem} ${error.detail}`.trim() : 'error'}`)
        return { content: [{ type: 'text' as const, text: explain(error, tool, today) }], isError: true }
      }
    }
  const noMeal = () => new Mistake('No meal has that ID. Use find_meals to look it up.')

  server.registerTool(
    'log_meal',
    {
      title: 'Log a meal or drink',
      description:
        'Saves one meal or drink. The reply’s status is "saved", "already_saved" (this request_id was used before, so check that it is the meal you meant) or "possible_duplicate" (nothing was saved, because a meal with the same date, time and name exists). That check can miss meals sent at the same moment, so send each meal once. For a real second helping, ask the person, then send it with a new request_id and allow_duplicate. day_totals is null if the meal was saved but the totals couldn’t be read.',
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
    answer('log_meal', async ({ request_id, allow_duplicate, date: day, time: at, ...given }, { owner, find, between, dayTotals, today }) => {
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
      const reply = async (status: string, saved: Entry) => ({
        status,
        meal: toMeal(saved),
        day_totals: await dayTotals(saved.date),
      })

      // First, or trying again after a lost reply would look like a second helping.
      const earlier = await find(meal)
      if (earlier) return reply('already_saved', earlier.details)
      if (!allow_duplicate) {
        const twin = (await between(entry.date, entry.date)).find(
          (e) => e.time === entry.time && tidy(e.name) === tidy(entry.name),
        )
        if (twin) return reply('possible_duplicate', twin)
      }
      const rows = await diary.ask<Rows | null>((db) =>
        db
          .from('entries')
          .upsert({ user_id: owner, id: meal, details: entry }, { onConflict: 'user_id,id', ignoreDuplicates: true })
          .select('id,details'),
      )
      if (rows?.length) return reply('saved', rows[0].details)
      const other = await find(meal)
      if (!other) throw new DiaryError('error')
      return reply('already_saved', other.details)
    }),
  )

  server.registerTool(
    'find_meals',
    {
      title: 'Find meals',
      description: `Lists meals and drinks, newest first. Covers the last 30 days unless you give dates. Returns at most ${MOST_MEALS}, and more is true if there are others.`,
      inputSchema: z.strictObject({
        from: date.optional(),
        to: date.optional(),
        name: z.string().trim().min(1).max(200).optional().describe('Part of the name'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    answer('find_meals', async ({ from, to, name }, { between, today }) => {
      const last = to ?? today.date
      const first = from ?? shiftDate(last, -30)
      if (first > last) throw new Mistake('from must not be after to.')
      const meals = (await between(first, last))
        .filter((e) => !name || tidy(e.name).includes(tidy(name)))
        .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1))
      return { from: first, to: last, meals: meals.slice(0, MOST_MEALS).map(toMeal), more: meals.length > MOST_MEALS }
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
    answer('update_meal', async ({ id: meal, ...given }, { owner, find, dayTotals }) => {
      const changes = toEntry(given)
      if (given.source === undefined && NUTRIENTS.some((n) => given[n] != null)) changes.source = 'Estimated by Claude'
      if (!Object.keys(changes).length) throw new Mistake('Give at least one field to change.')
      let before = await find(meal)
      if (!before) throw noMeal()
      for (let attempt = 0; attempt < 3; attempt++) {
        const { details, updated_at } = before
        // Give the write a fresh version even if two edits share a clock tick.
        const next = new Date(Math.max(now().getTime(), Date.parse(updated_at) + 1)).toISOString()
        const rows = await diary.ask<Rows | null>((db) =>
          db
            .from('entries')
            .update({ details: { ...details, ...changes }, updated_at: next })
            .eq('user_id', owner)
            .eq('id', meal)
            .eq('updated_at', updated_at)
            .select('id,details'),
        )
        if (rows?.length) {
          const after = rows[0].details
          return { meal: toMeal(after), day_totals: await dayTotals(after.date) }
        }
        before = await find(meal)
        if (!before) throw noMeal()
      }
      throw new Mistake('The meal changed meanwhile. Nothing was saved. Try again.')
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
    answer('delete_meal', async ({ id: meal }, { owner, dayTotals }) => {
      const rows = await diary.ask<Rows | null>((db) =>
        db.from('entries').delete().eq('user_id', owner).eq('id', meal).select('id,details'),
      )
      if (!rows?.length) throw noMeal()
      return { deleted: toMeal(rows[0].details), day_totals: await dayTotals(rows[0].details.date) }
    }),
  )

  server.registerTool(
    'get_totals',
    {
      title: 'Add up a day or a period',
      description:
        'Adds up spending and nutrition for the dates given, both included. BellyAbs weeks run from Monday to Sunday. For each total, missing counts the meals with no value, so a total with missing above 0 is a minimum. A null value means nothing is known.',
      inputSchema: z.strictObject({
        from: date.optional().describe('YYYY-MM-DD, in Singapore. The same as to if left out.'),
        to: date.optional().describe('YYYY-MM-DD, in Singapore. Today if left out.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    answer('get_totals', async ({ from: first, to: last }, { between, today }) => {
      const to = last ?? today.date
      const from = first ?? to
      if (from > to) throw new Mistake('from must not be after to.')
      const entries = await between(from, to)
      return { from, to, meals: entries.length, totals: totals(entries) }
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
        const { id: _, date: __, time: ___, ...usual } = toMeal(details)
        return usual
      })
      return { favourites }
    }),
  )

  server.registerTool(
    'set_bao_line',
    {
      title: 'Leave a line for Bao',
      description: `Stores a short, kind line for Bao, the BellyAbs mascot, for one date. At most ${LONGEST_LINE} characters. Each date has one line, and a new one replaces it.`,
      inputSchema: z.strictObject({
        text: spoken,
        date: date.optional().describe('YYYY-MM-DD, in Singapore. Today if left out.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    answer('set_bao_line', async ({ text, date: given }, { owner, today }) => {
      const day = given ?? today.date
      await diary.ask((db) =>
        db
          .from('bao_lines')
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
}
