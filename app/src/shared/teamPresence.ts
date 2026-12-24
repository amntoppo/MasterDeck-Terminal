/**
 * Board presence (#143): what this Mac tells its teams about its linked sessions, and how the Board
 * reads what teammates published. A presence entry is a ticket, a state, a time and a login:
 * nothing else about a session ever goes into one (the test builds a session with every field set
 * and checks the keys).
 */
import { PRESENCE_MAX, PRESENCE_REPO_RE, type PresenceEntry, type PresenceState, type TeamInfo, type TeamPresence } from './remote'
import type { Session } from './types'

const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/
const MINUTE = 60_000
const RANK: Record<PresenceState, number> = { working: 3, waiting: 2, idle: 1 }

/** At most one message per this long (a trailing one carries the latest set). */
export const PRESENCE_SEND_MS = 10_000
/** A set that differs only in its times goes at most this often: a busy session does not publish every minute. */
export const PRESENCE_TIME_MS = 5 * MINUTE
/** With no readable session list for this long, the Mac says it has nothing rather than leave an old set standing. */
export const PRESENCE_UNKNOWN_MS = 5 * MINUTE
/** After the server said it stored nothing (a failed write, too many messages): when the set goes again. */
export const PRESENCE_RETRY_MS = 60_000

export interface PresenceInput {
  sessions: Pick<Session, 'key' | 'sessionId' | 'state' | 'issue' | 'issueRepo' | 'asking' | 'busyWith' | 'account' | 'startedAt'>[]
  /** Last transcript write per session id (AppState.lastActivity). */
  lastActivity: Record<string, number>
  /** Session keys with an open Needs-you item. */
  needsYou: ReadonlySet<string>
  /** Session keys the user hid from the team. */
  hidden: ReadonlySet<string>
  /** owner/name of the primary issue repo ('' when none is set up). */
  primaryRepo: string
  /** The login a session works as when it has no account of its own. */
  primaryLogin: string | null
}

/** A session's state as a team sees it, or null when it is not running. Never says what it waits for. */
export function presenceState(s: PresenceInput['sessions'][number], needsYou: boolean): PresenceState | null {
  if (s.state !== 'working' && s.state !== 'idle' && s.state !== 'needs-input') return null
  if (s.state === 'needs-input' || s.asking || needsYou) return 'waiting'
  return s.state === 'working' || s.busyWith ? 'working' : 'idle'
}

/**
 * The entries for this Mac's sessions: only running ones linked to a ticket and not hidden. Two
 * sessions on one ticket are one entry (the most active state, the later time). At most
 * PRESENCE_MAX, the most recently active first, then sorted so equal sets compare equal.
 */
export function presenceEntries(i: PresenceInput): PresenceEntry[] {
  const by = new Map<string, PresenceEntry>()
  for (const s of i.sessions) {
    if (s.issue == null || !Number.isInteger(s.issue) || s.issue <= 0 || i.hidden.has(s.key)) continue
    const state = presenceState(s, i.needsYou.has(s.key))
    if (!state) continue
    const repo = (s.issueRepo || i.primaryRepo).toLowerCase()
    if (!PRESENCE_REPO_RE.test(repo)) continue
    const last = i.lastActivity[s.sessionId] ?? s.startedAt
    const at = Number.isFinite(last) && last > 0 ? last - (last % MINUTE) : 0
    const login = s.account ?? i.primaryLogin ?? undefined
    // Named field by field: nothing else of the session can ride along.
    const e: PresenceEntry = { repo, number: s.issue, state, at, ...(login && LOGIN.test(login) ? { login } : {}) }
    const k = `${repo}#${s.issue}`
    const old = by.get(k)
    if (!old) by.set(k, e)
    else by.set(k, { ...old, state: RANK[e.state] > RANK[old.state] ? e.state : old.state, at: Math.max(old.at, e.at), ...(old.login ?? e.login ? { login: old.login ?? e.login } : {}) })
  }
  return [...by.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, PRESENCE_MAX)
    .sort((a, b) => a.repo.localeCompare(b.repo) || a.number - b.number)
}

const sig = (e: PresenceEntry, withTime: boolean) => `${e.repo}#${e.number}:${e.state}:${e.login ?? ''}${withTime ? ':' + e.at : ''}`

export function sameEntries(a: PresenceEntry[], b: PresenceEntry[], withTime = true): boolean {
  return a.length === b.length && a.every((e, n) => sig(e, withTime) === sig(b[n], withTime))
}

export function sharing(teams: TeamInfo[] | null): boolean {
  return !!teams?.some((t) => t.sharePresence)
}

/**
 * A team that shares now and did not before (joined, or its switch went on). The server stores a
 * set only for the teams sharing when it arrives, so that team has nothing until the set is sent again.
 */
