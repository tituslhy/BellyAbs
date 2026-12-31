import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createConnector } from '../connector/server'
import { createCloud } from '../src/cloud'
import { blankEntry, type Entry } from '../src/diary'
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
// 28 January, 7:30 am in Singapore. It is still the 27th in UTC.
const NOW = new Date('2028-01-27T23:30:00Z')
const soup = { request_id: 'request-0001', name: 'Sliced fish soup', kind: 'food', date: '2028-01-28', time: '12:30' }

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
  logged = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    mock.method(console, method, (...args: unknown[]) => void logged.push(args.map(String).join(' ')))
})
afterEach(() => {
  mock.restoreAll()
  assert.deepEqual([helper.entries.length, helper.favourites.length, helper.bao_lines.length], [1, 1, 0])
  assert.equal(helper.entries[0].details.cents, 99_900)
})

const connector = (env = settings, now = () => NOW) => createConnector((name) => env[name], server.fetch, now)
const saved = (more: Partial<Entry>): Entry => ({ ...blankEntry('2028-01-28'), time: '12:30', ...more })
const keep = (...entries: Entry[]) => person.entries.push(...entries.map((e) => ({ id: e.id, details: { ...e } })))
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
  assert.equal((await client.listTools()).tools.length, 9)
})

test('the right key lists the nine tools', async () => {
  const { client } = await open()
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'delete_meal',
    'edit_nudge_lines',
    'find_meals',
    'get_totals',
    'list_favourites',
    'log_meal',
    'send_nudge',
    'set_bao_line',
    'update_meal',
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
    ['delete_meal', { id: 'a' }], ['get_totals', { from: '2028-01-28', to: '2028-01-28' }], ['list_favourites', {}], ['set_bao_line', { text: 'Hi' }],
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
    ...blankEntry('2028-01-28'),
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
    id: row.id, name: 'Sliced fish soup', kind: 'food', date: '2028-01-28', time: '12:30', portion: 0.5,
    paid_sgd: 6.35, kcal: 400, protein: 30, carbs: null, fat: null, saturated_fat: null, fibre: null,
    sugar: null, sodium: null, cholesterol: null, caffeine: null, source: 'Estimated by Claude', note: 'Shared',
  })
  // Half the soup is half the nutrition, but the whole price.
  assert.deepEqual(body.day_totals.kcal, { value: 200, missing: 0 })
  assert.deepEqual(body.day_totals.paid_sgd, { value: 6.35, missing: 0 })
  assert.deepEqual(body.day_totals.carbs, { value: null, missing: 1 })
})

test('saturated fat and cholesterol are saved per serving, and older meals count as missing', async () => {
  const { saturated_fat, cholesterol, ...older } = blankEntry('2028-01-28')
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
  assert.deepEqual([body.meal.date, body.meal.time], ['2028-01-28', '07:30'])
  const past = await call('log_meal', { ...undated, request_id: 'request-0002', date: '2028-01-20' })
  assert.ok(past.failed)
  assert.match(past.text, /time/)
})

// 28 January, 00:10 in Singapore.
const afterMidnight = () => new Date('2028-01-27T16:10:00Z')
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
  const { body } = await call('log_meal', { ...lateSupper, date: '2028-01-27' })
  assert.equal(body.status, 'saved')
  assert.deepEqual([person.entries[0].details.date, person.entries[0].details.time], ['2028-01-27', '23:30'])
})

