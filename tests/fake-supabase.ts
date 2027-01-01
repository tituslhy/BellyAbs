// A small stand-in for Supabase that answers the real client's requests from memory.
import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { steadyFetch } from '../src/cloud'

type Row = { id: string; details: Record<string, unknown>; updated_at?: string; created_at?: string; added_through?: string | null; mile_value?: number | null }
type Person = {
  entries: Row[]; feelings: Row[]; favourites: Row[]; preferences: Row[]; bao_lines: Row[]; doctor_lines: Row[]; kow_lines: Row[]; coach_lines: Row[] // a line's ID is its day
  expenses: Row[]; regular_bills: Row[]; cards: Row[]; card_rates: Row[]
}
const MONEY = new Set(['expenses', 'regular_bills', 'cards', 'card_rates'])
/** Tables with a time of last change. */
const stamped = (table: string) => table === 'entries' || table === 'feelings' || MONEY.has(table)
type Table = keyof Person

const byId = (a: Row, b: Row) => (a.id < b.id ? -1 : 1)
// Use PostgREST-style timestamps with sub-millisecond precision.
const seededAt = '2028-07-13T23:30:00.000123+00:00'
const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

export class FakeSupabase {
  people = new Map<string, Person>()
  passwords = new Map<string, { id: string; password: string }>()
  /** A helper's ID, and the ID of the person whose diary it works on. */
  links = new Map<string, string>()
  /** The fingerprint of a helper's key, and the helper's ID. */
  keys = new Map<string, string>()
  nudgeLines: { id: string; user_id: string; meal: string; line: string }[] = []
  requests: { method: string; path: string; body: unknown }[] = []
  mode: 'online' | 'offline' | 'hanging' = 'online'
  /** False is a database that hasn't had the money update. */
  keepsMoney = true
  /** And one without the card rates update, which came later. */
  keepsRates = true
  /** The database's own day, when a test fixes the clock. */
  today?: string
  /** Answer a request yourself, or return undefined to let it through. */
  intercept: (
    method: string, path: string, count: number,
  ) => Response | Error | undefined | Promise<Response | Error | undefined> = () => undefined
  /** Meals the database refuses, by name. */
  refuses = (row: Row) => String(row.details.name).startsWith('Refused')
  private entryWrites = 0

  private nextEntryTimestamp() {
    return new Date(Date.parse(seededAt) + ++this.entryWrites).toISOString().replace('Z', '123+00:00')
  }

  addPerson(id: string, email: string, password: string) {
    this.passwords.set(email, { id, password })
    this.people.set(id, { entries: [], feelings: [], favourites: [], preferences: [], bao_lines: [], doctor_lines: [], kow_lines: [], coach_lines: [], expenses: [], regular_bills: [], cards: [], card_rates: [] })
    return this.people.get(id)!
  }

