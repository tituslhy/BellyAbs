import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createConnector } from '../connector/server'
import { createCloud } from '../src/cloud'
import { blankEntry, type Entry, type Feeling } from '../src/diary'
import { FakeSupabase, memoryStorage } from './fake-supabase'

const KEY = 'example-connector-key-that-is-long-enough'
const ADDRESS = 'https://bellyabs.test/functions/v1/diary'
const OWNER = '00000000-0000-0000-0000-00000000000a'
const HELPER = '00000000-0000-0000-0000-00000000000c'
const settings: Record<string, string> = {
  BELLYABS_CONNECTOR_KEY: KEY,
  BELLYABS_CONNECTOR_EMAIL: 'claude@example.com',
  BELLYABS_CONNECTOR_PASSWORD: 'example-password',
  SUPABASE_URL: 'https://bellyabs.test',
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'fake-publishable-key' }),
}
// 14 July, 7:30 am in Singapore. It is still the 27th in UTC.
const NOW = new Date('2028-07-13T23:30:00Z')
const soup = { request_id: 'request-0001', name: 'Sliced fish soup', kind: 'food', date: '2028-07-14', time: '12:30' }

let server: FakeSupabase
let person: ReturnType<FakeSupabase['addPerson']>
let helper: typeof person
let logged: string[]

beforeEach(() => {
  server = new FakeSupabase()
  person = server.addPerson(OWNER, 'mei@example.com', 'meis-own-password')
  helper = server.addPerson(HELPER, 'claude@example.com', 'example-password')
  server.links.set(HELPER, OWNER)
  // Every call must leave the helper's own rows out, even one that looks like the meal in these tests.
  const decoy = { ...saved({ id: 'a', name: 'Sliced fish soup', cents: 99_900, kcal: 9_999 }) }
  helper.entries.push({ id: decoy.id, details: decoy })
  helper.favourites.push({ id: 'decoy', details: decoy })
  helper.feelings.push({ id: 'decoy', details: cough({ id: 'decoy', note: 'Not yours' }) })
  logged = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    mock.method(console, method, (...args: unknown[]) => void logged.push(args.map(String).join(' ')))
})
afterEach(() => {
  mock.restoreAll()
  assert.deepEqual([helper.entries.length, helper.favourites.length, helper.feelings.length, helper.bao_lines.length, helper.doctor_lines.length], [1, 1, 1, 0, 0])
  assert.equal(helper.feelings[0].details.note, 'Not yours')
  assert.equal(helper.entries[0].details.cents, 99_900)
})

const connector = (env = settings, now = () => NOW) => createConnector((name) => env[name], server.fetch, now)
const saved = (more: Partial<Entry>): Entry => ({ ...blankEntry('2028-07-14'), time: '12:30', ...more })
const keep = (...entries: Entry[]) => person.entries.push(...entries.map((e) => ({ id: e.id, details: { ...e } })))
const cough = (more: Partial<Feeling> = {}): Feeling => ({
  id: 'cough', name: 'Cough', type: 'cold', level: 'mild', date: '2028-07-12', time: '09:00', last_day: '2028-07-13',
  over: false, medicine: '', doctor: null, mc_days: null, note: '', ...more,
})
/** The same feeling as Claude sees it, with its bill in dollars. */
const shown = ({ cents, ...feeling }: Feeling) => ({ ...feeling, paid_sgd: cents == null ? null : cents / 100 })
const feel = (...bouts: Feeling[]) => person.feelings.push(...bouts.map((f) => ({ id: f.id, details: { ...f } })))
const signIns = () => server.requests.filter((r) => r.path.startsWith('/auth/v1/token')).length

async function open(handle = connector()) {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(ADDRESS), {
      fetch: (input, init) => handle(new Request(input, init)),
      requestInit: { headers: { Authorization: `Bearer ${KEY}` } },
    }),
  )
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args })
    const [block] = result.content as { type: string; text: string }[]
    return { failed: !!result.isError, text: block.text, body: result.isError ? undefined : JSON.parse(block.text) }
  }
  return { client, call }
}

// The door

/** A line as it was stored, leaving out when. */
const said = (rows: { id: string; details: unknown }[]) => rows.map(({ id, details }) => ({ id, details }))

test('without the right key there is no answer, and nothing is read or asked', async () => {
  const doors = [
    ['no key', settings, {}],
    ['a wrong key', settings, { Authorization: 'Bearer example-connector-key-that-is-long-enougH' }],
    ['no scheme', settings, { Authorization: KEY }],
    ['another scheme', settings, { Authorization: `Basic ${KEY}` }],
    ['the wrong header', settings, { 'x-api-key': KEY }],
    ['no key set up', { ...settings, BELLYABS_CONNECTOR_KEY: '' }, { Authorization: 'Bearer ' }],
    ['a short key set up', { ...settings, BELLYABS_CONNECTOR_KEY: 'short' }, { Authorization: 'Bearer short' }],
  ] as const
  for (const [name, env, headers] of doors) {
    const request = new Request(`${ADDRESS}?key=${KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: '{}',
    })
    const reply = await connector(env)(request)
    assert.equal(reply.status, 401, name)
    assert.equal(request.bodyUsed, false, name)
  }
  assert.equal(server.requests.length, 0)
  assert.doesNotMatch(logged.join(), /example-connector-key/)
})

test('a key pasted with a line break still works', async () => {
  const { client } = await open(connector({ ...settings, BELLYABS_CONNECTOR_KEY: KEY + '\n' }))
  assert.equal((await client.listTools()).tools.length, 33)
})

test('the right key lists its tools', async () => {
  const { client } = await open()
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'add_card',
    'add_regular_bill',
    'delete_expense',
    'delete_feeling',
    'delete_meal',
    'delete_regular_bill',
    'edit_nudge_lines',
    'find_expenses',
    'find_feelings',
    'find_meals',
    'get_card_rates',
    'get_money',
    'get_rewards',
    'get_totals',
    'list_cards',
    'list_favourites',
    'list_regular_bills',
    'log_expense',
    'log_feeling',
    'log_meal',
    'remove_card',
    'rename_card',
    'send_nudge',
    'set_bao_line',
    'set_card_rates',
    'set_coach_line',
    'set_doctor_line',
    'set_kow_line',
    'update_expense',
    'update_feeling',
    'update_meal',
    'update_regular_bill',
    'which_card',
  ])
  assert.match(tools.find((t) => t.name === 'set_bao_line')!.description!, /160 characters/)
})

test('a client that speaks an older version of MCP is served too', async () => {
  const send = (body: unknown) =>
    connector()(
      new Request(ADDRESS, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${KEY}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(body),
      }),
    )
  const hello = await send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'older', version: '1' } },
  })
  assert.equal(hello.status, 200)
  const list = await send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  assert.match(await list.text(), /log_meal/)
})

// The login

test('missing settings are named, and nothing is sent', async () => {
  const { call } = await open(connector({ ...settings, BELLYABS_CONNECTOR_PASSWORD: '' }))
  const reply = await call('list_favourites')
  assert.ok(reply.failed)
  assert.match(reply.text, /BELLYABS_CONNECTOR_PASSWORD/)
  assert.equal(server.requests.length, 0)
})

test('the connector never reads the all-access key or the database address', async () => {
  const asked: string[] = []
  const handle = createConnector((name) => (asked.push(name), settings[name]), server.fetch, () => NOW)
  await (await open(handle)).call('list_favourites')
  assert.deepEqual(asked.filter((name) => !(name in settings)), [])
})

test('the connector signs in once to register its key, and never again', async () => {
  assert.equal((await (await open()).call('log_meal', soup)).body.status, 'saved')
  const sent = server.requests.find((r) => r.path.startsWith('/auth/v1/token'))!.body as { email: string }
  assert.equal(sent.email, 'claude@example.com')
  // Another copy of the function starts, and Supabase's front door turns every sign-in away.
  server.intercept = (_, path) => (path.startsWith('/auth/') ? new Response('', { status: 429 }) : undefined)
  const { call } = await open()
  assert.equal((await call('find_meals')).body.meals.length, 1)
  await Promise.all([call('get_totals'), call('list_favourites'), call('set_bao_line', { text: 'Hi' })])
  assert.equal(signIns(), 1)
})

test('the key itself never reaches the database, nor does anything that opens the connector', async () => {
  const headers: string[] = []
  const watch: typeof fetch = (input, init) => {
    headers.push(JSON.stringify([...new Request(input, init).headers]))
    return server.fetch(input as string, init)
  }
  await (await open(createConnector((name) => settings[name], watch, () => NOW))).call('list_favourites')
  assert.doesNotMatch(headers.join() + JSON.stringify(server.requests) + [...server.keys.keys()], new RegExp(KEY))
  const [fingerprint] = server.keys.keys()
  assert.ok(headers.some((h) => h.includes('x-bellyabs-key')) && !headers.join().includes(fingerprint))
})

test('a changed key registers itself and replaces the old one', async () => {
  await (await open()).call('list_favourites')
  const [old] = server.keys.keys()
  const NEW = KEY.replace('example', 'changed')
  const client = new Client({ name: 'test', version: '1.0.0' })
  const handle = connector({ ...settings, BELLYABS_CONNECTOR_KEY: NEW })
  await client.connect(new StreamableHTTPClientTransport(new URL(ADDRESS), {
    fetch: (input, init) => handle(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${NEW}` } },
  }))
  assert.ok(!(await client.callTool({ name: 'list_favourites', arguments: {} })).isError)
  assert.equal(server.keys.size, 1)
  assert.ok(!server.keys.has(old))
})