test('an undated time at or before the current minute is saved today in Singapore', async () => {
  const { call } = await open(connector(settings, afterMidnight))
  for (const time of ['00:05', '00:10']) {
    const { body } = await call('log_meal', { ...lateSupper, request_id: `request-${time}`, time })
    assert.equal(body.status, 'saved')
    assert.deepEqual([body.meal.date, body.meal.time], ['2028-01-28', time])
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
  const times = [new Date('2028-01-27T15:59:50Z')]
  const { call } = await open(connector(settings, () => times.shift() ?? new Date('2028-01-27T16:00:05Z')))
  server.intercept = (method) => (method === 'POST' ? new Response('', { status: 503 }) : undefined)
  const reply = await call('log_meal', { request_id: 'request-0001', name: 'Supper', kind: 'food' })
  assert.match(reply.text, /same request_id/)
  assert.match(reply.text, /2028-01-27.*23:59/)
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
    { date: '2028-02-30' }, { date: '28 Jan 2028' }, { time: '25:00' }, { time: '7pm' }, { portion: 0 }, { portion: 1.5 },
    { paid_sgd: -1 }, { kcal: -5 }, { name: '   ' }, { name: 'x'.repeat(201) }, { date: '0000-01-01' }, { kind: 'snack' }, { request_id: '1' }, { cost: 5 },
  ]
  for (const more of broken) assert.ok((await call('log_meal', { ...soup, ...more })).failed, JSON.stringify(more))
  assert.equal(server.requests.length, 0)
})

// Finding and changing

test('meals are found by date and name, newest first', async () => {
  keep(
    saved({ id: 'a', name: 'Fish soup', date: '2028-01-26' }),
    saved({ id: 'b', name: 'Teh peng', date: '2028-01-27', time: '15:00' }),
    saved({ id: 'c', name: 'Sliced fish soup', date: '2028-01-28' }),
    saved({ id: 'old', name: 'Fish soup', date: '2027-10-01' }),
  )
  const { call } = await open()
  const ids = async (args = {}) => (await call('find_meals', args)).body.meals.map((m: { id: string }) => m.id)
  assert.deepEqual(await ids(), ['c', 'b', 'a'])
  assert.deepEqual(await ids({ name: 'FISH' }), ['c', 'a'])
  assert.deepEqual(await ids({ from: '2028-01-27', to: '2028-01-27' }), ['b'])
  assert.deepEqual(await ids({ from: '2027-01-01', name: 'fish' }), ['c', 'a', 'old'])
  assert.ok((await call('find_meals', { from: '2028-01-28', to: '2028-01-01' })).failed)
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
  const moved = await call('update_meal', { id: 'a', date: '2028-01-20' })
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
  const { body } = await (await open()).call('get_totals', { from: '2028-01-24', to: '2028-01-30' })
  assert.equal(body.meals, 1201)
  assert.deepEqual(body.totals.paid_sgd, { value: 120.1, missing: 0 })
  assert.deepEqual(body.totals.kcal, { value: 1200, missing: 1 })
})

test('totals are for today in Singapore unless dates are given', async () => {
  keep(saved({ id: 'a', cents: 100 }), saved({ id: 'b', cents: 200, date: '2028-01-27' }))
  const { call } = await open()
  const today = (await call('get_totals')).body
  assert.deepEqual([today.from, today.to, today.meals], ['2028-01-28', '2028-01-28', 1])
  assert.equal((await call('get_totals', { from: '2028-01-27' })).body.meals, 2)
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
  assert.deepEqual(body, { date: '2028-01-28', text: 'Soup day!' })
  assert.deepEqual(person.bao_lines, [{ id: '2028-01-28', details: { line: 'Soup day!' } }])
  assert.ok((await call('set_bao_line', { text: 'x'.repeat(161) })).failed)
  assert.ok((await call('set_bao_line', { text: ' ' })).failed)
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

test('no meal text reaches an address, and logs hold only a tool and a code', async () => {
  const { call } = await open()
  await call('log_meal', { ...soup, name: 'Secret laksa', note: 'Private note' })
  await call('find_meals', { name: 'secret laksa' })
  await call('update_meal', { id: person.entries[0].id, note: 'Private note 2' })
  const refused = await call('log_meal', { ...soup, request_id: 'request-0009', name: 'Refused laksa' })
  assert.ok(refused.failed)
  await call('log_meal', { ...soup, name: 'Broken laksa', kcal: -1 })
  assert.doesNotMatch(server.requests.map((r) => decodeURIComponent(r.path)).join(), /laksa|private|request-0/i)
  assert.deepEqual(logged, ['log_meal: refused 23514'])
  assert.doesNotMatch(refused.text, /constraint/)
})
