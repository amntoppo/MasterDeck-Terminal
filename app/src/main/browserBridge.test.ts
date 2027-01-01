/* eslint-disable @typescript-eslint/no-explicit-any */
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { applyPatch, deepClone } from 'fast-json-patch'
import { browserHandshake, commitment, generateStatic, publicRaw, randomNonce, words, type Channel } from '@shared/e2e'
import { CH } from '@shared/ipc'
import { DECK_ACCESS } from '@shared/remoteDeck'
import { MAX_FRAME, PROTOCOL_VERSION } from '@shared/remote'
import { accountChange, BrowserBridge, userChanged } from './browserBridge'
import { BrowserStore } from './browserStore'

const EMAIL = 'me@x.com'
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

async function world(impl?: (ch: string, a: unknown[]) => Promise<unknown>) {
  const mac = await generateStatic(true)
  const macPub = await publicRaw(mac.publicKey)
  const store = new BrowserStore(join(mkdtempSync(join(tmpdir(), 'bridge-')), 'browsers.json'))
  const w = {
    mac, macPub, store,
    sent: [] as any[],
    logs: [] as string[],
    /** What the bridge asked of the direct port (#192); `directOpen` are the keys whose end is open. */
    direct: [] as any[],
    directOpen: new Set<string>(),
    noDirect: false,
    changes: 0,
    sendOk: true,
    revokeOk: true,
    t: 1_000_000,
    acct: { userId: 'u1', email: EMAIL } as { userId: string; email: string } | null,
    state: { n: 0 } as unknown,
    call: vi.fn(async (ch: string, a: unknown[]): Promise<unknown> => (ch === CH.getState ? w.state : impl ? impl(ch, a) : 'ok')),
    bridge: null as unknown as BrowserBridge,
  }
  w.bridge = new BrowserBridge({
    get direct() {
      return w.noDirect
        ? undefined
        : {
            signal: (key: string, m: unknown) => void w.direct.push({ t: 'signal', key, m }),
            send: (key: string, s: string) => (w.directOpen.has(key) ? (w.direct.push({ t: 'send', key, s }), true) : false),
            close: (key: string) => void (w.directOpen.delete(key), w.direct.push({ t: 'close', key })),
          }
    },
    store,
    key: () => ({ pair: mac, publicKey: macPub }),
    account: () => w.acct,
    send: (m) => (w.sent.push(m), w.sendOk),
    revokeRemote: async (id) => (w.sent.push({ t: 'DELETE', id }), w.revokeOk),
    call: (ch, a) => w.call(ch, a),
    onChange: () => void w.changes++,
    hello: { appVersion: '9.9.9', platform: 'darwin', home: '/Users/me' },
    now: () => w.t,
    batchMs: 20,
    stateMs: 60,
    resyncMs: 60,
    log: (l) => void w.logs.push(l),
    logins: () => ['alice', 'bob-work'],
    ticketAccount: (tab) => (tab === 'held' ? 'bob-work' : null),
    prReviewAccount: (tab) => (tab === 'held' ? 'bob-work' : null),
  })
  return w
}
type W = Awaited<ReturnType<typeof world>>
const of = (w: W, t: string) => w.sent.filter((m) => m.t === t)

/** Request + Mac nonce; returns what the browser committed to. */
async function request(w: W, id = 'b1', email = EMAIL) {
  const browser = await generateStatic(false)
  const pub = await publicRaw(browser.publicKey), nB = randomNonce()
  await w.bridge.onServer({ t: 'browserRequest', id, name: 'Chrome', email, commit: await commitment(pub, nB), expiresAt: w.t + 300_000 })
  return { browser, pub, nB }
}
async function approve(w: W, id = 'b1') {
  const r = await request(w, id)
  await w.bridge.onServer({ t: 'browserReveal', id, publicKey: r.pub, nonce: r.nB })
  await w.bridge.decide(id, true)
  return r
}

/** Plays the browser: open, handshake, hello. */
async function connectBrowser(w: W, id: string, browser: CryptoKeyPair) {
  const pub = await publicRaw(browser.publicKey)
  await w.bridge.onServer({ t: 'open', b: id, name: 'Chrome', publicKey: pub })
  const from = w.sent.length
  const hs = await browserHandshake(browser, w.macPub)
  await w.bridge.onServer({ t: 'frame', b: id, d: JSON.stringify(hs.hs1) })
  const hs2 = JSON.parse(w.sent.slice(from).find((m) => m.t === 'frame' && m.b === id).d)
  const { hs3, channel } = await hs.finish(hs2)
  const cursor = { at: w.sent.length }
  await w.bridge.onServer({ t: 'frame', b: id, d: JSON.stringify(hs3) })
  const got: any[] = []
  const recv = async () => {
    for (; cursor.at < w.sent.length; cursor.at++) {
      const m = w.sent[cursor.at]
      // A numbered frame (#192) is read as the browser's line would hand it on.
      if (m.t === 'frame' && m.b === id) got.push(await channel.open(/^\d+\./.test(m.d) ? m.d.slice(m.d.indexOf('.') + 1) : m.d))
    }
    return got
  }
  let sealed = 0
  const send = (msg: unknown) => channel.seal(msg).then((d) => (sealed++, w.bridge.onServer({ t: 'frame', b: id, d })))
  let n = 0
  return {
    channel: channel as Channel,
    recv,
    send,
    /** Sealed frames this browser sent so far: the number its next one has on the line. */
    sentCount: () => sealed,
    call: async (m: string, a: unknown[]) => {
      const callId = ++n
      await send({ k: 'call', id: callId, m, a })
      return (await recv()).find((x) => x.k === 'ret' && x.id === callId)
    },
    sub: (ev: string, arg?: string) => send({ k: 'sub', ev, arg }),
  }
}
async function connected(w: W) {
  const { browser } = await approve(w)
  return connectBrowser(w, 'b1', browser)
}

describe('BrowserBridge presence', () => {
  it('connectedAt is set when the channel opens, device comes from the web (sanitized), both cleared on close', async () => {
    const w = await world()
    const { browser } = await approve(w)
    expect(w.bridge.browsers()[0].connectedAt).toBeUndefined()
    w.t = 2_000_000
    const c = await connectBrowser(w, 'b1', browser)
    expect(w.bridge.browsers()[0]).toMatchObject({ connected: true, connectedAt: 2_000_000, device: null })
    await c.send({ k: 'device', device: 'Chrome\u0000 on macOS' })
    expect(w.bridge.browsers()[0].device).toBe('Chrome on macOS')
    const changes = w.changes
    await c.send({ k: 'device', device: 'Other' })
    await c.send({ k: 'device', device: 42 })
    expect(w.bridge.browsers()[0].device).toBe('Chrome on macOS') // accepted once per connection
    expect(w.changes).toBe(changes)
    const c2 = await connectBrowser(w, 'b1', browser)
    await c2.send({ k: 'device', device: 'x'.repeat(500) })
    expect(w.bridge.browsers()[0].device!.length).toBe(80)
    w.bridge.dropChannels()
    expect(w.bridge.browsers()[0]).toMatchObject({ connected: false })
    expect(w.bridge.browsers()[0]).not.toHaveProperty('connectedAt')
    expect(w.bridge.browsers()[0]).not.toHaveProperty('device')
  })
})

