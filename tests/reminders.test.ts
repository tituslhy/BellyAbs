import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'
import { createCloud, OfflineError } from '../src/cloud'
import { MEALS, Reminders, timesFor, usualTimes, type MealTimes, type PushDevice } from '../src/reminders'
import { FakeSupabase, memoryStorage } from './fake-supabase'
// @ts-expect-error The function's own file has no types.
import { makeKeys, matches, seal, send } from '../supabase/functions/reminders/send.js'

/** One account, and devices whose browser may or may not say yes. */
function setup({ answer = 'granted', key = 'public-key' } = {}) {
  const account = { row: undefined as (Partial<PushDevice> & { times: MealTimes }) | undefined, down: false, shown: 0 }
  const reach = () => {
    if (account.down) throw new OfflineError()
  }
  const cloud = {
    async readReminders() {
      reach()
      const { endpoint, p256dh, times } = account.row ?? {}
      return { key, endpoint, sealed: !!p256dh, times }
    },
    async saveReminders(device: PushDevice, times: MealTimes) {
      reach()
      account.row = { ...device, times }
    },
    async dropReminders(endpoint: string) {
      reach()
      if (account.row?.endpoint === endpoint) account.row = { times: account.row.times }
    },
  }
  const device = (name: string) => {
    const box = { subscription: null as null | { endpoint: string; toJSON(): object; unsubscribe(): Promise<boolean> }, options: undefined as unknown }
    const worker = {
      showNotification: async () => void account.shown++,
      pushManager: {
        getSubscription: async () => box.subscription,
        subscribe: async (options: unknown) => {
          box.options = options
          return (box.subscription = {
            endpoint: `https://web.push.apple.com/${name}`,
            toJSON: () => ({ keys: { p256dh: `${name}-public`, auth: `${name}-secret` } }),
            unsubscribe: async () => ((box.subscription = null), true),
          })
        },
      },
    }
    const browser = {
      PushManager: true,
      Notification: { requestPermission: async () => answer },
      navigator: { userAgent: 'iPhone', serviceWorker: { ready: Promise.resolve(worker), getRegistration: async () => worker } },
    }
    return Object.assign(box, { reminders: new Reminders(cloud, browser as never) })
  }
  return { account, device }
}

test('on, a new time, then off', async () => {
  const { account, device } = setup()
  const phone = device('one')
  assert.deepEqual(await phone.reminders.state(), { status: 'off', times: usualTimes })
  assert.equal(await phone.reminders.on(usualTimes), 'ok')
  assert.deepEqual(phone.options, { userVisibleOnly: true, applicationServerKey: 'public-key' })
  assert.equal(account.shown, 1)
  const times = { ...usualTimes, breakfast: null, dinner: '19:30' }
  assert.equal(await phone.reminders.change(times), 'ok')
  assert.deepEqual(await phone.reminders.state(), { status: 'on', times })
  await phone.reminders.off()
  assert.equal(phone.subscription, null)
  assert.deepEqual(await phone.reminders.state(), { status: 'off', times }) // the times are kept for next time
})

test('a phone switched on before words could be sealed sends its half when You opens', async () => {
  const { account, device } = setup()
  const phone = device('one')
  await phone.reminders.on(usualTimes)
  const full = account.row
  assert.deepEqual([full?.p256dh, full?.auth], ['one-public', 'one-secret'])
  account.row = { endpoint: full!.endpoint, times: usualTimes }
  assert.equal((await device('two').reminders.state()).status, 'off')
  assert.equal(account.row.p256dh, undefined) // another device leaves it alone
  assert.equal((await phone.reminders.state()).status, 'on')
  assert.deepEqual(account.row, full)
})

test('the newest device gets the reminders, and switching off the old one leaves it alone', async () => {
  const { device } = setup()
  const [one, two] = [device('one'), device('two')]
  await one.reminders.on(usualTimes)
  await two.reminders.on(usualTimes)
  assert.equal((await one.reminders.state()).status, 'off')
  await one.reminders.off()
  assert.equal((await two.reminders.state()).status, 'on')
})

