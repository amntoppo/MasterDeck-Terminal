import type { RtcSignal } from './rtcPeer'

/** The Mac's ends of the direct connections (#192), one per attempt `key`: what the bridge asks of them. */
export interface DirectPort {
  /** The browser's offer or a candidate; the first offer for a key starts its end. */
  signal(key: string, m: RtcSignal): void
  /** False when that end is not open. */
  send(key: string, s: string): boolean
  close(key: string): void
}

/** What an end reports back. */
export type DirectEvent = { t: 'signal'; key: string; m: RtcSignal } | { t: 'open'; key: string } | { t: 'message'; key: string; s: string } | { t: 'closed'; key: string }

/** Main to the window that holds the ends, and back (`main/directWindow.ts`, `preload/direct.ts`). */
export type DirectCmd = { t: 'signal'; key: string; m: RtcSignal } | { t: 'send'; key: string; s: string } | { t: 'close'; key: string }
export type DirectMsg = DirectEvent | { t: 'ready' }
export const DIRECT_CH = { cmd: 'direct:cmd', ev: 'direct:ev' } as const