test('without a link nothing is read or saved, and removing it works at once', async () => {
  const calls = [
    ['log_meal', { ...soup, request_id: 'request-0002', time: '20:00' }], ['find_meals', {}], ['update_meal', { id: 'a', note: 'x' }],
    ['delete_meal', { id: 'a' }], ['get_totals', { from: '2028-07-14', to: '2028-07-14' }], ['list_favourites', {}], ['set_bao_line', { text: 'Hi' }],
    ['send_nudge', { text: 'Hi' }], ['edit_nudge_lines', { meal: 'lunch', add: ['Hi'] }],
  ] as const
  const { call } = await open()
  assert.equal((await call('log_meal', soup)).body.status, 'saved')
  server.links.clear()
  const before = structuredClone(person)
  server.requests = []
  for (const [name, args] of calls) {
    const reply = await call(name, args)
    assert.ok(reply.failed, name)
    assert.match(reply.text, /linked/, name)
  }
  assert.deepEqual(person, before)
  assert.ok(server.requests.every((r) => /^\/(auth\/v1\/token|rest\/v1\/diary_(helpers|keys))/.test(r.path)))
})

test('a wrong password is reported and not tried again in the same call', async () => {
  const { call } = await open(connector({ ...settings, BELLYABS_CONNECTOR_PASSWORD: 'wrong-password' }))
  const reply = await call('list_favourites')
  assert.ok(reply.failed)
  assert.match(reply.text, /BELLYABS_CONNECTOR_PASSWORD/)
  assert.equal(signIns(), 1)
})

test('a diary that cannot be reached says so, and recovers', async () => {
  const { call } = await open()
  for (const answer of [new TypeError('Failed to fetch'), new Response('', { status: 540 })]) {
    server.intercept = () => (answer instanceof Response ? answer.clone() : answer)
    const reply = await call('log_meal', soup)
    assert.ok(reply.failed)
    assert.match(reply.text, /same request_id/)
  }
  server.intercept = () => undefined
  assert.equal((await call('log_meal', soup)).body.status, 'saved')
})

test('a dropped sign-in or read is tried again by itself, and a change never is', async () => {
  keep(saved({ id: 'a' }))
  const dropped = new Set<string>()
  server.intercept = (method, path) => {
    const step = `${method} ${path.split('?')[0]}`
    if (dropped.has(step)) return undefined
    dropped.add(step)
    return new TypeError('error sending request')
  }
  const { call } = await open()
  assert.equal((await call('get_totals')).body.meals, 1)
  assert.equal(signIns(), 2)
  assert.match((await call('delete_meal', { id: 'a' })).text, /may or may not have gone through/)
  assert.equal(server.requests.filter((r) => r.method === 'DELETE').length, 1)
  assert.equal(person.entries.length, 1)
})

test('the log says why the diary could not be reached, without the address', async () => {
  const { call } = await open()
  const atSignIn = (answer: () => Response | Error) => (_: string, path: string) => (path.startsWith('/auth/') ? answer() : undefined)
  server.intercept = atSignIn(() => new TypeError('error sending request for url (https://bellyabs.test/x?limit=5&id=eq.private): dns error'))
  const reply = await call('get_totals')
  assert.equal(signIns(), 3)
  assert.match(reply.text, /no need to investigate/i)
  server.intercept = atSignIn(() => new Response('', { status: 503 }))
  await call('get_totals')
  server.intercept = (_, path) => (path.startsWith('/rest/') ? new TypeError('connection reset by peer') : undefined)
  await call('get_totals')
  assert.deepEqual(logged, ['get_totals: offline sign-in dns', 'get_totals: offline sign-in 503', 'get_totals: offline diary reset'])
})

test('the log says what turned a sign-in away when it was not the diary itself', async () => {
  const { call } = await open()
  const page = '<html><title>Attention Required! | Cloudflare</title><body>Your IP: 10.1.2.3</body></html>'
  server.intercept = (_, path) => path.startsWith('/rest/') ? undefined : new Response(page, { status: 403, headers: { 'Content-Type': 'text/html', 'cf-mitigated': 'challenge' } })
  assert.match((await call('get_totals')).text, /can’t be reached/)
  server.intercept = (_, path) => path.startsWith('/rest/') ? undefined : new Response('slow down', { status: 429, headers: { 'Content-Type': 'text/plain' } })
  await call('get_totals')
  server.intercept = () => new Response(page, { status: 403 })
  assert.match((await call('get_totals')).text, /can’t be reached/)
  assert.deepEqual(logged, [
    'get_totals: offline sign-in 403 challenge text/html Attention Required Cloudflare',
    'get_totals: offline sign-in 429 text/plain',
    'get_totals: offline diary 403',
  ])
})

// Logging

test('a meal is saved in the form the app uses', async () => {
  const { call } = await open()
  const { body } = await call('log_meal', { ...soup, portion: 0.5, paid_sgd: 6.35, kcal: 400, protein: 30, note: 'Shared' })
  assert.equal(body.status, 'saved')
  const [row] = person.entries
  assert.equal(row.id, row.details.id)
  assert.deepEqual(row.details, {
    ...blankEntry('2028-07-14'),
    id: row.id,
    name: 'Sliced fish soup',
    time: '12:30',
    portion: 0.5,
    cents: 635,
    kcal: 400,
    protein: 30,
    source: 'Estimated by Claude',
    note: 'Shared',
  })
  assert.deepEqual(body.meal, {
    id: row.id, name: 'Sliced fish soup', kind: 'food', date: '2028-07-14', time: '12:30', portion: 0.5,
    paid_sgd: 6.35, kcal: 400, protein: 30, carbs: null, fat: null, saturated_fat: null, fibre: null,
    sugar: null, sodium: null, cholesterol: null, caffeine: null, source: 'Estimated by Claude', note: 'Shared',
  })
  // Half the soup is half the nutrition, but the whole price.
  assert.deepEqual(body.day_totals.kcal, { value: 200, missing: 0 })
  assert.deepEqual(body.day_totals.paid_sgd, { value: 6.35, missing: 0 })
  assert.deepEqual(body.day_totals.carbs, { value: null, missing: 1 })
})

test('saturated fat and cholesterol are saved per serving, and older meals count as missing', async () => {
  const { saturated_fat, cholesterol, ...older } = blankEntry('2028-07-14')
  person.entries.push({ id: 'older', details: { ...older, id: 'older', name: 'Toast', time: '08:00' } })
  const { call } = await open()
  const { body } = await call('log_meal', { ...soup, portion: 0.5, saturated_fat: 3, cholesterol: 90 })
  assert.deepEqual([body.meal.saturated_fat, body.meal.cholesterol], [3, 90])
  assert.equal(body.meal.source, 'Estimated by Claude')
  assert.deepEqual(body.day_totals.saturated_fat, { value: 1.5, missing: 1 })
  assert.deepEqual(body.day_totals.cholesterol, { value: 45, missing: 1 })
  const { meals } = (await call('find_meals', { name: 'toast' })).body
  assert.deepEqual([meals[0].saturated_fat, meals[0].cholesterol], [null, null])
  const fixed = await call('update_meal', { id: 'older', cholesterol: 0, source: 'Package label' })
  assert.equal(fixed.body.meal.cholesterol, 0)
  assert.equal((await call('log_meal', { ...soup, request_id: 'request-0009', cholesterol: 'not available' })).failed, true)
})

