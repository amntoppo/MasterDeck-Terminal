/**
 * The wire contract between MasterDeck, this backend and its clients. MasterDeck keeps a copy of
 * this file (app/src/shared/remote.ts); change both together and bump PROTOCOL_VERSION when an old
 * desktop could no longer talk to a new server.
 * PROTOCOL_VERSION 3 adds browsers; the hub still accepts MIN_PROTOCOL desktops.
 */
import { z } from 'zod'

export const PROTOCOL_VERSION = 3
export const MIN_PROTOCOL = 2
export const MAX_TEXT = 10_000
export const MAX_FRAME = 1_400_000
/** Largest snapshot (JSON bytes) the server stores, and largest patch it takes. */
export const MAX_SNAPSHOT = 1_000_000

/** `session.read`: the most turns one read returns, and the largest answer (JSON characters) the server passes on. */
export const READ_TURNS_MAX = 50
export const MAX_READ = 200_000

const id = z.string().min(1).max(300)
const key = z.string().min(1).max(200)
const text = z.string().max(MAX_TEXT)
/** An end-to-end encrypted frame between a browser and the Mac: opaque to the server. */
const frameData = z.string().max(MAX_FRAME)
const browserId = z.string().min(1).max(100)
/** A read-only share link's id (2026-12-27): 16 random bytes, base64url. The link's key is never sent to the server. */
export const SHARE_ID_RE = /^[A-Za-z0-9_-]{22}$/
const shareId = z.string().regex(SHARE_ID_RE)
/** One viewer connection of a share: named by the server, so the Mac's frames find it. */
const viewerId = z.string().min(1).max(40)
/** A viewer's frame: a handshake step or a small sealed message. It can carry no terminal input: nothing it says is typed. */
export const MAX_VIEWER_FRAME = 4096
/** A link lives this long at most, and this long when the owner picks nothing. */
export const SHARE_TTL_MAX_S = 7 * 86_400
export const SHARE_TTL_DEFAULT_S = 86_400
/** Open links per account, and viewers at once per link. */
export const SHARES_MAX = 20
export const SHARE_VIEWERS_MAX = 5
/** A P-256 public key: base64url of the 65-byte uncompressed point. */
export const PUBKEY_RE = /^B[A-Za-z0-9_-]{86}$/
/** A 16-byte approval nonce, base64url. */
export const NONCE_RE = /^[A-Za-z0-9_-]{22}$/

/** C0/C1 control characters except newline and tab: a terminal would act on them. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/
const noControl = (s: string) => !CONTROL.test(s)
const NO_CONTROL = { message: 'may not contain control characters' }

/** Free text that is stored or typed, never a command: control characters refused. */
export const clean = (max: number) => z.string().max(max).refine(noControl, NO_CONTROL)

/** Text that reaches a session: no slash commands, no shell escapes, no control characters. */
export const noEscape = text.refine((s) => !/^\s*[/!]/.test(s), { message: 'may not start with / or !' }).refine(noControl, NO_CONTROL)

/** `notify`: the longest title and body of a notification for a phone. */
export const NOTIFY_TITLE_MAX = 200
export const NOTIFY_BODY_MAX = 1000

export const INBOX_ACTIONS = ['reply', 'option', 'menu', 'continue', 'compact', 'approve', 'reject', 'send'] as const

/** The shapes MasterDeck's answerMenu takes. */
const MenuAnswer = z.union([
  z.literal('submit'),
  z.strictObject({ picks: z.array(z.number().int().min(0).max(20)).max(20), text: noEscape.max(2000).optional() }),
  z.strictObject({
    answers: z.record(z.string().max(500), noEscape.max(2000)).refine((o) => Object.keys(o).length <= 20, { message: 'at most 20 answers' }),
  }),
])

const QueueEdit = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), text: noEscape.min(1) }),
  z.object({ op: z.literal('remove'), index: z.number().int().min(0), text }),
  z.object({ op: z.literal('move'), index: z.number().int().min(0), text, to: z.number().int().min(0) }),
  z.object({ op: z.literal('clear') }),
])

