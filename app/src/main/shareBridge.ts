import { E2EError, randomShareKey, shareMacHandshake, type Channel, type Hs1, type Hs3 } from '@shared/e2e'
import { MAX_FRAME, MAX_VIEWER_FRAME, SHARE_ID_RE, SHARE_VIEWERS_MAX, type DesktopMsg, type ServerToDesktop } from '@shared/remote'
import { shareLink, shareTtl, type MacToViewer, type ShareDetails, type ShareSession, type ShareView, type ViewerToMac } from '@shared/shareWire'
import type { Session } from '@shared/types'
import type { ShareMade } from './shares'
import type { ShareRecord, ShareStore } from './shareStore'

type ShareOut = Extract<DesktopMsg, { t: 'shareFrame' | 'shareClose' }>
type ShareIn = Extract<ServerToDesktop, { t: 'shareOpen' | 'shareFrame' | 'shareClose' | 'shareRevoked' }>

/**
 * The session's terminal, as far as a share may touch it: look at the window's pane (`s:<key>`) while
 * that runs, else open an attach of its own (`share:<key>`) and close that one again. Never write,
 * never resize, and never close or replace the window's pane: MasterDeck's own typing goes through it.
 */
export interface SharePanes {
  /** A pane with this id exists (running or exited). */
  has(id: string): boolean
  alive(id: string): boolean
  size(id: string): { cols: number; rows: number } | null
  snapshot(id: string): Promise<{ replay: string; seq: number } | null>
  /** Open `claude attach <bgId>` as pane `id`, for looking only. */
  attach(id: string, bgId: string): boolean
  close(id: string): void
}

export interface ShareDeps {
  store: ShareStore
  /** The signed-in account, only when the line's welcome and Account agree. */
  account: () => { userId: string } | null
  send: (m: ShareOut) => boolean
  /** The server's side: make a link, end one, end all. */
  remote: { create(ttl: number): Promise<ShareMade>; revoke(id: string): Promise<boolean>; revokeAll(): Promise<boolean> }
  /** The session list as last read; null: not read yet. */
  sessions: () => Session[] | null
  /** What a viewer is told about a session besides its terminal (`shareDetails`). */
  details: (s: Session) => ShareDetails
  panes: SharePanes
  /** The links or the number watching changed. */
  onChange: () => void
  /** The web app's address, for the link. */
  origin: string
  now?: () => number
  batchMs?: number
  log?: (line: string) => void
}

const MAX_CONNS = 20
const MAX_MSGS_PER_10S = 30
const HANDSHAKE_MS = 15_000
/** Terminal output per frame: even all-escaped JSON (6x) stays under MAX_FRAME after GCM + base64. */
const CHUNK = 128 * 1024
const RESYNC_MS = 1000
/** An attach that ended is opened again at most this often, however fast it ends. */
const ATTACH_EVERY_MS = 5000
const RUNNING = new Set(['working', 'idle', 'needs-input'])
/** The bridge's own attach of a session. */
export const paneOf = (sessionKey: string) => `share:${sessionKey}`
/** The session's tab in the window (and the web app). */
export const windowPane = (sessionKey: string) => `s:${sessionKey}`
const PTY_DATA = 'pty:data:', PTY_EXIT = 'pty:exit:'

interface Conn {
  s: string
  share: ShareRecord
  state: 'hs1' | 'busy' | 'hs3' | 'open' | 'closed'
  confirm?: (hs3: Hs3) => Promise<Channel>
  ch?: Channel
  timer?: NodeJS.Timeout
  visible: boolean
  /** The pane this viewer is shown: the window's while it runs, else the bridge's own. */
  pane?: string
  /** What the viewer was last told the session is. */
  told?: ShareSession
  /** The details last sent, as JSON. */
  details?: string
  /** The screen went out and output follows it: `seq` is where the viewer stands. */
  live: boolean
  seq: number
  /** A screen is being read: output that arrives meanwhile waits here. */
  snapping: boolean
  waiting: { d: string; seq: number }[]
  buf: string
  flush?: NodeJS.Timeout
  flushedAt: number
  cols: number
  rows: number
  msgs: number[]
  resyncAt: number
  /** Raised by `stop`: a screen read that began before it is not sent. */
  gen: number
  /** The viewer's frames are handled one at a time, in the order they came. */
  turn: Promise<void>
}