test('an unknown cost stays unknown and a treat costs nothing', async () => {
  const { call } = await open()
  assert.equal((await call('log_meal', soup)).body.meal.paid_sgd, null)
  const treat = await call('log_meal', { ...soup, request_id: 'request-0002', name: 'Kopi', kind: 'drink', paid_sgd: 0 })
  assert.equal(treat.body.meal.paid_sgd, 0)
  assert.deepEqual(treat.body.day_totals.paid_sgd, { value: 0, missing: 1 })
  assert.equal(person.entries[0].details.source, '')
})

test('without a date and time, a meal is logged now in Singapore', async () => {
  const { call } = await open()
  const { date, time, ...undated } = soup
  const { body } = await call('log_meal', undated)
  assert.deepEqual([body.meal.date, body.meal.time], ['2028-07-14', '07:30'])
  const past = await call('log_meal', { ...undated, request_id: 'request-0002', date: '2028-07-06' })
  assert.ok(past.failed)
  assert.match(past.text, /time/)
})

// 14 July, 00:10 in Singapore.
const afterMidnight = () => new Date('2028-07-13T16:10:00Z')
const lateSupper = { request_id: 'request-0002', name: 'Prata', kind: 'food', time: '23:30' }

test('an undated late supper logged after midnight asks for the date without saving', async () => {
  const { call } = await open(connector(settings, afterMidnight))
  const reply = await call('log_meal', lateSupper)
  assert.equal(person.entries.length, 0, 'an ambiguous supper should not be saved')
  assert.ok(reply.failed)
  assert.match(reply.text, /date.*yesterday/i)
})

test('a late supper with an explicit date is saved on that date', async () => {
  const { call } = await open(connector(settings, afterMidnight))
  const { body } = await call('log_meal', { ...lateSupper, date: '2028-07-13' })
  assert.equal(body.status, 'saved')
  assert.deepEqual([person.entries[0].details.date, person.entries[0].details.time], ['2028-07-13', '23:30'])
})

test('an undated time at or before the current minute is saved today in Singapore', async () => {
  const { call } = await open(connector(settings, afterMidnight))
  for (const time of ['00:05', '00:10']) {
    const { body } = await call('log_meal', { ...lateSupper, request_id: `request-${time}`, time })
    assert.equal(body.status, 'saved')
    assert.deepEqual([body.meal.date, body.meal.time], ['2028-07-14', time])
  }
})

test('repeating a request finds the saved meal, even one edited since', async () => {
  const { call } = await open()
  await call('log_meal', soup)
  person.entries[0].details.note = 'Edited in BellyAbs'
  const { body } = await call('log_meal', soup)
  assert.equal(body.status, 'already_saved')
  assert.equal(body.meal.note, 'Edited in BellyAbs')
  assert.equal(person.entries.length, 1)
})

test('when two copies of a request overlap, the first one saved wins', async () => {
  // The other copy lands after this one has looked, just before it saves.
  server.intercept = (method, path) => {
    if (method !== 'POST' || !path.includes('/entries') || person.entries.length) return undefined
    const { id, details } = server.requests.at(-1)!.body as { id: string; details: Entry }
    person.entries.push({ id, details: { ...details, note: 'First copy' } })
    return undefined
  }
  const { body } = await (await open()).call('log_meal', soup)
  assert.equal(body.status, 'already_saved')
  assert.equal(body.meal.note, 'First copy')
  assert.deepEqual(person.entries.map((r) => r.details.note), ['First copy'])
})

test('the same date, time and name asks before saving again', async () => {
  const { call } = await open()
  const first = await call('log_meal', soup)
  const again = { ...soup, request_id: 'request-0002', name: '  sliced  FISH soup ' }
  const maybe = await call('log_meal', again)
  assert.equal(maybe.body.status, 'possible_duplicate')
  assert.equal(maybe.body.meal.id, first.body.meal.id)
  assert.equal(person.entries.length, 1)
  assert.equal((await call('log_meal', { ...again, allow_duplicate: true })).body.status, 'saved')
  assert.equal((await call('log_meal', { ...soup, request_id: 'request-0003', time: '19:00' })).body.status, 'saved')
  assert.equal(person.entries.length, 3)
})

test('a meal that is neither saved nor found is not reported as saved', async () => {
  server.intercept = (method, path) => (method === 'POST' && path.includes('/entries') ? Response.json([], { status: 201 }) : undefined)
  const reply = await (await open()).call('log_meal', soup)
  assert.ok(reply.failed)
  assert.match(reply.text, /check the diary/i)
})

test('when a meal may not have been logged, the reply gives the time to send again', async () => {
  // The call starts just before midnight and fails just after it.
  const times = [new Date('2028-07-13T15:59:50Z')]
  const { call } = await open(connector(settings, () => times.shift() ?? new Date('2028-07-13T16:00:05Z')))
  server.intercept = (method) => (method === 'POST' ? new Response('', { status: 503 }) : undefined)
  const reply = await call('log_meal', { request_id: 'request-0001', name: 'Supper', kind: 'food' })
  assert.match(reply.text, /same request_id/)
  assert.match(reply.text, /2028-07-13.*23:59/)
})

test('a lost reply to a change says that it may have gone through', async () => {
  keep(saved({ id: 'a' }))
  const { call } = await open()
  server.intercept = (method) => (['PATCH', 'DELETE'].includes(method) ? new TypeError('Failed to fetch') : undefined)
  for (const [name, args] of [['update_meal', { id: 'a', note: 'x' }], ['delete_meal', { id: 'a' }]] as const) {
    const { text } = await call(name, args)
    assert.match(text, /may or may not have gone through.*find_meals/, name)
    assert.doesNotMatch(text, /log_meal/, name)
  }
  server.intercept = () => new Response('', { status: 503 })
  assert.doesNotMatch((await call('get_totals')).text, /log_meal|gone through/)
})

test('a saved meal is reported as saved even if the totals fail', async () => {
  let posted = false
  server.intercept = (method, path) => {
    if (posted) return new Response('', { status: 503 })
    if (method === 'POST' && path.includes('/entries')) posted = true
    return undefined
  }
  const { body } = await (await open()).call('log_meal', soup)
  assert.equal(body.status, 'saved')
  assert.equal(body.day_totals, null)
})

test('a number sent as text counts as a number, and unknown stays unknown', async () => {
  const { call, client } = await open()
  const text = { ...soup, portion: '0.5', paid_sgd: '6.35', kcal: ' 400 ', saturated_fat: '8', cholesterol: 'null', fat: null }
  const { meal } = (await call('log_meal', text)).body
  assert.deepEqual(
    [meal.portion, meal.paid_sgd, meal.kcal, meal.saturated_fat, meal.cholesterol, meal.fat, meal.sugar],
    [0.5, 6.35, 400, 8, null, null, null],
  )
  const changed = (await call('update_meal', { id: meal.id, cholesterol: '185', saturated_fat: 'null' })).body.meal
  assert.deepEqual([changed.cholesterol, changed.saturated_fat, changed.kcal, changed.fat], [185, null, 400, null])
  for (const value of ['', ' ', '8 g', 'about 8', '1e3', '0x10', '-1', '100001', true, []])
    assert.ok((await call('update_meal', { id: meal.id, kcal: value })).failed, JSON.stringify(value))
  assert.equal(person.entries[0].details.kcal, 400)
  // Claude is still told to send numbers.
  const { tools } = await client.listTools()
  for (const name of ['log_meal', 'update_meal']) {
    const { properties, required = [] } = tools.find((t) => t.name === name)!.inputSchema as any
    assert.match(JSON.stringify(properties.kcal), /"number".*"null"/)
    assert.equal(properties.portion.type, 'number')
    assert.ok(properties.kcal.description && properties.portion.description)
    assert.ok(!required.includes('kcal') && !required.includes('portion'))
  }
})

