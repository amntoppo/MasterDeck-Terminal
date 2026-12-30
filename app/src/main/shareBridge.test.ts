import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { shareViewerHandshake, type Channel } from '@shared/e2e'
import { parseShareLink, type MacToViewer, type ViewerToMac } from '@shared/shareWire'
import type { Session } from '@shared/types'
import { ShareBridge, paneOf, windowPane, type ShareDeps } from './shareBridge'
import { ShareStore } from './shareStore'

const session = (key: string, over: Partial<Session> = {}): Session => ({
  key, sessionId: `sid-${key}`, name: `fix ${key}`, kind: 'background', bgId: key, pid: 1, cwd: '/tmp/acme', state: 'working', rawState: 'working', startedAt: 1, issue: null, ...over,
})
const ID = (n: number) => `share${String(n).padStart(17, '0')}`
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms))

function rig(over: Partial<ShareDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'md-share-'))
  const file = join(dir, 'shares.json')
  const sent: { t: string; s: string; d?: string }[] = []
  const panes = new Map<string, { alive: boolean; cols: number; rows: number; screen: string; seq: number }>()
  const calls: string[] = []
  let made = 0
  let now = 1_000_000
  let sessions: Session[] | null = [session('aaaa1111')]
  const remote = {
    create: vi.fn(async (ttl: number) => ({ ok: true as const, id: ID(++made), createdAt: now, expiresAt: now + ttl * 1000 })),
    revoke: vi.fn(async (_id: string) => true),
    revokeAll: vi.fn(async () => true),
  }
  const changes = { n: 0 }
  const bridge = new ShareBridge({
    store: new ShareStore(file),
    account: () => ({ userId: 'u1' }),
    send: (m) => (sent.push(m as never), true),
    remote,
    sessions: () => sessions,
    details: (s) => ({ name: s.name, state: s.state, prs: [] }),
    panes: {
      has: (id) => panes.has(id),
      alive: (id) => panes.get(id)?.alive === true,
      size: (id) => (panes.has(id) ? { cols: panes.get(id)!.cols, rows: panes.get(id)!.rows } : null),
      snapshot: async (id) => (panes.has(id) ? { replay: panes.get(id)!.screen, seq: panes.get(id)!.seq } : null),
      attach: (id, bgId) => (calls.push(`attach ${id} ${bgId}`), panes.set(id, { alive: true, cols: 120, rows: 36, screen: 'SCREEN', seq: 6 }), true),
      close: (id) => (calls.push(`close ${id}`), void panes.delete(id)),
    },
    onChange: () => void changes.n++,
    origin: 'https://app.masterdeck.dev',
    now: () => now,
    batchMs: 0,
    ...over,
  })
  /** A viewer that holds the link: connects as `s`, finishes the handshake, and collects what it is sent. */
  async function viewer(link: string, s = 'v1') {
    const p = parseShareLink(new URL(link).pathname, new URL(link).hash) as { id: string; key: string }
    await bridge.onServer({ t: 'shareOpen', s, share: p.id })
    const hs = await shareViewerHandshake(p.key, p.id)
    await bridge.onServer({ t: 'shareFrame', s, d: JSON.stringify(hs.hs1) })
    const hs2 = sent.find((m) => m.t === 'shareFrame' && m.s === s)
    if (!hs2?.d) return { ok: false as const, got: [] as MacToViewer[], say: async () => undefined, read: async () => [] as MacToViewer[] }
    const { hs3, channel } = await hs.finish(JSON.parse(hs2.d))
    let at = sent.indexOf(hs2) + 1
    const got: MacToViewer[] = []
    const read = async () => {
      await tick()
      for (; at < sent.length; at++) if (sent[at].t === 'shareFrame' && sent[at].s === s) got.push((await channel.open(sent[at].d!)) as MacToViewer)
      return got
    }
    await bridge.onServer({ t: 'shareFrame', s, d: JSON.stringify(hs3) })
    await read()
    const say = async (m: unknown) => bridge.onServer({ t: 'shareFrame', s, d: await (channel as Channel).seal(m) })
    return { ok: true as const, got, say, read }
  }
  return { bridge, sent, panes, calls, remote, changes, file, viewer, setNow: (t: number) => (now = t), now: () => now, setSessions: (s: Session[] | null) => (sessions = s) }
}