test('it never says on when it isn’t', async () => {
  const no = setup({ answer: 'denied' })
  assert.equal(await no.device('one').reminders.on(usualTimes), 'denied')
  assert.equal(no.account.row, undefined)
  const { account, device } = setup()
  const phone = device('one')
  account.down = true
  assert.equal(await phone.reminders.on(usualTimes), 'offline')
  assert.equal(phone.subscription, null)
  assert.equal((await phone.reminders.state()).status, 'offline')
  account.down = false
  await phone.reminders.on(usualTimes)
  account.down = true
  await phone.reminders.off()
  assert.equal(phone.subscription, null)
})

test('nothing is offered until the sender has a key', async () => {
  assert.equal((await setup({ key: '' }).device('one').reminders.state()).status, 'unready')
})

test('an iPhone browser tab is told about the Home Screen', async () => {
  const at = async (navigator: object) => (await new Reminders({} as never, { navigator } as never).state()).status
  assert.equal(await at({ userAgent: 'iPhone', serviceWorker: {} }), 'install')
  assert.equal(await at({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }), 'install')
  assert.equal(await at({ userAgent: 'Windows' }), 'unsupported')
})

test('the online half reads, saves and drops through the real client', async () => {
  const fake = new FakeSupabase()
  fake.addPerson('sam', 'sam@example.test', 'fictional-password')
  const storage = memoryStorage()
  const cloud = createCloud(fake.client(storage), storage)
  await cloud.signIn('sam@example.test', 'fictional-password')
  let row: Record<string, unknown> | undefined
  fake.intercept = (method, path) => {
    if (path.includes('/push_key')) return Response.json([{ key: 'public-key' }])
    if (!path.includes('/reminders')) return undefined
    if (method === 'GET') return Response.json(row ? [row] : [])
    return new Response(null, { status: 204 })
  }
  assert.deepEqual(await cloud.readReminders(), { key: 'public-key' })
  row = { endpoint: null, p256dh: null, breakfast: null, lunch: '13:00:00', dinner: '19:30:00' }
  assert.deepEqual(await cloud.readReminders(), {
    key: 'public-key', endpoint: undefined, sealed: false, times: { breakfast: null, lunch: '13:00', dinner: '19:30' },
  })
  const one = { endpoint: 'https://web.push.apple.com/one', p256dh: 'public', auth: 'secret' }
  await cloud.saveReminders(one, usualTimes)
  await cloud.dropReminders('https://web.push.apple.com/one')
  const [saved, dropped] = fake.requests.slice(-2)
  assert.deepEqual(saved.body, { user_id: 'sam', ...one, ...usualTimes })
  assert.deepEqual([dropped.method, dropped.body], ['PATCH', { endpoint: null }])
  assert.match(decodeURIComponent(dropped.path), /user_id=eq\.sam&endpoint=eq\.https:\/\/web\.push\.apple\.com\/one/)
})

const phone = { endpoint: 'https://web.push.apple.com/x', p256dh: null, auth: null }

test('the push is signed for that push service, and is empty without words', async () => {
  const keys = await makeKeys()
  const calls: [string, RequestInit & { headers: Record<string, string> }][] = []
  const post = async (...call: (typeof calls)[0]) => (calls.push(call), new Response(null, { status: 201 }))
  assert.equal(await send(phone, keys, 'https://bellyabs.test', null, post), 'sent')
  const [[url, { headers, body }]] = calls
  assert.equal(url, 'https://web.push.apple.com/x')
  assert.equal(body, undefined)
  assert.equal(headers.Topic, undefined)
  const [, head, claims, signature, publicKey] = headers.Authorization.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/)!
  const curve = { name: 'ECDSA', namedCurve: 'P-256' }
  const key = await crypto.subtle.importKey('raw', Buffer.from(publicKey, 'base64url'), curve, false, ['verify'])
  const signed = Buffer.from(`${head}.${claims}`)
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(signature, 'base64url'), signed))
  const { aud, exp, sub } = JSON.parse(Buffer.from(claims, 'base64url').toString())
  assert.deepEqual([aud, sub], ['https://web.push.apple.com', 'https://bellyabs.test'])
  assert.ok(exp - Date.now() / 1000 < 86400)
})

