import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { dadBand } from '../supabase/functions/dadband/handler'
import { createCloud } from '../src/cloud'
import { FakeSupabase, memoryStorage } from './fake-supabase'
import { readCopy } from '../src/device-copy'
import { readDiary, readTraining, signIn, useCloud } from '../src/store'
import 'fake-indexeddb/auto'

const owner = '00000000-0000-0000-0000-00000000000a'
const settings = {
  SUPABASE_URL: 'https://bellyabs.test', SUPABASE_ANON_KEY: 'public',
  DADBAND_OWNER_ID: owner, DADBAND_URL: 'https://training.test/functions/v1/claude', DADBAND_KEY: 'fictional',
}
const first = { date: '2028-07-12', type: 'home', minutes_actual: 14.5, knee: 'grumbly' }
const second = { date: '2028-07-10', type: 'walk', minutes_actual: 10 }
const range = { from: '2028-06-15', to: '2028-07-14' }

function fixture(changes: Partial<typeof settings> = {}) {
  const env: Record<string, string> = { ...settings, ...changes }
  const calls: unknown[] = []
  const requests: Request[] = []
  const mock = {
    user: { id: owner, is_anonymous: false } as unknown,
    stats: { right_now: { days_since_last_workout: 2 } } as unknown,
    failed: false,
    empty: false,
    keyRefused: false,
    minutes: first.minutes_actual,
  }
  const server = createMcpHandler(() => {
    const mcp = new McpServer({ name: 'fictional', version: '1.0' })
    const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] })
    mcp.registerTool('get_stats', { inputSchema: z.strictObject({}) }, async args => {
      calls.push(['stats', args])
      return reply(mock.stats)
    })
    mcp.registerTool('get_workouts', { inputSchema: z.strictObject({
      from: z.string().optional(), to: z.string().optional(), skip: z.number().optional(),
    }) }, async args => {
      calls.push(['workouts', args])
      if (mock.failed) return { ...reply('private error'), isError: true }
      if (mock.empty) return reply({ ...range, total: 0, older_ones_not_shown: 0, workouts: [] })
      return reply({
        ...range, total: 2, older_ones_not_shown: args.skip ? 0 : 1,
        workouts: [args.skip ? second : { ...first, minutes_actual: mock.minutes, title: 'Private title', minutes_planned: 25, areas: ['back'], moves: [
          { name: 'Made-up row', felt: 'private', sets: [{ reps_per_side: 8, kg: 5, cut_short: true, note: 'private' }] },
          { name: 'Made-up press', best_set_only: { reps: 10, kg_per_hand: 4 } },
          { name: 'Made-up stretch' },
        ] }],
      })
    })
    return mcp
  }, { logger: {}, onerror: () => {} })
  const send: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    requests.push(request)
    if (request.url === settings.SUPABASE_URL + '/auth/v1/user')
      return request.headers.get('authorization') === 'Bearer login'
        ? Response.json(mock.user) : new Response(null, { status: 401 })
    return mock.keyRefused ? new Response('Unauthorized', { status: 401 }) : server.fetch(request)
  }
  function run(authorization = 'Bearer login', method = 'POST') {
    return dadBand(new Request('https://bellyabs.test/functions/v1/dadband', {
      method, headers: { authorization },
      body: method === 'POST' ? JSON.stringify({ owner, tool: 'untrusted', url: 'https://other.test' }) : undefined,
    }), name => env[name], send)
  }
  return { run, mock, requests, calls }
}

test('only a verified owner reaches Dad Band, independent of the body', async () => {
  const { run, mock, requests } = fixture()
  assert.equal((await run('', 'OPTIONS')).status, 204)
  assert.equal((await run('', 'GET')).status, 405)
  assert.equal((await run('')).status, 401)
  assert.equal(requests.length, 0)
  assert.equal((await run('Bearer forged')).status, 401)
  for (const user of [{}, { id: owner, is_anonymous: true }, { id: owner.replace('a', 'b') }]) {
    mock.user = user
    assert.equal((await run()).status, 403)
  }
  assert.ok(requests.every(r => r.url === settings.SUPABASE_URL + '/auth/v1/user'))
  for (const config of [{ DADBAND_OWNER_ID: '' }, { DADBAND_OWNER_ID: '*' }, { DADBAND_KEY: '' },
    { DADBAND_URL: '' }, { DADBAND_URL: 'http://example.test' }]) {
    const { run, requests } = fixture(config)
    const reply = await run()
    assert.equal(reply.status, 'DADBAND_OWNER_ID' in config ? 403 : 404)
    assert.match(reply.headers.get('cache-control')!, /no-store/)
    assert.equal(requests.length, 1)
  }
})

