import { DIRECT_CH, type DirectCmd, type DirectEvent, type DirectMsg, type DirectPort } from '@shared/directPort'
import { validSignal, type RtcSignal } from '@shared/rtcPeer'
import { MAX_FRAME } from '@shared/remote'

/** The hidden window, as this needs it (Electron's BrowserWindow behind it). */
export interface DirectPage {
  send(channel: string, cmd: DirectCmd): void
  destroy(): void
}

/**
 * The Mac's ends of the direct connections to browsers (#192). The main process has no WebRTC, so
 * they live in a hidden window with no UI (`renderer/direct.html`), made when a browser first
 * offers a connection and closed a while after the last one ended. Main only passes messages: the
 * setup ones (which travel to the browser inside its encrypted channel) and the sealed frames.
 */
export class DirectWindow implements DirectPort {
  private page: DirectPage | null = null
  private ready = false
  private waiting: DirectCmd[] = []
  /** Attempts with an end in the window, and whether its data channel is open. */
  private keys = new Map<string, { open: boolean }>()
  private idle?: ReturnType<typeof setTimeout>

  constructor(
    private o: {
      /** Make the window; `null` when it cannot be made. */
      create: () => DirectPage | null
      onEvent: (ev: DirectEvent) => void
      /** Close the window this long after its last end went. */
      idleMs?: number
    },
  ) {}

  signal(key: string, m: RtcSignal): void {
    if (!this.keys.has(key)) {
      if (m.sdp === undefined) return // a candidate for an attempt that is over
      this.page ??= this.o.create()
      if (!this.page) return this.o.onEvent({ t: 'closed', key })
      clearTimeout(this.idle)
      this.keys.set(key, { open: false })
    }
    this.cmd({ t: 'signal', key, m })
  }

  send(key: string, s: string): boolean {
    if (!this.keys.get(key)?.open) return false
    this.cmd({ t: 'send', key, s })
    return true
  }

  close(key: string): void {
    if (!this.keys.delete(key)) return
    this.cmd({ t: 'close', key })
    this.rest()
  }

  /** A message from the window (the caller checked it is ours). */
  onMessage(m: DirectMsg): void {
    if (!m || typeof m !== 'object') return
    if (m.t === 'ready') {
      this.ready = true
      for (const c of this.waiting.splice(0)) this.page?.send(DIRECT_CH.cmd, c)
      return
    }
    const k = typeof m.key === 'string' ? this.keys.get(m.key) : undefined
    if (!k) return
    if (m.t === 'signal') {
      if (validSignal(m.m)) this.o.onEvent({ t: 'signal', key: m.key, m: { sdp: m.m.sdp, ice: m.m.ice } })
    } else if (m.t === 'open') {
      k.open = true
      this.o.onEvent({ t: 'open', key: m.key })
    } else if (m.t === 'message') {
      if (typeof m.s === 'string' && m.s.length <= MAX_FRAME) this.o.onEvent({ t: 'message', key: m.key, s: m.s })
    } else if (m.t === 'closed') {
      this.keys.delete(m.key)
      this.o.onEvent({ t: 'closed', key: m.key })
      this.rest()
    }
  }

  /** The window went (crashed, closed): every end with it. */
  gone(): void {
    this.page = null
    this.ready = false
    this.waiting = []
    clearTimeout(this.idle)
    const keys = [...this.keys.keys()]
    this.keys.clear()
    for (const key of keys) this.o.onEvent({ t: 'closed', key })
  }

  private cmd(c: DirectCmd): void {
    if (this.ready) this.page?.send(DIRECT_CH.cmd, c)
    else this.waiting.push(c)
  }

  private rest(): void {
    if (this.keys.size || !this.page) return
    clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      if (this.keys.size || !this.page) return
      const p = this.page
      this.gone()
      p.destroy()
    }, this.o.idleMs ?? 60_000)
    this.idle.unref?.()
  }
}
