// Opens the one diary the connector's own login is linked to. The database's row rules see to that.
// It signs in only to register its key, because Supabase's front door sometimes turns sign-ins from its own servers away.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type Problem = 'settings' | 'login' | 'unlinked' | 'offline' | 'refused' | 'missing' | 'error'
export class DiaryError extends Error {
  override name = 'DiaryError'
  /** `detail` is a setting's name, a database code or what `reason` or `stranger` says, never anything the person wrote. */
  constructor(
    public problem: Problem,
    public detail = '',
  ) {
    super(problem)
  }
}

export type Settings = { url: string; publicKey: string; email: string; password: string; key: string }
type Reply<T> = { data: T; error: { code?: string; message?: string } | null; status: number }
export type Login = {
  /** Works on the diary with the key. A key that isn't registered finds nothing. */
  ask: <T>(work: (db: SupabaseClient) => PromiseLike<Reply<T>>) => Promise<T>
  /** Signs in, and has the database remember the key's fingerprint. */
  register: () => Promise<void>
  /** Sends words to the person's phone, and says how that went. */
  nudge: (words: string) => Promise<string>
}

const TIMEOUT = 8000
const WAITS = [300, 1000]
const temporary = (status = 0) => !status || status >= 500 || status === 429 || status === 402

/** Why a request got no useful answer, in one word for the log. The rest of the message can hold an address. */
function reason(status = 0, message = ''): string {
  if (status) return String(status)
  const words = message.replace(/https?:\/\/[^\s)]+/g, '')
  const known = [/dns|refused|reset|closed|certificate|tls|timed out|timeout|abort|limit/i, /connect|json/i]
  return known.map((word) => word.exec(words)?.[0].toLowerCase()).find(Boolean) ?? 'unknown'
}

/** What answered a sign-in, when it wasn't Supabase's login service: that one always answers in JSON. */
async function stranger(reply: Response): Promise<string> {
  const type = reply.headers.get('Content-Type')?.split(';')[0] ?? ''
  if (type.includes('json')) return ''
  const title = /<title>([^<]{1,60})/i.exec(await reply.clone().text())?.[1] ?? ''
  const words = [reply.status, reply.headers.get('cf-mitigated') ?? '', type, title.replace(/[^a-z ]/gi, ' ')]
  return words.join(' ').replace(/\s+/g, ' ').trim()
}

/** Sending these twice is harmless, unlike a change whose answer got lost. */
const repeatable = (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
  (init?.method ?? 'GET') === 'GET' ||
  /\/auth\/v1\/token|\/rest\/v1\/diary_keys/.test(input instanceof Request ? input.url : input.toString())

const hash = async (text: string) => {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function check<T>({ data, error, status }: Reply<T>): T {
  if (!error) return data
  // The database always gives a code. Without one, something in front of it answered.
  if (temporary(status) || !error.code) throw new DiaryError('offline', `diary ${reason(status, error.message)}`)
  const code = /^\w{1,10}$/.test(error.code ?? '') ? error.code! : ''
  if (code === '42501' || code === '23503') throw new DiaryError('unlinked')
  // A table or function that a database update would add.
  if (code === 'PGRST205' || code === 'PGRST202' || code === '42P01') throw new DiaryError('missing', code)
  if (status === 401) throw new DiaryError('login')
  throw new DiaryError(/^2[23]/.test(code) ? 'refused' : 'error', code)
}

export function createLogin({ url, publicKey, email, password, key }: Settings, send: typeof fetch): Login {
  const inTime: typeof fetch = async (input, init) => {
    const late = AbortSignal.timeout(TIMEOUT)
    const signal = init?.signal ? AbortSignal.any([init.signal, late]) : late
    for (let attempt = 0; ; attempt++) {
      try {
        return await send(input, { ...init, signal })
      } catch (error) {
        if (signal.aborted || attempt >= WAITS.length || !repeatable(input, init)) throw error
        await new Promise((done) => setTimeout(done, WAITS[attempt]))
      }
    }
  }
  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  // The database gets a key made from the connector's, so neither can be used in place of the other.
  const diaryKey = hash(`bellyabs diary ${key}`)
  const keyed = diaryKey.then((value) =>
    createClient(url, publicKey, {
      auth,
      db: { retry: false },
      global: { fetch: inTime, headers: { 'x-bellyabs-key': value } },
    }),
  )

  return {
    ask: async (work) => check(await work(await keyed)),
    async nudge(words) {
      const headers = { 'Content-Type': 'application/json', 'x-bellyabs-key': await diaryKey }
      const reply = await inTime(`${url}/functions/v1/reminders`, { method: 'POST', headers, body: JSON.stringify({ text: words }) }).catch(
        (error) => { throw new DiaryError('offline', `nudge ${reason(0, String(error))}`) },
      )
      if (reply.status === 401) throw new DiaryError('unlinked')
      if (!reply.ok) throw new DiaryError(temporary(reply.status) ? 'offline' : 'error', `nudge ${reply.status}`)
      return (await reply.json()).result
    },
    async register() {
      let answered = ''
      const { data, error } = await createClient(url, publicKey, {
        auth,
        global: {
          fetch: async (input, init) => {
            const reply = await inTime(input, init)
            answered = await stranger(reply)
            return reply
          },
        },
      }).auth.signInWithPassword({ email, password })
      if (error) {
        if (!temporary(error.status)) throw new DiaryError('login')
        const why = (!error.status && answered) || reason(error.status, error.message)
        throw new DiaryError('offline', `sign-in ${why}`)
      }
      const token = data.session.access_token
      const db = createClient(url, publicKey, {
        accessToken: async () => token,
        db: { retry: false },
        global: { fetch: inTime },
      })
      const row = { helper_id: data.user.id, fingerprint: await hash(await diaryKey) }
      check(await db.from('diary_keys').upsert(row, { onConflict: 'helper_id' }))
    },
  }
}