/**
 * The Mac's end of read-only share links (#214): one encrypted, view-only channel per viewer. It has
 * no way to the app's IPC and takes two messages from a viewer (`visible`, `resync`), so nothing a
 * viewer sends can type into a session, answer for it or change it. The Mac's store decides which
 * links open anything.
 */
export class ShareBridge {
  private conns = new Map<string, Conn>()
  /** When each pane was last attached (`ATTACH_EVERY_MS`). */
  private attachedAt = new Map<string, number>()
  private now: () => number
  private expiry?: NodeJS.Timeout

  constructor(private d: ShareDeps) {
    this.now = d.now ?? Date.now
  }

  // ---- the owner's side ----

  /** Make a link for a session. The key is made here and goes nowhere but the link and this Mac's store. */
  async create(sessionKey: unknown, ttl: unknown): Promise<{ ok: true; id: string; link: string } | { ok: false; message: string }> {
    const a = this.d.account()
    if (!a) return { ok: false, message: 'Sign in to MasterDeck and turn Remote on to share a session.' }
    const s = typeof sessionKey === 'string' ? this.d.sessions()?.find((x) => x.key === sessionKey) : undefined
    if (!s) return { ok: false, message: 'That session is not in the list.' }
    const made = await this.d.remote.create(shareTtl(ttl))
    if (!made.ok) return made
    const key = randomShareKey()
    // Never longer than was asked for by this Mac's clock, whatever the server answered.
    const expiresAt = Math.min(Number(made.expiresAt) || 0, this.now() + shareTtl(ttl) * 1000)
    this.d.store.add(a.userId, { id: made.id, key, sessionKey: s.key, name: s.name, createdAt: made.createdAt, expiresAt })
    this.arm()
    this.d.onChange()
    return { ok: true, id: made.id, link: shareLink(this.d.origin, made.id, key) }
  }

  /** The link again, for copying: only an open one of this account. */
  link(id: unknown): string | null {
    const r = this.record(id)
    return r ? shareLink(this.d.origin, r.id, r.key) : null
  }

  /** End a link. On this Mac at once (nothing opens it from here on); the server is told now or at the next connection. */
  async revoke(id: unknown): Promise<boolean> {
    const r = this.record(id)
    if (!r) return false
    this.end(r.id, 'revoked')
    this.d.store.revoke(r.id)
    this.d.onChange()
    if (await this.d.remote.revoke(r.id).catch(() => false)) this.d.store.told(r.id)
    return true
  }

  async revokeAll(): Promise<number> {
    const a = this.d.account()
    if (!a) return 0
    const open = this.d.store.open(a.userId, this.now())
    for (const r of open) {
      this.end(r.id, 'revoked')
      this.d.store.revoke(r.id)
    }
    this.d.onChange()
    if (open.length && (await this.d.remote.revokeAll().catch(() => false))) for (const r of open) this.d.store.told(r.id)
    return open.length
  }

  /** The line is up: links ended while it was down are told to the server now. */
  async flush(): Promise<void> {
    const a = this.d.account()
    if (!a) return
    for (const id of this.d.store.untold(a.userId)) if (await this.d.remote.revoke(id).catch(() => false)) this.d.store.told(id)
  }

  /** The links as the window sees them: no keys. */
  views(): ShareView[] {
    const a = this.d.account()
    if (!a) return []
    const n = new Map<string, number>()
    for (const c of this.conns.values()) if (c.state === 'open') n.set(c.share.id, (n.get(c.share.id) ?? 0) + 1)
    return this.d.store
      .open(a.userId, this.now())
      .map((r) => ({ id: r.id, sessionKey: r.sessionKey, name: r.name, createdAt: r.createdAt, expiresAt: r.expiresAt, viewers: n.get(r.id) ?? 0 }))
      .sort((x, y) => y.createdAt - x.createdAt)
  }

