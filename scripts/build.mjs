import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { build } from 'esbuild'
import sharp from 'sharp'

const { outputFiles } = await build({
  entryPoints: ['src/main.tsx'],
  outfile: 'dist/app.js',
  bundle: true,
  external: ['/food.webp'],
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

for (const [name, width] of [
  ['bao', 640],
  ['food', 1050],
]) {
  files[`${name}.webp`] = await sharp(`public/${name}.png`)
    .resize(width)
    .webp({ quality: 93, alphaQuality: 100, effort: 5 })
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

await mkdir('dist', { recursive: true })
await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile('dist/' + name, bytes)))
await writeFile('dist/sw.js', `const cacheName = 'bellyabs-shell-${version}'\n` + worker)
