// Web Push without a message inside. The phone picks the words itself (see scripts/sw.js), so nothing about
// anyone's meals goes through Apple or Google. That also means there is nothing to encrypt.
import { Buffer } from 'node:buffer'

const base64 = (bytes) => Buffer.from(bytes).toString('base64url')
const bytes = (text) => new TextEncoder().encode(text)
const CURVE = { name: 'ECDSA', namedCurve: 'P-256' }

export async function makeKeys() {
  const pair = await crypto.subtle.generateKey(CURVE, true, ['sign', 'verify'])
  return {
    publicKey: base64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    jwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  }
}

/** Proof that the push comes from us (VAPID, RFC 8292). `contact` is who the push service can complain to. */
async function signed(endpoint, { publicKey, jwk }, contact) {
  const key = await crypto.subtle.importKey('jwk', jwk, CURVE, false, ['sign'])
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact }
  const body = [{ typ: 'JWT', alg: 'ES256' }, claims].map((part) => base64(bytes(JSON.stringify(part)))).join('.')
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(body))
  return `vapid t=${body}.${base64(signature)}, k=${publicKey}`
}

/** 'sent', 'gone' (that device said goodbye), 'refused' (worth another try) or 'unsure' (it may have arrived). */
export async function send(endpoint, keys, contact, post = fetch) {
  try {
    const reply = await post(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      // More than an hour late is too late. There is no Topic header, because Apple refused ours in Dad Band.
      headers: { Authorization: await signed(endpoint, keys, contact), TTL: '3600', Urgency: 'normal' },
    })
    if (reply.ok) return 'sent'
    if (reply.status === 404 || reply.status === 410) return 'gone'
    // The reason, never the address.
    console.error('refused', new URL(endpoint).host, reply.status, (await reply.text().catch(() => '')).slice(0, 200))
    return 'refused'
  } catch {
    return 'unsure'
  }
}

/** Compares without giving away how much of it was right. */
export async function matches(given, real) {
  if (!given || !real) return false
  const digest = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(text)))
  const [a, b] = await Promise.all([digest(given), digest(real)])
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), 0) === 0
}
