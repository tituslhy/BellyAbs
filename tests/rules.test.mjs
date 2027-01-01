import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const H = '00000000-0000-0000-0000-00000000000c'
const meal = (more = {}) => ({ id: 'meal-1', name: 'Fish soup', date: '2028-07-14', time: '12:30', ...more })
let db

// The parts of Supabase the migration relies on, including its habit of granting everything by default.
const supabase = `
  create role anon nologin; create role authenticated nologin;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  create schema extensions; create function extensions.gen_random_bytes(n int) returns bytea language sql as $$ select sha256('fictional') $$;
  create schema vault;
  create table vault.secrets (name text unique, secret text);
  create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(secret text, name text, about text) returns void language sql
    as $$ insert into vault.secrets (name, secret) values (name, secret) $$;
  create schema net; create table net.calls (url text, headers jsonb);
  create function net.http_post(url text, headers jsonb) returns bigint language sql
    as $$ insert into net.calls values (url, headers) returning 1::bigint $$;
  create schema cron; create table cron.job (name text, schedule text, command text);
  create function cron.schedule(name text, schedule text, command text) returns void language sql
    as $$ insert into cron.job values (name, schedule, command) $$;
  insert into auth.users values ('${A}'), ('${B}'), ('${H}');`

before(async () => {
  db = await PGlite.create()
  await db.exec(supabase)
  const folder = new URL('../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(folder)).sort()) {
    // The test database has none of these extensions. The part above stands in for them.
    const sql = await readFile(new URL(file, folder), 'utf8')
    await db.exec(sql.replace(/^create extension .*;$/gm, ''))
  }
})
beforeEach(() => db.exec('truncate public.entries, public.favourites, public.preferences, public.bao_lines, public.diary_helpers, public.diary_keys, public.reminders, public.push_key, public.nudge_lines, public.feelings, public.doctor_lines, public.kow_lines, public.coach_lines, public.expenses, public.regular_bills, public.cards, public.card_rates, net.calls'))

/** Runs one statement as a signed-in person, or as a signed-out visitor when who is null, perhaps with a key. */
const as = (who, sql, params = [], key) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ''])
    await tx.query("select set_config('request.headers', $1, true)", [key === undefined ? '' : JSON.stringify({ 'x-bellyabs-key': key })])
    await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`)
    return tx.query(sql, params)
  })
const save = (who, entry, favourite = null) =>
  as(who, 'select public.save_meal($1::jsonb, $2)', [JSON.stringify(entry), favourite])
/** A signed-out visitor is refused, or finds no rows, with no key and with keys that open nothing. */
const getsNothing = async (statements, keys = [undefined, '', 'wrong']) => {
  for (const sql of statements)
    for (const key of keys) {
      const reply = await as(null, sql, [], key).catch((error) => {
        assert.match(String(error), /permission denied/)
        return { rows: [], affectedRows: 0 }
      })
      assert.deepEqual([reply.rows.length, reply.affectedRows ?? 0], [0, 0], sql)
    }
}
const count = async (table) => (await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n
const add = (table) =>
  table === 'preferences'
    ? ["insert into public.preferences (details) values ($1::jsonb)", [JSON.stringify({ name: 'Mei' })]]
    : [`insert into public.${table} (id, details) values ('meal-1', $1::jsonb)`, [JSON.stringify(meal())]]

for (const table of ['entries', 'favourites', 'preferences']) {
  test(`${table}: a person can add, read, change and delete their own`, async () => {
    await as(A, ...add(table))
    const changed = JSON.stringify(meal({ name: 'Laksa' }))
    assert.equal((await as(A, `update public.${table} set details = $1::jsonb`, [changed])).affectedRows, 1)
    assert.equal((await as(A, `select details->>'name' as name from public.${table}`)).rows[0].name, 'Laksa')
    assert.equal((await as(A, `delete from public.${table}`)).affectedRows, 1)
    assert.equal(await count(table), 0)
  })

  test(`${table}: someone else can't read, change, delete or add as them`, async () => {
    await as(A, ...add(table))
    assert.equal((await as(B, `select * from public.${table}`)).rows.length, 0)
    assert.equal((await as(B, `update public.${table} set details = details`)).affectedRows, 0)
    assert.equal((await as(B, `delete from public.${table}`)).affectedRows, 0)
    const [sql, params] = add(table)
    const forged = sql.replace('(details)', '(user_id, details)').replace('(id, details)', '(user_id, id, details)').replace('values (', `values ('${A}', `).replace("'meal-1'", "'meal-2'")
    await assert.rejects(as(B, forged, params), /row-level security/)
    await as(B, ...add(table))
    await assert.rejects(as(B, `update public.${table} set user_id = '${A}'`), /permission denied|row-level security/)
    assert.equal(await count(table), 2)
  })

  test(`${table}: a signed-out visitor gets nothing`, async () => {
    await as(A, ...add(table))
    await getsNothing([`select * from public.${table}`, `delete from public.${table}`, `update public.${table} set details = details`])
    await assert.rejects(as(null, ...add(table)), /permission denied|row-level security/)
    assert.equal(await count(table), 1)
  })
}