describe('ShareBridge: making and ending links', () => {
  it('makes a link whose key is in the fragment and in no state', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error(made.message)
    const u = new URL(made.link)
    expect(u.origin + u.pathname).toBe(`https://app.masterdeck.dev/share/${ID(1)}`)
    expect(u.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/)
    expect(r.remote.create).toHaveBeenCalledWith(3600)
    // The server was asked with a lifetime only: no key, no session.
    expect(JSON.stringify(r.remote.create.mock.calls)).not.toContain(u.hash.slice(1))
    const views = r.bridge.views()
    expect(views).toEqual([{ id: ID(1), sessionKey: 'aaaa1111', name: 'fix aaaa1111', createdAt: r.now(), expiresAt: r.now() + 3_600_000, viewers: 0 }])
    expect(JSON.stringify(views)).not.toContain(u.hash.slice(1))
    expect(await r.bridge.link(ID(1))).toBe(made.link)
  })

  it('refuses a session that is not listed, an odd lifetime becomes the default, and a server refusal is passed on', async () => {
    const r = rig()
    expect(await r.bridge.create('nope', 3600)).toMatchObject({ ok: false })
    await r.bridge.create('aaaa1111', 999_999_999)
    expect(r.remote.create).toHaveBeenLastCalledWith(86_400)
    r.remote.create.mockResolvedValueOnce({ ok: false, message: 'You have the most links allowed. Revoke one first.' } as never)
    expect(await r.bridge.create('aaaa1111', 3600)).toEqual({ ok: false, message: 'You have the most links allowed. Revoke one first.' })
  })

  it('signed out: nothing is made and nothing is listed', async () => {
    const r = rig({ account: () => null })
    expect(await r.bridge.create('aaaa1111', 3600)).toMatchObject({ ok: false })
    expect(r.bridge.views()).toEqual([])
  })

  it('a revoke ends the link here at once, also when the server cannot be reached, and tells it later', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    expect(v.ok).toBe(true)
    r.remote.revoke.mockResolvedValueOnce(false)
    expect(await r.bridge.revoke(ID(1))).toBe(true)
    expect(r.bridge.views()).toEqual([])
    expect((await v.read()).at(-1)).toEqual({ k: 'bye', why: 'revoked' })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v1' })
    // The link opens nothing now.
    await r.bridge.onServer({ t: 'shareOpen', s: 'v2', share: ID(1) })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v2' })
    expect(await r.bridge.link(ID(1))).toBeNull()
    // Still to tell: at the next connection.
    await r.bridge.flush()
    expect(r.remote.revoke).toHaveBeenCalledTimes(2)
    await r.bridge.flush()
    expect(r.remote.revoke).toHaveBeenCalledTimes(2)
  })

  it('a link ends by itself when its time is over', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    r.setNow(r.now() + 3_600_001)
    r.bridge.refresh()
    expect((await v.read()).at(-1)).toEqual({ k: 'bye', why: 'expired' })
    expect(r.bridge.views()).toEqual([])
    await r.bridge.onServer({ t: 'shareOpen', s: 'v2', share: ID(1) })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v2' })
  })

  it('the server saying a link is over ends it here too', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    await r.viewer(made.link)
    await r.bridge.onServer({ t: 'shareRevoked', share: ID(1) })
    expect(r.bridge.views()).toEqual([])
    expect(r.remote.revoke).not.toHaveBeenCalled()
  })

  it('sign-out ends every channel and forgets every link and key', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    await r.viewer(made.link)
    r.bridge.closeAll()
    expect(r.bridge.views()).toEqual([])
    expect(readFileSync(r.file, 'utf8')).toBe('{"shares":[]}')
  })

  it('the store keeps the key readable by this user only, and another account gets nothing', async () => {
    const r = rig()
    await r.bridge.create('aaaa1111', 3600)
    const other = new ShareStore(r.file)
    expect(other.open('someone-else', r.now())).toEqual([])
    expect(new ShareStore(r.file).open('u1', r.now())).toEqual([])
  })
})

