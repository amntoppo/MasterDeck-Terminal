/**
 * One end of the direct connection between a browser and the Mac (#192): a WebRTC data channel,
 * set up with messages that travel inside the encrypted channel (so only the two approved ends can
 * make one). The browser offers, the Mac answers. It carries the same sealed frames as the relay
 * (`shared/line.ts`), so it is not trusted with anything.
 *
 * STUN only: the two ends find a path between themselves or there is no direct connection and the
 * relay carries on. Nothing is relayed by a server of ours, so it costs nothing to run.
 */

/** What the two ends send each other to set it up. */
export interface RtcSignal {
  /** The offer (from the browser) or the answer (from the Mac). */
  sdp?: string
  /** One ICE candidate, as JSON. */
  ice?: string
}

export interface PeerOpts {
  role: 'offer' | 'answer'
  /** Send to the other end (inside the encrypted channel). */
  signal(m: RtcSignal): void
  /** The data channel is open. */
  onOpen(): void
  onMessage(s: string): void
  /** Over (failed, closed, never opened): once. */
  onClosed(): void
  /** Give up when not open after this long. */
  openTimeoutMs?: number
  /** What happens to it, for a console. */
  log?(line: string): void
  /** For tests. */
  rtc?: typeof RTCPeerConnection
  iceServers?: RTCIceServer[]
}

export interface Peer {
  /** What the other end sent. */
  signal(m: RtcSignal): void
  /** False when it could not be sent (not open, or too much waiting to go out). */
  send(s: string): boolean
  close(): void
}

export const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }]
/** A setup message's longest field; anything longer is not one of ours. */
export const SIGNAL_MAX = 20_000
/** More than this waiting in the data channel: it is not keeping up, so it is closed and the relay takes over. */
const BUFFERED_MAX = 16_000_000

export const validSignal = (m: unknown): m is RtcSignal => {
  if (!m || typeof m !== 'object') return false
  const { sdp, ice } = m as RtcSignal
  const ok = (v: unknown) => v === undefined || (typeof v === 'string' && v.length > 0 && v.length <= SIGNAL_MAX)
  return ok(sdp) && ok(ice) && (sdp !== undefined || ice !== undefined)
}

export function createPeer(o: PeerOpts): Peer {
  const Rtc = o.rtc ?? RTCPeerConnection
  const pc = new Rtc({ iceServers: o.iceServers ?? ICE_SERVERS })
  let dc: RTCDataChannel | null = null
  let over = false
  let described = false
  /** Candidates that came before the description they belong to. */
  const early: RTCIceCandidateInit[] = []
  const log = (line: string) => o.log?.(`direct connection (${o.role}): ${line}`)
  const end = (why?: unknown) => {
    if (over) return
    over = true
    log(`over${typeof why === 'string' ? `: ${why}` : ''}; ice ${pc.iceConnectionState}, channel ${dc?.readyState ?? 'none'}`)
    clearTimeout(timeout)
    try {
      dc?.close()
      pc.close()
    } catch {
      // already closed
    }
    o.onClosed()
  }
  const timeout = setTimeout(() => dc?.readyState !== 'open' && end('not open in time'), o.openTimeoutMs ?? 15_000)
  const use = (c: RTCDataChannel) => {
    dc = c
    c.onopen = () => {
      if (over) return
      log('open')
      o.onOpen()
    }
    c.onmessage = (e) => !over && typeof e.data === 'string' && o.onMessage(e.data)
    c.onclose = () => end('channel closed')
    c.onerror = () => end('channel error')
  }
  pc.onicecandidate = (e) => {
    if (!over && e.candidate) o.signal({ ice: JSON.stringify(e.candidate.toJSON()) })
  }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') end(`connection ${pc.connectionState}`)
  }
  const fail = (e: unknown) => end(`setup failed: ${String(e)}`)
  const addEarly = () => {
    described = true
    for (const c of early.splice(0)) pc.addIceCandidate(c).catch(() => {})
  }
  if (o.role === 'offer') {
    use(pc.createDataChannel('masterdeck'))
    pc.createOffer()
      .then((d) => pc.setLocalDescription(d).then(() => !over && d.sdp && o.signal({ sdp: d.sdp })))
      .catch(fail)
  } else pc.ondatachannel = (e) => !dc && use(e.channel)

  return {
    signal(m) {
      if (over || !validSignal(m)) return
      if (m.sdp !== undefined) {
        if (described) return // one description per connection
        if (o.role === 'offer') pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).then(addEarly).catch(fail)
        else
          pc.setRemoteDescription({ type: 'offer', sdp: m.sdp })
            .then(() => pc.createAnswer())
            .then((d) => pc.setLocalDescription(d).then(() => !over && d.sdp && o.signal({ sdp: d.sdp })))
            .then(addEarly)
            .catch(fail)
      }
      if (m.ice !== undefined) {
        let c: RTCIceCandidateInit
        try {
          c = JSON.parse(m.ice)
        } catch {
          return
        }
        if (!c || typeof c !== 'object') return
        if (described) pc.addIceCandidate(c).catch(() => {})
        else if (early.length < 64) early.push(c)
      }
    },
    send(s) {
      if (over || !dc || dc.readyState !== 'open') return false
      if (dc.bufferedAmount > BUFFERED_MAX) {
        end('not keeping up')
        return false
      }
      try {
        dc.send(s)
        return true
      } catch {
        end('send failed')
        return false
      }
    },
    close: () => end('closed here'),
  }
}
