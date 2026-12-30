import { describe, expect, it } from 'vitest'
import { E2EError } from './e2e'
import { generateHandoverKey, openBlob, openCard, openWrap, sealPackage } from './handoverCrypto'

const enc = new TextEncoder(), dec = new TextDecoder()

describe('hand-over package', () => {
  it('opens for each Mac it was sealed for, and for nobody else', async () => {
    const a = await generateHandoverKey(), b = await generateHandoverKey(), eve = await generateHandoverKey()
    const p = await sealPackage(enc.encode('the conversation'), { v: 1, name: 'fix it' }, [
      { deviceId: 'mac-a', publicKey: a.publicKey },
      { deviceId: 'mac-b', publicKey: b.publicKey },
    ])
    expect(p.wraps.map((w) => w.deviceId)).toEqual(['mac-a', 'mac-b'])
    for (const [me, i] of [[a, 0], [b, 1]] as const) {
      const key = await openWrap(me, p.wraps[i])
      expect(await openCard(key, p.card)).toEqual({ v: 1, name: 'fix it' })
      expect(dec.decode(await openBlob(key, p.blob))).toBe('the conversation')
    }
    // Another Mac's wrap, and a stranger's key: nothing.
    await expect(openWrap(a, p.wraps[1])).rejects.toBeInstanceOf(E2EError)
    await expect(openWrap(eve, p.wraps[0])).rejects.toBeInstanceOf(E2EError)
  })

  it('holds no plain text, and each sealing is different', async () => {
    const a = await generateHandoverKey()
    const text = 'PELICAN-42 '.repeat(50)
    const p1 = await sealPackage(enc.encode(text), { v: 1, name: 'secret name' }, [{ deviceId: 'm', publicKey: a.publicKey }])
    const p2 = await sealPackage(enc.encode(text), { v: 1, name: 'secret name' }, [{ deviceId: 'm', publicKey: a.publicKey }])
    const all = Buffer.from(p1.blob).toString('latin1') + Buffer.from(p1.card, 'base64url').toString('latin1') + JSON.stringify(p1.wraps)
    expect(all).not.toContain('PELICAN')
    expect(all).not.toContain('secret name')
    expect(Buffer.from(p1.blob).equals(Buffer.from(p2.blob))).toBe(false)
    expect(p1.wraps[0].w).not.toBe(p2.wraps[0].w)
  })

  it('a changed byte anywhere is refused: blob, card, wrap, ephemeral key', async () => {
    const a = await generateHandoverKey()
    const p = await sealPackage(enc.encode('x'.repeat(100)), { v: 1, name: 'n' }, [{ deviceId: 'm', publicKey: a.publicKey }])
    const key = await openWrap(a, p.wraps[0])
    const blob = new Uint8Array(p.blob)
    blob[20] ^= 1
    await expect(openBlob(key, blob)).rejects.toBeInstanceOf(E2EError)
    await expect(openBlob(key, p.blob.slice(0, 20))).rejects.toBeInstanceOf(E2EError)
    const flip = (s: string, i: number) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1)
    await expect(openCard(key, flip(p.card, 20))).rejects.toBeInstanceOf(E2EError)
    await expect(openCard(key, 'not base64 !!')).rejects.toBeInstanceOf(E2EError)
    await expect(openWrap(a, { e: p.wraps[0].e, w: flip(p.wraps[0].w, 30) })).rejects.toBeInstanceOf(E2EError)
    const other = await sealPackage(enc.encode('y'), {}, [{ deviceId: 'm', publicKey: a.publicKey }])
    await expect(openWrap(a, { e: other.wraps[0].e, w: p.wraps[0].w })).rejects.toBeInstanceOf(E2EError)
    // The card's key does not open the blob as a card, nor the other way round.
    await expect(openCard(key, Buffer.from(p.blob).toString('base64url'))).rejects.toBeInstanceOf(E2EError)
  })

  it('refuses to seal for nobody or for something that is not a key', async () => {
    await expect(sealPackage(enc.encode('x'), {}, [])).rejects.toBeInstanceOf(E2EError)
    await expect(sealPackage(enc.encode('x'), {}, [{ deviceId: 'm', publicKey: 'nope' }])).rejects.toBeInstanceOf(E2EError)
  })
})
