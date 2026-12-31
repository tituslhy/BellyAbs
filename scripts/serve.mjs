import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'
import { handleEstimate } from './estimate.mjs'

const { values } = parseArgs({ options: { port: { type: 'string', default: '4173' } } })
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
  '/food.webp': 'image/webp',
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
    const bytes = await readFile(new URL('../dist' + file, import.meta.url))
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
