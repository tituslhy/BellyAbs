import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseArgs, parseEnv } from 'node:util'
import { build } from 'esbuild'
import sharp from 'sharp'

const { values } = parseArgs({ options: {
  out: { type: 'string', default: 'dist' },
  env: { type: 'string', default: '.env.local' },
} })

// Both end up in the public app, so only a plain address and the key that is meant to be public may pass.
// They can be kept in .env.local. The .env file is never read, because it can hold a paid API key.
const local = parseEnv(await readFile(values.env, 'utf8').catch(() => ''))
const [address, key] = ['BELLYABS_SUPABASE_URL', 'BELLYABS_SUPABASE_PUBLISHABLE_KEY'].map((name) => {
  const value = process.env[name] || local[name]
  if (!value) throw new Error(`Set ${name} before building. See the README.`)
  return value
})
function isPublic(key) {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon' // the older kind
  } catch {
    return false
  }
}
function isPlainAddress(value) {
  // Compared as text, so a password, path or key hidden in the address is refused too.
  return URL.canParse(value) && new URL(value).protocol === 'https:' && new URL(value).origin === value.replace(/\/$/, '')
}
if (!isPlainAddress(address)) {
  throw new Error('BELLYABS_SUPABASE_URL must be the project address, like https://example.supabase.co')
}
if (!isPublic(key)) {
  throw new Error('BELLYABS_SUPABASE_PUBLISHABLE_KEY is not the publishable key.')
}

const { outputFiles } = await build({
  entryPoints: ['src/main.tsx'],
  outfile: 'dist/app.js',
  bundle: true,
  external: ['/food.webp'],
  define: {
    BELLYABS_SUPABASE_URL: JSON.stringify(address),
    BELLYABS_SUPABASE_PUBLISHABLE_KEY: JSON.stringify(key),
  },
  minify: true,
  jsx: 'automatic',
  loader: { '.woff2': 'dataurl', '.woff': 'dataurl' },
  legalComments: 'inline',
  write: false,
})

const files = {
  'index.html': await readFile('public/index.html'),
  'manifest.webmanifest': await readFile('public/manifest.webmanifest'),
}
for (const file of outputFiles) files[basename(file.path)] = file.contents

const festivals = JSON.parse(await readFile('src/festivals.json', 'utf8'))
const bao = ['bao', 'bao-morning', 'bao-afternoon', 'bao-dinner', 'bao-night', 'bao-company', 'bao-dashboard', 'bao-unwell']
const kow = ['', '-morning', '-lunch', '-evening', '-night'].map((outfit) => 'har-kow' + outfit)
const coach = ['', '-folded', '-whistle', '-proud'].map((pose) => 'cheong-fun' + pose)
const doctor = ['', '-clipboard', '-kopi', '-night', '-soup', '-unimpressed', '-celebrating'].map((pose) => 'doctor-siu-mai' + pose)
// A third number is the quality, lower for the big festival pictures: every update downloads them all.
for (const [name, width, quality = 93] of [...[...bao, ...doctor, ...kow, ...coach].map((name) => [name, 640]), ['food', 1050], ['dumplings-asleep', 1200], ['bao-deadlift', 960], ...festivals.map(({ id }) => [id, 1200, 85]), ['dumplings-family', 1050]]) {
  files[`${name}.webp`] = await sharp(`public/${name}.png`)
    .resize(width)
    .webp({ quality, alphaQuality: 100, effort: 5 })
    .toBuffer()
}
for (const size of [192, 512]) {
  const padding = Math.round(size * 0.06)
  files[`icon-${size}.png`] = await sharp('public/bao.png')
    .resize(size - 2 * padding)
    .flatten({ background: '#f3e5ff' })
    .extend({ top: padding, bottom: padding, left: padding, right: padding, background: '#f3e5ff' })
    .png()
    .toBuffer()
}

// Pin every response so a rebuild during installation cannot mix two app versions.
const integrity = {}
for (const [name, bytes] of Object.entries(files)) {
  integrity['/' + name] = 'sha256-' + createHash('sha256').update(bytes).digest('base64')
}
const worker =
  `const assets = ${JSON.stringify(integrity)}\n` + (await readFile('scripts/sw.js', 'utf8'))
const version = createHash('sha256').update(worker).digest('hex').slice(0, 16)

await mkdir(values.out, { recursive: true })
await Promise.all(
  Object.entries(files).map(([name, bytes]) => writeFile(join(values.out, name), bytes)),
)
await writeFile(join(values.out, 'sw.js'), `const cacheName = 'bellyabs-shell-${version}'\n` + worker)
