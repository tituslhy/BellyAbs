// Signs in with the connector's own login. The database's row rules let it reach the one diary it is linked to.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type Problem = 'settings' | 'login' | 'unlinked' | 'offline' | 'refused' | 'error'
export class DiaryError extends Error {
  override name = 'DiaryError'
  /** `detail` is a setting's name, a database code or a word from `reason`, never anything the person wrote. */
  constructor(
    public problem: Problem,
    public detail = '',
  ) {
    super(problem)
  }
}

export type Settings = { url: string; publicKey: string; email: string; password: string }
type Reply<T> = { data: T; error: { code?: string; message?: string } | null; status: number }
export type Login = <T>(work: (db: SupabaseClient) => PromiseLike<Reply<T>>) => Promise<T>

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

/** Sending these twice is harmless, unlike a change whose answer got lost. */
const repeatable = (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
  (init?.method ?? 'GET') === 'GET' || String(input).includes('/auth/v1/token')

export function createLogin({ url, publicKey, email, password }: Settings, send: typeof fetch): Login {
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

  async function signIn(): Promise<SupabaseClient> {
    const { data, error } = await createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: inTime },
    }).auth.signInWithPassword({ email, password })
    if (error)
      throw temporary(error.status)
        ? new DiaryError('offline', `sign-in ${reason(error.status, error.message)}`)
        : new DiaryError('login')
    const token = data.session.access_token
    return createClient(url, publicKey, {
      accessToken: async () => token,
      db: { retry: false },
      global: { fetch: inTime },
    })
  }

  let current: Promise<SupabaseClient> | undefined
  return async (work) => {
    for (let renewed = false; ; renewed = true) {
      const login = (current ??= signIn())
      const forget = () => {
        if (current === login) current = undefined
      }
      const db = await login.catch((error) => {
        forget()
        throw error
      })
      const { data, error, status } = await work(db)
      if (!error) return data
      if (status === 401) {
        forget()
        if (!renewed) continue
        throw new DiaryError('login')
      }
      if (temporary(status)) throw new DiaryError('offline', `diary ${reason(status, error.message)}`)
      const code = /^\w{1,10}$/.test(error.code ?? '') ? error.code : ''
      throw new DiaryError(/^2[23]/.test(code!) ? 'refused' : 'error', code)
    }
  }
}