test('save_meal is closed to signed-out visitors', async () => {
  await assert.rejects(save(null, meal()), /permission denied for function/)
})

test('saving the same meal twice keeps one row with the newest details', async () => {
  await save(A, meal())
  await save(A, meal({ name: 'Sliced fish soup' }), 'sliced fish soup')
  const { rows } = await as(A, 'select day, details from public.entries')
  assert.deepEqual(rows, [{ day: '2028-07-14', details: meal({ name: 'Sliced fish soup' }) }])
  const favourite = (await as(A, 'select id, details from public.favourites')).rows
  assert.deepEqual(favourite, [{ id: 'sliced fish soup', details: meal({ id: 'sliced fish soup', name: 'Sliced fish soup' }) }])
})

test('two people can use the same meal ID without touching each other', async () => {
  await save(A, meal())
  await save(B, meal({ name: 'Mee pok' }))
  assert.equal((await as(A, 'select details from public.entries')).rows[0].details.name, 'Fish soup')
})

test('a meal and its favourite are saved together or not at all', async () => {
  await assert.rejects(save(A, meal(), 'x'.repeat(201)))
  assert.equal(await count('entries'), 0)
  assert.equal(await count('favourites'), 0)
})

test('broken meals are refused', async () => {
  const { date, ...undated } = meal()
  const broken = [meal({ note: 'x'.repeat(8192) }), undated, meal({ date: '14 Jul 2028' }), meal({ date: null }), [meal()], meal({ id: '' }), meal({ id: null })]
  for (const entry of broken) await assert.rejects(save(A, entry), JSON.stringify(entry).slice(0, 80))
  await assert.rejects(as(A, "insert into public.entries (id, details) values ('other', $1::jsonb)", [JSON.stringify(meal())]))
  assert.equal(await count('entries'), 0)
})

const leave = (who, line, day = '2028-07-14') =>
  as(who, 'insert into public.bao_lines (day, line) values ($1, $2)', [day, line])

test('bao_lines: a person can add, read, change and delete their own', async () => {
  await leave(A, 'Soup day!')
  assert.equal((await as(A, "update public.bao_lines set line = 'Kopi first.'")).affectedRows, 1)
  assert.deepEqual((await as(A, 'select day, line from public.bao_lines')).rows, [{ day: '2028-07-14', line: 'Kopi first.' }])
  assert.equal((await as(A, 'delete from public.bao_lines')).affectedRows, 1)
})

test("bao_lines: someone else can't read, change, delete or add as them", async () => {
  await leave(A, 'Soup day!')
  assert.equal((await as(B, 'select * from public.bao_lines')).rows.length, 0)
  assert.equal((await as(B, "update public.bao_lines set line = 'x'")).affectedRows, 0)
  assert.equal((await as(B, 'delete from public.bao_lines')).affectedRows, 0)
  await assert.rejects(
    as(B, `insert into public.bao_lines (user_id, day, line) values ('${A}', '2028-07-15', 'x')`),
    /row-level security/,
  )
  await leave(B, 'Mine')
  await assert.rejects(as(B, `update public.bao_lines set user_id = '${A}', day = '2028-07-16'`), /row-level security/)
  assert.equal(await count('bao_lines'), 2)
})

test('bao_lines: a signed-out visitor gets nothing', async () => {
  await leave(A, 'Soup day!')
  await getsNothing(['select * from public.bao_lines', 'delete from public.bao_lines', "update public.bao_lines set line = 'x'"])
  await assert.rejects(leave(null, 'x'), /row-level security/)
})

test('bao_lines: one line a day, of 1 to 160 characters', async () => {
  await leave(A, '🥟'.repeat(160))
  await assert.rejects(leave(A, 'Another'), /duplicate key/)
  await as(
    A,
    `insert into public.bao_lines (day, line) values ('2028-07-14', 'Newer') on conflict (user_id, day) do update set line = excluded.line`,
  )
  assert.deepEqual((await as(A, 'select line from public.bao_lines')).rows, [{ line: 'Newer' }])
  await assert.rejects(leave(A, '', '2028-07-15'), /check constraint/)
  await assert.rejects(leave(A, 'x'.repeat(161), '2028-07-15'), /check constraint/)
  await assert.rejects(leave(A, 'x', '15 Jul 2028'), /check constraint/)
})