export const CommandInput = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('inbox.act'),
    itemId: id,
    args: z.strictObject({
      action: z.enum(INBOX_ACTIONS),
      text: noEscape.optional(),
      /** The option's key for `option` ("B"): 1-3 letters or digits, so it can never start a command. */
      key: z.string().regex(/^[A-Za-z0-9]{1,3}$/).optional(),
      /** For `menu`: the question being answered and the answer, as MasterDeck's answerMenu takes them. */
      question: z.string().max(2000).nullable().optional(),
      answer: MenuAnswer.optional(),
    }),
  }),
  z.object({ type: z.literal('inbox.snooze'), itemId: id, args: z.strictObject({ minutes: z.number().int().min(1).max(7 * 24 * 60) }) }),
  z.object({ type: z.literal('inbox.dismiss'), itemId: id, args: z.strictObject({}).default({}) }),
  z.object({
    type: z.literal('session.start'),
    args: z.strictObject({
      issue: z.number().int().positive(),
      repo: z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).nullable().optional(),
      model: z.string().regex(/^[A-Za-z0-9.[\]_-]{1,60}$/).optional(),
      prompt: noEscape.optional(),
      /** The GitHub account the session works as (a login connected on the Mac); omitted: the issue's account. */
      account: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/).optional(),
    }),
  }),
  z.object({ type: z.literal('session.stop'), args: z.strictObject({ key }) }),
  z.object({ type: z.literal('session.resume'), args: z.strictObject({ key }) }),
  z.object({
    type: z.literal('session.send'),
    args: z.strictObject({ key, text: noEscape.min(1), via: z.enum(['queue', 'now']).default('queue') }),
  }),
  z.object({ type: z.literal('queue.edit'), args: z.strictObject({ key, edit: QueueEdit }) }),
  z.object({ type: z.literal('session.setStatus'), args: z.strictObject({ key, status: z.string().max(40).nullable() }) }),
  /**
   * Move a card to another column of its GitHub board. The Mac does it as the board's account, and only for a
   * card on a board it has loaded and a column that board has. A desktop that does not know it answers with a failed result.
   */
  z.object({
    type: z.literal('card.move'),
    args: z.strictObject({
      issue: z.number().int().positive(),
      repo: z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).nullable().optional(),
      status: clean(100).min(1),
    }),
  }),
  /**
   * The session's last turns, read from the Mac. It needs the Mac now, so it is refused while the Mac is offline;
   * its result's `data` (a `SessionRead`) goes to the account's connected clients once and is never stored.
   * A desktop that does not know it answers with a failed result.
   */
  z.object({ type: z.literal('session.read'), args: z.strictObject({ key, turns: z.number().int().min(1).max(READ_TURNS_MAX).default(20) }) }),
])
export type CommandInput = z.infer<typeof CommandInput>
export type CommandType = CommandInput['type']

export type Command = CommandInput & { id: string; createdAt: number; by: string }
export type CommandStatus = 'queued' | 'sent' | 'done' | 'failed' | 'stale' | 'cancelled'
export interface CommandResult {
  ok: boolean
  message: string
  data?: unknown
}
/** One turn of a session as `session.read` gives it: what was said, and each tool call as one line. */
export interface SessionTurn {
  role: 'user' | 'assistant'
  /** When it was written (ms), when the transcript says. */
  at: number | null
  text: string
  /** One line per tool call, in order: "Bash: npm test". */
  tools: string[]
}
/** The `data` of a `session.read` result. */
export interface SessionRead {
  key: string
  /** Oldest first. */
  turns: SessionTurn[]
  /** The session has older turns than these. */
  more: boolean
}
export interface CommandRecord {
  cmd: Command
  status: CommandStatus
  sentAt: number | null
  doneAt: number | null
  result: CommandResult | null
}

export const ItemInput = z
  .object({
    title: clean(200).min(1),
    body: z.string().max(MAX_TEXT).default(''),
    options: z.array(clean(200).min(1)).min(1).max(10).optional(),
    allowText: z.boolean().default(true),
    sessionKey: key.optional(),
    ticket: z.string().max(200).optional(),
    priority: z.number().int().min(0).max(100).default(85),
    callbackUrl: z.url({ protocol: /^https$/ }).max(2000).optional(),
  })
  .refine((i) => i.allowText || (i.options?.length ?? 0) > 0, { message: 'give options, or allow a text answer' })