describe('BrowserBridge approval (commit-reveal)', () => {
  it('refuses a different email without a prompt or a nonce', async () => {
    const w = await world()
    await request(w, 'b1', 'other@x.com')
    expect(w.bridge.requests()).toEqual([])
    expect(of(w, 'browserNonce')).toEqual([])
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'b1', allow: false }])
  })

  it('request alone shows no prompt; after the reveal the words match words(macPub, browserPub, nM, nB)', async () => {
    const w = await world()
    const r = await request(w)
    const [nonceMsg] = of(w, 'browserNonce')
    expect(nonceMsg).toMatchObject({ t: 'browserNonce', id: 'b1', macPublicKey: w.macPub })
    expect(nonceMsg.nonce).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(w.bridge.requests()).toEqual([])
    const before = w.changes
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    expect(w.bridge.requests()).toEqual([
      { id: 'b1', name: 'Chrome', email: EMAIL, words: await words(w.macPub, r.pub, nonceMsg.nonce, r.nB), expiresAt: w.t + 300_000 },
    ])
    expect(w.changes).toBeGreaterThan(before)
  })

  it("a request the server marks as the phone app's says so in the prompt; anything but true is no mark", async () => {
    const w = await world()
    for (const [id, phone] of [['p1', true], ['p2', 'yes']] as const) {
      const b = await generateStatic(false)
      const pub = await publicRaw(b.publicKey), nB = randomNonce()
      await w.bridge.onServer({ t: 'browserRequest', id, name: 'Pixel (MasterDeck app)', email: EMAIL, commit: await commitment(pub, nB), expiresAt: w.t + 300_000, phone } as never)
      await w.bridge.onServer({ t: 'browserReveal', id, publicKey: pub, nonce: nB })
    }
    const seen = w.bridge.requests()
    expect(seen.find((r) => r.id === 'p1')?.phone).toBe(true)
    expect('phone' in seen.find((r) => r.id === 'p2')!).toBe(false)
  })

  it('a reveal with the wrong commitment is denied without a prompt', async () => {
    const w = await world()
    const r = await request(w)
    const other = await publicRaw((await generateStatic(false)).publicKey)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: other, nonce: r.nB })
    expect(w.bridge.requests()).toEqual([])
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'b1', allow: false }])
    expect(w.logs.join('\n')).toContain('commitment mismatch')
  })

  it('a reveal for an id the Mac does not hold (e.g. after a restart) is denied', async () => {
    const w = await world()
    const pub = await publicRaw((await generateStatic(false)).publicKey)
    await w.bridge.onServer({ t: 'browserReveal', id: 'ghost', publicKey: pub, nonce: randomNonce() })
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'ghost', allow: false }])
    expect(w.bridge.requests()).toEqual([])
  })

  it('a second reveal for a shown request cannot swap the key', async () => {
    const w = await world()
    const r = await request(w)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: randomNonce() })
    expect(w.bridge.requests()).toEqual([])
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'b1', allow: false }])
  })

  it('the same reveal again (re-sent after a reconnect) is a no-op: same words, still decidable', async () => {
    const w = await world()
    const r = await request(w)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    const shown = w.bridge.requests()
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    expect(w.bridge.requests()).toEqual(shown)
    expect(of(w, 'browserDecision')).toEqual([])
    await w.bridge.decide('b1', true)
    expect(w.store.get('u1', 'b1')).toMatchObject({ publicKey: r.pub })
  })

  it('socket drop mid-approval (revealed): the prompt and words survive; the re-sent reveal completes', async () => {
    const w = await world()
    const r = await request(w)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    const shown = w.bridge.requests()
    w.bridge.dropChannels()
    expect(w.bridge.requests()).toEqual(shown)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB }) // hub welcome re-send
    expect(w.bridge.requests()).toEqual(shown)
    await w.bridge.decide('b1', true)
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'b1', allow: true }])
    expect(w.store.get('u1', 'b1')).toBeTruthy()
  })

  it('socket drop after the nonce, before the reveal: the reveal after the reconnect shows the words', async () => {
    const w = await world()
    const r = await request(w)
    const nM = of(w, 'browserNonce')[0].nonce
    w.bridge.dropChannels()
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    expect(w.bridge.requests()[0].words).toEqual(await words(w.macPub, r.pub, nM, r.nB))
    await w.bridge.decide('b1', true)
    expect(w.store.get('u1', 'b1')).toBeTruthy()
  })

  it('decide whose send fails keeps the request (nothing stored); deciding again once online works', async () => {
    const w = await world()
    const r = await request(w)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    w.sendOk = false
    await w.bridge.decide('b1', true)
    expect(w.store.get('u1', 'b1')).toBeFalsy()
    expect(w.bridge.requests()).toHaveLength(1)
    w.sendOk = true
    await w.bridge.decide('b1', true)
    expect(w.store.get('u1', 'b1')).toBeTruthy()
    expect(w.bridge.requests()).toEqual([])
  })

  it('at most 3 outstanding unrevealed nonces', async () => {
    const w = await world()
    for (const id of ['a', 'b', 'c', 'd']) await request(w, id)
    expect(of(w, 'browserNonce').map((m) => m.id)).toEqual(['a', 'b', 'c'])
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'd', allow: false }])
  })

  it('at most 10 nonces per rolling hour', async () => {
    const w = await world()
    for (let i = 0; i < 11; i++) {
      const r = await request(w, `r${i}`)
      await w.bridge.onServer({ t: 'browserReveal', id: `r${i}`, publicKey: r.pub, nonce: r.nB })
      await w.bridge.decide(`r${i}`, false)
    }
    expect(of(w, 'browserNonce')).toHaveLength(10)
    expect(of(w, 'browserDecision').find((m) => m.id === 'r10')).toEqual({ t: 'browserDecision', id: 'r10', allow: false })
    w.t += 3_600_001
    await request(w, 'later')
    expect(of(w, 'browserNonce').at(-1).id).toBe('later')
  })

  it('a request that expires without a reveal is logged', async () => {
    const w = await world()
    await request(w)
    w.t += 300_001
    expect(w.bridge.requests()).toEqual([])
    expect(w.logs.join('\n')).toMatch(/b1.*expired without a reveal/)
  })

  it('decide(allow) stores the browser and tells the server; deny does not store', async () => {
    const w = await world()
    const r = await approve(w, 'b1')
    expect(of(w, 'browserDecision')).toEqual([{ t: 'browserDecision', id: 'b1', allow: true }])
    expect(w.store.list('u1')).toEqual([{ id: 'b1', name: 'Chrome', publicKey: r.pub, approvedAt: w.t }])
    expect(w.bridge.browsers()).toEqual([{ id: 'b1', name: 'Chrome', publicKey: r.pub, approvedAt: w.t, connected: false }])
    expect(w.bridge.requests()).toEqual([])
    const r2 = await request(w, 'b2')
    await w.bridge.onServer({ t: 'browserReveal', id: 'b2', publicKey: r2.pub, nonce: r2.nB })
    await w.bridge.decide('b2', false)
    expect(of(w, 'browserDecision').at(-1)).toEqual({ t: 'browserDecision', id: 'b2', allow: false })
    expect(w.store.get('u1', 'b2')).toBeNull()
  })

  it('decide on an unrevealed request does nothing', async () => {
    const w = await world()
    await request(w)
    await w.bridge.decide('b1', true)
    expect(of(w, 'browserDecision')).toEqual([])
    expect(w.store.list('u1')).toEqual([])
  })

  it('request expires: requests() drops it after expiresAt and decide is a no-op', async () => {
    const w = await world()
    const r = await request(w)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    expect(w.bridge.requests()).toHaveLength(1)
    w.t += 300_000
    expect(w.bridge.requests()).toEqual([])
    await w.bridge.decide('b1', true)
    expect(w.store.list('u1')).toEqual([])
  })
})