// The connector's own login, linked to A's diary
const link = (helper = H, owner = A) => db.query('insert into public.diary_helpers values ($1, $2)', [helper, owner])
const addFor = (who, owner, entry = meal()) =>
  as(who, 'insert into public.entries (user_id, id, details) values ($1, $2, $3::jsonb)', [owner, entry.id, JSON.stringify(entry)])
const fillDiary = async (who) => {
  for (const table of ['entries', 'favourites', 'preferences']) await as(who, ...add(table))
  await leave(who, 'Soup day!')
}
const tables = ['entries', 'favourites', 'preferences', 'bao_lines']

test('a linked helper can read, add, change and delete the owner’s meals', async () => {
  await link()
  await addFor(H, A)
  assert.equal((await as(A, 'select id from public.entries')).rows.length, 1)
  assert.equal((await as(H, 'update public.entries set details = $1::jsonb where user_id = $2', [JSON.stringify(meal({ name: 'Laksa' })), A])).affectedRows, 1)
  assert.equal((await as(H, "select details->>'name' as name from public.entries")).rows[0].name, 'Laksa')
  assert.equal((await as(H, 'delete from public.entries where user_id = $1', [A])).affectedRows, 1)
})

test('a linked helper can leave and replace the owner’s lines for Bao, but has no delete rule', async () => {
  await link()
  const line = (text) =>
    as(H, `insert into public.bao_lines (user_id, day, line) values ($1, '2028-07-14', $2)
      on conflict (user_id, day) do update set line = excluded.line returning line`, [A, text])
  await line('Soup day!')
  assert.deepEqual((await line('Kopi first.')).rows, [{ line: 'Kopi first.' }])
  assert.deepEqual((await as(A, 'select line from public.bao_lines')).rows, [{ line: 'Kopi first.' }])
  assert.equal((await as(H, 'delete from public.bao_lines')).affectedRows, 0)
})

test('a linked helper can read the owner’s favourites and preferences, but not change them', async () => {
  await link()
  await fillDiary(A)
  for (const table of ['favourites', 'preferences']) {
    assert.equal((await as(H, `select * from public.${table}`)).rows.length, 1)
    assert.equal((await as(H, `update public.${table} set details = details`)).affectedRows, 0)
    assert.equal((await as(H, `delete from public.${table}`)).affectedRows, 0)
  }
  await assert.rejects(
    as(H, "insert into public.favourites (user_id, id, details) values ($1, 'x', $2::jsonb)", [A, JSON.stringify(meal({ id: 'x' }))]),
    /row-level security/,
  )
  await db.exec('truncate public.preferences')
  await assert.rejects(as(H, "insert into public.preferences (user_id, details) values ($1, '{}')", [A]), /row-level security/)
})

test('a helper reaches only the diary it is linked to', async () => {
  await link()
  await fillDiary(B)
  for (const table of tables) assert.equal((await as(H, `select * from public.${table}`)).rows.length, 0, table)
  await assert.rejects(addFor(H, B, meal({ id: 'forged' })), /row-level security/)
  await addFor(H, A)
  await assert.rejects(as(H, 'update public.entries set user_id = $1', [B]), /row-level security|duplicate key/)
  // The link works one way only.
  await as(H, ...add('preferences'))
  assert.equal((await as(A, 'select * from public.preferences')).rows.length, 0)
})

test('without a link, or once it is removed, a login gets nothing', async () => {
  await fillDiary(A)
  const nothing = async () => {
    for (const table of tables) {
      assert.equal((await as(H, `select * from public.${table}`)).rows.length, 0, table)
      assert.equal((await as(H, `delete from public.${table}`)).affectedRows, 0, table)
    }
    await assert.rejects(addFor(H, A, meal({ id: 'forged' })), /row-level security/)
    await assert.rejects(
      as(H, "insert into public.bao_lines (user_id, day, line) values ($1, '2028-07-15', 'x')", [A]),
      /row-level security/,
    )
  }
  await nothing()
  await link()
  assert.equal((await as(H, 'select * from public.entries')).rows.length, 1)
  await db.exec('delete from public.diary_helpers')
  await nothing()
})

test('deleting the helper’s login removes its link and leaves the diary alone', async () => {
  const gone = '00000000-0000-0000-0000-00000000000d'
  await db.query('insert into auth.users values ($1)', [gone])
  await link(gone)
  await as(A, ...add('entries'))
  await db.query('delete from auth.users where id = $1', [gone])
  assert.equal(await count('diary_helpers'), 0)
  assert.equal(await count('entries'), 1)
})

