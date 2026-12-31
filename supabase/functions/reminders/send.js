// Web Push. Words from Claude travel sealed, so Apple and Google can't read them. Without any, the push is empty
// and the phone picks a line itself (see scripts/sw.js).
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

async function derive(secret, salt, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** Seals words so that only this phone can open them (RFC 8291). Tests pass their own `pair` and `salt`. */
export async function seal(words, { p256dh, auth }, pair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const mine = pair ?? (await crypto.subtle.generateKey(curve, true, ['deriveBits']))
  const myPublic = Buffer.from(await crypto.subtle.exportKey('raw', mine.publicKey))
  const theirPublic = Buffer.from(p256dh, 'base64url')
  const theirs = await crypto.subtle.importKey('raw', theirPublic, curve, false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256)
  const info = Buffer.concat([bytes('WebPush: info\0'), theirPublic, myPublic])
  const secret = await derive(shared, Buffer.from(auth, 'base64url'), info, 32)
  const key = await crypto.subtle.importKey(
    'raw', await derive(secret, salt, bytes('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'],
  )
  const iv = await derive(secret, salt, bytes('Content-Encoding: nonce\0'), 12)
  // The 2 marks the end of the last, and only, record.
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.concat([bytes(words), Buffer.of(2)]))
  // The record size (4096), then the length of the public key.
  return Buffer.concat([salt, Buffer.of(0, 0, 16, 0, myPublic.length), myPublic, Buffer.from(sealed)])
}

/** 'sent', 'gone' (that device said goodbye), 'refused' (worth another try) or 'unsure' (it may have arrived). */
export async function send({ endpoint, p256dh, auth }, keys, contact, words, post = fetch) {
  try {
    const sealed = words && p256dh && auth ? { body: await seal(words, { p256dh, auth }) } : {}
    const reply = await post(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      // More than an hour late is too late. There is no Topic header, because Apple refused ours in Dad Band.
      headers: {
        Authorization: await signed(endpoint, keys, contact),
        TTL: '3600',
        Urgency: 'normal',
        ...(sealed.body && { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }),
      },
      ...sealed,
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