describe('BrowserBridge channel', () => {
  it('refuses open for an unknown browser or a different public key → browserClose', async () => {
    const w = await world()
    await approve(w, 'b1')
    const other = await publicRaw((await generateStatic(false)).publicKey)
    await w.bridge.onServer({ t: 'open', b: 'nope', name: 'x', publicKey: other })
    await w.bridge.onServer({ t: 'open', b: 'b1', name: 'x', publicKey: other })
    await tick()
    // A known id with another key: closed at once; an unknown one: after its backend row is revoked.
    expect(of(w, 'browserClose')).toEqual([{ t: 'browserClose', b: 'b1' }, { t: 'browserClose', b: 'nope' }])
    expect(of(w, 'DELETE')).toEqual([{ t: 'DELETE', id: 'nope' }])
  })

  it('handshake, hello, then call runs an allowlisted method via deps.call with the right channel', async () => {
    const w = await world()
    const c = await connected(w)
    expect((await c.recv())[0]).toEqual({ k: 'hello', protocol: PROTOCOL_VERSION, appVersion: '9.9.9', platform: 'darwin', home: '/Users/me', direct: 1 })
    expect(w.bridge.browsers()[0].connected).toBe(true)
    expect(await c.call('sendText', ['k', 'hi'])).toEqual({ k: 'ret', id: 1, ok: true, v: 'ok' })
    expect(w.call).toHaveBeenCalledWith(CH.sendText, ['k', 'hi'])
  })

  it('a handler error comes back as ret ok:false', async () => {
    const w = await world(async () => { throw new Error('boom') })
    const c = await connected(w)
    expect(await c.call('sendText', ['k', 'hi'])).toEqual({ k: 'ret', id: 1, ok: false, e: 'boom' })
  })

  it('blocked, unknown and local methods → "Not available on the web yet"; deps.call not invoked', async () => {
    const w = await world()
    const c = await connected(w)
    for (const m of ['openEditor', 'accountSignOut', 'toString', 'nope', 'copy', 'openExternal'])
      expect(await c.call(m, [])).toMatchObject({ k: 'ret', ok: false, e: 'Not available on the web yet' })
    expect(w.call).not.toHaveBeenCalled()
  })

  it('ptyOpen for the screen kinds; unknown kinds refused', async () => {
    const w = await world()
    const c = await connected(w)
    const specs = [{ kind: 'attach', bgId: 'x' }, { kind: 'shell', cwd: '/' }, { kind: 'ticket-builder', resume: false }, { kind: 'pr-review', resume: false, tab: 't1' }, { kind: 'builder', resume: false }, { kind: 'installer', tools: [] }]
    for (const spec of specs) expect(await c.call('ptyOpen', ['p', spec, 80, 24])).toMatchObject({ ok: true })
    expect(await c.call('ptyOpen', ['p9', { kind: 'bogus' }, 80, 24])).toMatchObject({ ok: false, e: 'Not available on the web yet' })
    // Claude Code's trust prompt, and gh's login, are answered on the Mac.
    for (const spec of [{ kind: 'claude-here', cwd: '/' }, { kind: 'gh-login' }])
      expect(await c.call('ptyOpen', ['p9', spec, 80, 24])).toMatchObject({ ok: false, e: 'Not available on the web yet' })
    for (const m of ['trust', 'openClaudeIn'])
      expect(await c.call(m, ['/'])).toMatchObject({ ok: false, e: 'Not available on the web yet' })
    expect(w.call).toHaveBeenCalledTimes(specs.length)
  })

  it('ptyOpen of a ticket builder with a bad tab id or an unconnected account is refused', async () => {
    const w = await world()
    const c = await connected(w)
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: 't1', account: 'bob-work' }, 80, 24])).toMatchObject({ ok: true })
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: '../x', account: 'alice' }, 80, 24])).toMatchObject({ ok: false })
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: 't1', account: 'mallory' }, 80, 24])).toMatchObject({ ok: false })
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: 5 }, 80, 24])).toMatchObject({ ok: false })
    // Logins compare case-insensitively; a tab folder that already names another account is refused.
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: 't1', account: 'BOB-work' }, 80, 24])).toMatchObject({ ok: true })
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: 'held', account: 'alice' }, 80, 24])).toMatchObject({ ok: false })
    expect(await c.call('ptyOpen', ['p', { kind: 'ticket-builder', resume: false, tab: 'held', account: 'Bob-Work' }, 80, 24])).toMatchObject({ ok: true })
    expect(w.call).toHaveBeenCalledTimes(3)
  })

  it('ptyOpen of a PR review without a tab, with a bad one, or as another account is refused', async () => {
    const w = await world()
    const c = await connected(w)
    expect(await c.call('ptyOpen', ['p', { kind: 'pr-review', resume: false, tab: 't1', account: 'bob-work' }, 80, 24])).toMatchObject({ ok: true })
    expect(await c.call('ptyOpen', ['p', { kind: 'pr-review', resume: false }, 80, 24])).toMatchObject({ ok: false, e: 'refusing a PR review without its tab' })
    expect(await c.call('ptyOpen', ['p', { kind: 'pr-review', resume: false, tab: '../x' }, 80, 24])).toMatchObject({ ok: false })
    expect(await c.call('ptyOpen', ['p', { kind: 'pr-review', resume: false, tab: 't1', account: 'mallory' }, 80, 24])).toMatchObject({ ok: false })
    expect(await c.call('ptyOpen', ['p', { kind: 'pr-review', resume: false, tab: 'held', account: 'alice' }, 80, 24])).toMatchObject({ ok: false })
    expect(await c.call('ptyOpen', ['p', { kind: 'pr-review', resume: false, tab: 'held', account: 'Bob-Work' }, 80, 24])).toMatchObject({ ok: true })
    expect(w.call).toHaveBeenCalledTimes(2)
  })

  it('send-mode methods run without a ret', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'call', id: 7, m: 'ptyWrite', a: ['p1', 'ls\r'] })
    expect(w.call).toHaveBeenCalledWith(CH.ptyWrite, ['p1', 'ls\r'])
    expect((await c.recv()).filter((x) => x.k === 'ret')).toEqual([])
  })

  it('rate limit: 201st call within 1 s is refused', async () => {
    const w = await world()
    const c = await connected(w)
    for (let i = 0; i < 200; i++) await c.send({ k: 'call', id: 1000 + i, m: 'getState', a: [] })
    expect(await c.call('getState', [])).toMatchObject({ ok: false, e: 'too many calls' })
    w.t += 1001
    expect(await c.call('getState', [])).toMatchObject({ ok: true })
  })

  it('message over 1 MB plaintext → channel closed (browserClose)', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'call', id: 1, m: 'sendText', a: ['k', 'x'.repeat(1_100_000)] })
    expect(of(w, 'browserClose')).toEqual([{ t: 'browserClose', b: 'b1' }])
    expect(w.call).not.toHaveBeenCalled()
    expect(w.bridge.browsers()[0].connected).toBe(false)
  })

  it('tampered frame → browserClose; three failures in an hour → tamper warning (onChange when it ages out)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const w = await world()
    const { browser } = await approve(w)
    for (let i = 0; i < 3; i++) {
      const c = await connectBrowser(w, 'b1', browser)
      const d = await c.channel.seal({ k: 'visible', on: true })
      await w.bridge.onServer({ t: 'frame', b: 'b1', d: (d[0] === 'A' ? 'B' : 'A') + d.slice(1) })
      expect(of(w, 'browserClose')).toHaveLength(i + 1)
      if (i < 2) expect(w.bridge.warning()).toBeNull()
    }
    expect(w.bridge.warning()).toBe('Possible tampering on the connection to Chrome')
    expect(w.logs.join('\n')).toContain('Possible tampering')
    const before = w.changes
    w.t += 3_600_002
    vi.advanceTimersByTime(3_600_002)
    vi.useRealTimers()
    expect(w.changes).toBeGreaterThan(before)
    expect(w.bridge.warning()).toBeNull()
  })

  it('a bad handshake counts as a failure and closes', async () => {
    const w = await world()
    const { browser } = await approve(w)
    await w.bridge.onServer({ t: 'open', b: 'b1', name: 'Chrome', publicKey: await publicRaw(browser.publicKey) })
    await w.bridge.onServer({ t: 'frame', b: 'b1', d: '{"k":"hs1","e":"x","n":"y"}' })
    expect(of(w, 'browserClose')).toEqual([{ t: 'browserClose', b: 'b1' }])
  })

  it('state events: full state on sub, then only when changed, at most every stateMs', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = { n: 1 }
    await c.sub(CH.state)
    const evs = async () => (await c.recv()).filter((x) => x.k === 'ev')
    expect(await evs()).toEqual([{ k: 'ev', ev: CH.state, v: [{ n: 1 }] }])
    w.bridge.event(CH.state, [{ n: 1 }]) // unchanged
    w.bridge.event(CH.state, [{ n: 2 }])
    w.bridge.event(CH.state, [{ n: 3 }])
    await tick(20)
    expect(await evs()).toHaveLength(1)
    await tick(80)
    expect((await evs()).slice(1)).toEqual([{ k: 'ev', ev: CH.state, v: [{ n: 3 }] }])
  })

  it('events go only to browsers that subscribed', async () => {
    const w = await world()
    const c = await connected(w)
    w.bridge.event(CH.focusSession, ['k1'])
    await c.sub(CH.focusSession)
    await c.sub('nope:channel')
    w.bridge.event(CH.focusSession, ['k2'])
    await tick(5)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([{ k: 'ev', ev: CH.focusSession, v: ['k2'] }])
  })

  it('pty data: the first goes at once, the rest batched per batchMs, only to browsers subscribed to that id (RF2, #192)', async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.ptyData, 'p1')
    await c.sub(CH.ptyExit, 'p1')
    for (let i = 1; i <= 100; i++) w.bridge.event('pty:data:p1', ['a', i])
    w.bridge.event('pty:data:p2', ['zzz', 1])
    await tick(40)
    w.bridge.event('pty:data:p1', ['b', 101])
    w.bridge.event('pty:exit:p1', [0])
    await tick(5)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([
      { k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['a', 1] }, // after a quiet moment: not held back
      { k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['a'.repeat(99), 100] },
      { k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['b', 101] }, // flushed before the exit
      { k: 'ev', ev: CH.ptyExit, arg: 'p1', v: [0] },
    ])
    await c.send({ k: 'unsub', ev: CH.ptyData, arg: 'p1' })
    w.bridge.event('pty:data:p1', ['c', 102])
    await tick(40)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toHaveLength(4)
  })

  it('pty data: output after a quiet batchMs goes at once again (#192)', async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.ptyData, 'p1')
    w.bridge.event('pty:data:p1', ['a', 1])
    w.bridge.event('pty:data:p1', ['b', 2])
    await tick(0)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([{ k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['a', 1] }])
    await tick(40)
    w.t += 40
    w.bridge.event('pty:data:p1', ['c', 3])
    await tick(0)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([
      { k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['a', 1] },
      { k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['b', 2] },
      { k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['c', 3] },
    ])
  })

  it('pty data: nothing while the browser said visible:false (RF2)', async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.ptyData, 'p1')
    await c.send({ k: 'visible', on: false })
    for (let i = 1; i <= 10; i++) w.bridge.event('pty:data:p1', ['a', i])
    await tick(40)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([])
    await c.send({ k: 'visible', on: true })
    w.bridge.event('pty:data:p1', ['b', 11])
    await tick(40)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([{ k: 'ev', ev: CH.ptyData, arg: 'p1', v: ['b', 11] }])
  })

  it('revoked mid-call: result is not delivered and later calls are refused (RF3)', async () => {
    let release!: (v: unknown) => void
    const w = await world(() => new Promise((r) => (release = r)))
    const c = await connected(w)
    const d = await c.channel.seal({ k: 'call', id: 1, m: 'sendText', a: ['k', 'hi'] })
    const inFlight = w.bridge.onServer({ t: 'frame', b: 'b1', d })
    await tick(5)
    expect(w.call).toHaveBeenCalledTimes(1)
    const sentBefore = w.sent.length
    await w.bridge.onServer({ t: 'browserRevoked', id: 'b1' })
    release('done')
    await inFlight
    expect(w.sent.slice(sentBefore).filter((m) => m.t === 'frame')).toEqual([])
    expect(w.store.list('u1')).toEqual([])
    const d2 = await c.channel.seal({ k: 'call', id: 2, m: 'sendText', a: ['k', 'again'] })
    await w.bridge.onServer({ t: 'frame', b: 'b1', d: d2 })
    expect(w.call).toHaveBeenCalledTimes(1)
    expect(w.sent.slice(sentBefore).filter((m) => m.t === 'frame')).toEqual([])
  })

  it('revoke(id) from the Mac: backend DELETE first, then the local close; forgets the browser', async () => {
    const w = await world()
    await connected(w)
    expect(await w.bridge.revoke('b1')).toBe(true)
    expect(w.sent.filter((m) => m.t === 'DELETE' || m.t === 'browserClose')).toEqual([{ t: 'DELETE', id: 'b1' }, { t: 'browserClose', b: 'b1' }])
    expect(w.bridge.browsers()).toEqual([])
  })

  it('revoke with the backend unreachable still closes locally and reports false', async () => {
    const w = await world()
    await connected(w)
    w.revokeOk = false
    expect(await w.bridge.revoke('b1')).toBe(false)
    expect(of(w, 'browserClose')).toHaveLength(1)
    expect(w.bridge.browsers()).toEqual([])
  })

  it('open for an id not in the store (this account) revokes its backend row, then closes', async () => {
    const w = await world()
    await w.bridge.onServer({ t: 'open', b: 'stale', name: 'Chrome', publicKey: w.macPub })
    await tick()
    expect(w.sent.filter((m) => m.t === 'DELETE' || m.t === 'browserClose')).toEqual([{ t: 'DELETE', id: 'stale' }, { t: 'browserClose', b: 'stale' }])
    // Account unknown: close only, never a revoke on a guess.
    w.acct = null
    await w.bridge.onServer({ t: 'open', b: 'other', name: 'Chrome', publicKey: w.macPub })
    await tick()
    expect(of(w, 'DELETE')).toHaveLength(1)
  })

  it('a second open (another tab) replaces the channel without a failure; old frames are ignored', async () => {
    const w = await world()
    const { browser } = await approve(w)
    const old = await connectBrowser(w, 'b1', browser)
    await w.bridge.onServer({ t: 'open', b: 'b1', name: 'Chrome', publicKey: await publicRaw(browser.publicKey) })
    await w.bridge.onServer({ t: 'frame', b: 'b1', d: await old.channel.seal({ k: 'call', id: 1, m: 'getState', a: [] }) })
    expect(of(w, 'browserClose')).toEqual([])
    expect(w.logs.join('\n')).not.toContain('channel closed')
    const fresh = await connectBrowser(w, 'b1', browser)
    expect((await fresh.recv())[0]).toMatchObject({ k: 'hello' })
    expect(w.bridge.warning()).toBeNull()
  })

  it('account change wipes the store and closes channels (RF1)', async () => {
    const w = await world()
    const { browser } = await approve(w)
    await connectBrowser(w, 'b1', browser)
    w.acct = { userId: 'u2', email: 'b@x.com' }
    w.bridge.closeAll()
    expect(of(w, 'browserClose')).toEqual([{ t: 'browserClose', b: 'b1' }])
    // The stale browser reconnects: refused, and the lookup under u2 dropped u1's entries.
    await w.bridge.onServer({ t: 'open', b: 'b1', name: 'Chrome', publicKey: await publicRaw(browser.publicKey) })
    await tick()
    expect(of(w, 'browserClose')).toHaveLength(2)
    expect(w.store.list('u1')).toEqual([])
    // Signed out: nothing opens, no prompts.
    w.acct = null
    await w.bridge.onServer({ t: 'open', b: 'b1', name: 'Chrome', publicKey: await publicRaw(browser.publicKey) })
    expect(of(w, 'browserClose')).toHaveLength(3)
    await request(w, 'b9')
    expect(of(w, 'browserDecision').at(-1)).toEqual({ t: 'browserDecision', id: 'b9', allow: false })
  })

  it('dropChannels drops channels without a browserClose and keeps the store', async () => {
    const w = await world()
    await connected(w)
    w.bridge.dropChannels()
    expect(of(w, 'browserClose')).toEqual([])
    expect(w.bridge.browsers()).toMatchObject([{ id: 'b1', connected: false }])
  })

  it('closeAll clears pending requests', async () => {
    const w = await world()
    const r = await request(w)
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: r.pub, nonce: r.nB })
    w.bridge.closeAll()
    expect(w.bridge.requests()).toEqual([])
  })

  it('reconnect: a new open runs a fresh handshake; old channel frames rejected (RF4)', async () => {
    const w = await world()
    const { browser } = await approve(w)
    const old = await connectBrowser(w, 'b1', browser)
    for (let i = 0; i < 150; i++) await old.send({ k: 'call', id: 1000 + i, m: 'getState', a: [] })
    const stale = await old.channel.seal({ k: 'call', id: 999, m: 'sendText', a: ['k', 'replayed'] })
    await w.bridge.onServer({ t: 'close', b: 'b1' })
    const fresh = await connectBrowser(w, 'b1', browser)
    expect((await fresh.recv())[0]).toMatchObject({ k: 'hello' })
    // Counters are per connection: 150 calls on the old one do not count here.
    for (let i = 0; i < 100; i++) await fresh.send({ k: 'call', id: 1000 + i, m: 'getState', a: [] })
    expect(await fresh.call('sendText', ['k', 'new'])).toMatchObject({ ok: true })
    await w.bridge.onServer({ t: 'frame', b: 'b1', d: stale })
    expect(of(w, 'browserClose')).toEqual([{ t: 'browserClose', b: 'b1' }])
    expect(w.call).not.toHaveBeenCalledWith(CH.sendText, ['k', 'replayed'])
  })
})