test('only the database’s owner can change links, and only the helper sees its own', async () => {
  await link()
  assert.deepEqual((await as(H, 'select owner_id from public.diary_helpers')).rows, [{ owner_id: A }])
  for (const who of [A, B]) assert.equal((await as(who, 'select * from public.diary_helpers')).rows.length, 0)
  for (const who of [A, B, H, null])
    for (const sql of [`insert into public.diary_helpers values ('${B}', '${A}')`, `update public.diary_helpers set owner_id = '${B}'`, 'delete from public.diary_helpers'])
      await assert.rejects(as(who, sql), /permission denied/)
  await getsNothing(['select * from public.diary_helpers'])
  await assert.rejects(link(), /duplicate key/)
  await assert.rejects(link(B, B), /check constraint/)
})

test('the connector’s own way of saving works for a linked helper, and never replaces a meal', async () => {
  await link()
  const insert = (entry) =>
    as(H, `insert into public.entries (user_id, id, details) values ($1, $2, $3::jsonb)
      on conflict (user_id, id) do nothing returning id, details`, [A, entry.id, JSON.stringify(entry)])
  assert.equal((await insert(meal())).rows.length, 1)
  assert.equal((await insert(meal({ name: 'Laksa' }))).rows.length, 0)
  const { rows } = await as(H, 'select details, updated_at::text as seen from public.entries')
  assert.equal(rows[0].details.name, 'Fish soup')
  // A correction only lands on the version it read.
  const correct = () =>
    as(H, 'update public.entries set details = $1::jsonb, updated_at = now() + $2::interval where user_id = $3 and updated_at = $4::timestamptz returning id',
      [JSON.stringify(meal({ note: 'x' })), '1 second', A, rows[0].seen])
  assert.equal((await correct()).rows.length, 1)
  assert.equal((await correct()).rows.length, 0)
})

// A helper's key, which opens its owner's diary without signing in
const KEY = 'a-key-for-the-tests'
const fingerprint = (key) => createHash('sha256').update(key).digest('hex')
const register = (who = H, key = KEY) =>
  as(who, `insert into public.diary_keys (fingerprint) values ($1)
    on conflict (helper_id) do update set fingerprint = excluded.fingerprint`, [fingerprint(key)])
const keyed = (sql, params = [], key = KEY) => as(null, sql, params, key)
const addKeyed = (owner, entry = meal()) =>
  keyed('insert into public.entries (user_id, id, details) values ($1, $2, $3::jsonb)', [owner, entry.id, JSON.stringify(entry)])

test('a key opens the owner’s diary, for just what the connector does', async () => {
  await link()
  await register()
  assert.deepEqual((await keyed('select owner_id from public.diary_helpers')).rows, [{ owner_id: A }])
  await addKeyed(A)
  assert.equal((await as(A, 'select id from public.entries')).rows.length, 1)
  assert.equal((await keyed('update public.entries set details = $1::jsonb', [JSON.stringify(meal({ name: 'Laksa' }))])).affectedRows, 1)
  assert.equal((await keyed("select details->>'name' as name from public.entries")).rows[0].name, 'Laksa')
  assert.equal((await keyed('delete from public.entries')).affectedRows, 1)
  const line = () =>
    keyed(`insert into public.bao_lines (user_id, day, line) values ($1, '2028-07-14', 'Soup day!')
      on conflict (user_id, day) do update set line = excluded.line returning line`, [A])
  await line()
  assert.equal((await line()).rows.length, 1)
  await as(A, ...add('favourites'))
  assert.equal((await keyed('select * from public.favourites')).rows.length, 1)
  for (const sql of ['update public.favourites set details = details', 'delete from public.favourites', 'delete from public.bao_lines',
    'select * from public.preferences', 'select * from public.diary_keys', `select public.save_meal('{}'::jsonb)`])
    await assert.rejects(keyed(sql), /permission denied/, sql)
})

test('a key reaches no other diary', async () => {
  await link()
  await register()
  await fillDiary(B)
  await as(H, ...add('entries'))
  for (const table of ['entries', 'favourites', 'bao_lines']) assert.equal((await keyed(`select * from public.${table}`)).rows.length, 0, table)
  for (const owner of [B, H]) await assert.rejects(addKeyed(owner, meal({ id: 'forged' })), /row-level security/)
  await addKeyed(A)
  await assert.rejects(keyed('update public.entries set user_id = $1', [B]), /row-level security|duplicate key/)
})