export type ItemInput = z.infer<typeof ItemInput>

export const ItemAnswer = z.object({ answer: clean(MAX_TEXT).min(1) })

export type ItemState = 'open' | 'answered' | 'dismissed'
export type CallbackStatus = 'none' | 'pending' | 'delivered' | 'failed'
export interface ExternalItem extends ItemInput {
  id: string
  createdAt: number
  by: string
  state: ItemState
  answer: string | null
  answeredBy: string | null
  answeredAt: number | null
  callbackStatus: CallbackStatus
  callbackAttempts: number
}

// ---- The snapshot MasterDeck sends (the Tasks view and Needs you) ----

export interface RemoteSession {
  key: string
  sessionId: string
  name: string
  kind: 'background' | 'interactive'
  state: string
  waitingOn: string | null
  busyWith: string | null
  asking: string | null
  issue: number | null
  issueRepo: string | null
  startedAt: number
  costUsd: number | null
  contextPct: number | null
  prUrls: string[]
  schedules: { id: string; name: string; when: string; nextAt: number | null }[]
  monitors: { id: string; description: string; events: number; lastEventAt: number | null }[]
}

export interface RemoteInboxEntry {
  id: string
  kind: string
  priority: number
  sessionKey: string | null
  ticket: string | null
  title: string
  body: string
  actions: { type: string; label: string; primary?: boolean }[]
  state: 'open' | 'snoozed' | 'dismissed' | 'resolved'
  firstSeen: number
  snoozedUntil: number | null
  resolvedAt: number | null
  resolvedHow: string | null
}

export interface RemoteCard {
  number: number
  repo: string | null
  project: string | null
  title: string
  url: string
  status: string | null
  assignees: string[]
  labels: string[]
  prUrls: string[]
}

export interface RemoteSnapshot {
  takenAt: number
  appVersion: string
  me: string | null
  master: 'attached' | 'elsewhere' | 'duplicate' | 'absent'
  sessions: RemoteSession[]
  inbox: { open: RemoteInboxEntry[]; snoozed: RemoteInboxEntry[]; history: RemoteInboxEntry[] }
  /** The menu on a session's screen, by session key (for answering `menu` items). */
  menus: Record<string, unknown>
  board: { columns: string[]; sprint: string | null; cards: RemoteCard[] } | null
  proposals: { id: number; kind: string; issue: number; repo: string | null; status: string; summary: string }[]
  prLive: Record<string, { number: number; title: string | null; state: string; ci: string | null; reviewDecision: string | null; isDraft: boolean }>
}

// ---- Teams and Board presence ----

export const PRESENCE_MAX = 100
/** owner/name, lower case: presence always names the repository in full. */
export const PRESENCE_REPO_RE = /^[a-z0-9-]{1,39}\/[a-z0-9][a-z0-9._-]{0,99}$/
export const PRESENCE_STATES = ['working', 'waiting', 'idle'] as const
export type PresenceState = (typeof PRESENCE_STATES)[number]

/** One linked session as its team sees it: the ticket, a state and a time. Nothing else. */
export const PresenceEntry = z.strictObject({
  repo: z.string().regex(PRESENCE_REPO_RE),
  number: z.number().int().positive(),
  state: z.enum(PRESENCE_STATES),
  /** Last activity (ms), rounded down to the minute by the Mac. */
  at: z.number().int().nonnegative(),
  /** The GitHub login the session works as, when known. */
  login: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/).optional(),
})
export type PresenceEntry = z.infer<typeof PresenceEntry>

/** A team as its member's Mac knows it. */
export interface TeamInfo {
  id: string
  name: string
  role: 'admin' | 'member'
  /** The member's own switch: off means the server keeps none of their presence for this team. */
  sharePresence: boolean
}

/** A teammate on a ticket, as POST /v1/presence/query answers. */
export interface TeamPresence {
  teamId: string
  team: string
  userId: string
  name: string
  login: string | null
  repo: string
  number: number
  state: PresenceState
  at: number
}