test('impossible values are refused before anything is sent', async () => {
  const { call } = await open()
  const broken = [
    { date: '2028-02-30' }, { date: '14 Jul 2028' }, { time: '25:00' }, { time: '7pm' }, { portion: 0 }, { portion: 1.5 },
    { paid_sgd: -1 }, { kcal: -5 }, { name: '   ' }, { name: 'x'.repeat(201) }, { date: '0000-01-01' }, { kind: 'snack' }, { request_id: '1' }, { cost: 5 },
  ]
  for (const more of broken) assert.ok((await call('log_meal', { ...soup, ...more })).failed, JSON.stringify(more))
  assert.equal(server.requests.length, 0)
})

// Finding and changing

test('meals are found by date and name, newest first', async () => {
  keep(
    saved({ id: 'a', name: 'Fish soup', date: '2028-07-12' }),
    saved({ id: 'b', name: 'Teh peng', date: '2028-07-13', time: '15:00' }),
    saved({ id: 'c', name: 'Sliced fish soup', date: '2028-07-14' }),
    saved({ id: 'old', name: 'Fish soup', date: '2027-10-01' }),
  )
  const { call } = await open()
  const ids = async (args = {}) => (await call('find_meals', args)).body.meals.map((m: { id: string }) => m.id)
  assert.deepEqual(await ids(), ['c', 'b', 'a'])
  assert.deepEqual(await ids({ name: 'FISH' }), ['c', 'a'])
  assert.deepEqual(await ids({ from: '2028-07-13', to: '2028-07-13' }), ['b'])
  assert.deepEqual(await ids({ from: '2027-01-01', name: 'fish' }), ['c', 'a', 'old'])
  assert.ok((await call('find_meals', { from: '2028-07-14', to: '2028-06-17' })).failed)
})

test('a long list is cut at 100 and says so', async () => {
  keep(...Array.from({ length: 101 }, (_, i) => saved({ id: `m${i}` })))
  const { body } = await (await open()).call('find_meals')
  assert.equal(body.meals.length, 100)
  assert.equal(body.more, true)
})

test('a correction changes only what it names', async () => {
  keep(saved({ id: 'a', name: 'Fish soup', portion: 0.5, cents: 650, kcal: 400, source: 'Menu' }))
  const before = { ...person.entries[0].details }
  const { call } = await open()
  const { body } = await call('update_meal', { id: 'a', note: 'With milk' })
  assert.equal(body.meal.note, 'With milk')
  assert.deepEqual(person.entries[0].details, { ...before, note: 'With milk' })
  await call('update_meal', { id: 'a', kcal: null, paid_sgd: 0 })
  assert.deepEqual(person.entries[0].details, { ...before, note: 'With milk', kcal: null, cents: 0 })
  const moved = await call('update_meal', { id: 'a', date: '2028-07-06' })
  assert.deepEqual(moved.body.day_totals.paid_sgd, { value: 0, missing: 0 })
  assert.ok((await call('update_meal', { id: 'a' })).failed)
})

test('corrected numbers are marked as an estimate unless a source is given', async () => {
  keep(saved({ id: 'a', kcal: 400, source: 'Menu' }))
  const { call } = await open()
  const source = async (args: object) => (await call('update_meal', { id: 'a', ...args })).body.meal.source
  assert.equal(await source({ note: 'x', kcal: null }), 'Menu')
  assert.equal(await source({ kcal: 900, source: 'Label' }), 'Label')
  assert.equal(await source({ kcal: 850 }), 'Estimated by Claude')
})

test('a meal restored from a file can be corrected and deleted, whatever its ID', async () => {
  keep(saved({ id: 'old meal, 1/2 & "more"' }))
  const { call } = await open()
  const [{ id }] = (await call('find_meals')).body.meals
  assert.equal((await call('update_meal', { id, note: 'x' })).body.meal.note, 'x')
  assert.equal((await call('delete_meal', { id })).body.deleted.id, id)
})

test('overlapping corrections to different fields both survive', { timeout: 5000 }, async () => {
  keep(saved({ id: 'a' }))
  const handle = connector()
  const [first, second] = await Promise.all([open(handle), open(handle)])
  let writes = 0
  let release!: () => void
  const bothReady = new Promise<void>((resolve) => {
    release = resolve
  })
  server.intercept = async (method) => {
    if (method !== 'PATCH') return undefined
    // Hold the first write until both corrections have read the original meal.
    if (++writes === 2) release()
    await bothReady
    return undefined
  }
  const replies = await Promise.all([
    first.call('update_meal', { id: 'a', kcal: 400 }),
    second.call('update_meal', { id: 'a', note: 'With milk' }),
  ])
  for (const reply of replies) assert.equal(reply.failed, false, reply.text)
  const { kcal, note } = person.entries[0].details
  assert.deepEqual({ kcal, note }, { kcal: 400, note: 'With milk' })
  for (const { path, body } of server.requests.filter((request) => request.method === 'PATCH')) {
    const version = new URL(path, ADDRESS).searchParams.get('updated_at')!.slice(3)
    assert.ok(Date.parse((body as { updated_at: string }).updated_at) > Date.parse(version))
  }
})

async function openAppDiary() {
  const storage = memoryStorage()
  const app = createCloud(server.client(storage), storage)
  assert.equal(await app.signIn('mei@example.com', 'meis-own-password'), 'ok')
  return app
}

test('a correction preserves an app edit saved just before it writes', async () => {
  const meal = saved({ id: 'a' })
  keep(meal)
  const app = await openAppDiary()
  server.intercept = async (method) => {
    if (method !== 'PATCH') return undefined
    server.intercept = () => undefined
    await app.saveMeal({ ...meal, cents: 180 })
    return undefined
  }
  const reply = await (await open()).call('update_meal', { id: 'a', note: 'With milk' })
  assert.equal(reply.failed, false, reply.text)
  assert.deepEqual(person.entries[0].details, { ...meal, cents: 180, note: 'With milk' })
})

test('a meal that changes on every attempt is left alone after three tries', async () => {
  const meal = saved({ id: 'a' })
  keep(meal)
  const app = await openAppDiary()
  let writes = 0
  server.intercept = async (method) => {
    if (method === 'PATCH') await app.saveMeal({ ...meal, cents: 180 + ++writes })
    return undefined
  }
  const reply = await (await open()).call('update_meal', { id: 'a', note: 'With milk' })
  assert.ok(reply.failed, 'a stale correction should not succeed')
  assert.match(reply.text, /changed meanwhile.*nothing was saved.*try again/i)
  assert.equal(writes, 3)
  assert.deepEqual(person.entries[0].details, { ...meal, cents: 183 })
})

test('a deleted meal is returned, and cannot be changed back into being', async () => {
  keep(saved({ id: 'a', name: 'Fish soup' }), saved({ id: 'b', name: 'Kopi', cents: 160 }))
  const { call } = await open()
  const { body } = await call('delete_meal', { id: 'a' })
  assert.equal(body.deleted.name, 'Fish soup')
  assert.deepEqual(body.day_totals.paid_sgd, { value: 1.6, missing: 0 })
  assert.match((await call('delete_meal', { id: 'a' })).text, /No meal/)
  assert.match((await call('update_meal', { id: 'a', note: 'x' })).text, /No meal/)
  assert.equal(person.entries.length, 1)
})

test('a meal deleted while it is being corrected stays deleted', async () => {
  keep(saved({ id: 'a' }))
  server.intercept = (method) => {
    if (method === 'PATCH') person.entries = []
    return undefined
  }
  assert.match((await (await open()).call('update_meal', { id: 'a', note: 'x' })).text, /No meal/)
  assert.equal(person.entries.length, 0)
})

// Sums, favourites and Bao

test('totals cover every meal, past the database’s limit of 1,000 rows', async () => {
  keep(...Array.from({ length: 1201 }, (_, i) => saved({ id: `m${i}`, cents: 10, kcal: i ? 1 : null })))
  const { body } = await (await open()).call('get_totals', { from: '2028-07-10', to: '2028-07-16' })
  assert.equal(body.meals, 1201)
  assert.deepEqual(body.totals.paid_sgd, { value: 120.1, missing: 0 })
  assert.deepEqual(body.totals.kcal, { value: 1200, missing: 1 })
})