  /** Someone is watching a session now. */
  watched(): boolean {
    for (const c of this.conns.values()) if (c.state === 'open' && c.visible) return true
    return false
  }

  /** Sign-out or another account: every channel and every link of this Mac goes. */
  closeAll(): void {
    for (const c of [...this.conns.values()]) this.close(c)
    this.d.store.wipe()
    this.d.onChange()
  }

  /** The line to the backend dropped: the channels are gone with it, the links stay. */
  dropChannels(): void {
    for (const c of [...this.conns.values()]) this.drop(c)
    this.d.onChange()
  }

  // ---- from the server ----

  async onServer(m: ShareIn): Promise<void> {
    switch (m.t) {
      case 'shareOpen': return this.onOpen(m.s, m.share)
      case 'shareFrame': return this.onFrame(m.s, m.d)
      case 'shareClose': {
        const c = this.conns.get(m.s)
        if (c) this.drop(c)
        return
      }
      case 'shareRevoked':
        // The server ended it (its time ran out there, or it was revoked from the account page).
        if (typeof m.share === 'string' && SHARE_ID_RE.test(m.share)) {
          this.end(m.share, 'revoked')
          this.d.store.told(m.share)
          this.d.onChange()
        }
        return
    }
  }

  private record(id: unknown): ShareRecord | null {
    const a = this.d.account()
    return a && typeof id === 'string' && SHARE_ID_RE.test(id) ? this.d.store.get(a.userId, id, this.now()) : null
  }

  private onOpen(s: string, share: string): void {
    const old = this.conns.get(s)
    if (old) this.drop(old)
    const r = this.record(share)
    const refuse = () => void this.d.send({ t: 'shareClose', s })
    if (typeof s !== 'string' || !s || s.length > 40 || !r) return refuse()
    const of = [...this.conns.values()].filter((c) => c.share.id === r.id).length
    if (of >= SHARE_VIEWERS_MAX || this.conns.size >= MAX_CONNS) return refuse()
    const c: Conn = { s, share: r, state: 'hs1', visible: true, live: false, seq: 0, snapping: false, waiting: [], buf: '', flushedAt: -Infinity, cols: 0, rows: 0, msgs: [], resyncAt: -Infinity, gen: 0, turn: Promise.resolve() }
    // A viewer that never finishes the handshake does not hold a place.
    c.timer = setTimeout(() => c.state !== 'open' && this.close(c), HANDSHAKE_MS)
    c.timer.unref?.()
    this.conns.set(s, c)
  }

  private async onFrame(s: string, d: string): Promise<void> {
    const c = this.conns.get(s)
    if (!c) return
    if (typeof d !== 'string' || d.length > MAX_VIEWER_FRAME) return this.fail(c, 'frame too large')
    const t = this.now()
    c.msgs = c.msgs.filter((x) => x > t - 10_000)
    c.msgs.push(t)
    if (c.msgs.length > MAX_MSGS_PER_10S) return this.fail(c, 'too many messages')
    // One at a time: a frame that follows the handshake's last at once waits for the channel it needs.
    c.turn = c.turn.then(() => this.handle(c, d, t)).catch(() => undefined)
    return c.turn
  }

