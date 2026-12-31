// Builds the one file that Supabase runs for the Claude connector.
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

export const target = 'supabase/functions/diary/index.js'

/** Packages stay outside the file, pinned to the versions the tests ran with. */
const pinned = {
  name: 'pinned-packages',
  setup(bundler) {
    bundler.onResolve({ filter: /^[^./]/ }, async ({ path, kind }) => {
      if (kind === 'entry-point') return
      const { version } = JSON.parse(await readFile(`node_modules/${path}/package.json`, 'utf8'))
      return { path: `npm:${path}@${version}`, external: true }
    })
  },
}

export async function bundle() {
  const { outputFiles } = await build({
    entryPoints: ['connector/index.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    charset: 'utf8',
    plugins: [pinned],
    banner: { js: '// Built from connector/ by "npm run build:connector". Edit the source, not this file.' },
  })
  return outputFiles[0].text
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeFile(target, await bundle())
  console.log(`Built ${target}`)
}