test('an old, wrong or cut-off key opens nothing', async () => {
  await link()
  await register()
  await fillDiary(A)
  const reads = ['entries', 'favourites', 'bao_lines', 'diary_helpers'].map((table) => `select * from public.${table}`)
  await getsNothing([...reads, 'delete from public.entries'], [fingerprint(KEY), KEY + ' ', KEY.toUpperCase()])
  await register(H, 'a-newer-key')
  await getsNothing(reads, [KEY])
  assert.equal((await keyed('select * from public.entries', [], 'a-newer-key')).rows.length, 1)
  await db.exec('delete from public.diary_helpers')
  await getsNothing(reads, ['a-newer-key'])
  assert.equal(await count('diary_keys'), 0)
})

test('only a linked helper can set a key, and only its own', async () => {
  await assert.rejects(register(), /foreign key/)
  await link()
  await assert.rejects(register(B), /foreign key/)
  await register()
  for (const who of [A, B]) assert.equal((await as(who, 'select * from public.diary_keys')).rows.length, 0)
  await assert.rejects(as(B, `insert into public.diary_keys values ($1, $2)`, [H, fingerprint('x')]), /row-level security/)
  assert.equal((await as(B, 'update public.diary_keys set fingerprint = $1', [fingerprint('x')])).affectedRows, 0)
  await assert.rejects(as(H, "update public.diary_keys set fingerprint = 'plain-key'"), /check constraint/)
  await assert.rejects(as(H, 'select private.diary_for_key()'), /permission denied/)
})

const phone = 'https://web.push.apple.com/fictional'
const remind = (who, more = {}) => {
  const row = { endpoint: phone, breakfast: '08:00', lunch: '13:00', dinner: '19:00', ...more }
  const columns = Object.keys(row)
  return as(who, `insert into public.reminders (${columns}) values (${columns.map((_, i) => '$' + (i + 1))})
    on conflict (user_id) do update set ${columns.map((c) => `${c} = excluded.${c}`)}`, Object.values(row))
}
/** Which meals are due at a time in Singapore on 14 July 2028. */
const due = async (time, day = '2028-07-14') =>
  (await db.query('select meal from private.due_reminders($1)', [`${day}T${time}:00+08:00`])).rows.map((row) => row.meal)
const claim = async (time) =>
  (await db.query('select endpoint, meal from private.claim_reminders($1)', [`2028-07-14T${time}:00+08:00`])).rows

test('reminders: due from 2 hours after each meal, for an hour', async () => {
  await remind(A)
  for (const [time, meals] of [
    ['09:59', []], ['10:00', ['breakfast']], ['10:59', ['breakfast']], ['11:00', []],
    ['14:59', []], ['15:00', ['lunch']], ['21:00', ['dinner']], ['22:00', []], ['00:30', []],
  ]) assert.deepEqual(await due(time), meals, time)
  await remind(A, { lunch: null, dinner: '20:30' })
  assert.deepEqual(await due('15:00'), [])
  assert.deepEqual(await due('22:30'), ['dinner'])
  await remind(A, { endpoint: null })
  assert.deepEqual(await due('10:00'), [])
})

test('reminders: a meal logged within 2 hours of its time keeps Bao quiet, whoever logged it', async () => {
  await remind(A)
  const at = async (more) => {
    await db.exec('truncate public.entries')
    await save(A, meal({ kind: 'food', ...more }))
    return due('15:00')
  }
  for (const time of ['11:00', '13:15', '15:00']) assert.deepEqual(await at({ time }), [], time)
  for (const more of [{ time: '10:59' }, { time: '19:00' }, { time: '13:00', kind: 'drink' }, { time: '13:00', date: '2028-07-13' }])
    assert.deepEqual(await at(more), ['lunch'], JSON.stringify(more))
  await save(A, meal({ kind: 'drink', time: '08:10' }))
  assert.deepEqual(await due('10:00'), []) // kopi is a breakfast
  await db.exec('truncate public.entries')
  await save(B, meal({ kind: 'food', time: '13:00' }))
  assert.deepEqual(await due('15:00'), ['lunch'])
})

test('reminders: a birthday is a day off', async () => {
  await remind(A)
  await as(A, 'insert into public.preferences (details) values ($1::jsonb)', [JSON.stringify({ name: '', birthday: '07-14', quiet: false })])
  assert.deepEqual(await due('15:00'), [])
  assert.deepEqual(await due('15:00', '2028-07-15'), ['lunch'])
})