  private async handle(c: Conn, d: string, t: number): Promise<void> {
    if (c.state === 'closed') return
    if (c.state === 'hs1' || c.state === 'hs3') return this.handshake(c, d)
    if (c.state !== 'open') return this.fail(c, 'frame during handshake')
    let msg: ViewerToMac
    try {
      msg = (await c.ch!.open(d)) as ViewerToMac
    } catch (e) {
      if (c.state === 'open') this.fail(c, e instanceof E2EError ? e.message : 'frame rejected')
      return
    }
    if (c.state !== 'open' || !msg || typeof msg !== 'object') return
    // The whole of what a viewer can ask for. Anything else is dropped: there is nothing here that acts on a session.
    if (msg.k === 'visible') {
      const on = msg.on === true
      if (on === c.visible) return
      c.visible = on
      if (!on) {
        // A hidden tab gets no output and keeps none: it is drawn afresh when it shows.
        this.stop(c)
        this.release(c.share.sessionKey)
      } else void this.show(c)
      this.d.onChange()
    } else if (msg.k === 'resync') {
      if (t - c.resyncAt < RESYNC_MS || !c.visible) return
      c.resyncAt = t
      this.stop(c)
      c.told = undefined
      void this.show(c)
    }
  }

  private async handshake(c: Conn, d: string): Promise<void> {
    const step = c.state
    c.state = 'busy'
    try {
      const hs = JSON.parse(d) as Hs1 | Hs3
      if (step === 'hs1') {
        if (!hs || hs.k !== 'hs1') throw new E2EError('expected hs1')
        const mh = await shareMacHandshake(c.share.key, c.share.id, hs)
        if (c.state !== 'busy') return
        c.confirm = mh.confirm
        c.state = 'hs3'
        this.d.send({ t: 'shareFrame', s: c.s, d: JSON.stringify(mh.hs2) })
      } else {
        if (!hs || hs.k !== 'hs3') throw new E2EError('expected hs3')
        const ch = await c.confirm!(hs)
        if (c.state !== 'busy') return
        // Revoked or run out while the handshake ran: it opens nothing.
        if (!this.record(c.share.id)) return this.close(c)
        c.ch = ch
        c.state = 'open'
        clearTimeout(c.timer)
        await this.out(c, { k: 'hello', v: 1, expiresAt: c.share.expiresAt })
        this.d.onChange()
        await this.show(c)
      }
    } catch (e) {
      if (c.state === 'busy') this.fail(c, `handshake: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- what a viewer is shown ----

  /** The session's state and details, and its screen when it has one; then live output follows. */
  private async show(c: Conn): Promise<void> {
    if (c.state !== 'open' || !c.visible) return
    const s = this.d.sessions()?.find((x) => x.key === c.share.sessionKey)
    if (s) {
      const json = JSON.stringify(this.d.details(s))
      if (json !== c.details) {
        c.details = json
        await this.out(c, { k: 'details', d: JSON.parse(json) as ShareDetails })
      }
    }
    let status: ShareSession = !s ? (this.d.sessions() === null ? 'notRunning' : 'ended') : 'notRunning'
    let pane: string | undefined
    if (s) {
      const key = c.share.sessionKey
      const win = windowPane(key), own = paneOf(key)
      if (this.d.panes.alive(win)) {
        // The session's tab is open: that is what is looked at, and one attach is enough.
        if (this.d.panes.has(own)) this.d.panes.close(own)
        pane = win
      } else {
        const t = this.now()
        // An attach that ended is opened again, but not in a loop: one that ends at once is tried every few seconds.
        if (!this.d.panes.alive(own) && s.kind === 'background' && s.bgId && RUNNING.has(s.state) && t - (this.attachedAt.get(own) ?? -Infinity) >= ATTACH_EVERY_MS) {
          if (this.d.panes.has(own)) this.d.panes.close(own)
          this.attachedAt.set(own, t)
          // A new pane counts its output from nothing: everyone who watched the old one gets the screen afresh.
          if (this.d.panes.attach(own, s.bgId)) for (const o of this.conns.values()) if (o.pane === own) this.stop(o)
        }
        if (this.d.panes.alive(own)) pane = own
      }
      if (pane) status = 'live'
    }
    if (pane !== c.pane) {
      // Another pane (the tab opened or closed): what follows is that one's, from its own screen.
      this.stop(c)
      c.pane = pane
      for (const o of this.conns.values()) if (o !== c && o.share.sessionKey === c.share.sessionKey && o.pane !== pane) void this.show(o)
    }
    if (status !== c.told) {
      c.told = status
      await this.out(c, { k: 'status', session: status })
      if (status !== 'live') this.stop(c)
    }
    if (pane && !c.live && !c.snapping) await this.screen(c, pane)
  }

  private async screen(c: Conn, pane: string): Promise<void> {
    c.snapping = true
    c.waiting = []
    const gen = c.gen
    const snap = await this.d.panes.snapshot(pane).catch(() => null)
    if (c.gen !== gen) return // stopped meanwhile (hidden, resync, closed): a newer read draws the screen
    const size = this.d.panes.size(pane)
    if (c.state !== 'open' || !c.visible || c.told !== 'live' || !snap || !size) {
      c.snapping = false
      return
    }
    c.cols = size.cols
    c.rows = size.rows
    const d = snap.replay
    const first = cut(d, 0)
    // Output that arrives while the screen goes out still waits (`snapping`), so none falls between the two.
    await this.out(c, { k: 'screen', cols: size.cols, rows: size.rows, d: d.slice(0, first) })
    for (let at = first; at < d.length; ) {
      if (c.gen !== gen) return
      const end = cut(d, at)
      await this.out(c, { k: 'data', d: d.slice(at, end) })
      at = end
    }
    if (c.gen !== gen) return
    c.snapping = false
    c.live = true
    c.seq = snap.seq
    // Output that came while the screen was read: only what the screen does not hold already.
    const waiting = c.waiting
    c.waiting = []
    for (const w of waiting) this.take(c, w.d, w.seq)
  }

  /** A renderer event (from emit()): terminal output and exits of shared sessions go to their viewers. */
  event(ch: string, args: unknown[]): void {
    if (!this.conns.size) return
    const data = ch.startsWith(PTY_DATA)
    if (!data && !ch.startsWith(PTY_EXIT)) return
    const pane = ch.slice(data ? PTY_DATA.length : PTY_EXIT.length)
    for (const c of this.conns.values()) {
      if (c.state !== 'open' || c.pane !== pane) continue
      if (!data) {
        this.send(c)
        void this.show(c)
      } else if (c.snapping) c.waiting.push({ d: String(args[0]), seq: Number(args[1]) })
      else if (c.live) this.take(c, String(args[0]), Number(args[1]))
    }
  }

  /** Output up to `seq` (characters so far): what the viewer does not have yet is queued. */
  private take(c: Conn, d: string, seq: number): void {
    if (!Number.isFinite(seq) || seq <= c.seq) return // the screen has it already
    const fresh = seq - c.seq
    if (fresh > d.length) {
      // Output is missing between what the viewer has and this: draw the screen again rather than go on with a hole.
      this.stop(c)
      void this.show(c)
      return
    }
    c.buf += fresh < d.length ? d.slice(d.length - fresh) : d
    c.seq = seq
    // The first output after a quiet moment goes at once; what follows within batchMs goes together.
    const wait = (this.d.batchMs ?? 50) - (this.now() - c.flushedAt)
    if (c.buf.length >= CHUNK || (!c.flush && wait <= 0)) this.send(c)
    else c.flush ??= setTimeout(() => this.send(c), Math.max(wait, 0))
  }

  private send(c: Conn): void {
    clearTimeout(c.flush)
    c.flush = undefined
    if (c.state !== 'open' || !c.live) return
    const size = c.pane ? this.d.panes.size(c.pane) : null
    if (size && (size.cols !== c.cols || size.rows !== c.rows)) {
      c.cols = size.cols
      c.rows = size.rows
      void this.out(c, { k: 'size', cols: size.cols, rows: size.rows })
    }
    if (!c.buf) return
    c.flushedAt = this.now()
    const d = c.buf
    c.buf = ''
    for (let at = 0; at < d.length; ) {
      const end = cut(d, at)
      void this.out(c, { k: 'data', d: d.slice(at, end) })
      at = end
    }
  }

  /** The state changed (sessions, tickets, PRs): viewers hear what changed for their session, and links that ran out end. */
  refresh(): void {
    this.expire()
    for (const c of this.conns.values()) if (c.state === 'open' && c.visible) void this.show(c)
  }

  // ---- ending ----

  /** Links whose time is over end here, whatever the server does. */
  private expire(): void {
    const t = this.now()
    let changed = false
    for (const c of [...this.conns.values()])
      if (c.share.expiresAt <= t) {
        this.bye(c, 'expired')
        changed = true
      }
    if (this.d.store.prune(t).length) changed = true
    if (changed) this.d.onChange()
    this.arm()
  }

  /** A timer for the next link to run out, so it ends on time with nothing else happening. */
  private arm(): void {
    clearTimeout(this.expiry)
    const a = this.d.account()
    if (!a) return
    const t = this.now()
    const next = Math.min(...this.d.store.open(a.userId, t).map((r) => r.expiresAt))
    if (!Number.isFinite(next)) return
    // setTimeout holds 24.8 days at most (a longer wait fires at once, for ever): capped, and looked at again then.
    this.expiry = setTimeout(() => this.expire(), Math.min(Math.max(0, next - t) + 50, 2_000_000_000))
    this.expiry.unref?.()
  }

  /** Every viewer of a link is told why and closed. */
  private end(id: string, why: 'revoked' | 'expired'): void {
    for (const c of [...this.conns.values()]) if (c.share.id === id) this.bye(c, why)
  }

  private bye(c: Conn, why: 'revoked' | 'expired'): void {
    if (c.state !== 'open') return this.close(c)
    // The reason first, then the close: the viewer shows it instead of trying again.
    void this.out(c, { k: 'bye', why }).then(() => this.close(c))
    this.stop(c)
  }

  /** No more output to this viewer until a new screen. */
  private stop(c: Conn): void {
    clearTimeout(c.flush)
    c.flush = undefined
    c.gen++
    c.live = false
    c.snapping = false
    c.waiting = []
    c.buf = ''
  }

  private out(c: Conn, m: MacToViewer): Promise<void> {
    if (c.state !== 'open' || !c.ch) return Promise.resolve()
    return c.ch.seal(m).then(
      (d) => {
        if (this.conns.get(c.s) !== c || c.state !== 'open') return
        // A sealed frame that cannot go out leaves the channel out of step: close it, never continue.
        if (d.length > MAX_FRAME || !this.d.send({ t: 'shareFrame', s: c.s, d })) {
          this.d.log?.(`share ${c.share.id}: frame not sent; channel closed`)
          this.close(c)
        }
      },
      (e) => this.d.log?.(`share ${c.share.id}: not sent: ${String(e)}`),
    )
  }

  private fail(c: Conn, why: string): void {
    this.d.log?.(`share ${c.share.id}: viewer closed: ${why}`)
    this.close(c)
  }

  /** Tell the server and forget the connection. */
  private close(c: Conn): void {
    this.drop(c)
    this.d.send({ t: 'shareClose', s: c.s })
  }

  private drop(c: Conn): void {
    const wasOpen = c.state === 'open'
    c.state = 'closed'
    clearTimeout(c.timer)
    this.stop(c)
    if (this.conns.get(c.s) === c) this.conns.delete(c.s)
    this.release(c.share.sessionKey)
    if (wasOpen) this.d.onChange()
  }

  /** The share's attach is closed once nobody watches it. */
  private release(sessionKey: string): void {
    const pane = paneOf(sessionKey)
    for (const c of this.conns.values()) if (c.share.sessionKey === sessionKey && c.state !== 'closed' && c.visible) return
    if (this.d.panes.has(pane)) this.d.panes.close(pane)
    this.attachedAt.delete(pane)
  }
}

/** The end of the piece that starts at `at`: at most CHUNK characters, never between the halves of a surrogate pair. */
function cut(d: string, at: number): number {
  let end = Math.min(d.length, at + CHUNK)
  if (end < d.length && /[\ud800-\udbff]/.test(d[end - 1])) end--
  return end
}
