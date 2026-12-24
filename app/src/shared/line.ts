/**
 * The line between a browser and the Mac (#192): the sealed frames of one encrypted channel, over
 * the relay and, when there is one, a direct connection (a WebRTC data channel). The channel needs
 * its frames in order, each once, so once the other side is known to understand it every frame is
 * numbered (`<n>.<frame>`; a sealed frame is base64url and has no dot) and the receiver puts them
 * back in order whichever way they came. A frame sent direct is kept until the other side says it
 * arrived (`a.<count>`); a direct connection that ends, or stays silent, has its unconfirmed frames
 * sent again over the relay, where a second copy is dropped by its number. So the direct
 * connection can come and go under a channel that never notices.
 *
 * Neither the numbers nor the direct connection are trusted: a frame out of place fails to open
 * and the channel closes, as with the relay alone.
 */

/** A direct connection, as the line uses it. `send` answers false when it could not take the message. */
export interface Direct {
  send(s: string): boolean
  close(): void
}

export interface LineOpts {
  /** Send over the relay. */
  relay(d: string): void
  /** A frame of the channel, in order. */
  deliver(d: string): void
  /** The direct connection was given up (it ended or stayed silent); not called for `detach`. */
  onLost?(): void
  /**
   * The line cannot go on: a frame never came, or too much waits for one. Nothing more is delivered;
   * the owner ends the channel (as a frame that failed to open did before frames were numbered).
   */
  onBroken?(why: string): void
  /** Frames of this channel already taken before the line was made (the web reads the Mac's hello first). */
  taken?: number
  now?(): number
  timer?(f: () => void, ms: number): unknown
  clearTimer?(t: unknown): void
}

export interface Line {
  /** The other side understands numbered frames: number ours from the next one. */
  number(): void
  /** A sealed frame to send. */
  send(d: string): void
  /** What the relay brought. */
  onRelay(s: string): void
  /** What the direct connection brought. */
  onDirect(s: string): void
  /** A direct connection is open. */
  attach(d: Direct): void
  /** It ended: what it may not have carried goes over the relay. */
  detach(): void
  direct(): boolean
  close(): void
}

/** A data channel message's safe size; longer frames (a full state) take the relay. */
export const DIRECT_MAX = 200_000
/** Unconfirmed direct frames beyond this (characters): new frames take the relay until confirmations come. */
export const UNACKED_MAX = 8_000_000
/** A direct frame unconfirmed this long: the connection is dead to us. */
export const ACK_TIMEOUT_MS = 4000
/** Confirm after this many direct frames, or this long after the first unconfirmed one. */
const ACK_EVERY = 32
const ACK_DELAY_MS = 200
/** Frames waiting for an earlier one: more than this many, or this many characters, and the line is broken. */
const HELD_MAX = 4096
export const HELD_CHARS_MAX = 8_000_000
/** Frames waiting this long for one that never came: the line is broken (a lost frame must end the channel, not stall it). */
export const GAP_TIMEOUT_MS = 10_000
/** What numbering adds to a frame at most: senders keep a frame this much under the relay's limit. */
export const LINE_OVERHEAD = 16

