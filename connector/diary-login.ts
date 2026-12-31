// Signs in with the connector's own login. The database's row rules let it reach the one diary it is linked to.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type Problem = 'settings' | 'login' | 'unlinked' | 'offline' | 'refused' | 'error'
export class DiaryError extends Error {
  override name = 'DiaryError'
  /** `detail` is a setting's name or a database code, never anything the person wrote. */
  constructor(
    public problem: Problem,
    public detail = '',
  ) {
    super(problem)
  }
}

export type Settings = { url: string; publicKey: string; email: string; password: string }
type Reply<T> = { data: T; error: { code?: string } | null; status: number }
export type Login = <T>(work: (db: SupabaseClient) => PromiseLike<Reply<T>>) => Promise<T>

const TIMEOUT = 8000
const temporary = (status = 0) => !status || status >= 500 || status === 429 || status === 402

export function createLogin({ url, publicKey, email, password }: Settings, send: typeof fetch): Login {
  const inTime: typeof fetch = (input, init) => {
    const late = AbortSignal.timeout(TIMEOUT)
    return send(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, late]) : late })
  }

  async function signIn(): Promise<SupabaseClient> {
    const { data, error } = await createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: inTime },
    }).auth.signInWithPassword({ email, password })
    if (error) throw new DiaryError(temporary(error.status) ? 'offline' : 'login')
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
      if (temporary(status)) throw new DiaryError('offline')
      const code = /^\w{1,10}$/.test(error.code ?? '') ? error.code : ''
      throw new DiaryError(/^2[23]/.test(code!) ? 'refused' : 'error', code)
    }
  }
}