// ---- Messages ----

export const DesktopMsg = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('hello'),
    deviceId: z.string().min(1).max(100),
    appVersion: z.string().max(40),
    protocol: z.number().int(),
    macPublicKey: z.string().regex(PUBKEY_RE).optional(),
    /**
     * Optional (2026-10-16): the Mac's OS and CPU, e.g. "darwin-arm64", and its OS release, for the admin dashboard.
     * An odd value is dropped (`catch`), never the hello: these must not cost a Mac its remote line.
     */
    platform: z.string().max(40).regex(/^[\w.-]*$/).optional().catch(undefined),
    osVersion: z.string().max(40).regex(/^[\w. ()-]*$/).optional().catch(undefined),
  }),
  z.object({ t: z.literal('snapshot'), data: z.record(z.string(), z.unknown()) }),
  /** JSON Patch against the server's stored snapshot at version `base`; answered by snapshotAck or snapshotNeeded. */
  z.object({
    t: z.literal('snapshotPatch'),
    base: z.number().int().min(1),
    // Only what a diff of two snapshots emits: no copy/move (they could clone the snapshot into itself).
    ops: z
      .array(
        z
          .object({
            op: z.enum(['add', 'remove', 'replace']),
            path: z.string().max(1000).regex(/^(\/.*)?$/s),
            value: z.unknown().optional(),
          })
          .strict(),
      )
      .max(2000)
      .refine((ops) => new TextEncoder().encode(JSON.stringify(ops)).length <= MAX_SNAPSHOT, { message: 'patch too large' }),
  }),
  z.object({
    t: z.literal('result'),
    cmdId: z.string().min(1).max(100),
    ok: z.boolean(),
    status: z.literal('stale').optional(),
    message: z.string().max(2000),
    data: z.unknown().optional(),
  }),
  z.object({ t: z.literal('itemAnswered'), itemId: z.string().min(1).max(100), answer: clean(MAX_TEXT).min(1), by: z.string().max(40) }),
  z.object({ t: z.literal('itemDismissed'), itemId: z.string().min(1).max(100) }),
  z.object({ t: z.literal('ping') }),
  z.object({ t: z.literal('frame'), b: browserId, d: frameData }),
  z.object({ t: z.literal('browserDecision'), id: browserId, allow: z.boolean() }),
  /** The Mac's nonce for a browser request (spec §1 step 4); the browser has already committed to its key. */
  z.object({ t: z.literal('browserNonce'), id: browserId, macPublicKey: z.string().regex(PUBKEY_RE), nonce: z.string().regex(NONCE_RE) }),
  z.object({ t: z.literal('browserClose'), b: browserId }),
  /**
   * Board presence for the Mac's teams (2026-12-24): the WHOLE set of this Mac's linked sessions, not a change.
   * Sent only after a `teams` message on this connection. Strict: a field not listed here is refused, so
   * nothing else about a session can reach a team.
   */
  z.object({ t: z.literal('presence'), entries: z.array(PresenceEntry).max(PRESENCE_MAX) }),
  /** Read-only share links (2026-12-27): a sealed frame for one viewer, and the Mac ending one viewer's connection. */
  z.object({ t: z.literal('shareFrame'), s: viewerId, d: frameData }),
  z.object({ t: z.literal('shareClose'), s: viewerId }),
  /**
   * A notification for the account's phones (2026-12-30), sent only when the server said a phone takes them
   * (`phones`). The Mac decides what is sent; the server applies each phone's own switches and passes it on
   * through the push service. A repeated `id` is dropped. `type` is the Mac's notification type.
   */
  z.object({
    t: z.literal('notify'),
    id: z.string().min(1).max(100),
    type: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
    title: clean(NOTIFY_TITLE_MAX),
    body: z.string().max(NOTIFY_BODY_MAX),
    sessionKey: key.optional(),
    itemId: z.string().min(1).max(100).optional(),
    url: z.string().max(500).regex(/^https:\/\//).optional(),
    /** The count of open Needs-you items. */
    badge: z.number().int().min(0).max(999).optional(),
    /** A permission prompt: the menu's question as `inbox.act` wants it, and the options that allow and deny. */
    permission: z.strictObject({ question: z.string().min(1).max(1500), allow: z.number().int().min(0).max(8), deny: z.number().int().min(0).max(8) }).optional(),
  }),
])
export type DesktopMsg = z.infer<typeof DesktopMsg>