export function createLine(o: LineOpts): Line {
  const now = o.now ?? Date.now
  const timer = o.timer ?? ((f, ms) => setTimeout(f, ms))
  const clearTimer = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>))
  let numbered = false
  let sent = 0
  /** The number of the next frame to deliver. */
  let next = o.taken ?? 0
  const held = new Map<number, string>()
  let direct: Direct | null = null
  /** Frames sent direct and not confirmed, oldest first. */
  let unacked: { n: number; d: string; at: number }[] = []
  let unackedSize = 0
  /** Direct messages confirmed to us, and received by us, on this connection. */
  let confirmed = 0
  let received = 0
  let ackedUpTo = 0
  let ackTimer: unknown
  let watch: unknown
  let closed = false

  const sendAck = () => {
    clearTimer(ackTimer)
    ackTimer = undefined
    if (direct && received > ackedUpTo) {
      ackedUpTo = received
      direct.send(`a.${received}`)
    }
  }
  const arm = () => {
    clearTimer(watch)
    watch = undefined
    if (!direct || !unacked.length) return
    watch = timer(() => {
      watch = undefined
      if (direct && unacked.length && now() - unacked[0].at >= ACK_TIMEOUT_MS) lose()
      else arm()
    }, Math.max(0, unacked[0].at + ACK_TIMEOUT_MS - now()))
  }
  const detach = () => {
    const d = direct
    direct = null
    clearTimer(ackTimer)
    clearTimer(watch)
    ackTimer = watch = undefined
    const again = unacked
    unacked = []
    unackedSize = 0
    confirmed = received = ackedUpTo = 0
    if (d && !closed) for (const u of again) o.relay(`${u.n}.${u.d}`)
  }
  const lose = () => {
    const d = direct
    if (!d) return
    detach()
    d.close()
    o.onLost?.()
  }
  let heldChars = 0
  let gapTimer: unknown
  const broken = (why: string) => {
    if (closed) return
    line.close()
    o.onBroken?.(why)
  }
  /** While frames wait for an earlier one: if none was delivered by the time this fires, it is not coming. */
  const watchGap = () => {
    if (gapTimer !== undefined || !held.size) return
    const at = next
    gapTimer = timer(() => {
      gapTimer = undefined
      if (closed || !held.size) return
      if (next === at) return broken('a frame never came')
      watchGap()
    }, GAP_TIMEOUT_MS)
  }
  const take = (n: number, d: string) => {
    if (n < next) return // a second copy
    if (n > next) {
      if (held.has(n)) return
      if (held.size >= HELD_MAX || heldChars + d.length > HELD_CHARS_MAX) return broken('too much waiting for a frame')
      held.set(n, d)
      heldChars += d.length
      return watchGap()
    }
    o.deliver(d)
    next++
    for (let h = held.get(next); h !== undefined && !closed; h = held.get(next)) {
      held.delete(next)
      heldChars -= h.length
      o.deliver(h)
      next++
    }
  }
  const incoming = (s: string, viaDirect: boolean) => {
    if (closed || typeof s !== 'string') return
    if (s.startsWith('a.')) {
      const count = Number(s.slice(2))
      if (!viaDirect || !Number.isInteger(count) || count <= confirmed || count > confirmed + unacked.length) return
      for (const u of unacked.splice(0, count - confirmed)) unackedSize -= u.d.length
      confirmed = count
      arm()
      return
    }
    if (viaDirect) {
      received++
      if (received - ackedUpTo >= ACK_EVERY) sendAck()
      else ackTimer ??= timer(sendAck, ACK_DELAY_MS)
    }
    const dot = s.indexOf('.')
    // Not numbered: from a side that does not number (yet), so it is the next one.
    if (dot < 0) return take(next, s)
    const n = Number(s.slice(0, dot))
    if (!Number.isInteger(n) || n < 0) return
    take(n, s.slice(dot + 1))
  }

  const line: Line = {
    number: () => void (numbered = true),
    send(d) {
      if (closed) return
      const n = sent++
      if (!numbered) return o.relay(d)
      const wire = `${n}.${d}`
      if (direct && d.length <= DIRECT_MAX && unackedSize + d.length <= UNACKED_MAX) {
        // Kept first: a send that fails loses the connection, and then this frame goes over the relay with the rest.
        unacked.push({ n, d, at: now() })
        unackedSize += d.length
        if (direct.send(wire)) {
          if (!watch) arm()
        } else lose()
        return
      }
      o.relay(wire)
    },
    onRelay: (s) => incoming(s, false),
    onDirect: (s) => incoming(s, true),
    attach(d) {
      if (closed) return d.close()
      if (direct) lose()
      direct = d
    },
    detach,
    direct: () => !!direct,
    close() {
      const d = direct
      closed = true
      detach()
      d?.close()
      held.clear()
      heldChars = 0
      if (gapTimer !== undefined) clearTimer(gapTimer)
      gapTimer = undefined
    },
  }
  return line
}