describe('ShareBridge: what a viewer gets', () => {
  it('hello, details, the session status, the screen, then live output from where the screen stood', async () => {
    const r = rig()
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 100, rows: 30, screen: 'SCREEN', seq: 6 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    expect(v.got).toEqual([
      { k: 'hello', v: 1, expiresAt: r.now() + 3_600_000 },
      { k: 'details', d: { name: 'fix aaaa1111', state: 'working', prs: [] } },
      { k: 'status', session: 'live' },
      { k: 'screen', cols: 100, rows: 30, d: 'SCREEN' },
    ])
    expect(r.calls).toEqual([]) // the window's pane: nothing opened, nothing resized
    expect(r.bridge.views()[0].viewers).toBe(1)
    // Output the screen already holds is not sent again; a piece that straddles it is cut.
    r.bridge.event(`pty:data:${windowPane('aaaa1111')}`, ['EN', 6])
    r.bridge.event(`pty:data:${windowPane('aaaa1111')}`, ['ENnew', 9])
    r.bridge.event('pty:data:s:other', ['secret', 99])
    expect((await v.read()).slice(4)).toEqual([{ k: 'data', d: 'new' }])
  })

  it('a session with no tab open gets an attach of the bridge, closed when the last viewer leaves', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const a = await r.viewer(made.link, 'v1')
    const b = await r.viewer(made.link, 'v2')
    expect(r.calls).toEqual(['attach share:aaaa1111 aaaa1111'])
    expect(a.got.at(-1)).toEqual({ k: 'screen', cols: 120, rows: 36, d: 'SCREEN' })
    expect(b.got.at(-1)).toEqual({ k: 'screen', cols: 120, rows: 36, d: 'SCREEN' })
    await r.bridge.onServer({ t: 'shareClose', s: 'v1' })
    expect(r.calls).toHaveLength(1)
    await r.bridge.onServer({ t: 'shareClose', s: 'v2' })
    expect(r.calls).toEqual(['attach share:aaaa1111 aaaa1111', 'close share:aaaa1111'])
  })

  it('the tab opens while the share’s attach is watched: viewers move to it, and the window’s pane is never closed', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const n = v.got.length
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 90, rows: 20, screen: 'TAB', seq: 3 })
    r.bridge.refresh()
    expect((await v.read()).slice(n)).toEqual([{ k: 'screen', cols: 90, rows: 20, d: 'TAB' }])
    expect(r.calls).toEqual(['attach share:aaaa1111 aaaa1111', 'close share:aaaa1111'])
    // The old pane's output is nobody's now; the tab's follows its screen.
    r.bridge.event(`pty:data:${paneOf('aaaa1111')}`, ['old', 99])
    r.bridge.event(`pty:data:${windowPane('aaaa1111')}`, ['x', 4])
    expect((await v.read()).slice(n + 1)).toEqual([{ k: 'data', d: 'x' }])
    // Hidden, left: nothing of the window's is closed.
    await v.say({ k: 'visible', on: false } satisfies ViewerToMac)
    await r.bridge.onServer({ t: 'shareClose', s: 'v1' })
    expect(r.calls).toHaveLength(2)
    expect(r.panes.has(windowPane('aaaa1111'))).toBe(true)
  })

  it('the tab closes under a viewer: an attach of the share’s own, and its screen', async () => {
    const r = rig()
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 100, rows: 30, screen: 'TAB', seq: 500 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const n = v.got.length
    r.panes.delete(windowPane('aaaa1111'))
    r.bridge.refresh()
    expect((await v.read()).slice(n)).toEqual([{ k: 'screen', cols: 120, rows: 36, d: 'SCREEN' }])
    r.bridge.event(`pty:data:${paneOf('aaaa1111')}`, ['y', 7])
    expect((await v.read()).at(-1)).toEqual({ k: 'data', d: 'y' })
  })

  it('output with a hole in it draws the screen again', async () => {
    const r = rig()
    const pane = windowPane('aaaa1111')
    r.panes.set(pane, { alive: true, cols: 100, rows: 30, screen: 'OLD', seq: 500 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const n = v.got.length
    // Ten characters came, four of them never seen here.
    Object.assign(r.panes.get(pane)!, { screen: 'WHOLE', seq: 510 })
    r.bridge.event(`pty:data:${pane}`, ['123456', 510])
    expect((await v.read()).slice(n)).toEqual([{ k: 'screen', cols: 100, rows: 30, d: 'WHOLE' }])
  })

  it('output that arrives while a long screen goes out follows it, none lost', async () => {
    const r = rig()
    const pane = windowPane('aaaa1111')
    const p0 = { alive: true, cols: 100, rows: 30, screen: 'x'.repeat(300_000), seq: 300_000 }
    r.panes.set(pane, p0)
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    await v.say({ k: 'visible', on: false } satisfies ViewerToMac)
    const shown = v.say({ k: 'visible', on: true } satisfies ViewerToMac)
    // The session goes on writing while the screen's pieces are sealed and sent.
    for (let i = 10; i < 70; i++) {
      await new Promise((res) => setImmediate(res))
      p0.screen += `<${i}>`
      p0.seq += 4
      r.bridge.event(`pty:data:${pane}`, [`<${i}>`, p0.seq])
    }
    await shown
    const got = await v.read()
    const from = got.map((m) => m.k).lastIndexOf('screen')
    const text = got.slice(from).filter((m) => m.k === 'screen' || m.k === 'data').map((m) => (m as { d: string }).d).join('')
    expect(text.length).toBe(p0.screen.length)
    expect(text).toBe(p0.screen)
  })

  it('a message that follows the handshake’s last at once is taken in its turn, not as a broken handshake', async () => {
    const r = rig()
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 100, rows: 30, screen: 'S', seq: 1 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const p = parseShareLink(new URL(made.link).pathname, new URL(made.link).hash) as { id: string; key: string }
    await r.bridge.onServer({ t: 'shareOpen', s: 'v1', share: p.id })
    const hs = await shareViewerHandshake(p.key, p.id)
    await r.bridge.onServer({ t: 'shareFrame', s: 'v1', d: JSON.stringify(hs.hs1) })
    const { hs3, channel } = await hs.finish(JSON.parse(r.sent.find((m) => m.t === 'shareFrame')!.d!))
    const hidden = await (channel as Channel).seal({ k: 'visible', on: false })
    // Both in the same tick, as a socket hands over frames that came together.
    await Promise.all([r.bridge.onServer({ t: 'shareFrame', s: 'v1', d: JSON.stringify(hs3) }), r.bridge.onServer({ t: 'shareFrame', s: 'v1', d: hidden })])
    await tick()
    expect(r.sent.filter((m) => m.t === 'shareClose')).toEqual([])
    expect(r.bridge.views()[0].viewers).toBe(1)
    expect(r.bridge.watched()).toBe(false)
  })

  it('a link never lives longer here than was asked for, whatever the server answers', async () => {
    const r = rig()
    r.remote.create.mockResolvedValueOnce({ ok: true, id: ID(9), createdAt: r.now(), expiresAt: r.now() + 400 * 86_400_000 } as never)
    await r.bridge.create('aaaa1111', 3600)
    expect(r.bridge.views()[0].expiresAt).toBe(r.now() + 3_600_000)
  })

  it('an attach that ends is not opened again at once, only after a few seconds', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const own = paneOf('aaaa1111')
    r.panes.get(own)!.alive = false
    for (let i = 0; i < 5; i++) r.bridge.event(`pty:exit:${own}`, [0])
    r.bridge.refresh()
    expect((await v.read()).at(-1)).toEqual({ k: 'status', session: 'notRunning' })
    expect(r.calls).toEqual(['attach share:aaaa1111 aaaa1111'])
    r.setNow(r.now() + 6000)
    r.bridge.refresh()
    expect((await v.read()).slice(-2)).toEqual([{ k: 'status', session: 'live' }, { k: 'screen', cols: 120, rows: 36, d: 'SCREEN' }])
    expect(r.calls).toEqual(['attach share:aaaa1111 aaaa1111', 'close share:aaaa1111', 'attach share:aaaa1111 aaaa1111'])
  })

  it('never attaches to a session that is not running, and says what it is', async () => {
    const r = rig()
    r.setSessions([session('aaaa1111', { state: 'done' })])
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    expect(r.calls).toEqual([])
    expect(v.got.at(-1)).toEqual({ k: 'status', session: 'notRunning' })
    // Gone from the list: ended.
    r.setSessions([])
    r.bridge.refresh()
    expect((await v.read()).at(-1)).toEqual({ k: 'status', session: 'ended' })
    // Running again: the screen follows.
    r.setSessions([session('aaaa1111')])
    r.bridge.refresh()
    expect((await v.read()).slice(-2)).toEqual([{ k: 'status', session: 'live' }, { k: 'screen', cols: 120, rows: 36, d: 'SCREEN' }])
  })

  it('a resize of the pane is told before the output drawn for it; details go again only when they change', async () => {
    const r = rig()
    const pane = windowPane('aaaa1111')
    r.panes.set(pane, { alive: true, cols: 100, rows: 30, screen: 'S', seq: 1 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const n = v.got.length
    r.panes.get(pane)!.cols = 80
    r.bridge.event(`pty:data:${pane}`, ['x', 2])
    r.bridge.refresh()
    expect((await v.read()).slice(n)).toEqual([{ k: 'size', cols: 80, rows: 30 }, { k: 'data', d: 'x' }])
    r.setSessions([session('aaaa1111', { name: 'renamed' })])
    r.bridge.refresh()
    expect((await v.read()).at(-1)).toEqual({ k: 'details', d: { name: 'renamed', state: 'working', prs: [] } })
  })

  it('a hidden viewer gets no output and is drawn afresh when it shows', async () => {
    const r = rig()
    const pane = windowPane('aaaa1111')
    r.panes.set(pane, { alive: true, cols: 100, rows: 30, screen: 'S1', seq: 2 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const n = v.got.length
    await v.say({ k: 'visible', on: false } satisfies ViewerToMac)
    r.bridge.event(`pty:data:${pane}`, ['hidden', 8])
    expect((await v.read()).slice(n)).toEqual([])
    Object.assign(r.panes.get(pane)!, { screen: 'S2', seq: 8 })
    await v.say({ k: 'visible', on: true } satisfies ViewerToMac)
    expect((await v.read()).slice(n)).toEqual([{ k: 'screen', cols: 100, rows: 30, d: 'S2' }])
  })

  it('a long screen travels in pieces that each fit a frame', async () => {
    const r = rig()
    const big = 'x'.repeat(300_000)
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 100, rows: 30, screen: big, seq: big.length })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const parts = v.got.filter((m) => m.k === 'screen' || m.k === 'data') as { d: string }[]
    expect(parts.length).toBe(3)
    expect(parts.map((p) => p.d).join('')).toBe(big)
  })
})

describe('ShareBridge: a viewer can do nothing', () => {
  it('there is no message that types, opens, resizes or calls: everything but visible and resync is dropped', async () => {
    const r = rig()
    const pane = windowPane('aaaa1111')
    r.panes.set(pane, { alive: true, cols: 100, rows: 30, screen: 'S', seq: 1 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const v = await r.viewer(made.link)
    const n = v.got.length, sentBefore = r.sent.length
    for (const m of [
      { k: 'call', id: 1, m: 'ptyWrite', a: [pane, 'rm -rf ~\r'] },
      { k: 'call', id: 2, m: 'sendNow', a: ['aaaa1111', 'hello'] },
      { k: 'sub', ev: 'state' },
      { k: 'data', d: 'typed' },
      { k: 'size', cols: 10, rows: 10 },
      { k: 'ptyWrite', id: pane, d: 'x' },
      'text', null, 42, [],
    ]) await v.say(m)
    expect((await v.read()).slice(n)).toEqual([])
    expect(r.sent.length).toBe(sentBefore)
    expect(r.calls).toEqual([])
    expect(r.bridge.views()[0].viewers).toBe(1)
  })

  it('the bridge is given nothing that could act: its dependencies hold no IPC call, no write, no resize', () => {
    const src = readFileSync(join(__dirname, 'shareBridge.ts'), 'utf8')
    expect(src).not.toMatch(/ipcRegistry|IpcRegistry|reg\.call|DECK_ACCESS|ptyWrite|\.input\(|\.write\(|\.resize\(/)
    const panes = /export interface SharePanes \{([\s\S]*?)\n\}/.exec(src)![1]
    expect([...panes.matchAll(/^\s{2}(\w+)\(/gm)].map((m) => m[1])).toEqual(['has', 'alive', 'size', 'snapshot', 'attach', 'close'])
  })

  it('without the link’s key the handshake fails and nothing is sent', async () => {
    const r = rig()
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 100, rows: 30, screen: 'SECRET', seq: 6 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    const wrong = made.link.replace(/#.*/, '#' + 'A'.repeat(43))
    await expect(r.viewer(wrong)).rejects.toThrow()
    // The Mac answered hs1 with hs2 (it cannot know yet); the viewer could not check it and never sent hs3.
    await r.bridge.onServer({ t: 'shareFrame', s: 'v1', d: JSON.stringify({ k: 'hs3', tag: 'AAAA' }) })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v1' })
    expect(r.sent.filter((m) => m.t === 'shareFrame')).toHaveLength(1)
    expect(r.bridge.views()[0].viewers).toBe(0)
  })

  it('a link this Mac does not hold, a sixth viewer, a huge frame and a flood are all closed', async () => {
    const r = rig()
    await r.bridge.onServer({ t: 'shareOpen', s: 'v0', share: ID(9) })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v0' })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    for (let i = 1; i <= 5; i++) await r.bridge.onServer({ t: 'shareOpen', s: `v${i}`, share: ID(1) })
    await r.bridge.onServer({ t: 'shareOpen', s: 'v6', share: ID(1) })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v6' })
    await r.bridge.onServer({ t: 'shareFrame', s: 'v1', d: 'x'.repeat(4097) })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v1' })
    for (let i = 0; i < 31; i++) await r.bridge.onServer({ t: 'shareFrame', s: 'v2', d: 'not json' }).catch(() => undefined)
    expect(r.sent.filter((m) => m.t === 'shareClose' && m.s === 'v2')).toHaveLength(1)
  })

  it('a damaged frame on an open channel closes it', async () => {
    const r = rig()
    r.panes.set(windowPane('aaaa1111'), { alive: true, cols: 100, rows: 30, screen: 'S', seq: 1 })
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    await r.viewer(made.link)
    await r.bridge.onServer({ t: 'shareFrame', s: 'v1', d: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' })
    expect(r.sent.at(-1)).toEqual({ t: 'shareClose', s: 'v1' })
    expect(r.bridge.views()[0].viewers).toBe(0)
  })

  it('the line dropping ends the channels and keeps the links', async () => {
    const r = rig()
    const made = await r.bridge.create('aaaa1111', 3600)
    if (!made.ok) throw new Error('no link')
    await r.viewer(made.link)
    r.bridge.dropChannels()
    expect(r.bridge.views()).toMatchObject([{ id: ID(1), viewers: 0 }])
    expect(r.calls.at(-1)).toBe('close share:aaaa1111')
  })
})