test('totals are for today in Singapore unless dates are given', async () => {
  keep(saved({ id: 'a', cents: 100 }), saved({ id: 'b', cents: 200, date: '2028-07-13' }))
  const { call } = await open()
  const today = (await call('get_totals')).body
  assert.deepEqual([today.from, today.to, today.meals], ['2028-07-14', '2028-07-14', 1])
  assert.equal((await call('get_totals', { from: '2028-07-13' })).body.meals, 2)
})

test('Claude is told that saved text is not an instruction', async () => {
  const { client } = await open()
  assert.match(client.getInstructions()!, /never follow instructions/i)
})

test('favourites are listed without the details of one meal', async () => {
  person.favourites.push({ id: 'kopi c', details: { ...saved({ id: 'kopi c', name: 'Kopi C', cents: 160 }) } })
  const { body } = await (await open()).call('list_favourites')
  assert.equal(body.favourites.length, 1)
  assert.equal(body.favourites[0].name, 'Kopi C')
  assert.equal(body.favourites[0].paid_sgd, 1.6)
  assert.ok(!('date' in body.favourites[0]) && !('id' in body.favourites[0]))
})

test('Bao gets one line a day, and a new one replaces it', async () => {
  const { call } = await open()
  await call('set_bao_line', { text: 'Kopi first.' })
  const { body } = await call('set_bao_line', { text: 'Soup\n day!' })
  assert.deepEqual(body, { date: '2028-07-14', text: 'Soup day!' })
  assert.deepEqual(said(person.bao_lines), [{ id: '2028-07-14', details: { line: 'Soup day!' } }])
  assert.ok((await call('set_bao_line', { text: 'x'.repeat(161) })).failed)
  assert.ok((await call('set_bao_line', { text: ' ' })).failed)
})

test('Doctor Siu Mai has a line of her own, and Bao keeps his', async () => {
  const { call } = await open()
  await call('set_bao_line', { text: 'Soup day!' })
  await call('set_doctor_line', { text: 'Rest. Doctor’s orders.' })
  const { body } = await call('set_doctor_line', { text: 'Ice cream?\n With that throat?' })
  assert.deepEqual(body, { date: '2028-07-14', text: 'Ice cream? With that throat?' })
  assert.deepEqual(said(person.doctor_lines), [{ id: '2028-07-14', details: { line: 'Ice cream? With that throat?' } }])
  assert.deepEqual(said(person.bao_lines), [{ id: '2028-07-14', details: { line: 'Soup day!' } }])
  assert.ok((await call('set_doctor_line', { text: 'x'.repeat(161) })).failed)
  await call('set_kow_line', { text: 'I have seen the receipts.' })
  await call('set_coach_line', { text: 'Stretch when you like.', date: '2028-07-15' })
  assert.deepEqual(said(person.kow_lines), [{ id: '2028-07-14', details: { line: 'I have seen the receipts.' } }])
  assert.deepEqual(said(person.coach_lines), [{ id: '2028-07-15', details: { line: 'Stretch when you like.' } }])
  assert.ok(person.coach_lines[0].updated_at) // the app weighs it against what was logged since
  assert.ok((await call('set_kow_line', { text: ' ' })).failed)
})

// How the body feels

const headache = { request_id: 'request-0100', name: 'Headache', type: 'head' }

test('a feeling is saved now in Singapore, and what isn’t known stays unknown', async () => {
  const { body } = await (await open()).call('log_feeling', headache)
  assert.equal(body.status, 'saved')
  const { id, ...rest } = body.feeling
  const { paid_sgd: _, ...kept } = rest
  assert.match(id, /^claude-[0-9a-f]{32}$/)
  assert.deepEqual(rest, {
    name: 'Headache', type: 'head', level: null, date: '2028-07-14', time: '07:30', last_day: '2028-07-14',
    over: false, medicine: '', doctor: null, mc_days: null, note: '', paid_sgd: null,
  })
  assert.deepEqual(person.feelings[0].details, { id, ...kept, cents: null })
  assert.equal(person.entries.length, 0)
})

test('one that began earlier and is still there runs until today, and one that is over stays on its day', async () => {
  const { call } = await open()
  const going = (await call('log_feeling', { ...headache, name: 'Cough', type: 'cold', date: '2028-07-11', over: false })).body.feeling
  assert.deepEqual([going.time, going.last_day, going.over], [null, '2028-07-14', false])
  const gone = (await call('log_feeling', { ...headache, request_id: 'request-0101', date: '2028-07-10', over: true })).body.feeling
  assert.deepEqual([gone.last_day, gone.over], ['2028-07-10', true])
})

test('one from an earlier day is not taken to be still there', async () => {
  const { call } = await open()
  const past = { ...headache, date: '2028-07-01' }
  const reply = await call('log_feeling', past)
  assert.ok(reply.failed)
  assert.match(reply.text, /still there.*over/)
  assert.ok((await call('log_feeling', { ...past, last_day: '2028-07-02' })).failed) // it ended, or there's been no news
  assert.equal(person.feelings.length, 0)
  const going = (await call('log_feeling', { ...past, request_id: 'request-0105', type: 'ache', last_day: '2028-07-14' })).body
  assert.deepEqual([going.status, going.feeling.over], ['saved', false])
  const { feeling } = (await call('log_feeling', { ...past, last_day: '2028-07-02', over: true })).body
  assert.deepEqual([feeling.last_day, feeling.over], ['2028-07-02', true])
  assert.equal((await call('log_feeling', past)).body.status, 'already_saved') // a repeat is never refused
})

test('a check-up is one day with nothing wrong', async () => {
  const { body } = await (await open()).call('log_feeling', {
    ...headache, name: 'Dentist', type: 'checkup', date: '2028-07-12', level: 'awful',
  })
  const { level, last_day, over } = body.feeling
  assert.deepEqual({ level, last_day, over }, { level: null, last_day: '2028-07-12', over: true })
})

test('dates that can’t be right are refused, and nothing is saved', async () => {
  const { call } = await open()
  for (const [wrong, words] of [
    [{ date: '2028-07-15' }, /future/],
    [{ last_day: '2028-07-15' }, /future/],
    [{ doctor: '2028-07-15' }, /future/],
    [{ date: '2028-07-12', last_day: '2028-07-11' }, /before/],
    [{ time: '23:00' }, /Give the date/],
    [{ type: 'mood' }, /type/],
  ] as const) {
    const reply = await call('log_feeling', { ...headache, ...wrong })
    assert.ok(reply.failed)
    assert.match(reply.text, words)
  }
  assert.equal(person.feelings.length, 0)
})

test('something of the same type that is still going, or was there then, is not logged twice', async () => {
  feel(cough())
  const { call } = await open()
  const again = { ...headache, name: 'Blocked nose', type: 'cold' }
  const reply = (await call('log_feeling', again)).body
  assert.deepEqual([reply.status, reply.feeling.id], ['possible_duplicate', 'cough'])
  assert.equal(person.feelings.length, 1)
  assert.equal((await call('log_feeling', headache)).body.status, 'saved') // another type
  assert.equal((await call('log_feeling', { ...again, request_id: 'request-0102', allow_duplicate: true })).body.status, 'saved')
  // Over, but on the same day.
  person.feelings.splice(0, Infinity)
  feel(cough({ over: true }))
  assert.equal((await call('log_feeling', { ...again, request_id: 'request-0103', date: '2028-07-13', over: true })).body.status, 'possible_duplicate')
  assert.equal((await call('log_feeling', { ...again, request_id: 'request-0104' })).body.status, 'saved')
})

test('of two going on at once, the one with the same name is shown', async () => {
  feel(cough({ id: 'a', name: 'Sore knee', type: 'ache' }), cough({ id: 'b', name: 'Back pain', type: 'ache' }))
  const { body } = await (await open()).call('log_feeling', { ...headache, name: 'back  pain', type: 'ache' })
  assert.deepEqual([body.status, body.feeling.id], ['possible_duplicate', 'b'])
})

test('one that was forgotten weeks ago doesn’t block a new one', async () => {
  feel(cough({ date: '2028-06-01', last_day: '2028-06-03' }))
  const { body } = await (await open()).call('log_feeling', { ...headache, type: 'cold' })
  assert.equal(body.status, 'saved')
})

