/**
 * The Board's Team view (#143): who on the user's teams is working on what, as columns per person
 * or per state. Pure. It is built from what the Board already has: the tickets this Mac knows
 * (every board and repository view in the state), the user's own linked sessions, and teammates'
 * presence for those tickets. Nothing new is published by anyone for it, and a teammate's ticket
 * this Mac does not know is not shown: the presence read answers only for tickets the reader
 * names. What is wider than the cards' chips: the read names every ticket this Mac knows (and the
 * user's own linked ones), not only the tab on screen.
 */
import { PRESENCE_QUERY_MAX, presenceState, type TeamChip } from './teamPresence'
import type { PresenceState } from './remote'
import type { TicketRef } from './teams'
import type { Session } from './types'

export interface KnownTicket {
  /** owner/name, as GitHub writes it (compared without case). */
  repo: string
  number: number
  title: string
  url: string
  /** Its column on the user's own board, when it has one. */
  status: string | null
}

export type TeamGroup = 'person' | 'state'
export const TEAM_GROUPS: { id: TeamGroup; label: string }[] = [
  { id: 'person', label: 'By person' },
  { id: 'state', label: 'By state' },
]

export interface TeamPerson {
  /** 'me' for the user, else the teammate's user id. */
  id: string
  name: string
  login: string | null
  /** The teams they share it with (empty for the user). */
  teams: string[]
  state: PresenceState
  at: number
  /** The user's own session on the ticket: a click opens it. */
  sessionKey?: string
}

export interface TeamCard {
  key: string
  ticket: KnownTicket
  /** Everyone on the ticket, the most active first. In a person's column: that person alone. */
  people: TeamPerson[]
}

export interface TeamColumn {
  id: string
  title: string
  sub: string
  /** By person, a teammate's column: their GitHub login and the teams they share with. */
  login?: string | null
  teams?: string[]
  you?: true
  cards: TeamCard[]
}

const RANK: Record<PresenceState, number> = { working: 3, waiting: 2, idle: 1 }
const STATE_TITLE: Record<PresenceState, string> = { working: 'Working', waiting: 'Waiting for a reply', idle: 'Idle' }
const key = (repo: string, number: number) => `${repo.toLowerCase()}#${number}`
const byActive = (a: { state: PresenceState; at: number }, b: { state: PresenceState; at: number }) => RANK[b.state] - RANK[a.state] || b.at - a.at

const FINISHED = /done|closed|merged|released|shipped/i

/**
 * The tickets to ask presence for: every known one once. One read takes PRESENCE_QUERY_MAX, so
 * with more the order decides: the user's own first, then tickets not in a finished column, then
 * the rest; `cut` says how many were left out, and the view says it too.
 */
export function teamTickets(known: KnownTicket[], mine: TicketRef[] = []): { tickets: TicketRef[]; cut: number } {
  const seen = new Set<string>()
  const all: TicketRef[] = []
  const take = (t: TicketRef) => {
    const k = key(t.repo, t.number)
    if (seen.has(k) || !t.repo.includes('/')) return
    seen.add(k)
    all.push({ repo: t.repo.toLowerCase(), number: t.number })
  }
  mine.forEach(take)
  known.filter((t) => !FINISHED.test(t.status ?? '')).forEach(take)
  known.forEach(take)
  return { tickets: all.slice(0, PRESENCE_QUERY_MAX), cut: Math.max(0, all.length - PRESENCE_QUERY_MAX) }
}

type MineIn = Pick<Session, 'key' | 'sessionId' | 'state' | 'issue' | 'issueRepo' | 'asking' | 'busyWith' | 'account' | 'startedAt' | 'name'>

/** The user's own running sessions that are linked to a ticket, one per ticket (the most active). */
export function myTickets(sessions: MineIn[], o: { primaryRepo: string; lastActivity: Record<string, number>; needsYou: ReadonlySet<string> }): (TicketRef & { state: PresenceState; at: number; sessionKey: string; name: string })[] {
  const by = new Map<string, TicketRef & { state: PresenceState; at: number; sessionKey: string; name: string }>()
  for (const s of sessions) {
    if (s.issue == null || !Number.isInteger(s.issue) || s.issue <= 0) continue
    const state = presenceState(s, o.needsYou.has(s.key))
    const repo = (s.issueRepo || o.primaryRepo).toLowerCase()
    if (!state || !repo.includes('/')) continue
    const e = { repo, number: s.issue, state, at: o.lastActivity[s.sessionId] ?? s.startedAt ?? 0, sessionKey: s.key, name: s.name }
    const old = by.get(key(repo, s.issue))
    if (!old || byActive(e, old) < 0) by.set(key(repo, s.issue), e)
  }
  return [...by.values()]
}

