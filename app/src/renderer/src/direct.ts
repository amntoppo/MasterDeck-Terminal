import type { DirectCmd, DirectMsg } from '@shared/directPort'
import { createPeer, type Peer } from '@shared/rtcPeer'

/** The hidden direct-connection window's page (#192): one answering end per attempt, driven by main. */
const bridge = (window as unknown as { direct: { emit(m: DirectMsg): void; on(cb: (c: DirectCmd) => void): void } }).direct
const peers = new Map<string, Peer>()

bridge.on((c) => {
  if (c.t === 'signal') {
    let p = peers.get(c.key)
    if (!p) {
      if (c.m.sdp === undefined) return
      const key = c.key
      p = createPeer({
        role: 'answer',
        log: (line) => console.info(line),
        signal: (m) => bridge.emit({ t: 'signal', key, m }),
        onOpen: () => bridge.emit({ t: 'open', key }),
        onMessage: (s) => bridge.emit({ t: 'message', key, s }),
        onClosed: () => {
          if (peers.get(key) === p) peers.delete(key)
          bridge.emit({ t: 'closed', key })
        },
      })
      peers.set(key, p)
    }
    p.signal(c.m)
  } else if (c.t === 'send') {
    peers.get(c.key)?.send(c.s)
  } else if (c.t === 'close') {
    const p = peers.get(c.key)
    peers.delete(c.key)
    p?.close()
  }
})
bridge.emit({ t: 'ready' })