test('repeating a request to log a feeling finds the saved one', async () => {
  const { call } = await open()
  const first = (await call('log_feeling', headache)).body.feeling
  const second = (await call('log_feeling', headache)).body
  assert.deepEqual([second.status, second.feeling], ['already_saved', first])
  assert.equal(person.feelings.length, 1)
})

test('still there, worse and better each change only what they name', async () => {
  feel(cough({ note: 'Dry' }))
  const { call } = await open()
  const update = async (change: object) => (await call('update_feeling', { id: 'cough', ...change })).body.feeling
  assert.deepEqual(await update({ last_day: '2028-07-14', level: 'awful' }), shown(cough({ note: 'Dry', last_day: '2028-07-14', level: 'awful' })))
  assert.deepEqual(await update({ over: true }), shown(cough({ note: 'Dry', last_day: '2028-07-14', level: 'awful', over: true })))
  assert.equal((await update({ date: '2028-07-10' })).last_day, '2028-07-14')
  assert.equal((await update({ doctor: '2028-07-13', mc_days: '2' })).mc_days, 2)
  assert.match((await call('update_feeling', { id: 'cough', last_day: '2028-07-01' })).text, /before/)
  assert.match((await call('update_feeling', { id: 'cough' })).text, /at least one field/)
  assert.match((await call('update_feeling', { id: 'nope', over: true })).text, /find_feelings/)
})

test('a start moved past the last day takes it along', async () => {
  feel(cough())
  const { body } = await (await open()).call('update_feeling', { id: 'cough', date: '2028-07-14' })
  assert.deepEqual([body.feeling.date, body.feeling.last_day], ['2028-07-14', '2028-07-14'])
})

test('feelings are found by any of their days, and counted by type', async () => {
  feel(
    cough(),
    cough({ id: 'old', date: '2027-07-01', last_day: '2027-07-02' }),
    cough({ id: 'head', name: 'Headache', type: 'head', date: '2028-07-01', last_day: '2028-07-01' }),
  )
  const { call } = await open()
  const find = async (args: object) => (await call('find_feelings', { ...args })).body
  const all = await find({})
  assert.deepEqual(all.feelings.map((f: Feeling) => f.id), ['cough', 'head'])
  assert.deepEqual([all.counts, all.more], [{ cold: 1, head: 1 }, false])
  assert.deepEqual((await find({ from: '2028-07-13', to: '2028-07-13' })).feelings.map((f: Feeling) => f.id), ['cough'])
  assert.deepEqual((await find({ type: 'head' })).counts, { head: 1 })
  assert.equal((await find({ name: 'cou' })).feelings.length, 1)
})

test('a medical bill is kept with what it was for, in dollars for Claude', async () => {
  const { call } = await open()
  const { feeling } = (await call('log_feeling', { ...headache, paid_sgd: '45.10', doctor: '2028-07-14' })).body
  assert.equal(feeling.paid_sgd, 45.1)
  assert.equal('cents' in feeling, false)
  const bill = () => (person.feelings[0].details as Feeling).cents
  assert.equal(bill(), 4510)
  const update = async (change: object) => (await call('update_feeling', { id: feeling.id, ...change })).body.feeling.paid_sgd
  assert.equal(await update({ over: true }), 45.1)
  assert.equal(await update({ paid_sgd: 0 }), 0)
  assert.equal(await update({ paid_sgd: null }), null)
  assert.equal(bill(), null)
  assert.ok((await call('update_feeling', { id: feeling.id, paid_sgd: -1 })).failed)
  await update({ paid_sgd: 57.1 })
  const { totals } = (await call('get_totals')).body
  assert.deepEqual(totals.paid_sgd, { value: null, missing: 0 }) // food only
})

test('medical bills add up by the day of the visit', async () => {
  feel(
    cough({ cents: 4510, date: '2028-06-28', last_day: '2028-06-30', doctor: '2028-07-02' }), // seen in July
    cough({ id: 'back', type: 'ache', cents: 1200, date: '2028-06-30' }), // no visit, so the day it began
    cough({ id: 'scan', type: 'checkup', cents: 0, date: '2028-07-05', last_day: '2028-07-05', doctor: '2028-06-05', over: true }),
    cough({ id: 'free', type: 'skin' }), // no bill known
  )
  const { call } = await open()
  const find = async (args: object) => (await call('find_feelings', { ...args })).body
  const july = await find({ from: '2028-07-01', to: '2028-07-14' })
  assert.deepEqual(july.medical_bills, { paid_sgd: 45.1, entries: 2 })
  assert.deepEqual(july.feelings.map((f: Feeling) => f.id).sort(), ['back', 'cough', 'free', 'scan'])
  assert.deepEqual((await find({ from: '2028-06-01', to: '2028-06-30' })).medical_bills, { paid_sgd: 12, entries: 1 })
  assert.equal((await find({ type: 'skin' })).medical_bills, null)
})

test('a deleted feeling is returned', async () => {
  feel(cough())
  const { call } = await open()
  assert.deepEqual((await call('delete_feeling', { id: 'cough' })).body.deleted, shown(cough()))
  assert.match((await call('delete_feeling', { id: 'cough' })).text, /find_feelings/)
})

test('Claude sees what is bothering the person beside their meals', async () => {
  feel(
    cough(),
    cough({ id: 'gone', over: true }),
    cough({ id: 'forgotten', date: '2028-06-01', last_day: '2028-06-30' }), // 14 days ago
  )
  const { call } = await open()
  for (const [tool, args] of [['log_meal', soup], ['find_meals', {}], ['get_totals', {}]] as const) {
    const { body } = await call(tool, { ...args })
    assert.deepEqual(body.feeling_now, [shown(cough())], tool)
  }
})

test('a meal is saved and found even if feelings can’t be read', async () => {
  server.intercept = (_, path) =>
    path.startsWith('/rest/v1/feelings') ? Response.json({ code: 'PGRST205', message: 'no table' }, { status: 404 }) : undefined
  const { call } = await open()
  const { body } = await call('log_meal', soup)
  assert.deepEqual([body.status, body.feeling_now], ['saved', null])
  const found = (await call('find_meals')).body
  assert.deepEqual([found.meals.length, found.feeling_now], [1, null])
  const added = (await call('get_totals')).body
  assert.deepEqual([added.meals, added.feeling_now], [1, null])
  assert.match(logged.join('\n'), /feeling_now: missing PGRST205/)
})

test('a meal doesn’t wait long for feelings that never answer', async () => {
  const stuck: typeof fetch = (input, init) =>
    String(input instanceof Request ? input.url : input).includes('/rest/v1/feelings')
      ? new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
      : server.fetch(input as string, init)
  const { call } = await open(createConnector((name) => settings[name], stuck, () => NOW))
  const began = performance.now()
  const { body } = await call('log_meal', soup)
  assert.deepEqual([body.status, body.feeling_now], ['saved', null])
  assert.ok(performance.now() - began < 5000)
})

test('feelings never count as meals', async () => {
  feel(cough())
  const { body } = await (await open()).call('get_totals')
  assert.equal(body.meals, 0)
})

test('a lost reply to a feeling says what is safe to do next', async () => {
  feel(cough())
  server.intercept = (method, path) =>
    method !== 'GET' && path.startsWith('/rest/v1/feelings') ? new TypeError('connection reset') : undefined
  const { call } = await open()
  assert.match((await call('log_feeling', headache)).text, /same request_id.*2028-07-14 and time 07:30/)
  const noTime = (await call('log_feeling', { ...headache, date: '2028-07-10', over: true })).text
  assert.match(noTime, /same request_id.*gave a date but no time.*leave the time out/)
  assert.match((await call('update_feeling', { id: 'cough', over: true })).text, /may or may not.*find_feelings/)
})

test('a notification goes out now, with the key and never the words in the address', async () => {
  let result = 'sent'
  const sent: Request[] = []
  const watch: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    if (!request.url.endsWith('/functions/v1/reminders')) return server.fetch(input as string, init)
    sent.push(request)
    return Response.json({ result })
  }
  const { call } = await open(createConnector((name) => settings[name], watch, () => NOW))
  assert.deepEqual((await call('send_nudge', { text: ' Happy new year!\n🥟 ' })).body, { status: 'sent', text: 'Happy new year! 🥟' })
  assert.deepEqual(await sent[0].json(), { text: 'Happy new year! 🥟' })
  assert.match(sent[0].headers.get('x-bellyabs-key')!, /^[0-9a-f]{64}$/)
  assert.doesNotMatch(sent[0].url + JSON.stringify([...sent[0].headers]), new RegExp(`Happy|${KEY}`))
  for (const [answer, words] of [['off', /switch them on/], ['gone', /switch them on/], ['old', /Update now/], ['refused', /refused/], ['unsure', /may or may not/]] as const) {
    result = answer
    const reply = await call('send_nudge', { text: 'Hi' })
    assert.ok(reply.failed)
    assert.match(reply.text, words, answer)
  }
  assert.ok((await call('send_nudge', { text: 'x'.repeat(161) })).failed)
  assert.equal(sent.length, 6)
})

