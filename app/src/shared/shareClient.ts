import { shareViewerHandshake, type Channel, type Hs2 } from './e2e'
import { MAX_VIEWER_FRAME } from './remote'
import { cleanDetails, type MacToViewer, type ShareDetails, type ShareSession, type ViewerToMac } from './shareWire'

/** Why a link shows nothing more. `gone`: the server no longer has it (revoked, ran out, or never was). */
export type ShareOver = 'revoked' | 'expired' | 'full' | 'gone'
export type ShareEvent =
  | { t: 'phase'; phase: 'connecting' | 'macOffline' | 'handshake' | 'open' }
  | { t: 'hello'; expiresAt: number }
  | { t: 'details'; d: ShareDetails }
  | { t: 'screen'; cols: number; rows: number; d: string }
  | { t: 'data'; d: string }
  | { t: 'size'; cols: number; rows: number }
  | { t: 'status'; session: ShareSession }
  | { t: 'over'; why: ShareOver }

/** The part of a WebSocket the viewer uses (the browser's, or a stand-in in tests). */
export interface ShareSocket {
  send(data: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((e: { data: unknown }) => void) | null
  onclose: ((e: { code: number }) => void) | null
}

export interface ShareViewerOpts {
  /** wss://…/share/socket */
  url: string
  id: string
  key: string
  socket: (url: string) => ShareSocket
  on: (e: ShareEvent) => void
  /** Reconnect waits, the handshake's limit and the ping, in ms (tests shorten them). */
  backoffMs?: number[]
  handshakeMs?: number
  pingMs?: number
}

const BACKOFF = [1000, 2000, 5000, 10_000, 30_000]
/** Sockets that never opened in a row before the link is taken as gone. */
const NEVER_OPENED = 3
const size = (v: unknown) => (Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 1000 ? (v as number) : null)

/**
 * A share link's viewer (#214): the socket, the handshake with the link's key, and what the Mac
 * shows. It can tell the Mac two things only, that its tab is in front and to draw again.
 */
export function createShareViewer(o: ShareViewerOpts): { visible(on: boolean): void; resync(): void; stop(): void } {
  let sock: ShareSocket | null = null
  let ch: Channel | null = null
  let finish: ((hs2: Hs2) => Promise<{ hs3: unknown; channel: Channel }>) | null = null
  let stopped = false, over = false, opened = false, macOnline = false, visible = true
  let tries = 0, neverOpened = 0
  let retry: ReturnType<typeof setTimeout> | undefined, hsTimer: ReturnType<typeof setTimeout> | undefined
  let ping: ReturnType<typeof setInterval> | undefined, expiry: ReturnType<typeof setTimeout> | undefined
  /** Raised for every socket: a late callback of an old one does nothing. */
  let gen = 0

  const end = (why: ShareOver) => {
    if (over) return
    over = true
    cleanup()
    o.on({ t: 'over', why })
  }
  const cleanup = () => {
    clearTimeout(retry)
    clearTimeout(hsTimer)
    clearInterval(ping)
    ch = null
    finish = null
    const s = sock
    sock = null
    if (s) {
      s.onopen = s.onmessage = s.onclose = null
      try {
        s.close()
      } catch {
        // already closed
      }
    }
  }
  const again = () => {
    if (stopped || over) return
    cleanup()
    o.on({ t: 'phase', phase: 'connecting' })
    const wait = (o.backoffMs ?? BACKOFF)[Math.min(tries++, (o.backoffMs ?? BACKOFF).length - 1)]
    retry = setTimeout(connect, wait)
  }
  const say = (m: ViewerToMac) => {
    if (!ch || !sock) return
    const s = sock
    void ch.seal(m).then(
      (d) => d.length <= MAX_VIEWER_FRAME && sock === s && s.send(JSON.stringify({ t: 'frame', d })),
      () => undefined,
    )
  }

  async function handshake(my: number): Promise<void> {
    if (!sock || finish || ch) return
    o.on({ t: 'phase', phase: 'handshake' })
    const hs = await shareViewerHandshake(o.key, o.id)
    if (my !== gen || !sock) return
    finish = hs.finish
    sock.send(JSON.stringify({ t: 'frame', d: JSON.stringify(hs.hs1) }))
    // A Mac that does not answer (it just came, or this is not its link): try afresh.
    hsTimer = setTimeout(() => my === gen && !ch && again(), o.handshakeMs ?? 10_000)
  }

  async function onFrame(my: number, d: string): Promise<void> {
    if (!ch) {
      if (!finish) return
      try {
        const done = await finish(JSON.parse(d) as Hs2)
        if (my !== gen || !sock) return
        clearTimeout(hsTimer)
        sock.send(JSON.stringify({ t: 'frame', d: JSON.stringify(done.hs3) }))
        ch = done.channel
        finish = null
        o.on({ t: 'phase', phase: 'open' })
        if (!visible) say({ k: 'visible', on: false })
      } catch {
        // Not the Mac that holds this link's key, or a damaged answer: nothing is shown.
        if (my === gen) again()
      }
      return
    }
    let m: MacToViewer
    try {
      m = (await ch.open(d)) as MacToViewer
    } catch {
      if (my === gen) again()
      return
    }
    if (my !== gen || !m || typeof m !== 'object') return
    switch (m.k) {
      case 'hello': {
        const at = Number(m.expiresAt)
        if (!Number.isFinite(at)) return
        // Only now is the connection known to work: a Mac that closes right after the handshake is not retried at full speed.
        tries = 0
        clearTimeout(expiry)
        // setTimeout holds 24.8 days at most; a link lives 7.
        expiry = setTimeout(() => end('expired'), Math.max(0, Math.min(at - Date.now(), 2_000_000_000)))
        return o.on({ t: 'hello', expiresAt: at })
      }
      case 'details': return o.on({ t: 'details', d: cleanDetails(m.d) })
      case 'screen':
      case 'size': {
        const cols = size(m.cols), rows = size(m.rows)
        if (!cols || !rows) return
        return o.on(m.k === 'screen' ? { t: 'screen', cols, rows, d: String(m.d ?? '') } : { t: 'size', cols, rows })
      }
      case 'data': return o.on({ t: 'data', d: String(m.d ?? '') })
      case 'status': return m.session === 'live' || m.session === 'notRunning' || m.session === 'ended' ? o.on({ t: 'status', session: m.session }) : undefined
      case 'bye': return end(m.why === 'expired' ? 'expired' : 'revoked')
    }
  }

  function connect(): void {
    if (stopped || over) return
    const my = ++gen
    opened = false
    macOnline = false
    let s: ShareSocket
    try {
      s = o.socket(`${o.url}?id=${encodeURIComponent(o.id)}`)
    } catch {
      return again()
    }
    sock = s
    // Frames are handled one at a time, in order: the channel's counters depend on it.
    let turn: Promise<void> = Promise.resolve()
    s.onopen = () => {
      opened = true
      neverOpened = 0
      ping = setInterval(() => sock === s && s.send(JSON.stringify({ t: 'ping' })), o.pingMs ?? 30_000)
    }
    s.onmessage = (e) => {
      let m: { t?: unknown; d?: unknown; desktop?: { online?: unknown }; code?: unknown }
      try {
        m = JSON.parse(String(e.data))
      } catch {
        return
      }
      if (m.t === 'desktop') {
        const online = m.desktop?.online === true
        if (online && !macOnline) {
          macOnline = true
          // A Mac that came back holds no channel of ours: start afresh on a new socket.
          if (ch || finish) again()
          else void handshake(my)
        } else if (!online) {
          macOnline = false
          ch = null
          finish = null
          clearTimeout(hsTimer)
          o.on({ t: 'phase', phase: 'macOffline' })
        }
      } else if (m.t === 'frame' && typeof m.d === 'string') {
        const d = m.d
        turn = turn.then(() => onFrame(my, d)).catch(() => undefined)
      } else if (m.t === 'error' && m.code === 'offline') {
        macOnline = false
        ch = null
        finish = null
        clearTimeout(hsTimer)
        o.on({ t: 'phase', phase: 'macOffline' })
      }
    }
    s.onclose = (e) => {
      if (my !== gen) return
      if (e.code === 4003) return end('revoked')
      if (e.code === 4010) return end('expired')
      if (e.code === 4011) return end('full')
      // Refused before it opened, several times: the server does not have the link (any more).
      if (!opened && ++neverOpened >= NEVER_OPENED) return end('gone')
      again()
    }
  }

  o.on({ t: 'phase', phase: 'connecting' })
  connect()
  return {
    visible(on) {
      if (on === visible) return
      visible = on
      say({ k: 'visible', on })
    },
    resync: () => say({ k: 'resync' }),
    stop() {
      stopped = true
      clearTimeout(expiry)
      cleanup()
    },
  }
}
