import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { cloneBlock, cloneOptions } from '@shared/clone'
import { generateHandoverKey, openBlob, openCard, openWrap, sealPackage, type HandoverKeyPair } from '@shared/handoverCrypto'
import {
  HANDOVER_RAW_MAX,
  branchOk,
  cleanCard,
  cleanPayload,
  handoverFirstMessage,
  handoverName,
  sizeText,
  transcriptLines,
  type HandoverCard,
  type HandoverIn,
  type HandoverOut,
  type HandoverPayload,
  type HandoverTicket,
  type HandoversView,
} from '@shared/handoverWire'
import { HANDOVER_ID_RE, HANDOVER_MAX_BYTES, HANDOVER_TTL_S, PUBKEY_RE, type HandoverDevice, type HandoverIncoming, type HandoverOutgoing, type HandoverState } from '@shared/remote'
import type { CliResult, Session } from '@shared/types'

export type Answer<T = object> = ({ ok: true } & T) | { ok: false; message: string }

export interface HandoverClientOpts {
  base: string
  /** This Mac's device token, or null when signed out. */
  token: () => string | null
  fetch?: typeof fetch
}

const SIGNED_OUT = 'Sign in to MasterDeck and turn Remote on to hand a session over.'
const UNREACHABLE = 'Could not reach MasterDeck’s server.'
const ODD = 'The server sent an answer MasterDeck does not understand.'

/** The server's side of a hand-over, as this Mac's account. Everything it carries is sealed before it gets here. */
export class HandoverClient {
  constructor(private o: HandoverClientOpts) {}