/** A remote client (phone app, API) connected to /v1/live. `name` is a label, never a credential. */
export const LiveClient = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum(['live', 'api']),
  name: z.string().max(120),
  device: z.string().max(80).nullable(),
  since: z.number().int(),
})
export type LiveClient = z.infer<typeof LiveClient>

export type ServerToDesktop =
  | { t: 'welcome'; pending: Command[]; user?: { id: string; email: string } }
  /**
   * Protocol 3 (2026-12-30): how many of the account's phones take push notifications, sent after welcome and on
   * every change. A Mac sends `notify` only while it is above zero: an older server never sends this.
   */
  | { t: 'phones'; push: number }
  | { t: 'command'; cmd: Command }
  | { t: 'items'; items: ExternalItem[] }
  | { t: 'pong' }
  | { t: 'snapshotAck'; v: number }
  | { t: 'snapshotNeeded'; reason: string }
  | { t: 'error'; code: string; message: string }
  | { t: 'frame'; b: string; d: string }
  | { t: 'open'; b: string; name: string; publicKey: string }
  | { t: 'close'; b: string }
  /** `phone`: the request comes from the phone app, not a web browser (absent from a server before it). */
  | { t: 'browserRequest'; id: string; name: string; email: string; commit: string; expiresAt: number; phone?: true }
  | { t: 'browserReveal'; id: string; publicKey: string; nonce: string }
  | { t: 'browserRevoked'; id: string }
  /** Protocol 3: the remote clients now connected (newest first, at most 50); sent after welcome and on every change. */
  | { t: 'clients'; clients: LiveClient[] }
  /**
   * Protocol 3 (2026-12-24): the account's teams, sent after welcome and on every change (also when empty).
   * A Mac sends `presence` only after it has had this on the connection: an older server never sends it.
   */
  | { t: 'teams'; teams: TeamInfo[] }
  /**
   * Read-only share links (2026-12-27), only for links this account's Mac made: a viewer opened link
   * `share` (connection `s`), sent a frame, or left; and a link was revoked or ran out (its viewers are closed).
   */
  | { t: 'shareOpen'; s: string; share: string }
  | { t: 'shareFrame'; s: string; d: string }
  | { t: 'shareClose'; s: string }
  | { t: 'shareRevoked'; share: string }
  /**
   * Hand-overs (2026-12-30): something changed in the hand-overs to or from this account (an offer
   * came, one was accepted, declined, cancelled or ran out). It says nothing more: the Mac reads `GET /v1/handovers`.
   */
  | { t: 'handovers' }

export const ClientMsg = z.discriminatedUnion('t', [z.object({ t: z.literal('resync') })])
export type ClientMsg = z.infer<typeof ClientMsg>

export interface DesktopStatus {
  online: boolean
  lastSeen: number | null
  appVersion: string | null
}

export interface JsonPatchOp {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test'
  path: string
  value?: unknown
  from?: string
}

export type ServerToClient =
  | { t: 'snapshot'; v: number; data: RemoteSnapshot | null; desktop: DesktopStatus }
  | { t: 'patch'; from: number; to: number; ops: JsonPatchOp[] }
  | { t: 'desktop'; desktop: DesktopStatus }
  | { t: 'command'; record: CommandRecord }
  | { t: 'item'; item: ExternalItem }
  | { t: 'error'; code: string; message: string }

export const BrowserMsg = z.discriminatedUnion('t', [z.object({ t: z.literal('frame'), d: frameData }), z.object({ t: z.literal('ping') })])
export type BrowserMsg = z.infer<typeof BrowserMsg>

/**
 * Browser socket close codes (the web app acts on them):
 * 4003 revoked or signed out (keys deleted, approval again) · 4006 session re-check, reconnect at once ·
 * 4008 closed by the Mac (re-check the session and the browser's status, then back off) ·
 * 4009 open in another tab of this browser (terminal; "Use here" reconnects and bumps the other tab).
 */