  session(id: string, seconds = 3600) {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const expires_at = Math.floor(Date.now() / 1000) + seconds
    return {
      access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, exp: expires_at })}.${part('fake')}`,
      refresh_token: 'refresh-' + id,
      token_type: 'bearer',
      expires_in: seconds,
      expires_at,
      user: { id, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2028-06-17T00:00:00Z' },
    }
  }

  client(storage = memoryStorage()) {
    return createClient('https://bellyabs.test', 'fake-publishable-key', {
      auth: { storage, storageKey: 'bellyabs.session', autoRefreshToken: false, detectSessionInUrl: false },
      db: { retry: false },
      global: { fetch: steadyFetch((input, init) => this.fetch(input, init)) },
    })
  }

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const text = await request.text()
    const body = text ? JSON.parse(text) : undefined
    this.requests.push({ method: request.method, path: url.pathname + url.search, body })
    if (this.mode === 'offline') throw new TypeError('Failed to fetch')
    if (this.mode === 'hanging')
      return new Promise((_, reject) => {
        const wait = setTimeout(() => reject(new TypeError('Failed to fetch')), 2000) // keeps the test process awake
        init.signal?.addEventListener('abort', () => {
          clearTimeout(wait)
          reject(init.signal!.reason)
        })
      })
    const answer = await this.intercept(request.method, url.pathname + url.search, this.requests.length)
    if (answer instanceof Error) throw answer
    return answer ?? this.answer(request, url, body)
  }

  answer(request: Request, url: URL, body: any): Response {
    if (url.pathname === '/auth/v1/logout') return json(null, 204)
    if (url.pathname === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        const id = String(body.refresh_token).replace('refresh-', '')
        if (this.people.has(id)) return json(this.session(id))
        return json({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400)
      }
      const person = this.passwords.get(body.email)
      if (person?.password === body.password) return json(this.session(person!.id))
      return json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
    }

    const token = request.headers.get('Authorization')?.split('.')[1] ?? ''
    const caller = token && JSON.parse(Buffer.from(token, 'base64url').toString()).sub
    const name = url.pathname.replace('/rest/v1/', '')
    const key = request.headers.get('x-bellyabs-key')
    const helper = key ? this.keys.get(createHash('sha256').update(key).digest('hex')) : undefined
    const denied = () => json({ code: '42501', message: 'permission denied' }, 401)
    if (!this.people.has(caller) && !key) return denied()
    const linked = this.links.get(caller || helper)
    const self = caller || (request.method === 'POST' ? '' : linked) // a key has no rows of its own
    if (name === 'diary_helpers') return json(linked ? [{ owner_id: linked }] : [])
    if (name === 'diary_keys') {
      if (body.helper_id !== caller) return denied()
      if (!linked) return json({ code: '23503', message: 'violates foreign key constraint' }, 409)
      for (const [fingerprint, id] of this.keys) if (id === caller) this.keys.delete(fingerprint)
      this.keys.set(body.fingerprint, caller)
      return json(null, 201)
    }
    if (name === 'nudge_lines') {
      if (caller || !linked || [body ?? []].flat().some((r) => r.user_id !== linked)) return denied()
      const [person, meal] = ['user_id', 'meal'].map((column) => url.searchParams.get(column)?.replace('eq.', ''))
      const mine = this.nudgeLines.filter((r) => r.user_id === linked && r.user_id === person && r.meal === meal)
      if (request.method === 'GET') return json(mine.map(({ id, line }) => ({ id, line })))
      if (request.method === 'DELETE') {
        const ids = url.searchParams.get('id')!
        this.nudgeLines = this.nudgeLines.filter((r) => !(mine.includes(r) && ids.includes(r.id)))
        return json(null, 204)
      }
      for (const row of body)
        if (!this.nudgeLines.some((r) => r.user_id === row.user_id && r.meal === row.meal && r.line === row.line))
          this.nudgeLines.push({ id: randomUUID(), ...row })
      return json(null, 201)
    }
    if (name === 'rpc/add_due_bills') {
      if (!this.keepsMoney) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404)
      // Someone else's bills are out of reach, so there are none to add.
      const person = body.for_user === caller || body.for_user === linked ? this.people.get(body.for_user) : undefined
      return json(person ? addDueBills(person, body.today ?? this.today ?? singaporeDay()) : 0)
    }
    if ((!this.keepsMoney && MONEY.has(name)) || (!this.keepsRates && name === 'card_rates')) return json({ code: 'PGRST205', message: 'Could not find the table' }, 404)
    // As the row rules have it: your own rows, and what a helper may do with its owner's.
    const helps =
      name === 'entries' || name === 'feelings' || request.method === 'GET' || (name.endsWith('_lines') && request.method !== 'DELETE') ||
      (MONEY.has(name) && (!['cards', 'card_rates'].includes(name) || request.method !== 'DELETE'))
    const reach = [...(caller ? [caller] : []), ...(linked && helps ? [linked] : [])]
    const owner = [body].flat()[0]?.user_id ?? self
    if ([body].flat().some((r) => (r?.user_id ?? self) !== owner) || !reach.includes(owner))
      return json({ code: '42501', message: 'new row violates row-level security policy' }, caller ? 403 : 401)
    const person = this.people.get(owner)!
    const wanted = url.searchParams.get('user_id')?.replace('eq.', '')
    const within = reach.filter((id) => !wanted || id === wanted).map((id) => this.people.get(id)!)
    const refused = () => json({ code: '23514', message: 'violates check constraint' }, 400)
    const put = (table: Table, row: Row) => {
      if (stamped(table)) row.updated_at = this.nextEntryTimestamp()
      const before = person[table].find((r) => r.id === row.id) // an upsert leaves columns it doesn't name
      if (table === 'feelings') row.created_at = before?.created_at ?? row.updated_at
      person[table] = [...person[table].filter((r) => r.id !== row.id), table === 'regular_bills' || table === 'card_rates' ? { ...before, ...row } : row]
    }
    if (name === 'rpc/save_meal') {
      const { meal, favourite_id } = body
      if (this.refuses({ id: meal.id, details: meal })) return refused()
      put('entries', { id: meal.id, details: meal })
      if (favourite_id) put('favourites', { id: favourite_id, details: { ...meal, id: favourite_id } })
      return json(null, 204)
    }
    if (!(name in person)) return json({ code: 'PGRST205', message: 'Could not find the table' }, 404)
    const table = name as Table
    const dated = stamped(table)
    const chosen = (r: Row) =>
      [...url.searchParams].every(([column, filter]) => {
        if (!['id', 'day', 'last_day', 'updated_at'].includes(column)) return true
        const [, op, wanted] = filter.match(/^(\w+)\.(.*)$/)!
        if (column === 'updated_at') return op === 'eq' && (r.updated_at ?? seededAt) === wanted
        const value = column === 'id' ? r.id : String(r.details[column === 'day' ? 'date' : column])
        return { eq: value === wanted, gt: value > wanted, gte: value >= wanted, lte: value <= wanted }[op]
      })
    const wantsRows = request.headers.get('Prefer')?.includes('return=representation')
    if (request.method === 'GET') {
      const limit = Math.min(1000, Number(url.searchParams.get('limit') ?? 1000)) // Supabase's own cap
      const rows = within.flatMap((p) => p[table].filter(chosen))
      if (url.searchParams.get('order') === 'id.asc') rows.sort(byId)
      const page = rows.slice(0, limit)
      // A line or a feeling comes back with the times only when they are asked for.
      const asked = url.searchParams.get('select')?.split(',') ?? []
      if (table.endsWith('_lines')) {
        return json(page.map(({ id, details, updated_at }) =>
          ({ day: id, line: details.line, ...(asked.includes('updated_at') && { updated_at: updated_at ?? seededAt }) })))
      }
      if (asked.includes('created_at')) {
        return json(page.map((row) => ({ ...row, created_at: row.created_at ?? seededAt, updated_at: row.updated_at ?? seededAt })))
      }
      return json(dated ? page.map((row) => ({ ...row, updated_at: row.updated_at ?? seededAt })) : page)
    }
    if (request.method === 'DELETE') {
      const gone = within.flatMap((p) => p[table].filter(chosen))
      for (const p of within) p[table] = p[table].filter((r) => !gone.includes(r))
      return wantsRows ? json(gone) : json(null, 204)
    }
    if (request.method === 'PATCH') {
      if (body.details && this.refuses({ id: '', details: body.details })) return refused()
      const changed = within.flatMap((p) => p[table].filter(chosen))
      for (const row of changed) {
        if (body.details) row.details = body.details
        if (body.mile_value !== undefined) row.mile_value = body.mile_value
        if (dated) row.updated_at = this.nextEntryTimestamp()
      }
      return json(changed)
    }
    if (/_lines$/.test(table)) {
      put(table, { id: body.day, details: { line: body.line }, updated_at: body.updated_at })
      return json([{ day: body.day, line: body.line }], 201)
    }
    const rows: Row[] = [body].flat().map((r: Row) => ({
      id: r.id ?? 'profile',
      details: r.details,
      ...(r.added_through !== undefined && { added_through: r.added_through }),
      ...(r.mile_value !== undefined && { mile_value: r.mile_value }),
    }))
    if (rows.some(this.refuses)) return refused()
    const ignore = request.headers.get('Prefer')?.includes('ignore-duplicates')
    const written = rows.filter((row) => !ignore || !person[table].some((r) => r.id === row.id))
    for (const row of written) put(table, row)
    return json(written, 201)
  }
}

const singaporeDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date())

/** What the database function does. tests/rules.test.mjs checks the real one. */
function addDueBills(person: Person, today: string): number {
  let added = 0
  for (const bill of person.regular_bills) {
    const { id, name, category, cents, method, merchant, currency, online, from, day } = bill.details as any
    const next = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 1)).toISOString().slice(0, 7)
    let month: string = bill.added_through && next(bill.added_through) > from ? next(bill.added_through) : from
    for (; month <= today.slice(0, 7); month = next(month)) {
      const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate()
      const due = `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
      if (due > today) break
      const expense = `bill-${id}-${month}`
      if (!person.expenses.some((e) => e.id === expense)) {
        person.expenses.push({ id: expense, details: { id: expense, name, category, date: due, cents, method, merchant, currency, online, note: '' } })
        added++
      }
      bill.added_through = month
    }
  }
  return added
}

export function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}