  private async call(method: string, path: string, body?: unknown, raw?: Uint8Array, timeoutMs = 20_000): Promise<{ status: number; res: Response | null }> {
    const token = this.o.token()
    if (!token) return { status: 401, res: null }
    try {
      const res = await (this.o.fetch ?? fetch)(this.o.base + path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(raw ? { 'content-type': 'application/octet-stream' } : body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(raw ? { body: raw as BodyInit } : body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      return { status: res.status, res }
    } catch {
      return { status: 0, res: null }
    }
  }

  private async fail(r: { status: number; res: Response | null }, notFound: string): Promise<{ ok: false; message: string }> {
    if (r.status === 0) return { ok: false, message: UNREACHABLE }
    if (r.status === 401) return { ok: false, message: SIGNED_OUT }
    if (r.status === 404) return { ok: false, message: notFound }
    const d = (await r.res?.json().catch(() => null)) as { error?: unknown } | null
    const said = typeof d?.error === 'string' && d.error.length <= 200 ? d.error : ''
    return { ok: false, message: said ? said.charAt(0).toUpperCase() + said.slice(1) + (/[.!?]$/.test(said) ? '' : '.') : `The server answered ${r.status}.` }
  }

  async registerKey(publicKey: string): Promise<Answer> {
    const r = await this.call('PUT', '/v1/handover/key', { publicKey })
    return r.status === 200 ? { ok: true } : this.fail(r, 'Hand-overs are not available on this server yet.')
  }

  async devices(teamId: string, userId: string): Promise<Answer<{ devices: HandoverDevice[] }>> {
    const r = await this.call('GET', `/v1/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}/handover-keys`)
    if (r.status !== 200) return this.fail(r, 'That teammate is not in the team any more, or hand-overs are not available on this server yet.')
    const d = (await r.res!.json().catch(() => null)) as { devices?: unknown } | null
    if (!Array.isArray(d?.devices)) return { ok: false, message: ODD }
    const devices = (d.devices as Partial<HandoverDevice>[])
      .filter((x) => !!x && typeof x.deviceId === 'string' && !!x.deviceId && x.deviceId.length <= 100 && typeof x.publicKey === 'string' && PUBKEY_RE.test(x.publicKey))
      .map((x) => ({ deviceId: x.deviceId!, name: typeof x.name === 'string' ? x.name.slice(0, 80) : 'Mac', publicKey: x.publicKey! }))
    return { ok: true, devices }
  }

  async create(input: { teamId: string; to: string; card: string; wraps: { deviceId: string; e: string; w: string }[]; size: number }): Promise<Answer<{ id: string; expiresAt: number }>> {
    const r = await this.call('POST', '/v1/handovers', input)
    if (r.status !== 200 && r.status !== 201) return this.fail(r, 'Hand-overs are not available on this server yet.')
    const d = (await r.res!.json().catch(() => null)) as { id?: unknown; expiresAt?: unknown } | null
    return typeof d?.id === 'string' && HANDOVER_ID_RE.test(d.id) && Number.isFinite(d.expiresAt) ? { ok: true, id: d.id, expiresAt: d.expiresAt as number } : { ok: false, message: ODD }
  }

  async upload(id: string, blob: Uint8Array): Promise<Answer> {
    const r = await this.call('PUT', `/v1/handovers/${id}/blob`, undefined, blob, 180_000)
    return r.status === 200 || r.status === 201 ? { ok: true } : this.fail(r, 'The offer is gone.')
  }

  async list(): Promise<Answer<{ incoming: HandoverIncoming[]; outgoing: HandoverOutgoing[] }> | { ok: false; message: string; missing?: boolean }> {
    const r = await this.call('GET', '/v1/handovers')
    if (r.status === 404) return { ok: false, message: 'Hand-overs are not available on this server yet.', missing: true }
    if (r.status !== 200) return this.fail(r, '')
    const d = (await r.res!.json().catch(() => null)) as { incoming?: unknown; outgoing?: unknown } | null
    if (!Array.isArray(d?.incoming) || !Array.isArray(d?.outgoing)) return { ok: false, message: ODD }
    return { ok: true, incoming: d.incoming as HandoverIncoming[], outgoing: d.outgoing as HandoverOutgoing[] }
  }

  async download(id: string): Promise<Answer<{ blob: Uint8Array }>> {
    const r = await this.call('GET', `/v1/handovers/${id}/blob`, undefined, undefined, 180_000)
    if (r.status !== 200) return this.fail(r, 'That hand-over is no longer offered.')
    const len = Number(r.res!.headers.get('content-length') ?? 0)
    if (len > HANDOVER_MAX_BYTES) return { ok: false, message: 'The package is larger than MasterDeck takes.' }
    try {
      const b = new Uint8Array(await r.res!.arrayBuffer())
      return b.length > HANDOVER_MAX_BYTES ? { ok: false, message: 'The package is larger than MasterDeck takes.' } : { ok: true, blob: b }
    } catch {
      return { ok: false, message: UNREACHABLE }
    }
  }

  /** `gone`: the offer was not there to act on (cancelled, taken by another Mac, run out). */
  private async act(method: string, path: string): Promise<Answer | { ok: false; message: string; gone?: boolean }> {
    const r = await this.call(method, path)
    if (r.status === 200) return { ok: true }
    if (r.status === 404 || r.status === 409) return { ok: false, message: 'That hand-over is no longer offered.', gone: true }
    return this.fail(r, '')
  }
  accept = (id: string) => this.act('POST', `/v1/handovers/${id}/accept`)
  decline = (id: string) => this.act('POST', `/v1/handovers/${id}/decline`)
  cancel = (id: string) => this.act('DELETE', `/v1/handovers/${id}`)
}

type Client = Pick<HandoverClient, 'registerKey' | 'devices' | 'create' | 'upload' | 'list' | 'download' | 'accept' | 'decline' | 'cancel'>

export interface HandoverDeps {
  /** `handovers.json`: what this Mac offered and what it still has to finish. No keys, no conversation. */
  file: string
  /** `handover-key.json` (0600): this Mac's hand-over key pair. */
  keyFile: string
  client: Client
  /** The signed-in account, only when the line's welcome and Account agree. */
  account: () => { userId: string } | null
  sessions: () => Session[] | null
  /** The session's transcript file, or null. */
  transcriptOf: (sessionId: string) => string | null
  ticketOf: (s: Session) => HandoverTicket | null
  /** git in a folder: its output, or null when it failed. */
  git: (cwd: string, args: string[]) => Promise<string | null>
  /** Claude Code's projects folder. */
  projectsDir: string
  /** Whether Claude Code trusts the folder; null: not known. */
  trusted: (folder: string) => Promise<boolean | null>
  /** Start a background session in `cwd` from the conversation `sessionId` found there (`--resume … --fork-session`). */
  start: (o: { cwd: string; sessionId: string; name: string; model: string | null; prompt: string }) => Promise<Answer<{ bgId: string | null }>>
  stop: (bgId: string) => Promise<CliResult>
  /** Drop a session's ticket link. */
  unlink: (sessionId: string) => void
  link: (t: HandoverTicket, sessionId: string, cwd: string | null) => Promise<CliResult>
  assignMe: (t: HandoverTicket) => Promise<CliResult>
  notify: (title: string, body: string, sessionKey?: string) => void
  onChange: () => void
  now?: () => number
  log?: (line: string) => void
}

interface OutRec {
  id: string
  userId: string
  sessionKey: string
  sessionId: string
  bgId: string | null
  name: string
  to: string
  state: HandoverState | 'sending'
  createdAt: number
  expiresAt: number
  /** The original was dealt with (stopped, unlinked) or the end was told: never twice. */
  done?: boolean
  note?: string
}
/** A session started from a hand-over that is not listed yet: its ticket and the imported file wait for it. */
interface Pending {
  userId: string
  name: string
  bgId: string | null
  importedId: string
  file: string
  cwd: string
  ticket: HandoverTicket | null
  at: number
  /** The server still has to hear that it was accepted. */
  accept?: string
}
interface Store {
  out: OutRec[]
  pending: Pending[]
  /** Offers already announced. */
  seen: string[]
  /** The key the server has for this Mac, per account. */
}

const PENDING_MS = 30 * 60_000
const KEEP_ENDED_MS = 3 * 86_400_000
const slug = (dir: string) => dir.replace(/[^A-Za-z0-9]/g, '-')

/**
 * Hand-overs on this Mac (#215): offering a session's conversation to a teammate as a sealed
 * package, and taking one. The original session is touched only after the server said the
 * teammate's session started; an offer starts nothing on the receiving Mac without `accept`.
 */
export class Handovers {
  private store: Store
  private key: HandoverKeyPair | null = null
  private incoming = new Map<string, { row: HandoverIncoming; key: CryptoKey | null; card: HandoverCard | null }>()
  private syncing: Promise<void> | null = null
  private again = false
  private now: () => number
  /** False once the server said it has no hand-overs: nothing is asked again until the next connection. */
  private available = true
  /** Whether this connection's device has this Mac's key: asked again at every connection (the server keeps it per sign-in). */
  private registered = false
  /** Sessions whose offer is being made right now, and the offers being uploaded: only these may be `sending`. */
  private offering = new Set<string>()
  private uploading = new Set<string>()
  /** An accept was read while the session list was not there yet: read again once it is. */
  private retry = false

  constructor(private d: HandoverDeps) {
    this.now = d.now ?? Date.now
    this.store = this.load()
  }

  private load(): Store {
    try {
      const o = JSON.parse(readFileSync(this.d.file, 'utf8')) as Partial<Store>
      return {
        out: Array.isArray(o.out) ? o.out.filter((r) => !!r && typeof r.id === 'string' && HANDOVER_ID_RE.test(r.id)) : [],
        pending: Array.isArray(o.pending) ? o.pending.filter((p) => !!p && typeof p.file === 'string' && typeof p.name === 'string') : [],
        seen: Array.isArray(o.seen) ? o.seen.filter((s) => typeof s === 'string').slice(-200) : [],
      }
    } catch {
      return { out: [], pending: [], seen: [] }
    }
  }
  private save(): void {
    atomic(this.d.file, JSON.stringify(this.store, null, 2) + '\n', 0o600)
  }

  private async myKey(): Promise<HandoverKeyPair> {
    if (this.key) return this.key
    try {
      const k = JSON.parse(readFileSync(this.d.keyFile, 'utf8')) as Partial<HandoverKeyPair>
      if (typeof k.publicKey === 'string' && PUBKEY_RE.test(k.publicKey) && typeof k.privateKey === 'string') return (this.key = { publicKey: k.publicKey, privateKey: k.privateKey })
    } catch {
      // none yet
    }
    const k = await generateHandoverKey()
    atomic(this.d.keyFile, JSON.stringify(k) + '\n', 0o600)
    return (this.key = k)
  }

  // ---- what the window sees ----

  views(): HandoversView {
    const a = this.d.account()
    if (!a) return { incoming: [], outgoing: [] }
    const incoming: HandoverIn[] = [...this.incoming.values()]
      .map(({ row, card }) => ({ id: row.id, from: row.from.name, fromEmail: row.from.email, team: row.team.name, card, size: row.size, createdAt: row.createdAt, expiresAt: row.expiresAt }))
      .sort((x, y) => y.createdAt - x.createdAt)
    const outgoing: HandoverOut[] = this.store.out
      .filter((r) => r.userId === a.userId)
      .map((r) => ({ id: r.id, to: r.to, sessionKey: r.sessionKey, name: r.name, state: r.state, createdAt: r.createdAt, expiresAt: r.expiresAt, ...(r.note ? { note: r.note } : {}) }))
      .sort((x, y) => y.createdAt - x.createdAt)
    return { incoming, outgoing }
  }

  /** Signed out, or another account: nothing read for the last one is shown or acted on. */
  forget(): void {
    this.incoming.clear()
    this.available = true
    this.registered = false
    this.d.onChange()
  }

  // ---- offering ----

  /** What the dialog says before sending: where the work stands in git, and how large the conversation is. */
  async preview(sessionKey: unknown): Promise<Answer<{ branch: string | null; pushed: boolean | null; dirty: number; bytes: number; ticket: HandoverTicket | null }>> {
    const s = this.session(sessionKey)
    if (!s.ok) return s
    const g = await this.gitFacts(s.session.cwd)
    return { ok: true, branch: g.branch, pushed: g.pushed, dirty: g.dirty, bytes: s.bytes, ticket: this.d.ticketOf(s.session) }
  }

  private session(sessionKey: unknown): Answer<{ session: Session; file: string; bytes: number }> {
    const s = typeof sessionKey === 'string' ? this.d.sessions()?.find((x) => x.key === sessionKey) : undefined
    if (!s) return { ok: false, message: 'That session is not in the list.' }
    // Only a session MasterDeck can stop afterwards.
    if (s.kind !== 'background' || !s.bgId) return { ok: false, message: 'Only a background session can be handed over.' }
    const blocked = cloneBlock(s)
    if (blocked) return { ok: false, message: blocked.replace('the clone does not copy', 'the hand-over does not carry') }
    const file = this.d.transcriptOf(s.sessionId)
    if (!file) return { ok: false, message: 'It has no conversation yet.' }
    let bytes = 0
    try {
      bytes = statSync(file).size
    } catch {
      return { ok: false, message: 'Its conversation could not be read.' }
    }
    if (bytes > HANDOVER_RAW_MAX) return { ok: false, message: `Its conversation is ${sizeText(bytes)}: too large to hand over.` }
    return { ok: true, session: s, file, bytes }
  }

  private async gitFacts(cwd: string): Promise<{ repo: string | null; branch: string | null; head: string | null; pushed: boolean | null; dirty: number }> {
    const none = { repo: null, branch: null, head: null, pushed: null, dirty: 0 }
    if (!cwd || !existsSync(cwd)) return none
    const head = (await this.d.git(cwd, ['rev-parse', 'HEAD']))?.trim() ?? null
    if (!head) return none
    const br = (await this.d.git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']))?.trim() ?? ''
    const url = (await this.d.git(cwd, ['remote', 'get-url', 'origin']))?.trim() ?? ''
    const repo = url.replace(/\.git$/, '').replace(/^[a-z+]+:\/\/[^/]+\//, '').replace(/^[^@/]+@[^:]+:/, '')
    const remote = await this.d.git(cwd, ['branch', '-r', '--contains', 'HEAD'])
    const status = await this.d.git(cwd, ['status', '--porcelain'])
    return {
      repo: /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(repo) ? repo : null,
      branch: branchOk(br) ? br : null,
      head: /^[0-9a-f]{40,64}$/.test(head) ? head : null,
      pushed: remote === null ? null : remote.trim().length > 0,
      dirty: status ? status.split('\n').filter((l) => l.trim()).length : 0,
    }
  }

  /** Offer a session to a teammate. The original goes on untouched. */
  async offer(sessionKey: unknown, target: unknown): Promise<Answer<{ id: string }>> {
    const a = this.d.account()
    if (!a) return { ok: false, message: SIGNED_OUT }
    const t = target as { teamId?: unknown; userId?: unknown; name?: unknown } | null
    if (!t || typeof t.teamId !== 'string' || typeof t.userId !== 'string' || !/^[\w-]{1,100}$/.test(t.teamId) || !/^[\w-]{1,100}$/.test(t.userId)) return { ok: false, message: 'Pick a teammate.' }
    if (t.userId === a.userId) return { ok: false, message: 'That is you.' }
    const s = this.session(sessionKey)
    if (!s.ok) return s
    if (this.store.out.some((r) => r.userId === a.userId && r.sessionKey === s.session.key && (r.state === 'offered' || r.state === 'sending')))
      return { ok: false, message: 'This session is already offered to a teammate. Cancel that first.' }
    if (this.offering.has(s.session.key)) return { ok: false, message: 'This session is being offered right now.' }
    this.offering.add(s.session.key)
    try {
      return await this.offerTo(a.userId, s, { teamId: t.teamId, userId: t.userId, name: t.name })
    } finally {
      this.offering.delete(s.session.key)
    }
  }

  private async offerTo(me: string, s: { session: Session; file: string }, t: { teamId: string; userId: string; name?: unknown }): Promise<Answer<{ id: string }>> {
    const a = { userId: me }
    const devs = await this.d.client.devices(t.teamId, t.userId)
    if (!devs.ok) return devs
    const who = typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 80) : 'Your teammate'
    if (!devs.devices.length) return { ok: false, message: `${who} has no Mac that can take a hand-over yet: they need this version of MasterDeck, signed in with Remote on.` }
    let transcript: string
    try {
      transcript = readFileSync(s.file, 'utf8')
    } catch {
      return { ok: false, message: 'Its conversation could not be read.' }
    }
    if (transcriptLines(transcript) === null) return { ok: false, message: 'Its conversation could not be read.' }
    const g = await this.gitFacts(s.session.cwd)
    const card: HandoverCard = { v: 1, name: s.session.name.slice(0, 100) || 'session', ticket: this.d.ticketOf(s.session), repo: g.repo, branch: g.branch, pushed: g.pushed, dirty: g.dirty }
    const payload: HandoverPayload = { ...card, sessionId: s.session.sessionId, model: cloneOptions(transcript.slice(-512 * 1024), transcript.length <= 512 * 1024).model, head: g.head, transcript }
    if (!cleanCard(card)) return { ok: false, message: 'This session’s name cannot be sent.' }
    let sealed
    try {
      sealed = await sealPackage(deflateRawSync(Buffer.from(JSON.stringify(payload), 'utf8')), card, devs.devices.slice(0, 5))
    } catch (e) {
      return { ok: false, message: `The package could not be sealed: ${e instanceof Error ? e.message : String(e)}.` }
    }
    if (sealed.blob.length > HANDOVER_MAX_BYTES) return { ok: false, message: `The conversation is ${sizeText(sealed.blob.length)} packed: more than the ${sizeText(HANDOVER_MAX_BYTES)} a hand-over can carry.` }
    const made = await this.d.client.create({ teamId: t.teamId, to: t.userId, card: sealed.card, wraps: sealed.wraps, size: sealed.blob.length })
    if (!made.ok) return made
    const rec: OutRec = { id: made.id, userId: a.userId, sessionKey: s.session.key, sessionId: s.session.sessionId, bgId: s.session.bgId ?? null, name: card.name, to: who, state: 'sending', createdAt: this.now(), expiresAt: made.expiresAt }
    this.store.out.push(rec)
    this.uploading.add(rec.id)
    this.save()
    const up = await this.d.client.upload(made.id, sealed.blob).finally(() => this.uploading.delete(rec.id))
    if (!up.ok) {
      void this.d.client.cancel(made.id)
      this.store.out = this.store.out.filter((r) => r !== rec)
      this.save()
      return up
    }
    rec.state = 'offered'
    this.save()
    this.d.onChange()
    return { ok: true, id: made.id }
  }

  async cancel(id: unknown): Promise<Answer> {
    const a = this.d.account()
    const rec = a && typeof id === 'string' ? this.store.out.find((r) => r.id === id && r.userId === a.userId) : undefined
    if (!rec || (rec.state !== 'offered' && rec.state !== 'sending')) return { ok: false, message: 'That hand-over is not waiting any more.' }
    const r = await this.d.client.cancel(rec.id)
    if (!r.ok && !('gone' in r && r.gone)) return r
    // Gone on the server: it may have been accepted a moment ago. The next read says which.
    if (r.ok) {
      rec.state = 'cancelled'
      rec.done = true
      this.save()
      this.d.onChange()
    } else void this.sync()
    return r.ok ? { ok: true } : { ok: false, message: 'It was taken or ended a moment ago.' }
  }

  // ---- the server's news ----

  /** Read the hand-overs to and from this account, and act on what changed. Calls while one runs are folded into one more. */
  sync(): Promise<void> {
    if (this.syncing) {
      this.again = true
      return this.syncing
    }
    this.syncing = this.syncOnce()
      .catch((e) => this.d.log?.(`handovers: ${String(e)}`))
      .finally(() => {
        this.syncing = null
        if (this.again) {
          this.again = false
          void this.sync()
        }
      })
    return this.syncing
  }

  /** The line is up again (a server that had no hand-overs may have them now). */
  connected(): Promise<void> {
    this.available = true
    this.registered = false
    return this.sync()
  }

  private async syncOnce(): Promise<void> {
    const a = this.d.account()
    if (!a || !this.available) return
    const key = await this.myKey()
    // Every connection: a new sign-in is a new device on the server, with no key until this says so.
    if (!this.registered) this.registered = (await this.d.client.registerKey(key.publicKey)).ok
    const got = await this.d.client.list()
    if (!got.ok) {
      if ('missing' in got && got.missing) this.available = false
      return
    }
    if (this.d.account()?.userId !== a.userId) return
    let changed = false

    // Offers to me.
    const next = new Map<string, { row: HandoverIncoming; key: CryptoKey | null; card: HandoverCard | null }>()
    for (const raw of got.incoming.slice(0, 50)) {
      const row = cleanIncoming(raw)
      if (!row) continue
      const had = this.incoming.get(row.id)
      if (had) {
        next.set(row.id, { ...had, row })
        continue
      }
      let ck: CryptoKey | null = null
      let card: HandoverCard | null = null
      if (row.wrap) {
        try {
          ck = await openWrap(key, row.wrap)
          card = cleanCard(await openCard(ck, row.card))
        } catch {
          ck = null
        }
      }
      next.set(row.id, { row, key: card ? ck : null, card })
      if (!this.store.seen.includes(row.id)) {
        this.store.seen.push(row.id)
        this.d.notify(`${row.from.name} wants to hand a session over to you`, card ? `${card.name}${card.ticket ? ` (${card.ticket.repo}#${card.ticket.number})` : ''}. Open Settings → Team to accept or decline.` : 'Open Settings → Team to see it.')
      }
      changed = true
    }
    if (next.size !== this.incoming.size) changed = true
    this.incoming = next

    // Offers I made.
    const theirs = new Map(got.outgoing.filter((o) => !!o && typeof o.id === 'string').map((o) => [o.id, o]))
    // An upload that a quit or a crash cut off: nobody was shown it. Taken back, so the session can be offered again.
    for (const rec of this.store.out.filter((r) => r.userId === a.userId && r.state === 'sending' && !this.uploading.has(r.id))) {
      void this.d.client.cancel(rec.id)
      this.store.out = this.store.out.filter((r) => r !== rec)
      changed = true
    }
    for (const rec of this.store.out) {
      if (rec.userId !== a.userId || rec.done || rec.state === 'sending') continue
      const o = theirs.get(rec.id)
      // Not listed: the server keeps an ended offer for its sender for 30 days, so while this one's time has not
      // run out nothing is known (an older server lists for a day only), and it stays as it is.
      const state: HandoverState = o ? stateOf(o.state) : rec.expiresAt <= this.now() ? 'expired' : rec.state === 'offered' ? 'offered' : (rec.state as HandoverState)
      if (state === rec.state) continue
      if (state === 'accepted') {
        // The one step that stops a session needs the session list: without it, wait for it.
        if (!this.d.sessions()) {
          this.retry = true
          continue
        }
        rec.state = state
        changed = true
        await this.finish(rec)
        continue
      }
      rec.state = state
      changed = true
      if (state === 'declined' || state === 'expired') {
        rec.done = true
        if (state === 'declined') this.d.notify(`${rec.to} declined the hand-over`, `${rec.name} keeps running here; nothing was changed.`, rec.sessionKey)
        else if (o) this.d.notify('A hand-over was not picked up', `${rec.name} keeps running here; nothing was changed.`, rec.sessionKey)
        // How it ended was never heard (this Mac was away past the server's memory): it may have been taken.
        else this.d.notify('A hand-over ended while this Mac was away', `Ask ${rec.to} whether they took ${rec.name}: nothing was changed here.`, rec.sessionKey)
      } else if (state === 'cancelled') rec.done = true
    }
    const cut = this.now() - KEEP_ENDED_MS
    const kept = this.store.out.filter((r) => !(r.done && r.createdAt < cut && r.expiresAt < this.now()))
    if (kept.length !== this.store.out.length) changed = true
    this.store.out = kept
    this.store.seen = this.store.seen.slice(-200)

    // Accepts the server has not heard of yet.
    for (const p of this.store.pending) {
      if (!p.accept || p.userId !== a.userId) continue
      const r = await this.d.client.accept(p.accept)
      if (r.ok || ('gone' in r && r.gone)) {
        delete p.accept
        changed = true
      }
    }
    this.save()
    if (changed) this.d.onChange()
  }

  /** The teammate's session started: now, and only now, the original is stopped and its ticket link dropped. Once. */
  private async finish(rec: OutRec): Promise<void> {
    const s = this.d.sessions()?.find((x) => x.key === rec.sessionKey)
    let stopped = 'It was not running any more.'
    if (s && s.kind === 'background' && s.bgId && s.state !== 'done') {
      const r = await this.d.stop(s.bgId)
      stopped = r.ok ? 'The session here was stopped.' : `The session here could not be stopped (${r.message.slice(0, 120)}): stop it yourself.`
    }
    // Done only after the stop was tried: a quit before this line finds the offer `accepted` again and stops then.
    rec.done = true
    this.save()
    // The id at the offer and the one it has now (a resume gives a session a new id, and its link is carried).
    for (const sid of new Set([rec.sessionId, ...(s ? [s.sessionId] : [])])) {
      try {
        this.d.unlink(sid)
      } catch (e) {
        this.d.log?.(`handovers: unlink: ${String(e)}`)
      }
    }
    rec.note = stopped
    this.d.notify(`${rec.to} took over ${rec.name}`, `${stopped} Its ticket link moved to them.`, rec.sessionKey)
  }

  // ---- taking one ----

  async decline(id: unknown): Promise<Answer> {
    const h = typeof id === 'string' ? this.incoming.get(id) : undefined
    if (!h) return { ok: false, message: 'That hand-over is no longer offered.' }
    const r = await this.d.client.decline(h.row.id)
    if (r.ok || ('gone' in r && r.gone)) {
      this.incoming.delete(h.row.id)
      this.d.onChange()
      return { ok: true }
    }
    return r
  }

  /** Start a session here from an offered conversation, in a folder the user picked. */
  async accept(id: unknown, picked: unknown): Promise<Answer<{ name: string }>> {
    const a = this.d.account()
    if (!a) return { ok: false, message: SIGNED_OUT }
    const h = typeof id === 'string' ? this.incoming.get(id) : undefined
    if (!h) return { ok: false, message: 'That hand-over is no longer offered.' }
    if (!h.key || !h.card) return { ok: false, message: 'This Mac cannot open it: it was made before this Mac could take hand-overs. Ask for it again.' }
    if (typeof picked !== 'string' || !isAbsolute(picked) || picked.includes('\0')) return { ok: false, message: 'Pick a folder.' }
    let folder: string
    try {
      if (!statSync(picked).isDirectory()) return { ok: false, message: 'That is not a folder.' }
      // The path as a process started there sees it: Claude Code names the conversation's place after that.
      folder = realpathSync(picked)
    } catch {
      return { ok: false, message: 'That folder does not exist.' }
    }
    if ((await this.d.trusted(folder)) === false) return { ok: false, message: 'Claude Code does not trust that folder yet. Open Claude there once and accept its prompt, then accept the hand-over again.' }
    const got = await this.d.client.download(h.row.id)
    if (!got.ok) return got
    let payload: HandoverPayload | null = null
    try {
      const packed = await openBlob(h.key, got.blob)
      // The cap is the inflated size: a small package cannot blow up past it.
      payload = cleanPayload(JSON.parse(inflateRawSync(packed, { maxOutputLength: HANDOVER_RAW_MAX + 1024 * 1024 }).toString('utf8')))
    } catch {
      payload = null
    }
    if (!payload) return { ok: false, message: 'The package could not be opened, or what is in it is not a conversation.' }
    // What was shown is what is acted on: a package whose ticket, name or branch differ from its card is refused.
    if (JSON.stringify(cleanCard(payload)) !== JSON.stringify(h.card)) return { ok: false, message: 'The package is not the one the offer described. Nothing was started; ask for it again.' }
    const dir = join(this.d.projectsDir, slug(folder))
    const file = join(dir, `${payload.sessionId}.jsonl`)
    if (existsSync(file)) return { ok: false, message: 'That conversation is already in this folder on this Mac. Pick another folder.' }
    const name = handoverName(payload.name, (this.d.sessions() ?? []).filter((x) => x.state !== 'done').map((x) => x.name))
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, payload.transcript, { flag: 'wx', mode: 0o600 })
    } catch {
      return { ok: false, message: 'The conversation could not be written to this Mac.' }
    }
    const prompt = handoverFirstMessage({ from: h.row.from.name, folder, branch: payload.branch, pushed: payload.pushed, dirty: payload.dirty })
    const started = await this.d.start({ cwd: folder, sessionId: payload.sessionId, name, model: payload.model, prompt })
    if (!started.ok) {
      rm(file)
      return started
    }
    // From here the session exists: the server is told, and what is left waits for it to be listed.
    const p: Pending = { userId: a.userId, name, bgId: started.bgId, importedId: payload.sessionId, file, cwd: folder, ticket: payload.ticket, at: this.now(), accept: h.row.id }
    this.store.pending.push(p)
    this.save()
    const told = await this.d.client.accept(h.row.id)
    let note = ''
    if (told.ok) delete p.accept
    else if ('gone' in told && told.gone) {
      delete p.accept
      note = ' The offer had ended meanwhile (withdrawn, or taken on another of your Macs): check with them before you both work on it.'
    }
    this.save()
    this.incoming.delete(h.row.id)
    this.d.onChange()
    return { ok: true, name: name + note }
  }

  /**
   * The session list changed: a session started from a hand-over that is listed now gets its ticket
   * (linked, and assigned to the user), and the imported file goes: the new session has its own copy.
   */
  onSessions(sessions: Session[]): void {
    if (this.retry) {
      this.retry = false
      void this.sync()
    }
    if (!this.store.pending.length) return
    const t = this.now()
    let changed = false
    for (const p of [...this.store.pending]) {
      const s = sessions.find((x) => (p.bgId ? x.bgId === p.bgId : x.name === p.name && x.kind === 'background') && /^[0-9a-f-]{36}$/i.test(x.sessionId) && x.sessionId.toLowerCase() !== p.importedId && !x.noConversation)
      const late = t - p.at > PENDING_MS
      if (!s && !late) continue
      // The server has not heard of the start yet (sync tells it): the entry stays, or the original would never be
      // stopped. Past the offer's own life there is nothing left to tell.
      if (p.accept && t - p.at < HANDOVER_TTL_S * 1000) continue
      rm(p.file)
      if (s && p.ticket) {
        const ticket = p.ticket
        void this.d
          .link(ticket, s.sessionId, s.cwd || p.cwd)
          .then((r) => (r.ok ? this.d.assignMe(ticket) : r))
          .then((r) => !r.ok && this.d.log?.(`handovers: ticket: ${r.message}`))
          .catch((e) => this.d.log?.(`handovers: ticket: ${String(e)}`))
      }
      this.store.pending = this.store.pending.filter((x) => x !== p)
      changed = true
    }
    if (changed) this.save()
  }
}


const stateOf = (v: unknown): HandoverState => (v === 'accepted' || v === 'declined' || v === 'cancelled' || v === 'expired' ? v : 'offered')

// eslint-disable-next-line no-control-regex
const tidy = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, max) : '')

/** An offer as the server sent it, field by field: its names are drawn in the window. */
export function cleanIncoming(v: unknown): HandoverIncoming | null {
  const r = v as Partial<HandoverIncoming> | null
  if (!r || typeof r.id !== 'string' || !HANDOVER_ID_RE.test(r.id) || typeof r.card !== 'string' || r.card.length > 8192) return null
  const w = r.wrap as { e?: unknown; w?: unknown } | null | undefined
  return {
    id: r.id,
    from: { userId: tidy(r.from?.userId, 100), name: tidy(r.from?.name, 80) || 'A teammate', email: tidy(r.from?.email, 254) },
    team: { id: tidy(r.team?.id, 100), name: tidy(r.team?.name, 60) || 'Team' },
    card: r.card,
    wrap: w && typeof w.e === 'string' && PUBKEY_RE.test(w.e) && typeof w.w === 'string' && w.w.length <= 200 ? { e: w.e, w: w.w } : null,
    size: Number.isFinite(r.size) ? Math.max(0, r.size as number) : 0,
    createdAt: Number.isFinite(r.createdAt) ? (r.createdAt as number) : 0,
    expiresAt: Number.isFinite(r.expiresAt) ? (r.expiresAt as number) : 0,
  }
}

function atomic(file: string, text: string, mode: number): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  try {
    writeFileSync(tmp, text, { mode })
    renameSync(tmp, file)
  } catch (e) {
    rm(tmp)
    throw e
  }
}
function rm(file: string): void {
  try {
    unlinkSync(file)
  } catch {
    // not there
  }
}
