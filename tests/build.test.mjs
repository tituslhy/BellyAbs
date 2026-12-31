import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const { BELLYABS_SUPABASE_URL, BELLYABS_SUPABASE_PUBLISHABLE_KEY, ...clean } = process.env
const url = 'https://bellyabs.test'
async function build(settings) {
  const out = await mkdtemp(join(tmpdir(), 'bellyabs-build-'))
  const { status, stderr } = spawnSync(process.execPath, ['scripts/build.mjs', '--out', out], {
    env: { ...clean, ...settings },
    encoding: 'utf8',
  })
  return { out, status, stderr, files: await readdir(out) }
}

test('the build stops and names the setting that is missing', async () => {
  const none = await build({})
  assert.notEqual(none.status, 0)
  assert.match(none.stderr, /BELLYABS_SUPABASE_URL/)
  assert.deepEqual(none.files, [])
  const half = await build({ BELLYABS_SUPABASE_URL: url })
  assert.match(half.stderr, /BELLYABS_SUPABASE_PUBLISHABLE_KEY/)
})

test('the build refuses anything but a publishable key, without printing it', async () => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  for (const key of ['sb_secret_example', ' sb_secret_example', 'mystery', 'a.b.c', `${part({ alg: 'HS256' })}.${part({ role: 'service_role' })}.x`]) {
    const { status, stderr, files } = await build({ BELLYABS_SUPABASE_URL: url, BELLYABS_SUPABASE_PUBLISHABLE_KEY: key })
    assert.notEqual(status, 0)
    assert.match(stderr, /not the publishable key/)
    assert.equal(stderr.includes(key), false)
    assert.deepEqual(files, [])
  }
})

test('the build refuses anything but a plain web address, without printing it', async () => {
  for (const address of ['sb_secret_example', 'postgresql://postgres:example@db.bellyabs.test:5432/postgres', 'http://bellyabs.test',
    'https://user:example@bellyabs.test', 'https://bellyabs.test/sb_secret_example', 'https://bellyabs.test?key=example', 'https://bellyabs.test#example']) {
    const { status, stderr, files } = await build({ BELLYABS_SUPABASE_URL: address, BELLYABS_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example' })
    assert.notEqual(status, 0, address)
    assert.match(stderr, /BELLYABS_SUPABASE_URL/)
    assert.equal(stderr.includes(address), false)
    assert.deepEqual(files, [])
  }
})

test('the build goes to the chosen folder', async () => {
  const { out, status, stderr } = await build({ BELLYABS_SUPABASE_URL: url, BELLYABS_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example' })
  assert.equal(status, 0, stderr)
  assert.match(await readFile(join(out, 'sw.js'), 'utf8'), /bellyabs-shell-/)
})
