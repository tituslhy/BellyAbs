import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { handleEstimate } from './estimate.mjs'

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4173' },
    dir: { type: 'string', default: fileURLToPath(new URL('../dist', import.meta.url)) },
  },
})
if (!/^\d+$/.test(values.port) || Number(values.port) > 65535) throw new Error('Invalid --port')

const types = {
  '/index.html': 'text/html; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/app.css': 'text/css; charset=utf-8',
  '/sw.js': 'text/javascript; charset=utf-8',
  '/manifest.webmanifest': 'application/manifest+json',
  '/icon-192.png': 'image/png',
  '/icon-512.png': 'image/png',
  '/bao.webp': 'image/webp',
  '/dumplings-asleep.webp': 'image/webp',
  '/dumplings-family.webp': 'image/webp',
  '/bao-morning.webp': 'image/webp',
  '/bao-afternoon.webp': 'image/webp',
  '/bao-dinner.webp': 'image/webp',
  '/bao-night.webp': 'image/webp',
  '/bao-unwell.webp': 'image/webp',
  '/bao-company.webp': 'image/webp',
  '/bao-dashboard.webp': 'image/webp',
  '/bao-deadlift.webp': 'image/webp',
  '/doctor-siu-mai.webp': 'image/webp',
  '/doctor-siu-mai-clipboard.webp': 'image/webp',
  '/doctor-siu-mai-kopi.webp': 'image/webp',
  '/doctor-siu-mai-night.webp': 'image/webp',
  '/doctor-siu-mai-soup.webp': 'image/webp',
  '/doctor-siu-mai-unimpressed.webp': 'image/webp',
  '/doctor-siu-mai-celebrating.webp': 'image/webp',
  '/cheong-fun.webp': 'image/webp',
  '/cheong-fun-folded.webp': 'image/webp',
  '/cheong-fun-whistle.webp': 'image/webp',
  '/cheong-fun-proud.webp': 'image/webp',
  '/har-kow.webp': 'image/webp',
  '/har-kow-morning.webp': 'image/webp',
  '/har-kow-lunch.webp': 'image/webp',
  '/har-kow-evening.webp': 'image/webp',
  '/har-kow-night.webp': 'image/webp',
  '/food.webp': 'image/webp',
}

for (const { id } of JSON.parse(await readFile(new URL('../src/festivals.json', import.meta.url), 'utf8'))) {
  types[`/${id}.webp`] = 'image/webp'
}

const server = createServer(async (request, response) => {
  if(request.method==='POST' && request.url==='/api/estimate'){
    return handleEstimate(request,response,server.address().port)
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return response.writeHead(405, { Allow: 'GET, HEAD' }).end()
  }
  const path = request.url.split('?')[0]
  const file = path === '/' ? '/index.html' : path
  if (!Object.hasOwn(types, file)) return response.writeHead(404).end()

  try {
    const bytes = await readFile(resolve(values.dir, file.slice(1)))
    response
      .writeHead(200, {
        'Content-Type': types[file],
        'Content-Length': bytes.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      })
      .end(bytes)
  } catch {
    response.writeHead(404).end()
  }
})
server.listen(Number(values.port), '127.0.0.1', () => {
  console.log(`BellyAbs at http://127.0.0.1:${server.address().port}/`)
})