test('words are sealed exactly as the standard says', async () => {
  // The worked example in RFC 8291, section 5.
  const raw = (text: string) => Buffer.from(text, 'base64url')
  const publicKey = raw('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const [x, y] = [publicKey.subarray(1, 33), publicKey.subarray(33)].map((half) => half.toString('base64url'))
  const jwk = { kty: 'EC', crv: 'P-256', x, y, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }
  const pair = {
    publicKey: await crypto.subtle.importKey('raw', publicKey, curve, true, []),
    privateKey: await crypto.subtle.importKey('jwk', jwk, curve, false, ['deriveBits']),
  }
  const reader = {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }
  const sealed = await seal('When I grow up, I want to be a watermelon', reader, pair, raw('DGv6ra1nlYgDCS1FRnbzlw'))
  assert.equal(
    sealed.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  )
  let sent: RequestInit = {}
  const post = async (_: string, init: RequestInit) => ((sent = init), new Response(null, { status: 201 }))
  assert.equal(await send({ ...phone, ...reader }, await makeKeys(), 'https://bellyabs.test', 'Laksa 🥟', post), 'sent')
  assert.equal((sent.headers as Record<string, string>)['Content-Encoding'], 'aes128gcm')
  assert.ok(!Buffer.from(sent.body as Uint8Array).includes('Laksa'))
})

test('a push service saying no is told apart from a device that left', async (t) => {
  t.mock.method(console, 'error', () => {})
  const keys = await makeKeys()
  const says = (status: number) => send(phone, keys, 'https://bellyabs.test', '', async () => new Response('', { status }))
  assert.deepEqual([await says(410), await says(404), await says(403)], ['gone', 'gone', 'refused'])
  const lost = async () => { throw new Error('timeout') }
  assert.equal(await send(phone, keys, 'https://bellyabs.test', '', lost), 'unsure')
})

test('only the database job gets in', async () => {
  assert.equal(await matches('abc', 'abc'), true)
  for (const [a, b] of [['abd', 'abc'], [null, 'abc'], ['', ''], [null, undefined]]) assert.equal(await matches(a, b), false)
})

/** Runs the real service worker, and returns what it shows for a push at a time in Singapore. */
async function worker() {
  const listeners: Record<string, (event: object) => void> = {}
  const shown: { title: string; body: string }[] = []
  let now = 0
  class Clock extends Date {
    constructor(at?: number) { super(at ?? now) }
    static override now() { return now }
  }
  const self = {
    addEventListener: (name: string, run: (event: object) => void) => { listeners[name] = run },
    registration: { showNotification: async (title: string, { body }: { body: string }) => void shown.push({ title, body }) },
  }
  const context = vm.createContext({ self, Date: Clock, assets: {}, cacheName: 'x' })
  vm.runInContext(await readFile('scripts/sw.js', 'utf8'), context)
  const lines = vm.runInContext('reminders', context) as Record<string, string[]>
  return {
    lines,
    push(time: string, day = '2028-01-28', words = '') {
      now = Date.parse(`${day}T${time}:00+08:00`)
      listeners.push({ waitUntil() {}, data: words ? { text: () => words } : null })
      return shown.at(-1)!
    },
  }
}

test('the words fit the meal, at every time a reminder can arrive', async () => {
  const { lines, push } = await worker()
  for (const meal of MEALS)
    for (const time of timesFor(meal)) {
      const eaten = Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
      // On time, on the second try, and almost an hour late after that.
      for (const minutes of [120, 150, 209]) {
        const at = (eaten + minutes) % 1440
        const text = `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
        const { title, body } = push(text)
        assert.equal(title, 'Bao')
        assert.ok(lines[meal].includes(body), `${meal} at ${time}, arriving ${text}`)
      }
    }
  assert.notEqual(push('15:00').body, push('15:00', '2028-01-29').body)
})

test('words that arrive with the push are shown as they are', async () => {
  const { push } = await worker()
  assert.deepEqual(push('07:35', '2028-01-28', 'Happy new year! 🥟'), { title: 'Bao', body: 'Happy new year! 🥟' })
})

test('the words fit a lock screen, never repeat, never swear and never scold', async () => {
  const all = Object.values((await worker()).lines).flat()
  assert.equal(new Set(all).size, all.length)
  for (const line of all) {
    assert.ok(line.length <= 90, line)
    assert.doesNotMatch(line, /\d|shit|fuck|bloody|damn|hell\b|lazy|should|must|forgot|excuse|calorie|fat\b/i)
  }
})
