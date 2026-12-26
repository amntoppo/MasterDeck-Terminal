import { describe, expect, it } from 'vitest'
import { randomShareKey, shareMacHandshake, type Channel, type Hs1, type Hs3 } from './e2e'
import { createShareViewer, type ShareEvent, type ShareSocket } from './shareClient'

const ID = 'abcdefghijklmnopqrstuv'
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms))

/** A stand-in for the server and the Mac: one socket at a time, the Mac's side of the handshake with `macKey`. */
function world(macKey: string) {
  const socks: (ShareSocket & { sent: string[]; closed: boolean; url: string })[] = []
  let mac: { confirm?: (h: Hs3) => Promise<Channel>; ch?: Channel } = {}
  const got: unknown[] = []
  const socket = (url: string) => {
    const s = {
      url, sent: [] as string[], closed: false, onopen: null, onmessage: null, onclose: null,
      send(d: string) {
        s.sent.push(d)
        const m = JSON.parse(d) as { t: string; d?: string }
        if (m.t !== 'frame') return
        void (async () => {
          if (!mac.ch && !mac.confirm) {
            const h = await shareMacHandshake(macKey, ID, JSON.parse(m.d!) as Hs1)
            mac.confirm = h.confirm
            s.onmessage?.({ data: JSON.stringify({ t: 'frame', d: JSON.stringify(h.hs2) }) })
          } else if (!mac.ch) mac.ch = await mac.confirm!(JSON.parse(m.d!) as Hs3)
          else got.push(await mac.ch.open(m.d!))
        })()
      },
      close() { s.closed = true },
    } as ShareSocket & { sent: string[]; closed: boolean; url: string }
    mac = {}
    socks.push(s)
    return s
  }
  const last = () => socks.at(-1)!
  return {
    socket, socks, got, last,
    open: () => last().onopen?.(),
    desktop: (online: boolean) => last().onmessage?.({ data: JSON.stringify({ t: 'desktop', desktop: { online } }) }),
    macSays: async (m: unknown) => last().onmessage?.({ data: JSON.stringify({ t: 'frame', d: await mac.ch!.seal(m) }) }),
    close: (code: number) => last().onclose?.({ code }),
    ready: () => !!mac.ch,
  }
}
const viewer = (w: ReturnType<typeof world>, key: string) => {
  const events: ShareEvent[] = []
  const v = createShareViewer({ url: 'wss://x/share/socket', id: ID, key, socket: w.socket, on: (e) => events.push(e), backoffMs: [1], handshakeMs: 40, pingMs: 100_000 })
  return { v, events }
}

describe('createShareViewer', () => {
  it('waits for the Mac, shakes hands with the link’s key and passes on what the Mac shows', async () => {
    const key = randomShareKey(), w = world(key), { v, events } = viewer(w, key)
    expect(w.last().url).toBe(`wss://x/share/socket?id=${ID}`)
    w.open()
    w.desktop(false)
    expect(events.at(-1)).toEqual({ t: 'phase', phase: 'macOffline' })
    expect(w.last().sent).toEqual([]) // nothing is sent to a Mac that is not there
    w.desktop(true)
    await tick(60)
    expect(w.ready()).toBe(true)
    expect(events.at(-1)).toEqual({ t: 'phase', phase: 'open' })
    await w.macSays({ k: 'hello', v: 1, expiresAt: Date.now() + 60_000 })
    await w.macSays({ k: 'details', d: { name: 'fix login', state: 'working', prs: [{ url: 'https://evil.example/pull/1' }], ticket: { repo: 'acme/api', number: 12, url: 'javascript:alert(1)' } } })
    await w.macSays({ k: 'screen', cols: 100, rows: 30, d: 'S' })
    await w.macSays({ k: 'data', d: 'more' })
    await w.macSays({ k: 'size', cols: 80, rows: 0 }) // not a size: dropped
    await w.macSays({ k: 'status', session: 'ended' })
    await tick()
    expect(events.slice(-4)).toEqual([
      // Links are rebuilt from the repository and number: never the address the channel carried.
      { t: 'details', d: { name: 'fix login', state: 'working', prs: [], ticket: { repo: 'acme/api', number: 12, url: 'https://github.com/acme/api/issues/12' } } },
      { t: 'screen', cols: 100, rows: 30, d: 'S' },
      { t: 'data', d: 'more' },
      { t: 'status', session: 'ended' },
    ])
    v.visible(false)
    v.resync()
    await tick()
    expect(w.got).toEqual([{ k: 'visible', on: false }, { k: 'resync' }])
    v.stop()
    expect(w.last().closed).toBe(true)
  })

  it('a wrong key shows nothing: the Mac’s answer does not check and the viewer starts over', async () => {
    const w = world(randomShareKey()), { v, events } = viewer(w, randomShareKey())
    w.open()
    w.desktop(true)
    await tick(60)
    expect(events.some((e) => e.t === 'phase' && e.phase === 'open')).toBe(false)
    expect(w.socks.length).toBeGreaterThan(1)
    v.stop()
  })

  it('says why a link is over and stops trying', async () => {
    for (const [code, why] of [[4003, 'revoked'], [4010, 'expired'], [4011, 'full']] as const) {
      const key = randomShareKey(), w = world(key), { events } = viewer(w, key)
      w.open()
      w.close(code)
      await tick(20)
      expect(events.at(-1)).toEqual({ t: 'over', why })
      expect(w.socks).toHaveLength(1)
    }
  })

  it('a link the server refuses three times in a row is gone; a socket that did open is tried again', async () => {
    const key = randomShareKey(), w = world(key), { events } = viewer(w, key)
    w.close(1006)
    await tick(15)
    w.close(1006)
    await tick(15)
    expect(events.at(-1)).toEqual({ t: 'phase', phase: 'connecting' })
    w.close(1006)
    expect(events.at(-1)).toEqual({ t: 'over', why: 'gone' })
    const w2 = world(key), b = viewer(w2, key)
    w2.open()
    w2.close(4008)
    await tick(15)
    expect(w2.socks).toHaveLength(2)
    expect(b.events.at(-1)).toEqual({ t: 'phase', phase: 'connecting' })
    b.v.stop()
  })

  it('the Mac’s goodbye ends it with the reason, and the link’s own time ends it without the Mac', async () => {
    const key = randomShareKey(), w = world(key), { events } = viewer(w, key)
    w.open()
    w.desktop(true)
    await tick(60)
    await w.macSays({ k: 'bye', why: 'revoked' })
    await tick()
    expect(events.at(-1)).toEqual({ t: 'over', why: 'revoked' })
    const w2 = world(key), b = viewer(w2, key)
    w2.open()
    w2.desktop(true)
    await tick(60)
    await w2.macSays({ k: 'hello', v: 1, expiresAt: Date.now() + 30 })
    await tick(80)
    expect(b.events.at(-1)).toEqual({ t: 'over', why: 'expired' })
  })
})