describe('BrowserBridge fix round 1', () => {
  it('~2 MB of pty data in one window: no frame over MAX_FRAME, all data in order, seq per piece', async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.ptyData, 'p1')
    const piece = 'y\x1b'.repeat(32 * 1024) // escape-heavy: worst case for JSON size
    let seq = 0
    for (let i = 0; i < 32; i++) w.bridge.event('pty:data:p1', [piece, (seq += piece.length)])
    await tick(60)
    const frames = w.sent.filter((m) => m.t === 'frame' && m.b === 'b1')
    expect(Math.max(...frames.map((m) => m.d.length))).toBeLessThanOrEqual(MAX_FRAME)
    const evs = (await c.recv()).filter((x) => x.k === 'ev')
    expect(evs.length).toBeGreaterThan(1)
    expect(evs.map((e) => e.v[0]).join('')).toBe(piece.repeat(32))
    let n = 0
    for (const e of evs) expect(e.v[1]).toBe((n += e.v[0].length))
    expect(of(w, 'browserClose')).toEqual([])
  })

  it('an oversize state is skipped unsealed; the channel stays usable', async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.state)
    w.bridge.event(CH.state, [{ big: 'x'.repeat(1_200_000) }])
    await tick(100)
    expect(w.logs.join('\n')).toContain('state too large for the web')
    w.bridge.event(CH.state, [{ n: 2 }])
    await tick(100)
    const evs = (await c.recv()).filter((x) => x.k === 'ev')
    expect(evs.at(-1)).toEqual({ k: 'ev', ev: CH.state, v: [{ n: 2 }] })
    expect(await c.call('sendText', ['k', 'hi'])).toMatchObject({ ok: true })
    expect(of(w, 'browserClose')).toEqual([])
  })

  it('#168: a state over the frame with long finished proposals is fitted and sent, to subscribers and getState', async () => {
    const w = await world()
    const prompt = 'p'.repeat(30_000)
    const proposals = Array.from({ length: 50 }, (_, i) => ({
      id: i, kind: 'ASSIGN', issue: i, status: i < 45 ? 'done' : 'proposed', summary: `s${i}`, message: prompt, note: 'n',
      target: { spawn: { name: `t${i}`, prompt } },
    }))
    w.state = { sessions: [{ key: 'a' }], proposals, teamPrs: [], inbox: { open: [], snoozed: [], history: [] }, pastSessions: {} }
    expect(JSON.stringify(w.state).length).toBeGreaterThan(2_000_000)
    const c = await connected(w)
    await c.sub(CH.state)
    const evs = (await c.recv()).filter((x) => x.k === 'ev')
    const s = evs.at(-1).v[0]
    expect(s.sessions).toEqual([{ key: 'a' }])
    expect(s.proposals).toHaveLength(50)
    expect(s.proposals[0]).toMatchObject({ message: '', summary: 's0', note: 'n' })
    expect(s.proposals[0].target.spawn.prompt).toBeUndefined()
    expect(s.proposals[49].message).toBe(prompt) // an open proposal keeps what it will send
    expect(w.logs.join('\n')).not.toContain('too large')
    const got = (await c.call('getState', [])) as { ok: boolean; v: { proposals: { message: string }[] } }
    expect(got.ok).toBe(true)
    expect(got.v.proposals[0].message).toBe('')
  })

  // It waits about 5 s by itself (three resync windows): the default limit is too close on a slow machine.
  it('#168: a state that cannot be fitted sends one notice, not silence', { timeout: 20_000 }, async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.state)
    w.bridge.event(CH.state, [{ big: 'x'.repeat(1_200_000) }])
    await tick(100)
    w.bridge.event(CH.state, [{ big: 'y'.repeat(1_200_000) }])
    await tick(1600)
    let notes: any[] = (await c.recv()).filter((x) => x.k === 'notice')
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ k: 'notice', ev: CH.state, why: 'tooLarge' })
    expect(notes[0].bytes).toBeGreaterThan(1_200_000)
    // A state that goes out ends the run: the next oversize one gets a notice again.
    w.bridge.event(CH.state, [{ n: 2 }])
    await tick(1600)
    w.bridge.event(CH.state, [{ big: 'z'.repeat(1_200_000) }])
    await tick(1600)
    notes = (await c.recv()).filter((x) => x.k === 'notice')
    expect(notes).toHaveLength(2)
  })

  it('a browser that reads compressed messages gets a state over one frame whole, as z', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'caps', z: 1 })
    await c.sub(CH.state)
    // 2 MB of JSON: over the frame, and over the old budget's cuts (nothing here is cuttable).
    const board = Array.from({ length: 20000 }, (_, i) => ({ number: i, title: `Ticket number ${i} of the board`, url: `https://github.com/acme/app/issues/${i}`, status: 'To-Do' }))
    expect(JSON.stringify(board).length).toBeGreaterThan(1_900_000)
    w.bridge.event(CH.state, [{ sessions: [{ key: 'a' }], board }])
    await tick(1600)
    const got = await c.recv()
    expect(got.filter((x) => x.k === 'notice')).toEqual([])
    const z = got.filter((x) => x.k === 'z').at(-1)
    const m = JSON.parse(inflateRawSync(Buffer.from(z.d, 'base64')).toString())
    expect(m).toMatchObject({ k: 'ev', ev: CH.state })
    expect(m.v[0].board).toHaveLength(20000)
    expect(m.v[0].webCut).toBeUndefined()
    expect(w.logs.join('\n')).not.toContain('too large')
    // Small messages stay as they are.
    w.bridge.event(CH.state, [{ sessions: [{ key: 'b' }] }])
    await tick(1600)
    expect((await c.recv()).at(-1)).toMatchObject({ k: 'ev', ev: CH.state })
  })

  it('a state that only fits compressed is still a base: the next change goes as a patch', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'caps', z: 1 })
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    const board = Array.from({ length: 20000 }, (_, i) => ({ number: i, title: `Ticket number ${i} of the board`, url: `https://github.com/acme/app/issues/${i}`, status: 'To-Do' }))
    w.bridge.event(CH.state, [{ sessions: [{ key: 'a' }], board }])
    await tick(1600)
    expect((await c.recv()).filter((x) => x.k === 'z')).not.toEqual([])
    w.bridge.event(CH.state, [{ sessions: [{ key: 'b' }], board }])
    await tick(1600)
    const last = (await c.recv()).at(-1)
    expect(last.k).toBe('evp')
    expect(JSON.stringify(last).length).toBeLessThan(500)
  })

  it('a large state that does not compress gets the cuts instead of no state', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'caps', z: 1 })
    await c.sub(CH.state)
    // 1.6 MB of closed PRs that deflate badly (random text), beside a small rest.
    const rnd = () => Array.from({ length: 40 }, () => Math.random().toString(36).slice(2)).join('')
    const teamPrs = Array.from({ length: 4000 }, (_, i) => ({ number: i, state: 'closed', title: rnd() }))
    w.bridge.event(CH.state, [{ sessions: [{ key: 'a' }], teamPrs }])
    await tick(1600)
    const got = await c.recv()
    expect(got.filter((x) => x.k === 'notice')).toEqual([])
    const s = got.at(-1).v[0]
    expect(s.webCut).toContain('teamPrsClosed')
    expect(s.sessions).toEqual([{ key: 'a' }])
  })

  it('without caps nothing is compressed (an older web app)', async () => {
    const w = await world()
    const c = await connected(w)
    await c.sub(CH.state)
    w.bridge.event(CH.state, [{ big: 'x'.repeat(200_000) }])
    await tick(1600)
    const got = await c.recv()
    expect(got.some((x) => x.k === 'z')).toBe(false)
    expect(got.at(-1)).toMatchObject({ k: 'ev', ev: CH.state })
  })

  it('a hidden tab and a closed channel tell main which panes the browser left (#192)', async () => {
    const w = await world()
    const left: string[] = []
    ;(w.bridge as any).d.paneLeft = (id: string) => left.push(id)
    const c = await connected(w)
    await c.sub(CH.ptyData, 'tab:a')
    await c.send({ k: 'visible', on: true })
    expect(left).toEqual([])
    await c.send({ k: 'visible', on: false })
    expect(left).toEqual(['tab:a'])
    await w.bridge.onServer({ t: 'close', b: 'b1' })
    expect(left).toEqual(['tab:a', 'tab:a'])
  })

  it('send() = false closes the channel', async () => {
    const w = await world()
    const c = await connected(w)
    w.sendOk = false
    await c.send({ k: 'call', id: 1, m: 'sendText', a: ['k', 'hi'] })
    await tick(5)
    expect(of(w, 'browserClose')).toEqual([{ t: 'browserClose', b: 'b1' }])
    expect(w.bridge.browsers()[0].connected).toBe(false)
  })

  it('state A (sent) → B → A within one window sends nothing stale', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = { n: 'A' }
    await c.sub(CH.state)
    w.bridge.event(CH.state, [{ n: 'B' }])
    w.bridge.event(CH.state, [{ n: 'A' }])
    await tick(100)
    expect((await c.recv()).filter((x) => x.k === 'ev')).toEqual([{ k: 'ev', ev: CH.state, v: [{ n: 'A' }] }])
  })

  it('sub/unsub count toward the rate limit', async () => {
    const w = await world()
    const c = await connected(w)
    for (let i = 0; i < 200; i++) await c.sub(CH.focusSession)
    expect(await c.call('getState', [])).toMatchObject({ ok: false, e: 'too many calls' })
  })

  it('the request name is cut to 80 code points without control or format characters', async () => {
    const w = await world()
    const browser = await generateStatic(false)
    const pub = await publicRaw(browser.publicKey), nB = randomNonce()
    const name = '\u202eEvil\u0007\u200b' + '😀'.repeat(100)
    await w.bridge.onServer({ t: 'browserRequest', id: 'b1', name, email: EMAIL, commit: await commitment(pub, nB), expiresAt: w.t + 300_000 })
    await w.bridge.onServer({ t: 'browserReveal', id: 'b1', publicKey: pub, nonce: nB })
    expect(w.bridge.requests()[0].name).toBe('Evil' + '😀'.repeat(76))
  })

  it('onChange fires when a request expires', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const w = await world()
      await request(w)
      const before = w.changes
      w.t += 300_001
      vi.advanceTimersByTime(300_001)
      expect(w.changes).toBeGreaterThan(before)
      expect(w.logs.join('\n')).toMatch(/expired without a reveal/)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('BrowserBridge state patches', () => {
  const stateMsgs = async (c: Awaited<ReturnType<typeof connectBrowser>>) => (await c.recv()).filter((x) => x.ev === CH.state && x.k !== 'notice')
  const big = (i: number) => ({ rows: Array.from({ length: 50 }, (_, j) => ({ id: j, text: 'row ' + j })), tick: i })

  it('a web without the patches flag gets full state messages as before (no n, no evp)', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = big(0)
    await c.sub(CH.state)
    w.bridge.event(CH.state, [big(1)])
    await tick(100)
    expect(await stateMsgs(c)).toEqual([{ k: 'ev', ev: CH.state, v: [big(0)] }, { k: 'ev', ev: CH.state, v: [big(1)] }])
  })

  it('a patch-capable web gets full (n=1), then evp (n=2) whose ops turn the first into the second', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = big(0)
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    w.bridge.event(CH.state, [big(1)])
    await tick(100)
    const [first, second] = await stateMsgs(c)
    expect(first).toEqual({ k: 'ev', ev: CH.state, v: [big(0)], n: 1 })
    expect(second).toMatchObject({ k: 'evp', ev: CH.state, n: 2 })
    expect(applyPatch(deepClone(first.v[0]), second.ops, true).newDocument).toEqual(big(1))
  })

  it('an empty diff sends nothing', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = big(0)
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    w.bridge.event(CH.state, [big(0)])
    w.bridge.event(CH.state, [{ tick: 0, rows: big(0).rows }]) // same content, other key order
    await tick(100)
    expect(await stateMsgs(c)).toHaveLength(1)
  })

  it('a diff larger than ~60% of the full state goes out as a full with the next n', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = { a: 1, b: 2 }
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    w.bridge.event(CH.state, [{ c: 3, d: 4 }])
    await tick(100)
    expect((await stateMsgs(c))[1]).toEqual({ k: 'ev', ev: CH.state, v: [{ c: 3, d: 4 }], n: 2 })
  })

  it('resync answers with a full of the last state and the next n; patches continue from it', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = big(0)
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    w.bridge.event(CH.state, [big(1)])
    await tick(100)
    await c.send({ k: 'resync', ev: CH.state })
    await tick(5)
    expect((await stateMsgs(c))[2]).toEqual({ k: 'ev', ev: CH.state, v: [big(1)], n: 3 })
    w.bridge.event(CH.state, [big(2)])
    await tick(100)
    const p = (await stateMsgs(c))[3]
    expect(p).toMatchObject({ k: 'evp', n: 4 })
    expect(applyPatch(big(1), p.ops, true).newDocument).toEqual(big(2))
  })

  it('resync without a state subscription is ignored', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'resync', ev: CH.state })
    await tick(5)
    expect(await stateMsgs(c)).toEqual([])
  })

  it('unsub then sub starts again at a full n=1', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = big(0)
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    await c.send({ k: 'unsub', ev: CH.state })
    w.state = big(5)
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    expect((await stateMsgs(c))[1]).toEqual({ k: 'ev', ev: CH.state, v: [big(5)], n: 1 })
  })

  it('per connection: a patch browser and a full browser each get their own stream', async () => {
    const w = await world()
    const a = await connected(w)
    const { browser } = await approve(w, 'b2')
    const b = await connectBrowser(w, 'b2', browser)
    w.state = big(0)
    await a.send({ k: 'sub', ev: CH.state, patches: 1 })
    w.bridge.event(CH.state, [big(1)])
    await tick(100)
    w.state = big(1)
    await b.sub(CH.state) // joins later, no patches
    w.bridge.event(CH.state, [big(2)])
    await tick(100)
    expect((await stateMsgs(a)).map((m) => [m.k, m.n])).toEqual([['ev', 1], ['evp', 2], ['evp', 3]])
    expect((await stateMsgs(b)).map((m) => [m.k, m.n, m.v[0].tick])).toEqual([['ev', undefined, 1], ['ev', undefined, 2]])
  })

  it('fix 1: an oversize full is not counted: once the state shrinks the web gets a full again', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = { n: 1 }
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    w.bridge.event(CH.state, [{ big: 'x'.repeat(1_200_000) }])
    await tick(100)
    expect(w.logs.join('\n')).toContain('state too large for the web')
    w.bridge.event(CH.state, [{ n: 2 }])
    await tick(100)
    expect((await stateMsgs(c)).slice(1)).toEqual([{ k: 'ev', ev: CH.state, v: [{ n: 2 }], n: 2 }])
  })

  it('fix 4: at most one resync full per resyncMs; extra resyncs in the window send one full at its end', async () => {
    const w = await world()
    const c = await connected(w)
    w.state = big(0)
    await c.send({ k: 'sub', ev: CH.state, patches: 1 })
    await c.send({ k: 'resync', ev: CH.state })
    await c.send({ k: 'resync', ev: CH.state })
    await c.send({ k: 'resync', ev: CH.state })
    await tick(10)
    expect((await stateMsgs(c)).map((m) => m.n)).toEqual([1, 2])
    w.t += 60
    await tick(100)
    expect((await stateMsgs(c)).map((m) => [m.k, m.n])).toEqual([['ev', 1], ['ev', 2], ['ev', 3]])
  })

  it('resync counts toward the rate limit', async () => {
    const w = await world()
    const c = await connected(w)
    for (let i = 0; i < 200; i++) await c.send({ k: 'resync', ev: CH.state })
    expect(await c.call('getState', [])).toMatchObject({ ok: false, e: 'too many calls' })
  })
})