/**
 * A share link's viewer socket (`/share/socket?id=`, no sign-in: the link is the right to connect, its key
 * the right to read). It gets `ServerToBrowser` messages. Close codes: 4003 revoked · 4008 closed by the Mac ·
 * 4010 the link ran out · 4011 too many viewers.
 */
export const ViewerMsg = z.discriminatedUnion('t', [z.object({ t: z.literal('frame'), d: z.string().max(MAX_VIEWER_FRAME) }), z.object({ t: z.literal('ping') })])
export type ViewerMsg = z.infer<typeof ViewerMsg>
export const ShareLinkInput = z.strictObject({ ttl: z.number().int().min(60).max(SHARE_TTL_MAX_S).optional() })
export interface ShareRow {
  id: string
  createdAt: number
  expiresAt: number
}

/**
 * Hand over a session to a teammate (2026-12-30). The conversation travels as one sealed package the
 * server stores and cannot read: `blob` (AES-256-GCM under a random content key) and a small `card`
 * (the same key) that says what is offered. The content key is wrapped once for each of the
 * receiving teammate's Macs, to the hand-over public key that Mac registered.
 */
export const HANDOVER_ID_RE = /^[A-Za-z0-9_-]{22}$/
/** The sealed package at most (bytes), and the sealed card (base64url characters). */
export const HANDOVER_MAX_BYTES = 32 * 1024 * 1024
export const HANDOVER_CARD_MAX = 8192
/** An offer waits this long for its pickup. */
export const HANDOVER_TTL_S = 7 * 86_400
/** Offers one account may have waiting, and may make in a day. */
export const HANDOVERS_OPEN_MAX = 5
export const HANDOVERS_PER_DAY = 20
/** Macs of one teammate a package is wrapped for. */
export const HANDOVER_DEVICES_MAX = 5
const b64u = (max: number) => z.string().regex(/^[A-Za-z0-9_-]+$/).max(max)
/** The content key for one Mac: an ephemeral P-256 key and the key sealed under ECDH + HKDF + AES-GCM. */
export const HandoverWrap = z.strictObject({ deviceId: z.string().min(1).max(100), e: z.string().regex(PUBKEY_RE), w: b64u(200) })
export type HandoverWrap = z.infer<typeof HandoverWrap>
export const HandoverKeyInput = z.strictObject({ publicKey: z.string().regex(PUBKEY_RE) })
export const HandoverInput = z.strictObject({
  teamId: z.string().min(1).max(100),
  to: z.string().min(1).max(100),
  card: b64u(HANDOVER_CARD_MAX),
  wraps: z.array(HandoverWrap).min(1).max(HANDOVER_DEVICES_MAX),
  /** The package's size in bytes, as it will be uploaded. */
  size: z.number().int().min(1).max(HANDOVER_MAX_BYTES),
})
export type HandoverInput = z.infer<typeof HandoverInput>
/** A teammate's Mac that can receive a hand-over. */
export interface HandoverDevice {
  deviceId: string
  name: string
  publicKey: string
}
export type HandoverState = 'offered' | 'accepted' | 'declined' | 'cancelled' | 'expired'
/** An offer to this account, as the asking Mac gets it: `wrap` is the one for that Mac (null: made before it had a key). */
export interface HandoverIncoming {
  id: string
  from: { userId: string; name: string; email: string }
  team: { id: string; name: string }
  card: string
  wrap: { e: string; w: string } | null
  size: number
  createdAt: number
  expiresAt: number
}
/** An offer this account made. Ended ones are listed for a day, so the Mac that made it hears how it ended. */
export interface HandoverOutgoing {
  id: string
  to: { userId: string; name: string }
  state: HandoverState
  size: number
  createdAt: number
  expiresAt: number
  endedAt: number | null
}

export type ServerToBrowser =
  | { t: 'frame'; d: string }
  | { t: 'desktop'; desktop: DesktopStatus }
  | { t: 'pong' }
  | { t: 'error'; code: string; message: string }