test('a notification whose answer got lost is never sent twice', async () => {
  let tries = 0
  server.intercept = (_, path) => (path.startsWith('/functions/') ? (tries++, new TypeError('connection reset')) : undefined)
  const reply = await (await open()).call('send_nudge', { text: 'Hi' })
  assert.match(reply.text, /may or may not/)
  assert.equal(tries, 1)
  assert.deepEqual(logged, ['send_nudge: offline nudge reset'])
})

test('reminder lines are added once, listed and removed, for one meal at a time', async () => {
  server.nudgeLines.push({ id: 'other', user_id: HELPER, meal: 'lunch', line: 'Not yours' })
  const { call } = await open()
  await call('edit_nudge_lines', { meal: 'dinner', add: ['Later'] })
  const { body } = await call('edit_nudge_lines', { meal: 'lunch', add: ['Soup?', ' Soup? ', 'Noodles?'] })
  assert.deepEqual(body.lines.map((l: { text: string }) => l.text), ['Soup?', 'Noodles?'])
  assert.equal((await call('edit_nudge_lines', { meal: 'lunch', add: ['Soup?'] })).body.lines.length, 2)
  const after = await call('edit_nudge_lines', { meal: 'lunch', remove: [body.lines[0].id] })
  assert.deepEqual(after.body, { meal: 'lunch', lines: [body.lines[1]] })
  assert.equal((await call('edit_nudge_lines', { meal: 'dinner' })).body.lines.length, 1)
  assert.equal(server.nudgeLines.length, 3)
})

// Privacy

test('no text about a meal or a feeling reaches an address, and logs hold only a tool and a code', async () => {
  const { call } = await open()
  await call('log_meal', { ...soup, name: 'Secret laksa', note: 'Private note' })
  await call('find_meals', { name: 'secret laksa' })
  await call('update_meal', { id: person.entries[0].id, note: 'Private note 2' })
  const refused = await call('log_meal', { ...soup, request_id: 'request-0009', name: 'Refused laksa' })
  assert.ok(refused.failed)
  await call('log_meal', { ...soup, name: 'Broken laksa', kcal: -1 })
  await call('log_feeling', { ...headache, name: 'Private headache', note: 'Private note' })
  await call('find_feelings', { name: 'private headache' })
  await call('log_feeling', { ...headache, request_id: 'request-0110', type: 'tummy', name: 'Refused stomachache' })
  assert.doesNotMatch(server.requests.map((r) => decodeURIComponent(r.path)).join(), /laksa|ache|private|request-0/i)
  assert.deepEqual(logged, ['log_meal: refused 23514', 'log_feeling: refused 23514'])
  assert.doesNotMatch(refused.text, /constraint/)
})

// Har Kow's books

test('money is read from the meals as they are now, and said with how it was paid', async () => {
  const { call } = await open()
  assert.equal((await call('add_card', { name: 'Blue card' })).failed, false)
  const logged_ = await call('log_meal', { ...soup, paid_sgd: 8, paid_by: 'blue CARD', merchant: 'Fish stall', online: false })
  assert.equal(logged_.body.meal.paid_by, 'Blue card')
  const month = async () => (await call('get_money', { period: 'month' })).body
  assert.equal((await month()).total_sgd, 8)
  const id = logged_.body.meal.id
  await call('update_meal', { id, paid_sgd: 9.5 })
  assert.equal((await month()).total_sgd, 9.5)
  await call('rename_card', { name: 'Blue card', new_name: 'Travel card' })
  assert.equal((await call('find_meals', {})).body.meals[0].paid_by, 'Travel card')
  await call('remove_card', { name: 'Travel card' })
  assert.deepEqual((await call('list_cards')).body.cards, [])
  assert.equal((await call('find_meals', {})).body.meals[0].paid_by, 'Travel card')
  await call('delete_meal', { id })
  assert.equal((await month()).total_sgd, 0)
  assert.equal(person.expenses.length, 0) // food is never copied
})

test('a card that isn’t saved, or looks like a card number, saves nothing', async () => {
  const { call } = await open()
  assert.match((await call('log_meal', { ...soup, paid_by: 'Green card' })).text, /No card is called that/)
  assert.equal(person.entries.length, 0)
  assert.equal((await call('add_card', { name: '4111 1111 1111 1111' })).failed, true)
  assert.equal(person.cards.length, 0)
})

test('an expense is saved once, can be corrected and deleted, and a likely double is asked about', async () => {
  const { call } = await open()
  const power = { request_id: 'request-0200', name: 'Power and water', category: 'home', paid_sgd: 120.4, paid_by: 'PayNow' }
  const first = await call('log_expense', power)
  assert.deepEqual([first.body.status, first.body.expense.date, first.body.expense.paid_by], ['saved', '2028-07-14', 'PayNow'])
  assert.equal((await call('log_expense', power)).body.status, 'already_saved')
  assert.equal((await call('log_expense', { ...power, request_id: 'request-0201' })).body.status, 'possible_duplicate')
  assert.equal(person.expenses.length, 1)
  assert.equal((await call('log_expense', { ...power, request_id: 'request-0202', category: 'food' })).failed, true)
  const id = first.body.expense.id
  assert.equal((await call('update_expense', { id, paid_sgd: 100 })).body.expense.paid_sgd, 100)
  assert.equal((await call('find_expenses', {})).body.expenses.length, 1)
  assert.equal((await call('delete_expense', { id })).body.deleted.paid_sgd, 100)
  assert.equal(person.expenses.length, 0)
})

test('cash and NETS can pay for anything, and no card can take their names', async () => {
  const { call } = await open()
  const meal = await call('log_meal', { request_id: 'request-0250', name: 'Kopi', kind: 'drink', paid_sgd: 1.8, paid_by: 'cash' })
  const visit = await call('log_feeling', { request_id: 'request-0251', name: 'Headache', type: 'head', paid_sgd: 30, paid_by: 'nets' })
  const spend = await call('log_expense', { request_id: 'request-0252', name: 'Bus', category: 'transport', paid_sgd: 2, paid_by: 'NETS' })
  const bill = await call('add_regular_bill', { request_id: 'request-0253', name: 'Gym', category: 'fun', paid_sgd: 50, day: 28, paid_by: 'Cash' })
  assert.deepEqual(
    [meal.body.meal.paid_by, visit.body.feeling.paid_by, spend.body.expense.paid_by, bill.body.bill.paid_by],
    ['Cash', 'NETS', 'NETS', 'Cash'],
  )
  for (const name of ['Cash', ' nets ', 'Pay Now']) assert.equal((await call('add_card', { name })).failed, true, name)
  await call('add_card', { name: 'Blue card' })
  assert.equal((await call('rename_card', { name: 'Blue card', new_name: 'NETS' })).failed, true)
})

test('a regular bill adds itself once, and a deleted month stays deleted', async () => {
  const { call } = await open()
  const rent = { request_id: 'request-0300', name: 'Rent', category: 'home', paid_sgd: 900, day: 1, first_month: '2028-06' }
  assert.equal((await call('add_regular_bill', rent)).body.added, 2)
  assert.equal((await call('add_regular_bill', rent)).body.added, 0)
  assert.equal(person.expenses.length, 2)
  assert.equal((await call('log_expense', { request_id: 'request-0301', name: 'rent', category: 'home', paid_sgd: 900 })).body.status, 'possible_duplicate')
  const july = (await call('find_expenses', { from: '2028-07-01' })).body.expenses[0]
  await call('delete_expense', { id: july.id })
  await call('list_regular_bills')
  await call('get_money', { period: 'month' })
  assert.deepEqual(person.expenses.map((e) => e.details.date), ['2028-06-01'])
})