describe('account helpers (index.ts wiring, RF1)', () => {
  it('accountChange forgets on sign-out and on a different email; pending keeps the last email', () => {
    expect(accountChange('a@x', { kind: 'signedOut' })).toEqual({ forget: true, email: null })
    expect(accountChange('a@x', { kind: 'signedIn', email: 'b@x' })).toEqual({ forget: true, email: 'b@x' })
    expect(accountChange('a@x', { kind: 'signedIn', email: 'a@x' })).toEqual({ forget: false, email: 'a@x' })
    expect(accountChange(null, { kind: 'signedIn', email: 'a@x' })).toEqual({ forget: false, email: 'a@x' })
    expect(accountChange('a@x', { kind: 'pending' })).toEqual({ forget: false, email: 'a@x' })
  })
  it('userChanged only for two known, different ids', () => {
    expect(userChanged({ id: 'u1' }, { id: 'u2' })).toBe(true)
    expect(userChanged({ id: 'u1' }, { id: 'u1' })).toBe(false)
    expect(userChanged(null, { id: 'u2' })).toBe(false)
    expect(userChanged({ id: 'u1' }, null)).toBe(false)
  })
})

describe('allowlisted IPC handlers', () => {
  it('do not read the event argument (only isRemote(e) to skip a native dialog)', () => {
    const src = readFileSync(join(__dirname, 'index.ts'), 'utf8')
    const chKey = Object.fromEntries(Object.entries(CH).map(([k, v]) => [v, k]))
    const remote = Object.values(DECK_ACCESS).flatMap((a) => (a.kind === 'remote' ? [a.ch] : []))
    expect(remote.length).toBeGreaterThan(20)
    for (const ch of remote) {
      const key = chKey[ch]
      const at = src.search(new RegExp(`reg\\.(handle|on)\\(\\s*CH\\.${key}\\s*,`))
      expect(at, `handler for CH.${key}`).toBeGreaterThan(-1)
      const rest = src.slice(at + 5)
      const next = rest.search(/\n {2}reg\.(handle|on)\(/)
      const body = next === -1 ? rest : rest.slice(0, next)
      const param = /,\s*(?:async\s*)?\(\s*([A-Za-z_$][\w$]*)?/.exec(body)?.[1]
      if (!param || param.startsWith('_')) continue
      const uses = body.match(new RegExp(`\\b${param}\\b`, 'g'))!.length
      const remoteChecks = body.match(new RegExp(`isRemote\\(${param}\\)`, 'g'))?.length ?? 0
      expect(uses - 1, `CH.${key} reads its event beyond isRemote(${param})`).toBe(remoteChecks)
    }
  })
})

describe('BrowserBridge direct connection (#192)', () => {
  const frames = (w: W) => of(w, 'frame').map((m) => m.d as string)
  it('hello says direct only with a port; without one rtc is ignored and frames stay plain', async () => {
    const w = await world()
    w.noDirect = true
    const c = await connected(w)
    expect((await c.recv())[0]).not.toHaveProperty('direct')
    await c.send({ k: 'rtc', id: 1, sdp: 'offer' })
    expect(await c.call('sendText', ['k', 'hi'])).toMatchObject({ ok: true })
    expect(frames(w).every((d) => !d.includes('.') || d.startsWith('{'))).toBe(true)
    const w2 = await world()
    expect((await (await connected(w2)).recv())[0]).toMatchObject({ k: 'hello', direct: 1 })
  })

  it('an offer starts our end; its answer and candidates go back sealed; then frames are numbered', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'rtc', id: 1, ice: '{"candidate":"early"}' }) // no attempt yet
    await c.send({ k: 'rtc', id: 1, sdp: 'x'.repeat(30_000) }) // not one of ours
    expect(w.direct).toEqual([])
    await c.send({ k: 'rtc', id: 1, sdp: 'offer' })
    await c.send({ k: 'rtc', id: 1, ice: '{"candidate":"c1"}' })
    const key = w.direct[0].key
    expect(w.direct).toEqual([
      { t: 'signal', key, m: { sdp: 'offer', ice: undefined } },
      { t: 'signal', key, m: { sdp: undefined, ice: '{"candidate":"c1"}' } },
    ])
    const before = frames(w).length
    w.bridge.directEvent({ t: 'signal', key, m: { sdp: 'answer' } })
    w.bridge.directEvent({ t: 'signal', key, m: { ice: '{"candidate":"m1"}' } })
    await tick(5)
    const numbered = frames(w).slice(before)
    expect(numbered.map((d) => d.split('.')[0])).toEqual(['1', '2']) // the hello was frame 0
    expect((await c.recv()).filter((x) => x.k === 'rtc')).toEqual([
      { k: 'rtc', id: 1, sdp: 'answer' },
      { k: 'rtc', id: 1, ice: '{"candidate":"m1"}' },
    ])
  })

  it('open: frames go direct and come in direct; closed: the unconfirmed ones go over the relay', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'rtc', id: 1, sdp: 'offer' })
    const key = w.direct[0].key
    w.directOpen.add(key)
    w.bridge.directEvent({ t: 'open', key })
    await c.sub(CH.ptyData, 'p1')
    const relayed = frames(w).length
    w.bridge.event('pty:data:p1', ['a', 1])
    // Sealing is async and Windows timers are coarse: wait for what is expected, not a fixed time.
    await vi.waitFor(() => expect(w.direct.filter((x) => x.t === 'send')).toHaveLength(1))
    const sends = w.direct.filter((x) => x.t === 'send')
    expect(frames(w)).toHaveLength(relayed)
    // A call that arrives over the direct connection runs like any other.
    const d = await c.channel.seal({ k: 'call', id: 77, m: 'ptyWrite', a: ['p1', 'x'] })
    w.bridge.directEvent({ t: 'message', key, s: `${c.sentCount()}.${d}` })
    await vi.waitFor(() => expect(w.call).toHaveBeenCalledWith(CH.ptyWrite, ['p1', 'x']))
    // The connection ends before the browser confirmed the pty frame: it goes again over the relay.
    w.directOpen.delete(key)
    w.bridge.directEvent({ t: 'closed', key })
    expect(frames(w).slice(relayed)).toEqual([sends[0].s])
    // 'b' waits out the 20 ms batch on a real timer, then is sealed: on Windows that can pass 30 ms.
    w.bridge.event('pty:data:p1', ['b', 2])
    await vi.waitFor(() => expect(frames(w)).toHaveLength(relayed + 2))
    await tick(30) // and nothing more follows
    expect(frames(w)).toHaveLength(relayed + 2)
    expect(w.logs.some((l) => l.includes('direct connection closed'))).toBe(true)
  })

  it('a new attempt ends the old one; a dropped browser closes its end; stale events are refused', async () => {
    const w = await world()
    const c = await connected(w)
    await c.send({ k: 'rtc', id: 1, sdp: 'offer' })
    const k1 = w.direct[0].key
    await c.send({ k: 'rtc', id: 2, sdp: 'offer2' })
    const k2 = w.direct.at(-1).key
    expect(k2).not.toBe(k1)
    expect(w.direct.map((x) => x.t)).toEqual(['signal', 'close', 'signal'])
    await c.send({ k: 'rtc', id: 1, sdp: 'late' }) // of the attempt that is over
    expect(w.direct).toHaveLength(3)
    w.bridge.directEvent({ t: 'open', key: k1 }) // the old end reports late: closed, never attached
    expect(w.direct.at(-1)).toEqual({ t: 'close', key: k1 })
    await w.bridge.onServer({ t: 'close', b: 'b1' })
    expect(w.direct.at(-1)).toEqual({ t: 'close', key: k2 })
    w.bridge.directEvent({ t: 'message', key: k2, s: '0.zzz' })
    expect(w.direct.at(-1)).toEqual({ t: 'close', key: k2 })
  })
})

