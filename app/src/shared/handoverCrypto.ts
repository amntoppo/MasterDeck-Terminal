/**
 * The sealed package of a hand-over (#215): the conversation under a random content key, and that
 * key wrapped once for each of the receiving teammate's Macs. The server stores all of it and can
 * read none. P-256 ECDH, HKDF-SHA-256 and AES-256-GCM, as the browser bridge (`e2e.ts`).
 */
import { fromB64u, toB64u } from './b64'
import { CURVE, E2EError, exportPrivate, generateStatic, importPrivate, importPublic, publicRaw } from './e2e'
import { PUBKEY_RE } from './remote'

const subtle = globalThis.crypto.subtle
const enc = new TextEncoder(), dec = new TextDecoder()
type Bytes = Uint8Array<ArrayBuffer>
const cat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
const AAD_BLOB = enc.encode('masterdeck-handover-blob-v1')
const AAD_CARD = enc.encode('masterdeck-handover-card-v1')
const AAD_WRAP = enc.encode('masterdeck-handover-wrap-v1')

export interface HandoverKeyPair {
  publicKey: string
  /** PKCS#8, base64url: kept on this Mac only. */
  privateKey: string
}
export async function generateHandoverKey(): Promise<HandoverKeyPair> {
  const k = await generateStatic(true)
  return { publicKey: await publicRaw(k.publicKey), privateKey: await exportPrivate(k.privateKey) }
}

const aesKey = (raw: Bytes) => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
async function seal(key: CryptoKey, data: Bytes, aad: Bytes): Promise<Bytes> {
  const n = crypto.getRandomValues(new Uint8Array(12))
  return cat(n, new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: n, additionalData: aad }, key, data)))
}
async function open(key: CryptoKey, sealed: Uint8Array, aad: Bytes): Promise<Bytes> {
  if (sealed.length < 12 + 16) throw new E2EError('malformed input')
  try {
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12), additionalData: aad }, key, sealed.slice(12)))
  } catch {
    throw new E2EError('could not be opened')
  }
}

/** The key that wraps the content key for one Mac: ECDH of the ephemeral key and the Mac's, bound to both public keys. */
async function kek(priv: CryptoKey, otherPub: string, ePub: string, devicePub: string): Promise<CryptoKey> {
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: await importPublic(otherPub) }, priv, 256))
  const salt = new Uint8Array(await subtle.digest('SHA-256', cat(enc.encode('masterdeck-handover-v1'), fromB64u(ePub), fromB64u(devicePub))))
  const base = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
  return aesKey(new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('wrap') }, base, 256)))
}

export interface SealedPackage {
  blob: Bytes
  card: string
  wraps: { deviceId: string; e: string; w: string }[]
}

/** Seal `payload` (already compressed) and `card` for these Macs. Throws E2EError on a key that is not one. */
export async function sealPackage(payload: Uint8Array, card: unknown, devices: { deviceId: string; publicKey: string }[]): Promise<SealedPackage> {
  if (!devices.length) throw new E2EError('nobody to seal for')
  const ck = crypto.getRandomValues(new Uint8Array(32))
  const key = await aesKey(ck)
  const wraps: SealedPackage['wraps'] = []
  for (const d of devices) {
    if (!PUBKEY_RE.test(d.publicKey)) throw new E2EError('malformed public key')
    const e = (await subtle.generateKey(CURVE, false, ['deriveBits'])) as CryptoKeyPair
    const ePub = await publicRaw(e.publicKey)
    const w = await seal(await kek(e.privateKey, d.publicKey, ePub, d.publicKey), ck, AAD_WRAP)
    wraps.push({ deviceId: d.deviceId, e: ePub, w: toB64u(w) })
  }
  return {
    blob: await seal(key, new Uint8Array(payload), AAD_BLOB),
    card: toB64u(await seal(key, enc.encode(JSON.stringify(card)), AAD_CARD)),
    wraps,
  }
}

/** The content key, with this Mac's private key. Throws E2EError when the wrap is not for this key. */
export async function openWrap(me: HandoverKeyPair, wrap: { e: string; w: string }): Promise<CryptoKey> {
  if (!PUBKEY_RE.test(wrap.e)) throw new E2EError('malformed public key')
  let w: Bytes
  try {
    w = fromB64u(wrap.w)
  } catch {
    throw new E2EError('malformed input')
  }
  const ck = await open(await kek(await importPrivate(me.privateKey), wrap.e, wrap.e, me.publicKey), w, AAD_WRAP)
  if (ck.length !== 32) throw new E2EError('malformed input')
  return aesKey(ck)
}

export async function openCard(key: CryptoKey, card: string): Promise<unknown> {
  let b: Bytes
  try {
    b = fromB64u(card)
  } catch {
    throw new E2EError('malformed input')
  }
  try {
    return JSON.parse(dec.decode(await open(key, b, AAD_CARD)))
  } catch (e) {
    throw e instanceof E2EError ? e : new E2EError('malformed input')
  }
}

/** The (still compressed) payload. */
export const openBlob = (key: CryptoKey, blob: Uint8Array): Promise<Bytes> => open(key, blob, AAD_BLOB)
