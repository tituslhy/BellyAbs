import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const H = '00000000-0000-0000-0000-00000000000c'
const meal = (more = {}) => ({ id: 'meal-1', name: 'Fish soup', date: '2028-01-28', time: '12:30', ...more })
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
  insert into auth.users values ('${A}'), ('${B}'), ('${H}');`

before(async () => {
  db = await PGlite.create()
  await db.exec(supabase)
  const folder = new URL('../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(folder)).sort()) await db.exec(await readFile(new URL(file, folder), 'utf8'))
})
beforeEach(() => db.exec('truncate public.entries, public.favourites, public.preferences, public.bao_lines, public.diary_helpers, public.diary_keys'))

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
  assert.deepEqual(rows, [{ day: '2028-01-28', details: meal({ name: 'Sliced fish soup' }) }])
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
  const broken = [meal({ note: 'x'.repeat(8192) }), undated, meal({ date: '28 Jan 2028' }), meal({ date: null }), [meal()], meal({ id: '' }), meal({ id: null })]
  for (const entry of broken) await assert.rejects(save(A, entry), JSON.stringify(entry).slice(0, 80))
  await assert.rejects(as(A, "insert into public.entries (id, details) values ('other', $1::jsonb)", [JSON.stringify(meal())]))
  assert.equal(await count('entries'), 0)
})

const leave = (who, line, day = '2028-01-28') =>
  as(who, 'insert into public.bao_lines (day, line) values ($1, $2)', [day, line])

test('bao_lines: a person can add, read, change and delete their own', async () => {
  await leave(A, 'Soup day!')
  assert.equal((await as(A, "update public.bao_lines set line = 'Kopi first.'")).affectedRows, 1)
  assert.deepEqual((await as(A, 'select day, line from public.bao_lines')).rows, [{ day: '2028-01-28', line: 'Kopi first.' }])
  assert.equal((await as(A, 'delete from public.bao_lines')).affectedRows, 1)
})

test("bao_lines: someone else can't read, change, delete or add as them", async () => {
  await leave(A, 'Soup day!')
  assert.equal((await as(B, 'select * from public.bao_lines')).rows.length, 0)
  assert.equal((await as(B, "update public.bao_lines set line = 'x'")).affectedRows, 0)
  assert.equal((await as(B, 'delete from public.bao_lines')).affectedRows, 0)
  await assert.rejects(
    as(B, `insert into public.bao_lines (user_id, day, line) values ('${A}', '2028-01-29', 'x')`),
    /row-level security/,
  )
  await leave(B, 'Mine')
  await assert.rejects(as(B, `update public.bao_lines set user_id = '${A}', day = '2028-01-30'`), /row-level security/)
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
    `insert into public.bao_lines (day, line) values ('2028-01-28', 'Newer') on conflict (user_id, day) do update set line = excluded.line`,
  )
  assert.deepEqual((await as(A, 'select line from public.bao_lines')).rows, [{ line: 'Newer' }])
  await assert.rejects(leave(A, '', '2028-01-29'), /check constraint/)
  await assert.rejects(leave(A, 'x'.repeat(161), '2028-01-29'), /check constraint/)
  await assert.rejects(leave(A, 'x', '29 Jan 2028'), /check constraint/)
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
    as(H, `insert into public.bao_lines (user_id, day, line) values ($1, '2028-01-28', $2)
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
      as(H, "insert into public.bao_lines (user_id, day, line) values ($1, '2028-01-29', 'x')", [A]),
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
    keyed(`insert into public.bao_lines (user_id, day, line) values ($1, '2028-01-28', 'Soup day!')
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