export function newlyShared(before: TeamInfo[] | null, after: TeamInfo[] | null): boolean {
  const had = new Set((before ?? []).filter((t) => t.sharePresence).map((t) => t.id))
  return (after ?? []).some((t) => t.sharePresence && !had.has(t.id))
}

export type SendPlan = { do: 'send'; entries: PresenceEntry[] } | { do: 'wait'; ms: number } | { do: 'none' }

/**
 * Whether the set goes to the server now. `sent` is what the server last got on this connection
 * (null: nothing yet, so the first set goes even when empty: it replaces what an earlier connection left).
 * Not sharing with any team: one empty set if a non-empty one went, then nothing.
 */
export function sendPlan(o: { now: number; teams: TeamInfo[] | null; sent: PresenceEntry[] | null; sentAt: number; next: PresenceEntry[]; holdUntil?: number }): SendPlan {
  // No `teams` message on this connection: the server does not know teams, or is not there.
  if (!o.teams) return { do: 'none' }
  const next = sharing(o.teams) ? o.next : []
  if (o.sent === null && !sharing(o.teams)) return { do: 'none' }
  if (o.sent !== null && sameEntries(o.sent, next)) return { do: 'none' }
  const timeOnly = o.sent !== null && sameEntries(o.sent, next, false)
  const due = Math.max(o.sentAt + (timeOnly ? PRESENCE_TIME_MS : PRESENCE_SEND_MS), o.holdUntil ?? 0)
  return o.sent === null && !o.holdUntil ? { do: 'send', entries: next } : o.now >= due ? { do: 'send', entries: next } : { do: 'wait', ms: due - o.now }
}

// ---- the reading side ----

/** How long the Board keeps showing the last answer after a read failed. */
export const PRESENCE_STALE_MS = 5 * MINUTE
/** How often the Board asks while it is on screen. */
export const PRESENCE_PULL_MS = 60_000
/** Main keeps an answer this long, so the window and a browser tab on one Board cost one read. */
export const PRESENCE_CACHE_MS = 30_000
export const PRESENCE_QUERY_MAX = 500

/** A teammate on a ticket, as a card shows it. */
export type TeamChip = Pick<TeamPresence, 'userId' | 'name' | 'login' | 'team' | 'state' | 'at'>

export const chipKey = (repo: string, number: number) => `${repo.toLowerCase()}#${number}`

/** The read's answer by ticket; within a ticket the most active teammate first. */
export function chipsByTicket(entries: TeamPresence[]): Record<string, TeamChip[]> {
  const out: Record<string, TeamChip[]> = {}
  for (const e of entries) (out[chipKey(e.repo, e.number)] ??= []).push({ userId: e.userId, name: e.name, login: e.login, team: e.team, state: e.state, at: e.at })
  for (const k of Object.keys(out)) out[k].sort((a, b) => RANK[b.state] - RANK[a.state] || b.at - a.at || a.name.localeCompare(b.name))
  return out
}

/** What the Board may still draw: the last good answer until it is PRESENCE_STALE_MS old. */
export function freshChips<T>(kept: { at: number; chips: T } | null, now: number): T | null {
  return kept && now - kept.at < PRESENCE_STALE_MS ? kept.chips : null
}

export const STATE_LABEL: Record<PresenceState, string> = { working: 'working', waiting: 'waiting for a reply', idle: 'idle' }

export function ago(at: number, now: number): string {
  if (!at) return ''
  const m = Math.max(0, Math.floor((now - at) / MINUTE))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`
}

/** "Dana Cruz (dana-acme) · waiting for a reply · 5 min ago · acme web" */
export function chipLine(c: TeamChip, now: number): string {
  return [c.login && c.login.toLowerCase() !== c.name.toLowerCase() ? `${c.name} (${c.login})` : c.name, STATE_LABEL[c.state], ago(c.at, now), c.team].filter(Boolean).join(' · ')
}

/** Up to two letters for the chip: "Dana Cruz" → DC, "dana@acme.test" → D. */
export function initials(name: string): string {
  const words = name.split('@')[0].split(/[\s._-]+/).filter(Boolean)
  const pick = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 1)
  return pick.toUpperCase()
}

/** Drops malformed teams and cleans their names: the list comes off the wire. */
export function cleanTeams(v: unknown): TeamInfo[] | null {
  if (!Array.isArray(v)) return null
  const out: TeamInfo[] = []
  for (const x of v as Partial<TeamInfo>[]) {
    if (!x || typeof x.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x.id) || typeof x.name !== 'string' || (x.role !== 'admin' && x.role !== 'member')) continue
    // eslint-disable-next-line no-control-regex
    out.push({ id: x.id, name: x.name.replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 60), role: x.role, sharePresence: x.sharePresence === true })
    if (out.length >= 10) break
  }
  return out
}
