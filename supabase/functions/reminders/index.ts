// Sends Bao's meal reminders. Woken by a job in the database (private.ring_reminders), and by nobody else.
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

Deno.serve(async (request) => {
  if (!(await matches(request.headers.get('x-reminder-bell'), await secret('reminder_bell'))))
    return new Response('Not for you', { status: 401 })
  const signing = await keys()
  const count: Record<string, number> = { sent: 0, gone: 0, refused: 0, unsure: 0 }
  for (const { user_id, endpoint, meal } of await sql`select * from private.claim_reminders()`) {
    const result = await send(endpoint, signing, Deno.env.get('SUPABASE_URL')!)
    if (result === 'gone')
      await sql`update public.reminders set endpoint = null where user_id = ${user_id} and endpoint = ${endpoint}`
    // Not marked as sent, so the next run may try once more.
    if (result === 'refused') await sql`update public.reminders set sent = sent - ${meal}::text where user_id = ${user_id}`
    count[result]++
  }
  console.log('reminders', JSON.stringify(count))
  return Response.json(count)
})
