import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { bundle, target } from '../scripts/build-connector.mjs'

test('the file to deploy matches its source and pins its packages', async () => {
  const built = await readFile(target, 'utf8')
  assert.equal(built, await bundle(), 'Run npm run build:connector')
  const imports = [...built.matchAll(/^} from "(.+)";$|^import .* from "(.+)";$/gm)].map((m) => m[1] ?? m[2])
  assert.equal(new Set(imports).size, 3)
  for (const name of imports) assert.match(name, /^npm:@?[\w./-]+@\d+\.\d+\.\d+$/)
  assert.doesNotMatch(built, /SECRET_KEYS|SERVICE_ROLE|DB_URL/)
})
