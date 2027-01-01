// The only file that talks to Supabase. Every call works on the signed-in person's own diary.
import type { Training } from '../supabase/functions/dadband/handler'
import type { SupabaseClient } from '@supabase/supabase-js'
import { localDate, type Diary, type Entry, type Feeling, type Preferences } from './diary'
import { monthOf, shiftMonth, type Bill, type Card, type Expense, type Money } from './money'
import type { MealTimes, PushDevice } from './reminders'
import { readCardRates, type CardRates } from './rewards'

export class OfflineError extends Error {
  override name = 'OfflineError'
  constructor() {
    super('Can’t reach your online diary.')
  }
}
export class SignInNeeded extends Error {
  override name = 'SignInNeeded'
  constructor() {
    super('Sign in to open your diary.')
  }
}
export type SignInResult = 'ok' | 'wrong' | 'offline' | 'wait' | 'error'
export type Added = {
  entries: number
  favourites: number
  feelings: number
  expenses?: number // these two only when there were money records to add
  bills?: number
  skipped: string[] // names
}
export type Cloud = {
  signIn(email: string, password: string): Promise<SignInResult>
  signOut(): Promise<void>
  owner(): Promise<string> // user ID; throws SignInNeeded or OfflineError
  savedOwner(): string | undefined // who is signed in on this device, without asking the server
  read(): Promise<Diary>
  readTraining(owner: string, signal: AbortSignal): Promise<Training | 'setup' | 'error'>
  // With an owner, a change is refused unless that person is still the one signed in.
  saveMeal(entry: Entry, favouriteId?: string, owner?: string): Promise<void>
  removeEntry(id: string, owner?: string): Promise<void>
  removeFavourite(id: string, owner?: string): Promise<void>
  saveFeeling(feeling: Feeling, owner?: string): Promise<void>
  removeFeeling(id: string, owner?: string): Promise<void>
  savePreferences(prefs: Preferences, owner?: string): Promise<void>
  saveExpense(expense: Expense, owner?: string): Promise<void>
  removeExpense(id: string, owner?: string): Promise<void>
  saveBill(bill: Bill, owner?: string, editing?: boolean): Promise<void>
  removeBill(id: string, owner?: string): Promise<void>
  saveCard(card: Card, owner?: string): Promise<void> // adding, renaming and removing are all this
  saveMileValue(cardId: string, value: number, owner?: string): Promise<void> // Claude saves the rates themselves
  addMissing(diary: Diary, owner: string): Promise<Added>
  // No key until the sender has run once, and no times until the person has switched reminders on.
  // `sealed` says whether the sender can seal words for that device.
  readReminders(): Promise<{ key: string; endpoint?: string; sealed?: boolean; times?: MealTimes }>
  saveReminders(device: PushDevice, times: MealTimes): Promise<void>
  dropReminders(endpoint: string): Promise<void> // only if this is still the device that gets them
}

export const SESSION_KEY = 'bellyabs.session'
const PAGE = 500
const BATCH = 100
const LINES = 500 // more than a year of lines, newest first

type Reply<T> = { data: T; error: { message: string; code?: string } | null; status: number }
type Row = {
  user_id: string
  id?: string
  details: Entry | Feeling | Preferences | Expense | Bill | Card | CardRates
  added_through?: string | null
  mile_value?: number | null
}
type Records = { entries: Entry; favourites: Entry; feelings: Feeling; expenses: Expense; cards: Card }
type Table = keyof Records | 'preferences' | 'regular_bills' | 'card_rates'

/** The database looked at the data and said no, as opposed to a lost connection or an ended login. */
class Refused extends Error {}
export class BillGone extends Error {}

function unwrapReply<T>({ data, error, status }: Reply<T>): T {
  if (!error) return data
  if (!status || status >= 500 || status === 429) throw new OfflineError()
  if (status === 401) throw new SignInNeeded()
  if (/^2[23]/.test(error.code ?? '')) throw new Refused(error.message)
  throw new Error(error.message)
}

/**
 * Supabase's client forgets the login unless it knows a failed renewal is temporary, and it doesn't know
 * the replies of a paused (540) or restricted (402) project. Report those as an ordinary server fault.
 *
 * A sign-in that fails on the way, or isn't answered in time, is sent once more. That is safe to repeat.
 */