export interface TeamBoardInput {
  known: KnownTicket[]
  /** Teammates by ticket key, as the presence read answered (`chipsByTicket`). */
  chips: Record<string, TeamChip[]>
  mine: ReturnType<typeof myTickets>
  /** What the user's own column is called. */
  me: string
  group: TeamGroup
}

/** Everyone on every ticket: the user's sessions and teammates' presence, one person once per ticket. */
function cards(i: TeamBoardInput): TeamCard[] {
  const tickets = new Map<string, KnownTicket>()
  for (const t of i.known) if (!tickets.has(key(t.repo, t.number))) tickets.set(key(t.repo, t.number), t)
  const people = new Map<string, TeamPerson[]>()
  const add = (k: string, p: TeamPerson) => {
    const list = people.get(k) ?? []
    const had = list.find((x) => x.id === p.id)
    // A teammate in two of the user's teams comes twice: one person, both team names.
    if (had) {
      for (const t of p.teams) if (!had.teams.includes(t)) had.teams.push(t)
      if (byActive(p, had) < 0) Object.assign(had, { state: p.state, at: p.at })
    } else list.push({ ...p, teams: [...p.teams] })
    people.set(k, list)
  }
  for (const m of i.mine) {
    const k = key(m.repo, m.number)
    // A session linked to an issue no board here holds: shown by its reference, with the session's name.
    if (!tickets.has(k)) tickets.set(k, { repo: m.repo, number: m.number, title: m.name, url: `https://github.com/${m.repo}/issues/${m.number}`, status: null })
    add(k, { id: 'me', name: i.me, login: null, teams: [], state: m.state, at: m.at, sessionKey: m.sessionKey })
  }
  for (const [k, list] of Object.entries(i.chips)) {
    const t = tickets.get(k)
    // Asked about, so the user has a session on it or a board holds it; anything else is dropped.
    if (!t) continue
    for (const c of list) add(k, { id: c.userId, name: c.name, login: c.login, teams: c.team ? [c.team] : [], state: c.state, at: c.at })
  }
  return [...people.entries()].map(([k, list]) => ({ key: k, ticket: tickets.get(k)!, people: list.sort((a, b) => byActive(a, b) || a.name.localeCompare(b.name)) }))
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * The view's columns. By person: the user first, then teammates by name, each with their tickets
 * (the most active first). By state: Working, Waiting, Idle; a ticket sits under the most active
 * state anyone has on it and lists everyone.
 */
export function teamBoard(i: TeamBoardInput): TeamColumn[] {
  const all = cards(i)
  if (i.group === 'state') {
    return (['working', 'waiting', 'idle'] as PresenceState[]).map((s) => {
      const own = all.filter((c) => c.people[0].state === s).sort((a, b) => b.people[0].at - a.people[0].at || a.key.localeCompare(b.key))
      return { id: s, title: STATE_TITLE[s], sub: count(own.length, 'ticket'), cards: own }
    })
  }
  const cols = new Map<string, TeamColumn & { person: TeamPerson }>()
  for (const c of all)
    for (const p of c.people) {
      const col = cols.get(p.id) ?? { id: p.id, title: p.id === 'me' ? i.me : p.name, sub: '', ...(p.id === 'me' ? { you: true as const } : {}), cards: [], person: p }
      for (const t of p.teams) if (!col.person.teams.includes(t)) col.person = { ...col.person, teams: [...col.person.teams, t] }
      col.cards.push({ key: c.key, ticket: c.ticket, people: [p] })
      cols.set(p.id, col)
    }
  return [...cols.values()]
    .sort((a, b) => (a.you ? -1 : b.you ? 1 : a.title.localeCompare(b.title) || a.id.localeCompare(b.id)))
    .map(({ person, ...col }) => ({
      ...col,
      ...(col.you ? {} : { login: person.login, teams: person.teams }),
      sub: [count(col.cards.length, 'ticket'), ...(col.you ? [] : [person.login, person.teams.join(', ')])].filter(Boolean).join(' · '),
      cards: col.cards.sort((a, b) => byActive(a.people[0], b.people[0]) || a.key.localeCompare(b.key)),
    }))
}

/** How many teammates (not the user) the view shows: its empty state turns on this. */
export function teammatesShown(cols: TeamColumn[]): number {
  const ids = new Set<string>()
  for (const c of cols) for (const card of c.cards) for (const p of card.people) if (p.id !== 'me') ids.add(p.id)
  return ids.size
}
