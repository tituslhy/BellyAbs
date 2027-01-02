import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { z } from 'zod'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Cache-Control': 'private, no-store',
}
const refuse = (status: number) => new Response(null, { status, headers })

// Strip everything except what Home can show: titles, targets and the like stay behind. Outings have no knee or moves.
const set = z.object({
  reps: z.number().optional(), reps_per_side: z.number().optional(), seconds: z.number().optional(),
  kg: z.number().optional(), kg_per_hand: z.number().optional(), cut_short: z.boolean().optional(),
})
// Warm-ups and stretches are a name only. Older workouts kept the best set of a move, not all of them.
const move = z.object({ name: z.string(), sets: z.array(set).optional(), best_set_only: set.nullable().optional() })
// Dad Band works the range out and sends it as words: “about 60 to 90 kcal”. Only those exact words become numbers.
// It sends none when it can’t tell, and wording this doesn’t know is the same: unknown, never zero, never a failed read.
const range = z.string().regex(/^about \d{1,4} to \d{1,4} kcal$/)
  .transform((words): [low: number, high: number] => {
    const [low, high] = words.match(/\d+/g)!.map(Number)
    return [low, high]
  })
  .refine(([low, high]) => low < high)
const page = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  total: z.int().nonnegative(),
  older_ones_not_shown: z.int().nonnegative(),
  workouts: z.array(z.object({
    date: z.iso.date(),
    // When it was, in Singapore, as HH:MM. Anything else never counts as just now.
    time: z.string().nullish(),
    type: z.enum(['gym', 'home', 'girls', 'walk', 'bike', 'unknown']),
    // Dad Band sends 0 for a length it doesn't know.
    minutes_actual: z.number().nonnegative().nullable().default(null).transform((n) => n || null),
    estimated_calories: range.optional().catch(undefined),
    knee: z.enum(['good', 'grumbly', 'angry']).nullable().default(null),
    areas: z.array(z.string()).default([]),
    moves: z.array(move).default([]),
  })),
})
const stats = z.object({
  right_now: z.object({ days_since_last_workout: z.int().nonnegative().nullable() }),
})

async function read(url: URL, key: string, send: typeof fetch, signal: AbortSignal) {
  const client = new Client({ name: 'bellyabs', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: 'Bearer ' + key } },
    fetch: (input, init) => send(input, { ...init, redirect: 'error', signal }),
  })
  async function call(name: 'get_workouts' | 'get_stats', args = {}): Promise<unknown> {
    const result = await client.callTool({ name, arguments: args })
    const [block] = result.content
    if (result.isError || block?.type !== 'text') throw new Error('Dad Band refused the call')
    return JSON.parse(block.text)
  }

  try {
    await client.connect(transport)
    // Dad Band chooses today's date in the owner's timezone. It is asked for everything, so that “days since” is right.
    const [now, first] = await Promise.all([call('get_stats'), call('get_workouts', { from: '2000-01-01' })])
    const days = stats.parse(now).right_now.days_since_last_workout
    const { from, to, total, workouts, older_ones_not_shown } = page.parse(first)
    // Pin the range across pages. Don't present an incomplete read as a quiet week.
    const size = workouts.length
    if (total - size !== older_ones_not_shown || (total && !size)) throw new Error('Dad Band’s pages don’t add up')
    const skips: number[] = []
    for (let skip = size; skip < total; skip += size) skips.push(skip)
    const rest = await Promise.all(skips.map(async (skip) => {
      const more = page.parse(await call('get_workouts', { from, to, skip }))
      const here = Math.min(size, total - skip)
      if (more.from !== from || more.to !== to || more.total !== total || more.workouts.length !== here ||
        more.older_ones_not_shown !== total - skip - here)
        throw new Error('Dad Band changed between pages')
      return more.workouts
    }))
    workouts.push(...rest.flat())
    // `to` is today where Dad Band dates workouts, which may not be today on this phone.
    // The last 30 days stay under `workouts`, so a copy of the app from before the grid shows what it always did.
    const recent = new Date(Date.parse(to) - 29 * 86_400_000).toISOString().slice(0, 10)
    return {
      days, today: to,
      workouts: workouts.filter((w) => w.date >= recent),
      earlier: workouts.filter((w) => w.date < recent),
    }
  } finally {
    await client.close()
  }
}

export async function dadBand(request: Request, env: (name: string) => string | undefined, send: typeof fetch) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return refuse(405)
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer \S+$/i.test(authorization)) return refuse(401)

  let keyRefused = false
  try {
    // Ask BellyAbs Auth on every request. Neither a decoded claim nor a caller-supplied ID is proof.
    const signal = AbortSignal.timeout(6500)
    const apikey = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default || env('SUPABASE_ANON_KEY')
    const project = env('SUPABASE_URL')
    if (!project || !apikey) return refuse(503)
    const auth = await send(new URL('/auth/v1/user', project), {
      headers: { apikey, authorization }, redirect: 'error', signal,
    })
    if (!auth.ok) return refuse(auth.status >= 500 ? 503 : 401)
    const user = await auth.json()
    const owner = env('DADBAND_OWNER_ID')?.trim()
    if (!owner || !z.guid().safeParse(owner).success || user?.is_anonymous || user?.id !== owner) return refuse(403)

    const key = env('DADBAND_KEY')?.trim()
    const endpoint = env('DADBAND_URL')?.trim()
    if (!key || !endpoint || !URL.canParse(endpoint)) return refuse(404)
    const url = new URL(endpoint)
    // Dad Band's own "Copy address" pins the function's region in the query.
    const extra = [...url.searchParams.keys()].some((name) => name !== 'forceFunctionRegion')
    if (url.protocol !== 'https:' || url.username || url.password || extra || url.hash) return refuse(404)
    // No request parameters are forwarded, including tool names, arguments or destinations.
    const ask: typeof fetch = async (input, init) => {
      const reply = await send(input, init)
      keyRefused ||= reply.status === 401
      return reply
    }
    return Response.json(await read(url, key, ask, signal), { headers })
  } catch {
    // Upstream messages and exceptions can include private details.
    // A replaced or switched-off key won't mend by trying again, so it reads as not connected.
    return refuse(keyRefused ? 404 : 502)
  }
}

type Read = Awaited<ReturnType<typeof read>>
/** A function from before the grid sends no `earlier`, so then only the last 30 days are known. */
export type Training = Omit<Read, 'earlier'> & Partial<Pick<Read, 'earlier'>>
