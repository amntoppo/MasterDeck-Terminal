import type { Operation } from 'fast-json-patch'

/** Plaintext messages inside the encrypted browser ↔ Mac channel (spec §3). Shared by the Mac bridge and the web app. */
export type WebToMac =
  | { k: 'call'; id: number; m: string; a: unknown[] }
  /** `patches: 1` (state only): this web applies `evp`; an older Mac ignores it and keeps sending full state. */
  | { k: 'sub'; ev: string; arg?: string; patches?: 1 }
  | { k: 'unsub'; ev: string; arg?: string }
  | { k: 'visible'; on: boolean }
  /** Optional, sent once after hello: "Chrome on macOS". Older webs never send it. */
  | { k: 'device'; device: string }
  /** Patch stream broken (gap, failed apply): send a full state again. */
  | { k: 'resync'; ev: string }
  /** What this browser can read, once after hello. `z`: compressed messages (`shared/zmsg.ts`). Older Macs ignore it. */
  | { k: 'caps'; z?: 1 }
  /** Setting up the direct connection (#192, `shared/rtcPeer.ts`): only to a Mac whose hello said `direct`. `id` names the attempt. */
  | { k: 'rtc'; id: number; sdp?: string; ice?: string }
export type MacToWeb =
  | { k: 'ret'; id: number; ok: true; v: unknown }
  | { k: 'ret'; id: number; ok: false; e: string }
  /** `n` numbers state messages (full or patch) per subscription, only for a `patches: 1` subscriber. */
  | { k: 'ev'; ev: string; arg?: string; v: unknown[]; n?: number }
  /** State patch: `ops` turn state n-1 into state n. */
  | { k: 'evp'; ev: string; n: number; ops: Operation[] }
  /** `direct: 1`: this Mac numbers its frames and answers `rtc` (#192). Older webs ignore it. */
  | { k: 'hello'; protocol: number; appVersion: string; platform: string; home: string; direct?: 1 }
  /** The Mac's side of setting up the direct connection: its answer and candidates for attempt `id`. */
  | { k: 'rtc'; id: number; sdp?: string; ice?: string }
  /** The state could not be sent (#168): over the frame even after `fitWebState`. Older webs ignore it. */
  | { k: 'notice'; ev: string; why: 'tooLarge'; bytes: number }
  /** A large message compressed: base64 of the raw-deflated JSON of another `MacToWeb`. Only after `caps` with `z`. */
  | { k: 'z'; d: string }