test('real MCP transport reads only the two tools, follows pages and drops private fields', async () => {
  const { run, calls, requests } = fixture()
  const response = await run()
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control')!, /no-store/)
  // Moves and sets come through; titles, plans, feelings and anything else on a set do not.
  const moves = [
    { name: 'Made-up row', sets: [{ reps_per_side: 8, kg: 5, cut_short: true }] },
    { name: 'Made-up press', best_set_only: { reps: 10, kg_per_hand: 4 } },
    { name: 'Made-up stretch' },
  ]
  assert.deepEqual(await response.json(), { days: 2, today: range.to, workouts: [
    { ...first, areas: ['back'], moves }, { ...second, knee: null, areas: [], moves: [] },
  ] })
  assert.deepEqual(calls, [['stats', {}], ['workouts', {}], ['workouts', { ...range, skip: 1 }]])
  for (const r of requests.slice(1)) {
    assert.equal(r.url, settings.DADBAND_URL)
    assert.equal(r.headers.get('authorization'), 'Bearer fictional')
    assert.equal(r.redirect, 'error')
  }
})

test('stats remain authoritative even when the last session is outside the window', async () => {
  for (const days of [null, 47, 0]) {
    const { run, mock } = fixture()
    mock.stats = { right_now: { days_since_last_workout: days, days_since_last_strength_workout: 12 } }
    mock.empty = days !== 0
    const result = await (await run()).json()
    assert.equal(result.days, days)
    if (mock.empty) assert.deepEqual(result.workouts, [])
  }
})

test('the address Dad Band gives to copy works, and no other query does', async () => {
  const pinned = settings.DADBAND_URL + '?forceFunctionRegion=ap-southeast-1'
  const { run, requests } = fixture({ DADBAND_URL: pinned })
  assert.equal((await run()).status, 200)
  assert.ok(requests.slice(1).every(r => r.url === pinned))
  for (const DADBAND_URL of [settings.DADBAND_URL + '?key=x', pinned + '&key=x', pinned + '#x'])
    assert.equal((await fixture({ DADBAND_URL }).run()).status, 404)
})

test('a replaced key reads as not connected, and a length Dad Band does not know stays unknown', async () => {
  const replaced = fixture()
  replaced.mock.keyRefused = true
  const reply = await replaced.run()
  assert.equal(reply.status, 404)
  assert.equal(await reply.text(), '')
  const { run, mock } = fixture()
  mock.minutes = 0
  assert.equal((await (await run()).json()).workouts[0].minutes_actual, null)
})

test('failed tools and malformed stats return no details and never invent a day count', async t => {
  const logged: string[] = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    t.mock.method(console, method, (...args: unknown[]) => void logged.push(args.map(String).join(' ')))
  for (const stats of [{}, { right_now: {} }, { right_now: { days_since_last_workout: '0' } }, null]) {
    const { run, mock } = fixture()
    if (stats) mock.stats = stats
    else mock.failed = true
    const response = await run()
    assert.equal(response.status, 502)
    assert.equal(await response.text(), '')
  }
  assert.deepEqual(logged, [])
})

test('signed-in app calls only the BellyAbs function and keeps training out of the diary and its copy', async () => {
  const server = new FakeSupabase()
  const storage = memoryStorage()
  const controller = new AbortController()
  server.addPerson(owner, 'lee@example.test', 'example')
  useCloud(createCloud(server.client(storage), storage))
  await signIn('lee@example.test', 'example')
  await readDiary()
  const snapshot = await readCopy()
  assert.ok(snapshot)
  let answer = Response.json({ days: 2, today: range.to, workouts: [first] })
  server.intercept = (_, path) => path === '/functions/v1/dadband' ? answer : undefined
  assert.deepEqual(await readTraining(controller.signal), { days: 2, today: range.to, workouts: [first] })
  assert.deepEqual(server.requests.at(-1), { method: 'POST', path: '/functions/v1/dadband', body: undefined })
  assert.deepEqual(await readCopy(), snapshot)
  assert.equal(storage.getItem('bellyabs.session')?.includes('grumbly'), false)
  assert.doesNotMatch(JSON.stringify(await readDiary()), /grumbly|workouts/)
  answer = Response.json({ workouts: [] })
  assert.equal(await readTraining(controller.signal), 'error')
  answer = new Response(null, { status: 404 })
  assert.equal(await readTraining(controller.signal), 'setup')
  answer = new Response(null, { status: 502 })
  assert.equal(await readTraining(controller.signal), 'error')
})