test('reminders: each meal is sent once a day, even after switching off and on', async () => {
  await remind(A)
  assert.deepEqual(await claim('15:00'), [{ endpoint: phone, meal: 'lunch' }])
  assert.deepEqual(await claim('15:30'), [])
  await remind(A, { endpoint: null })
  await remind(A)
  assert.deepEqual(await claim('15:30'), [])
  assert.deepEqual((await claim('21:00')).map((row) => row.meal), ['dinner'])
  assert.deepEqual(await due('15:00', '2028-07-15'), ['lunch'])
})

test('reminders: each person sees and changes only their own, and never when it was sent', async () => {
  await remind(A)
  assert.equal((await as(B, 'select * from public.reminders')).rows.length, 0)
  assert.equal((await as(B, 'update public.reminders set lunch = null')).affectedRows, 0)
  await assert.rejects(as(B, `insert into public.reminders (user_id) values ('${A}')`), /row-level security/)
  await assert.rejects(as(A, `update public.reminders set sent = '{}'`), /permission denied/)
  await db.exec("insert into public.push_key (key) values ('fictional')")
  assert.equal((await as(A, 'select key from public.push_key')).rows[0].key, 'fictional')
  await assert.rejects(as(A, "update public.push_key set key = 'mine'"), /permission denied/)
  await getsNothing(['select * from public.reminders', 'select * from public.push_key', 'delete from public.reminders'])
  for (const run of ['due_reminders()', 'claim_reminders()', 'ring_reminders()'])
    for (const who of [A, null]) await assert.rejects(as(who, `select private.${run}`), /permission denied/)
})

test('nudge_lines: only a key that opens the diary reads, adds and removes them', async () => {
  await link()
  const key = 'k'.repeat(64)
  await as(H, 'insert into public.diary_keys (fingerprint) values ($1)', [createHash('sha256').update(key).digest('hex')])
  const addLine = (owner, line, given = key) =>
    as(null, "insert into public.nudge_lines (user_id, meal, line) values ($1, 'lunch', $2) on conflict (user_id, meal, line) do nothing", [owner, line], given)
  await addLine(A, 'Soup?')
  await addLine(A, 'Soup?')
  await db.query("insert into public.nudge_lines (user_id, meal, line) values ($1, 'lunch', 'Not yours')", [B])
  assert.deepEqual((await as(null, 'select line from public.nudge_lines', [], key)).rows, [{ line: 'Soup?' }])
  await assert.rejects(addLine(B, 'Forged'), /row-level security/)
  await assert.rejects(addLine(A, 'Forged', 'wrong'), /row-level security/)
  for (const line of ['', 'x'.repeat(161)]) await assert.rejects(addLine(A, line), /check constraint/)
  await getsNothing(['select * from public.nudge_lines', 'delete from public.nudge_lines'])
  for (const who of [A, H]) await assert.rejects(as(who, 'select * from public.nudge_lines'), /permission denied/)
  assert.equal((await as(null, 'delete from public.nudge_lines', [], key)).affectedRows, 1)
  assert.equal(await count('nudge_lines'), 1)
})

test('reminders: the meal’s own lines take turns, a day each, with what the phone needs to open them', async () => {
  const seal = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) }
  await remind(A, seal)
  const claimed = async (day) =>
    (await db.query('select p256dh, auth, line from private.claim_reminders($1)', [`2028-07-${day}T15:00:00+08:00`])).rows
  assert.deepEqual(await claimed('20'), [{ ...seal, line: null }])
  for (const [who, forMeal, line] of [[A, 'lunch', 'One'], [A, 'lunch', 'Two'], [A, 'dinner', 'Later'], [B, 'lunch', 'Not yours']])
    await db.query('insert into public.nudge_lines (user_id, meal, line) values ($1, $2, $3)', [who, forMeal, line])
  const days = []
  for (const day of ['21', '22', '23']) days.push((await claimed(day))[0].line)
  assert.deepEqual([...new Set(days)].sort(), ['One', 'Two'])
  assert.ok(days[0] === days[2] && days[0] !== days[1])
  for (const more of [{ p256dh: 'short' }, { auth: 'not base64 at all!!!!!' }]) await assert.rejects(remind(A, more), /check constraint/)
})