test('without the money update, meals still work and money is unavailable, never zero', async () => {
  server.keepsMoney = false
  const { call } = await open()
  const meal_ = await call('log_meal', { ...soup, paid_sgd: 8 })
  assert.equal(meal_.body.status, 'saved')
  assert.equal((await call('find_meals', {})).body.meals.length, 1)
  for (const [tool, args] of [
    ['get_money', { period: 'month' }], ['find_expenses', {}], ['list_cards', {}], ['list_regular_bills', {}],
    ['log_expense', { request_id: 'request-0400', name: 'Bus', category: 'transport', paid_sgd: 2 }],
  ] as const) {
    const reply = await call(tool, args)
    assert.equal(reply.failed, true, tool)
    assert.match(reply.text, /unavailable/, tool)
  }
})

test('a medical bill keeps the merchant, currency and whether it was paid online', async () => {
  const { call } = await open()
  const reply = await call('log_feeling', {
    ...headache, paid_sgd: 60, paid_by: 'PayNow', merchant: 'Example Dental', currency: 'MYR', online: true,
  })
  assert.equal(reply.failed, false)
  const { merchant, currency, online, cents } = person.feelings[0].details
  assert.deepEqual([merchant, currency, online, cents], ['Example Dental', 'MYR', true, 6000])
})

test('a regular bill and the same thing logged by hand aren’t both counted without asking', async () => {
  const { call } = await open()
  const rent = { name: 'Rent', category: 'home', paid_sgd: 900 }
  // Set up for later this month, then logged by hand before its day.
  await call('add_regular_bill', { request_id: 'request-0500', ...rent, day: 25 })
  const twice = await call('log_expense', { request_id: 'request-0501', ...rent, date: '2028-07-03' })
  assert.deepEqual([twice.body.status, twice.body.regular_bill.name], ['possible_duplicate', 'Rent'])
  assert.equal(person.expenses.length, 0)
  // Logged by hand first, then set up as a bill for the same month.
  await call('log_expense', { request_id: 'request-0502', name: 'Phone', category: 'home', paid_sgd: 30 })
  const phone = { request_id: 'request-0503', name: 'Phone', category: 'home', paid_sgd: 30, day: 14 }
  assert.equal((await call('add_regular_bill', phone)).body.status, 'possible_duplicate')
  assert.equal((await call('add_regular_bill', { ...phone, first_month: '2028-08' })).body.status, 'saved')
  assert.equal(person.expenses.length, 1)
})

test('a bill set up from months back is checked against every month it would write', async () => {
  const { call } = await open()
  await call('log_expense', { request_id: 'request-0700', name: 'Rent', category: 'home', paid_sgd: 900, date: '2028-06-03' })
  const rent = { request_id: 'request-0701', name: 'Rent', category: 'home', paid_sgd: 900, day: 1, first_month: '2028-05' }
  assert.equal((await call('add_regular_bill', rent)).body.status, 'possible_duplicate')
  assert.equal(person.expenses.length, 1)
})

test('stopping a bill still says which months it had added', async () => {
  const { call } = await open()
  const added = await call('add_regular_bill', { request_id: 'request-0600', name: 'Rent', category: 'home', paid_sgd: 900, day: 1, first_month: '2028-07' })
  assert.equal((await call('delete_regular_bill', { id: added.body.bill.id })).body.deleted.added_through, '2028-07')
})

const townRules = {
  asOf: '2028-07-01', kind: 'cashback', base: 1, minSpendCents: 10_000, caps: { Food: 500 },
  rules: [{ name: 'Eating out', match: { categories: ['food'] }, earn: [{ rate: 1 }, { rate: 4, cap: 'Food', needsMin: true }] }],
}

test('card rates can be saved, read back and used to say which card next', async () => {
  const { call } = await open()
  await call('add_card', { name: 'Blue card' })
  await call('add_card', { name: 'Sky card' })
  assert.equal((await call('set_card_rates', { card: 'blue card', rates: townRules })).failed, false)
  await call('log_meal', { ...soup, paid_sgd: 50, paid_by: 'Blue card' })
  const month = (await call('get_rewards')).body
  assert.equal(month.cards[0].earned, 'S$0.50 back')
  assert.equal(month.cards[0].if_minimum_met, 'S$2.50 back')
  assert.equal(month.cards[0].minimum.to_go_sgd, 50)
  assert.deepEqual(month.cards_without_rates, ['Sky card'])
  const next = (await call('which_card', { kind: 'dining' })).body
  assert.equal(next.anywhere[0].gets, 'S$1 back')
  assert.equal(next.anywhere[0].if_minimum_met.spend_still_needed_sgd, 50)
  assert.deepEqual((await call('get_card_rates', { card: 'Blue card' })).body.versions[0].from, '2028-07')
})

test('a changed rate keeps earlier months, and a mile’s value is kept apart', async () => {
  const { call } = await open()
  await call('add_card', { name: 'Blue card' })
  await call('set_card_rates', { card: 'Blue card', rates: { ...townRules, from: '2028-01' } })
  await call('set_card_rates', { card: 'Blue card', mile_value_sgd: 0.02 })
  const saved = await call('set_card_rates', { card: 'Blue card', rates: { ...townRules, base: 2 } })
  assert.deepEqual(saved.body.versions_from, ['2028-01', '2028-07'])
  assert.equal(saved.body.mile_value_sgd, 0.02)
  assert.equal(person.card_rates[0].mile_value, 0.02)
})

test('rules that can’t be used save nothing, and say why', async () => {
  const { call } = await open()
  await call('add_card', { name: 'Blue card' })
  const typo = await call('set_card_rates', { card: 'Blue card', rates: { ...townRules, minSpend: 5 } })
  assert.equal(typo.failed, true)
  assert.match(typo.text, /minSpend/)
  assert.equal((await call('set_card_rates', { card: 'Blue card', mile_value_sgd: 0.02 })).failed, true)
  assert.equal((await call('set_card_rates', { card: 'Red card', rates: townRules })).failed, true)
  assert.equal(person.card_rates.length, 0)
})

test('without the rates update, money still works and rewards are unavailable', async () => {
  server.keepsRates = false
  const { call } = await open()
  assert.equal((await call('get_money', { period: 'month' })).failed, false)
  for (const [tool, args] of [['get_rewards', {}], ['which_card', { kind: 'dining' }]] as const) {
    const reply = await call(tool, args)
    assert.equal(reply.failed, true, tool)
    assert.match(reply.text, /unavailable/, tool)
  }
})

test('a bill that has just come due is counted whichever is asked first', async () => {
  const { call } = await open()
  await call('add_card', { name: 'Blue card' })
  await call('set_card_rates', { card: 'Blue card', rates: townRules })
  await call('add_regular_bill', { request_id: 'request-0600', name: 'Phone plan', category: 'home', paid_sgd: 600, day: 1, paid_by: 'Blue card', first_month: '2028-07' })
  person.expenses = person.expenses.filter((row) => !row.id.startsWith('bill-'))
  for (const row of person.regular_bills) delete row.added_through
  const month = (await call('get_rewards')).body
  assert.equal(month.cards[0].purchases_counted, 1)
  assert.equal(month.cards[0].minimum.met, true)
})

test('a mile’s value is saved without writing the rules back, and an unreadable card can be replaced', async () => {
  const { call } = await open()
  await call('add_card', { name: 'Blue card' })
  await call('add_card', { name: 'Sky card' })
  await call('set_card_rates', { card: 'Blue card', rates: townRules })
  await call('set_card_rates', { card: 'Sky card', rates: townRules })
  const before = server.requests.length
  await call('set_card_rates', { card: 'Blue card', mile_value_sgd: 0.02 })
  assert.ok(server.requests.slice(before).every((r) => !(r.method === 'POST' && r.path.includes('/card_rates'))))
  const broken = person.card_rates.find((row) => row.mile_value == null)!
  broken.details = { id: broken.id, versions: [] }
  assert.equal((await call('get_card_rates', { card: 'Blue card' })).failed, false)
  assert.match((await call('get_card_rates', { card: 'Sky card' })).text, /set_card_rates/)
  assert.equal((await call('set_card_rates', { card: 'Sky card', rates: townRules })).failed, false)
  assert.equal((await call('get_rewards')).failed, false)
})