export function steadyFetch(send: typeof fetch, signInMs = 3500): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    const signIn = () => send(input, { ...init, signal: AbortSignal.timeout(signInMs) })
    const reply = await (url.includes('grant_type=password') ? signIn().catch(signIn) : send(input, init))
    // Only these mean that the login itself was turned down.
    const renewalFailed = url.includes('grant_type=refresh_token') && !reply.ok && ![400, 401, 403].includes(reply.status)
    return reply.status > 530 || reply.status === 402 || renewalFailed ? new Response(null, { status: 503 }) : reply
  }
}

/** `storage` is where the client keeps the login, under SESSION_KEY. */
export function createCloud(
  client: SupabaseClient,
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  timeoutMs = 8000,
): Cloud {
  let signedOut = false
  // Login calls can't be cancelled, so stop waiting for them instead.
  const inTime = <T>(work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new OfflineError()), timeoutMs)
    })
    return Promise.race([work, late]).finally(() => clearTimeout(timer))
  }
  const signal = () => AbortSignal.timeout(timeoutMs)

  async function owner(): Promise<string> {
    if (signedOut) throw new SignInNeeded()
    const { data, error } = await inTime(client.auth.getSession())
    if (error?.name === 'AuthRetryableFetchError') throw new OfflineError()
    if (!data.session) throw new SignInNeeded()
    return data.session.user.id
  }

  /** Renewing a login takes time, and another tab may have changed the account meanwhile. */
  async function check(expected?: string): Promise<string> {
    const now = await owner()
    if (expected && expected !== now) throw new SignInNeeded()
    return now
  }

  // The connector's login may also see the diary it helps with, so every query names the person signed in.
  /** `news` collects when each row last told us something, for the feelings. */
  async function all<T extends keyof Records>(table: T, person: string, news?: Map<string, number>): Promise<Records[T][]> {
    const found: Records[T][] = []
    // By ID, so a row deleted between pages can't hide another one.
    for (let last: string | undefined; ; ) {
      let query = client.from(table).select(news ? 'id,details,created_at,updated_at' : 'id,details')
        .eq('user_id', person).order('id').limit(PAGE)
      if (last !== undefined) query = query.gt('id', last)
      type Row = { id: string; details: Records[T] & { over?: boolean }; created_at: string; updated_at: string }
      const rows = unwrapReply(await query.abortSignal(signal())) as unknown as Row[]
      found.push(...rows.map((row) => row.details))
      // Marking something as gone changes the row without anything new being wrong.
      for (const { id, details, created_at, updated_at } of rows)
        news?.set(id, Math.max(Date.parse(created_at), details.over ? 0 : Date.parse(updated_at)))
      if (rows.length < PAGE) return found
      last = rows[rows.length - 1].id
    }
  }

  /** What Claude left for one of the friends to say, by day. Give `times` to learn when each was left. */
  async function spoken(
    table: 'bao_lines' | 'doctor_lines' | 'kow_lines' | 'coach_lines',
    person: string,
    times?: Map<string, string>,
  ): Promise<Record<string, string>> {
    const rows = unwrapReply(
      await client.from(table).select(times ? 'day,line,updated_at' : 'day,line').eq('user_id', person)
        .order('day', { ascending: false }).limit(LINES).abortSignal(signal()),
    ) as unknown as { day: string; line: string; updated_at: string }[]
    for (const { day, updated_at } of rows) times?.set(day, updated_at)
    return Object.fromEntries(rows.map(({ day, line }) => [day, line]))
  }

  /** Which feelings are newer than each day's line for the Coach. Saying something has gone isn't news. */
  function newer(feelings: Feeling[], news: Map<string, number>, lines: Map<string, string>) {
    const found = [...lines].flatMap(([day, left]) => {
      const ids = feelings.filter((f) => news.get(f.id)! > Date.parse(left)).map((f) => f.id)
      return ids.length ? [[day, ids] as const] : []
    })
    return found.length ? Object.fromEntries(found) : undefined
  }

  /** The food diary opens even when this part of it can't be read. */
  const optional = <T>(work: Promise<T>): Promise<T | undefined> =>
    work.catch((error) => {
      if (error instanceof SignInNeeded) throw error
      return undefined
    })

  /** Bills add themselves: this writes the months that have come due. The database adds each one only once. */
  async function addDueBills(person: string): Promise<void> {
    unwrapReply(await client.rpc('add_due_bills', { for_user: person }).abortSignal(signal()))
  }

  /** One malformed card means none can be trusted, so that it says so and doesn't quietly leave a card out. */
  async function cardRates(person: string): Promise<CardRates[]> {
    const rows = unwrapReply(
      await client.from('card_rates').select('details,mile_value').eq('user_id', person).order('id').abortSignal(signal()),
    ) as { details: object; mile_value: number | null }[]
    return rows.map(({ details, mile_value }) =>
      readCardRates({ ...details, ...(mile_value != null && { mileValue: Number(mile_value) }) }))
  }

  async function money(person: string): Promise<Money> {
    await addDueBills(person) // first, so the expenses read below include them
    const [expenses, bills, cards, rates] = await Promise.all([
      all('expenses', person),
      client.from('regular_bills').select('details,added_through').eq('user_id', person).order('id').abortSignal(signal())
        .then((reply) => unwrapReply(reply) as { details: Bill; added_through: string | null }[]),
      all('cards', person),
      optional(cardRates(person)), // the books open without them
    ])
    return {
      expenses,
      bills: bills.map(({ details, added_through }) => ({ ...details, added_through })),
      cards,
      ...(rates && { rates }),
    }
  }

  /** The answer, or nothing if the database refused that row. */
  const unlessRefused = <T,>(work: Promise<T>) =>
    work.catch((reason) => {
      if (reason instanceof Refused) return undefined
      throw reason
    })

  /** Adds rows that aren't online yet. Returns how many were new, and which the database refused. */
  async function add(table: Table, rows: Row[]) {
    const onConflict = table === 'preferences' ? 'user_id' : 'user_id,id'
    const send = async (batch: Row[]) =>
      unwrapReply(
        await client.from(table).upsert(batch, { onConflict, ignoreDuplicates: true }).select('user_id').abortSignal(signal()),
      )!.length
    let added = 0
    const skipped: string[] = []
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH)
      try {
        added += await send(batch)
      } catch (error) {
        if (!(error instanceof Refused)) throw error
        // One at a time, to find the ones the database won't take.
        for (const row of batch) {
          const saved = await unlessRefused(send([row]))
          const called = table === 'preferences' ? 'Preferences' : table === 'card_rates' ? 'a card’s rates' : (row.details as { name: string }).name
          if (saved === undefined) skipped.push(called)
          else added += saved
        }
      }
    }
    return { added, skipped }
  }

  async function remove(table: Table, id: string, person?: string) {
    const owner = await check(person)
    unwrapReply(await client.from(table).delete().eq('user_id', owner).eq('id', id).abortSignal(signal()))
  }

  return {
    async signIn(email, password) {
      try {
        const { error } = await inTime(
          client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password }),
        )
        if (!error) {
          signedOut = false
          return 'ok'
        }
        if (error.name === 'AuthRetryableFetchError') return 'offline'
        if (error.code === 'invalid_credentials') return 'wrong'
        return error.status === 429 ? 'wait' : 'error'
      } catch (error) {
        return error instanceof OfflineError ? 'offline' : 'error'
      }
    },
    async signOut() {
      signedOut = true
      // Telling the server may fail offline. The client may also be stuck renewing an old login, so
      // forget it here whatever happens. Its own sign-out still runs once it is free.
      await inTime(client.auth.signOut({ scope: 'local' })).catch(() => {})
      storage.removeItem(SESSION_KEY)
    },
    owner,
    savedOwner() {
      if (signedOut) return undefined
      try {
        return JSON.parse(storage.getItem(SESSION_KEY) ?? 'null')?.user?.id
      } catch {
        return undefined
      }
    },
    async readTraining(person, abort) {
      await check(person)
      abort.throwIfAborted()
      const { data, error, response } = await inTime(client.functions.invoke<Training>('dadband', {
        method: 'POST', signal: abort, timeout: timeoutMs,
      }))
      if (response?.status === 404 || response?.status === 403) return 'setup'
      if (error || !data || !Array.isArray(data.workouts) || typeof data.today !== 'string') return 'error'
      if (data.days !== null && (!Number.isSafeInteger(data.days) || data.days < 0)) return 'error'
      return data
    },
    async read() {
      const person = await owner()
      const news = new Map<string, number>()
      const coachTimes = new Map<string, string>()
      const [entries, favourites, preferences, lines, feelings, doctorLines, kowLines, coachLines, books] = await Promise.all([
        all('entries', person),
        all('favourites', person),
        client
          .from('preferences')
          .select('details')
          .eq('user_id', person)
          .limit(1)
          .abortSignal(signal())
          .then((reply) => unwrapReply(reply) as { details: Preferences }[]),
        spoken('bao_lines', person),
        optional(all('feelings', person, news)),
        optional(spoken('doctor_lines', person)),
        optional(spoken('kow_lines', person)),
        optional(spoken('coach_lines', person, coachTimes)),
        optional(money(person)),
      ])
      const newerThanCoach = feelings && coachLines && newer(feelings, news, coachTimes)
      return {
        entries,
        favourites,
        preferences: preferences[0]?.details ?? { name: '', birthday: '', quiet: false },
        lines,
        ...(feelings && { feelings }),
        ...(doctorLines && { doctorLines }),
        ...(kowLines && { kowLines }),
        ...(coachLines && { coachLines }),
        ...(newerThanCoach && { newerThanCoach }),
        ...(books && { money: books }),
      }
    },
    async saveMeal(entry, favouriteId, person) {
      await check(person)
      unwrapReply(
        await client.rpc('save_meal', { meal: entry, favourite_id: favouriteId ?? null }).abortSignal(signal()),
      )
    },
    removeEntry: (id, person) => remove('entries', id, person),
    removeFavourite: (id, person) => remove('favourites', id, person),
    async saveFeeling(feeling, person) {
      // Claude corrects a feeling only if this time hasn't moved since it looked.
      const row = { user_id: await check(person), id: feeling.id, details: feeling, updated_at: new Date().toISOString() }
      unwrapReply(await client.from('feelings').upsert(row, { onConflict: 'user_id,id' }).abortSignal(signal()))
    },
    removeFeeling: (id, person) => remove('feelings', id, person),
    async savePreferences(prefs, person) {
      await check(person)
      const row = { details: prefs, updated_at: new Date().toISOString() }
      unwrapReply(await client.from('preferences').upsert(row, { onConflict: 'user_id' }).abortSignal(signal()))
    },
    async saveExpense(expense, person) {
      const row = { user_id: await check(person), id: expense.id, details: expense, updated_at: new Date().toISOString() }
      unwrapReply(await client.from('expenses').upsert(row, { onConflict: 'user_id,id' }).abortSignal(signal()))
    },
    removeExpense: (id, person) => remove('expenses', id, person),
    async saveBill({ added_through: _, ...bill }, person, editing) {
      const user_id = await check(person)
      // Months already due are written first, so a new amount can't change them.
      await addDueBills(user_id)
      const row = { user_id, id: bill.id, details: bill, updated_at: new Date().toISOString() }
      if (!editing) {
        unwrapReply(await client.from('regular_bills').upsert(row, { onConflict: 'user_id,id' }).abortSignal(signal()))
        return
      }
      // Only a change. One that was stopped meanwhile must stay stopped, or its deleted months would come back.
      const changed = client.from('regular_bills').update(row).eq('user_id', user_id).eq('id', bill.id).select('id')
      if (!unwrapReply(await changed.abortSignal(signal()))?.length) throw new BillGone()
    },
    async removeBill(id, person) {
      await addDueBills(await check(person))
      await remove('regular_bills', id, person)
    },
    async saveCard(card, person) {
      const row = { user_id: await check(person), id: card.id, details: card, updated_at: new Date().toISOString() }
      unwrapReply(await client.from('cards').upsert(row, { onConflict: 'user_id,id' }).abortSignal(signal()))
    },
    async saveMileValue(cardId, value, person) {
      const owner = await check(person)
      const changed = client.from('card_rates').update({ mile_value: value, updated_at: new Date().toISOString() })
        .eq('user_id', owner).eq('id', cardId)
      unwrapReply(await changed.abortSignal(signal()))
    },
    async addMissing({ entries, favourites, preferences, feelings = [], money: books }, user_id) {
      await check(user_id)
      const rows = (list: (Entry | Feeling)[]) => list.map((details) => ({ user_id, id: details.id, details }))
      const meals = await add('entries', rows(entries))
      const saved = await add('favourites', rows(favourites))
      // Blank ones would stop a later restore from bringing back a birthday.
      const filled = preferences.name || preferences.birthday || preferences.quiet
      const person = await add('preferences', filled ? [{ user_id, details: preferences }] : [])
      // Last, so that trouble with these can't hold back a meal.
      const felt = await add('feelings', rows(feelings))
      // Money comes after the diary, and expenses before bills, so a restored bill finds its months already there.
      let spent = { added: 0, skipped: [] as string[] }
      let billed = spent
      let carded = spent
      if (books && books.expenses.length + books.bills.length + books.cards.length) {
        try {
          spent = await add('expenses', books.expenses.map((details) => ({ user_id, id: details.id, details })))
          // A bill comes back from this month on. It may have been stopped since the file was made, and the months
          // in between must not be written as paid.
          const last = shiftMonth(monthOf(localDate()), -1)
          billed = await add(
            'regular_bills',
            books.bills.map(({ added_through, ...details }) => ({
              user_id, id: details.id, details, added_through: added_through && added_through > last ? added_through : last,
            })),
          )
          carded = await add('cards', books.cards.map((details) => ({ user_id, id: details.id, details })))
        } catch (error) {
          if (error instanceof OfflineError || error instanceof SignInNeeded) throw error
          // The database may not keep money yet. The rest is restored.
          spent = { added: spent.added, skipped: ['your money records'] }
        }
      }
      // By themselves, so a database that can't keep rates yet doesn't seem to have lost the money too.
      let rated: string[] = []
      if (books?.rates?.length) {
        try {
          const rows = books.rates.map(({ id, versions, mileValue }) =>
            ({ user_id, id, details: { id, versions }, mile_value: mileValue ?? null }))
          rated = (await add('card_rates', rows)).skipped
        } catch (error) {
          if (error instanceof OfflineError || error instanceof SignInNeeded) throw error
          rated = ['your card rates']
        }
      }
      return {
        entries: meals.added,
        favourites: saved.added,
        feelings: felt.added,
        ...(books && { expenses: spent.added, bills: billed.added }),
        skipped: [
          ...meals.skipped, ...saved.skipped, ...person.skipped, ...felt.skipped,
          ...spent.skipped, ...billed.skipped, ...carded.skipped, ...rated,
        ],
      }
    },
    async readReminders() {
      const person = await owner()
      const [keys, rows] = await Promise.all([
        client.from('push_key').select('key').limit(1).abortSignal(signal())
          .then((reply) => unwrapReply(reply) as { key: string }[]),
        client.from('reminders').select('endpoint,p256dh,breakfast,lunch,dinner').eq('user_id', person).limit(1).abortSignal(signal())
          .then((reply) => unwrapReply(reply) as ({ endpoint: string | null; p256dh: string | null } & MealTimes)[]),
      ])
      const key = keys[0]?.key ?? ''
      if (!rows[0]) return { key }
      const { endpoint, p256dh, breakfast, lunch, dinner } = rows[0]
      // The database adds seconds.
      const short = (time: string | null) => time?.slice(0, 5) ?? null
      return {
        key,
        endpoint: endpoint ?? undefined,
        sealed: !!p256dh,
        times: { breakfast: short(breakfast), lunch: short(lunch), dinner: short(dinner) },
      }
    },
    async saveReminders(device, times) {
      const row = { user_id: await owner(), ...device, ...times }
      unwrapReply(await client.from('reminders').upsert(row, { onConflict: 'user_id' }).abortSignal(signal()))
    },
    async dropReminders(endpoint) {
      const person = await owner()
      unwrapReply(
        await client.from('reminders').update({ endpoint: null })
          .eq('user_id', person).eq('endpoint', endpoint).abortSignal(signal()),
      )
    },
  }
}