test('reminders: only real push services and sensible times are accepted', async () => {
  for (const endpoint of ['https://evil.example/x', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.example/x'])
    await assert.rejects(remind(A, { endpoint }), /check constraint/)
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x']) await remind(A, { endpoint })
  for (const more of [{ breakfast: '10:00' }, { lunch: '15:00' }, { dinner: '23:00' }]) await assert.rejects(remind(A, more), /check constraint/)
})

test('reminders: the clock wakes the sender only when someone is due and the address is known', async () => {
  const { rows: [job] } = await db.query('select * from cron.job')
  assert.equal(job.schedule, '*/30 * * * *')
  await db.exec(job.command)
  assert.equal((await db.query('select * from net.calls')).rows.length, 0)
  await db.query('select private.ring_reminders()')
  assert.equal((await db.query('select * from net.calls')).rows.length, 0)
  await db.query("select vault.create_secret('https://bellyabs.test', 'project_url', '')")
  await db.query('select private.ring_reminders()')
  const { rows: [call] } = await db.query('select * from net.calls')
  assert.equal(call.url, 'https://bellyabs.test/functions/v1/reminders')
  assert.match(call.headers['x-reminder-bell'], /^[0-9a-f]{64}$/)
})

test('feelings: each person reaches only their own, and a key only its owner’s', async () => {
  await link()
  await register()
  const bout = (more = {}) => JSON.stringify({ id: 'bout-1', name: 'Headache', type: 'head', date: '2028-07-12', last_day: '2028-07-14', ...more })
  const insert = 'insert into public.feelings (user_id, id, details) values ($1, $2, $3::jsonb)'
  await as(A, insert, [A, 'bout-1', bout()])
  await as(B, insert, [B, 'bout-1', bout()])
  await keyed(insert, [A, 'bout-2', bout({ id: 'bout-2' })])
  await assert.rejects(as(B, insert, [A, 'bout-3', bout({ id: 'bout-3' })]), /row-level security/)
  await assert.rejects(keyed(insert, [B, 'bout-3', bout({ id: 'bout-3' })]), /row-level security/)
  const days = (await as(A, 'select day, last_day from public.feelings')).rows
  assert.deepEqual(days, Array(2).fill({ day: '2028-07-12', last_day: '2028-07-14' }))
  await getsNothing(['select * from public.feelings', 'update public.feelings set details = details', 'delete from public.feelings'])
  assert.equal((await as(B, 'delete from public.feelings')).affectedRows, 1)
  await assert.rejects(keyed('update public.feelings set user_id = $1', [B]), /row-level security/)
  assert.equal((await keyed('update public.feelings set details = details')).affectedRows, 2)
  assert.equal((await keyed('delete from public.feelings')).affectedRows, 2)
  await db.exec('delete from public.diary_helpers')
  await assert.rejects(keyed(insert, [A, 'bout-2', bout({ id: 'bout-2' })]), /row-level security/)
})

test('feelings: broken ones are refused', async () => {
  const save = (id, details) => as(A, 'insert into public.feelings (id, details) values ($1, $2::jsonb)', [id, JSON.stringify(details)])
  const good = { id: 'x', date: '2028-07-12', last_day: '2028-07-12' }
  for (const broken of [{ ...good, id: 'y' }, { ...good, date: undefined }, { ...good, last_day: undefined },
    { ...good, last_day: '2028-07-11' }, { ...good, note: 'x'.repeat(9000) }, []])
    await assert.rejects(save('x', broken), /check constraint/)
  await save('x', good)
})

for (const table of ['doctor_lines', 'kow_lines', 'coach_lines']) test(`${table}: a key leaves them, and only the owner reads them`, async () => {
  await link()
  await register()
  const line = (text, owner = A) =>
    keyed(`insert into public.${table} (user_id, day, line) values ($1, '2028-07-14', $2)
      on conflict (user_id, day) do update set line = excluded.line returning line`, [owner, text])
  await line('Rest.')
  assert.deepEqual((await line('Soup.')).rows, [{ line: 'Soup.' }])
  await assert.rejects(line('Soup.', B), /row-level security/)
  await assert.rejects(line('x'.repeat(161)), /check constraint/)
  assert.deepEqual((await as(A, `select line from public.${table}`)).rows, [{ line: 'Soup.' }])
  assert.equal((await as(B, `select * from public.${table}`)).rows.length, 0)
  await getsNothing([`select * from public.${table}`])
  for (const sql of [`update public.${table} set line = 'x'`, `delete from public.${table}`])
    await assert.rejects(as(A, sql), /permission denied/)
})

// Har Kow's books
const record = (table, id, details, owner, who, key) =>
  as(who, `insert into public.${table} (user_id, id, details) values ($1, $2, $3::jsonb)`, [owner, id, JSON.stringify({ id, ...details })], key)
const spent = { date: '2028-07-14', cents: 500 }
const rent = (more = {}) => ({ name: 'Rent', category: 'home', cents: 100_000, day: 31, from: '2028-01', method: 'card:blue', ...more })
const addDue = async (today, owner = A, who = A, key) => (await as(who, 'select public.add_due_bills($1, $2::date) as added', [owner, today], key)).rows[0].added
const dates = async () => (await db.query("select day from public.expenses order by day")).rows.map((r) => r.day)
const MONEY = { expenses: spent, regular_bills: rent(), cards: { name: 'Blue card' }, card_rates: { versions: [] } }

for (const [table, details] of Object.entries(MONEY)) {
  test(`${table}: only the owner and their own helper's key can reach them`, async () => {
    await link()
    await register()
    await record(table, 'mine', details, A, A)
    await record(table, 'claude', details, A, null, KEY)
    assert.equal((await keyed(`select id from public.${table}`)).rows.length, 2)
    assert.equal((await keyed(`update public.${table} set details = details`)).affectedRows, 2)
    assert.equal((await as(B, `select * from public.${table}`)).rows.length, 0)
    assert.equal((await as(B, `update public.${table} set details = details`)).affectedRows, 0)
    await assert.rejects(record(table, 'theirs', details, A, B), /row-level security/)
    await assert.rejects(record(table, 'theirs', details, B, null, KEY), /row-level security/)
    await getsNothing([`select * from public.${table}`, `update public.${table} set details = details`, `delete from public.${table}`])
    assert.equal(await count(table), 2)
  })
}

test('money: broken rows and card numbers are refused, and a card is never deleted', async () => {
  for (const [table, details] of [
    ['expenses', { ...spent, cents: -1 }], ['expenses', { ...spent, date: 'soon' }], ['expenses', { ...spent, id: 'other' }],
    ['regular_bills', rent({ day: 32 })], ['regular_bills', rent({ from: '2028-13' })],
    ['cards', { name: '4111 1111 1111 1111' }], ['cards', { name: 'x'.repeat(41) }], ['cards', { name: '' }], ['cards', {}],
  ])
    await assert.rejects(record(table, 'x', details, A, A), /check constraint/, JSON.stringify(details))
  await record('cards', 'blue', { name: 'Blue card' }, A, A)
  await assert.rejects(as(A, 'delete from public.cards'), /permission denied/)
})

test('card rates: broken rows are refused, none is deleted, and the value of a mile stays on its own', async () => {
  for (const details of [{}, { versions: 'all' }, { versions: [], id: 'other' }, { versions: [], pad: 'x'.repeat(263_000) }])
    await assert.rejects(record('card_rates', 'x', details, A, A), /check constraint/)
  await record('card_rates', 'blue', { versions: [] }, A, A)
  await assert.rejects(as(A, 'update public.card_rates set mile_value = 2'), /check constraint/)
  await as(A, 'update public.card_rates set mile_value = 0.02')
  await as(A, "update public.card_rates set details = details || '{\"versions\": []}'")
  assert.equal(Number((await db.query('select mile_value from public.card_rates')).rows[0].mile_value), 0.02)
  await assert.rejects(as(A, 'delete from public.card_rates'), /permission denied/)
})

test('a regular bill adds each month once, on its day or the month’s last', async () => {
  await record('regular_bills', 'rent', rent(), A, A)
  assert.equal(await addDue('2028-01-30'), 0)
  assert.equal(await addDue('2028-03-30'), 2)
  assert.deepEqual(await dates(), ['2028-01-31', '2028-02-29'])
  assert.equal(await addDue('2028-03-31'), 1)
  assert.equal(await addDue('2028-03-31'), 0)
  const { details } = (await db.query("select details from public.expenses where id = 'bill-rent-2028-01'")).rows[0]
  assert.deepEqual([details.name, details.cents, details.method], ['Rent', 100_000, 'card:blue'])
})

test('a deleted month stays deleted, and a new year carries on', async () => {
  await record('regular_bills', 'rent', rent({ day: 1, from: '2028-11' }), A, A)
  assert.equal(await addDue('2028-12-15'), 2)
  await as(A, "delete from public.expenses where id = 'bill-rent-2028-12'")
  assert.equal(await addDue('2029-01-01'), 1)
  assert.deepEqual(await dates(), ['2028-11-01', '2029-01-01'])
})

test('nobody else can make someone’s bills add themselves', async () => {
  await link()
  await register()
  await record('regular_bills', 'rent', rent({ from: '2028-07', day: 1 }), A, A)
  assert.equal(await addDue('2028-07-14', A, B), 0)
  for (const key of [undefined, '', 'wrong'])
    assert.equal(await addDue('2028-07-14', A, null, key).catch((error) => (assert.match(String(error), /permission denied/), 0)), 0)
  assert.equal(await count('expenses'), 0)
  assert.equal(await addDue('2028-07-14', A, null, KEY), 1)
})
