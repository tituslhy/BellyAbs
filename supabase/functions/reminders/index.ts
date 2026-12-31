// Sends Bao's notifications: the meal reminders, when a job in the database wakes it (private.ring_reminders),
// and a line from Claude, when the connector asks with the key that opens the diary. Nobody else gets in.
import postgres from 'npm:postgres@3.4.7'
import { makeKeys, matches, send } from './send.js'

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 })
const secret = async (name: string) =>
  (await sql`select decrypted_secret from vault.decrypted_secrets where name = ${name}`)[0]?.decrypted_secret

/** Made the first time this runs, so nobody ever has to see or copy the private half. */
async function keys() {
  const saved = await secret('reminder_keys')
  const pair = saved ? JSON.parse(saved) : await makeKeys()
  // Names are unique, so if two first runs overlap, the second stops here.
  if (!saved)
    await sql`select vault.create_secret(${JSON.stringify(pair)}, 'reminder_keys', 'Signs meal reminders. Replacing it switches everyone off.')`
  await sql`insert into public.push_key (key) values (${pair.publicKey}) on conflict (only_one) do update set key = excluded.key`
  return pair
}

type Phone = { user_id: string; endpoint: string; p256dh: string | null; auth: string | null }

async function push(phone: Phone, signing: unknown, words?: string | null): Promise<string> {
  const result = await send(phone, signing, Deno.env.get('SUPABASE_URL')!, words)
  if (result === 'gone')
    await sql`update public.reminders set endpoint = null where user_id = ${phone.user_id} and endpoint = ${phone.endpoint}`
  return result
}

/** 'off' means no phone is listening, and 'old' that its app can't open sealed words yet. */
async function nudge(key: string, request: Request) {
  const [phone] = await sql`
    select r.user_id, r.endpoint, r.p256dh, r.auth
    from public.diary_keys k
    join public.diary_helpers h on h.helper_id = k.helper_id
    left join public.reminders r on r.user_id = h.owner_id
    where k.fingerprint = encode(sha256(convert_to(${key}, 'UTF8')), 'hex')`
  if (!phone) return new Response('Not for you', { status: 401 })
  const text = (await request.json().catch(() => null))?.text
  if (typeof text !== 'string' || !text.trim() || [...text].length > 160) return new Response('Bad text', { status: 400 })
  let result = 'off'
  if (phone.endpoint) result = phone.p256dh && phone.auth ? await push(phone as Phone, await keys(), text) : 'old'
  console.log('nudge', result)
  return Response.json({ result })
}

Deno.serve(async (request) => {
  const key = request.headers.get('x-bellyabs-key')
  if (key) return nudge(key, request)
  if (!(await matches(request.headers.get('x-reminder-bell'), await secret('reminder_bell'))))
    return new Response('Not for you', { status: 401 })
  const signing = await keys()
  const count: Record<string, number> = { sent: 0, gone: 0, refused: 0, unsure: 0 }
  for (const { meal, line, ...phone } of await sql`select * from private.claim_reminders()`) {
    const result = await push(phone as Phone, signing, line)
    // Not marked as sent, so the next run may try once more.
    if (result === 'refused') await sql`update public.reminders set sent = sent - ${meal}::text where user_id = ${phone.user_id}`
    count[result]++
  }
  console.log('reminders', JSON.stringify(count))
  return Response.json(count)
})
