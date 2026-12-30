/**
 * Hand over a session to a teammate (#215): what travels, checked field by field on both ends, and
 * what the window is shown. Pure, for main, the renderer and the tests.
 *
 * The package is written on someone else's machine: nothing in it is trusted. `cleanPayload` and
 * `cleanCard` are the only way its fields reach the rest of the app.
 */
import { CLONE_NAME } from './clone'
import type { HandoverState } from './remote'

export const HANDOVER_V = 1
/** A conversation larger than this (bytes of its transcript) is not read for a hand-over. */
export const HANDOVER_RAW_MAX = 200 * 1024 * 1024
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/
const MODEL = /^[A-Za-z0-9][A-Za-z0-9.\-_[\]]{0,80}$/
const SHA = /^[0-9a-f]{7,64}$/i

export interface HandoverTicket {
  repo: string
  number: number
}
/** What an offer says about itself: sealed like the conversation, small enough to list. */
export interface HandoverCard {
  v: 1
  name: string
  ticket: HandoverTicket | null
  repo: string | null
  branch: string | null
  /** The work's commit is on the remote; null: not known. */
  pushed: boolean | null
  /** Files changed and not committed on the sender's machine: they do not travel. */
  dirty: number
}
export interface HandoverPayload extends HandoverCard {
  sessionId: string
  model: string | null
  head: string | null
  /** The conversation: Claude Code's transcript, JSON lines. */
  transcript: string
}

// eslint-disable-next-line no-control-regex
const tidy = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, max) : '')
const ticketOf = (v: unknown): HandoverTicket | null => {
  const t = v as Partial<HandoverTicket> | null
  return t && typeof t.repo === 'string' && REPO.test(t.repo) && Number.isInteger(t.number) && (t.number as number) > 0 && (t.number as number) < 1e9
    ? { repo: t.repo.toLowerCase(), number: t.number as number }
    : null
}
/** A git branch name that is safe to show and to hand to git as one argument. */
export const branchOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(v) && !v.includes('..')

export function cleanCard(v: unknown): HandoverCard | null {
  const c = v as Partial<HandoverCard> | null
  if (!c || typeof c !== 'object' || c.v !== HANDOVER_V) return null
  const name = tidy(c.name, 100)
  if (!name) return null
  return {
    v: 1,
    name,
    ticket: ticketOf(c.ticket),
    repo: typeof c.repo === 'string' && REPO.test(c.repo) ? c.repo : null,
    branch: branchOk(c.branch) ? c.branch : null,
    pushed: typeof c.pushed === 'boolean' ? c.pushed : null,
    dirty: Number.isInteger(c.dirty) && (c.dirty as number) > 0 ? Math.min(c.dirty as number, 100_000) : 0,
  }
}

/** Every line a JSON object: the number of lines, or null when it is not a transcript. */
export function transcriptLines(text: string): number | null {
  let n = 0
  let at = 0
  while (at < text.length) {
    let end = text.indexOf('\n', at)
    if (end < 0) end = text.length
    if (end > at) {
      const line = text.slice(at, end)
      if (line.trim()) {
        if (line.charCodeAt(0) !== 123) return null
        try {
          const o: unknown = JSON.parse(line)
          if (!o || typeof o !== 'object' || Array.isArray(o)) return null
        } catch {
          return null
        }
        n++
      }
    }
    at = end + 1
  }
  return n || null
}

export function cleanPayload(v: unknown): HandoverPayload | null {
  const p = v as Partial<HandoverPayload> | null
  const card = cleanCard(p)
  if (!p || !card) return null
  if (typeof p.sessionId !== 'string' || !SESSION_ID.test(p.sessionId)) return null
  if (typeof p.transcript !== 'string' || p.transcript.length > HANDOVER_RAW_MAX || transcriptLines(p.transcript) === null) return null
  return {
    ...card,
    sessionId: p.sessionId.toLowerCase(),
    model: typeof p.model === 'string' && MODEL.test(p.model) ? p.model : null,
    head: typeof p.head === 'string' && SHA.test(p.head) ? p.head : null,
    transcript: p.transcript,
  }
}

/** A session name Claude Code takes as one `-n` value, from whatever the sender called it; past the names in `taken`. */
export function handoverName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  let base = name
    .replace(/[^A-Za-z0-9 ._()-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .trim()
    .slice(0, 90)
    .trimEnd()
  if (!base || !CLONE_NAME.test(base)) base = 'handed-over session'
  if (!used.has(base)) return base
  for (let n = 2; ; n++) if (!used.has(`${base} (${n})`)) return `${base} (${n})`
}

/** The first thing the new session is told: where it is now. MasterDeck's own words, nothing from the package but checked names. */
export function handoverFirstMessage(o: { from: string; folder: string; branch: string | null; pushed: boolean | null; dirty: number }): string {
  const who = tidy(o.from, 80) || 'a teammate'
  const parts = [
    `[MasterDeck] This conversation was handed over to me by ${who} and continues on my machine, in ${o.folder}.`,
    'Folders, worktrees and running processes mentioned above were on their machine and may not exist here.',
  ]
  if (o.branch) parts.push(`Their work was on branch ${o.branch}${o.pushed === true ? ' (pushed)' : o.pushed === false ? ' (not pushed when it was handed over)' : ''}.`)
  if (o.dirty > 0) parts.push(`${o.dirty} uncommitted file${o.dirty === 1 ? '' : 's'} did not travel.`)
  parts.push('Check the folder, its branch and git status, tell me in a few lines where the work stands, then wait for me.')
  return parts.join(' ')
}

/** An offer to this account, as the window shows it. `card` null: this Mac cannot open it (made before it had a key). */
export interface HandoverIn {
  id: string
  from: string
  fromEmail: string
  team: string
  card: HandoverCard | null
  size: number
  createdAt: number
  expiresAt: number
}
/** An offer this Mac made. */
export interface HandoverOut {
  id: string
  to: string
  sessionKey: string
  name: string
  state: HandoverState | 'sending'
  createdAt: number
  expiresAt: number
  /** What happened to the original after an accept, in a sentence. */
  note?: string
}
export interface HandoversView {
  incoming: HandoverIn[]
  outgoing: HandoverOut[]
}

/** A teammate a session can be handed to, as the dialog lists them. */
export interface HandoverTarget {
  teamId: string
  team: string
  userId: string
  name: string
  email: string
}

export const sizeText = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/** What the sender is told before sending, line by line. */
export function sendWarnings(o: { branch: string | null; pushed: boolean | null; dirty: number }): string[] {
  const out = ['The whole conversation travels: anything in it (file contents, paths, tokens that were printed) will be readable by your teammate.']
  if (o.dirty > 0) out.push(`${o.dirty} uncommitted file${o.dirty === 1 ? ' does' : 's do'} not travel. Commit and push first if your teammate needs them.`)
  if (o.branch && o.pushed === false) out.push(`Branch ${o.branch} has commits that are not pushed. Push it, or your teammate will not have them.`)
  return out
}
