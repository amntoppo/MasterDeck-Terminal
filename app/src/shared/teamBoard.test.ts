import { describe, expect, it } from 'vitest'
import { chipsByTicket } from './teamPresence'
import type { TeamPresence } from './remote'
import { myTickets, teamBoard, teamTickets, teammatesShown, type KnownTicket } from './teamBoard'

const known: KnownTicket[] = [
  { repo: 'acme/web', number: 42, title: 'Checkout totals', url: 'u42', status: 'In Dev' },
  { repo: 'acme/web', number: 43, title: 'Login on Safari', url: 'u43', status: 'Ready' },
  { repo: 'Acme/API', number: 7, title: 'Rate limits', url: 'u7', status: null },
]
const p = (over: Partial<TeamPresence>): TeamPresence => ({ teamId: 't1', team: 'acme web', userId: 'u-dana', name: 'Dana Cruz', login: 'dana-acme', repo: 'acme/web', number: 42, state: 'working', at: 1000, ...over })
const session = (over: object) => ({ key: 'k1', sessionId: 's1', state: 'working', issue: 42, issueRepo: null, asking: undefined, busyWith: undefined, account: null, startedAt: 500, name: 'fix totals', ...over }) as unknown as Parameters<typeof myTickets>[0][number]
const opts = { primaryRepo: 'acme/web', lastActivity: {}, needsYou: new Set<string>() }

describe('the Team view', () => {
  it('asks for every known ticket once, lowercased, at most 500', () => {
    expect(teamTickets([...known, known[0]])).toEqual([{ repo: 'acme/web', number: 42 }, { repo: 'acme/web', number: 43 }, { repo: 'acme/api', number: 7 }])
    expect(teamTickets([{ ...known[0], repo: 'norepo' }])).toEqual([])
    expect(teamTickets(Array.from({ length: 700 }, (_, n) => ({ ...known[0], number: n + 1 })))).toHaveLength(500)
  })

  it('my own tickets: running, linked sessions, one per ticket with the most active state', () => {
    const mine = myTickets(
      [session({}), session({ key: 'k2', sessionId: 's2', state: 'idle' }), session({ key: 'k3', sessionId: 's3', issue: 7, issueRepo: 'Acme/API', state: 'needs-input' }), session({ key: 'k4', issue: null }), session({ key: 'k5', issue: 43, state: 'done' })],
      { ...opts, lastActivity: { s1: 900 } },
    )
    expect(mine).toEqual([
      { repo: 'acme/web', number: 42, state: 'working', at: 900, sessionKey: 'k1', name: 'fix totals' },
      { repo: 'acme/api', number: 7, state: 'waiting', at: 500, sessionKey: 'k3', name: 'fix totals' },
    ])
    expect(myTickets([session({ key: 'k9' })], { ...opts, needsYou: new Set(['k9']) })[0].state).toBe('waiting')
  })

  it('by person: you first, then teammates by name; a teammate in two teams is one column', () => {
    const chips = chipsByTicket([p({}), p({ teamId: 't2', team: 'acme all', state: 'idle', at: 10 }), p({ number: 43, state: 'waiting', at: 2000 }), p({ userId: 'u-sam', name: 'Sam', login: null, number: 43, state: 'idle' })])
    const cols = teamBoard({ known, chips, mine: myTickets([session({})], opts), me: 'You', group: 'person' })
    expect(cols.map((c) => [c.title, c.sub, c.cards.map((x) => x.key)])).toEqual([
      ['You', '1 ticket', ['acme/web#42']],
      ['Dana Cruz', '2 tickets · dana-acme · acme web, acme all', ['acme/web#42', 'acme/web#43']],
      ['Sam', '1 ticket · acme web', ['acme/web#43']],
    ])
    expect(cols[0].you).toBe(true)
    expect(cols[0].cards[0].people[0].sessionKey).toBe('k1')
    // Dana on #42 through two teams: the more active state.
    expect(cols[1].cards[0].people[0]).toMatchObject({ state: 'working', at: 1000 })
    expect(cols[1].cards[0].ticket).toMatchObject({ title: 'Checkout totals', status: 'In Dev' })
    expect(teammatesShown(cols)).toBe(2)
  })

  it('by state: a ticket sits under the most active state on it and lists everyone', () => {
    const chips = chipsByTicket([p({ state: 'idle' }), p({ userId: 'u-sam', name: 'Sam', number: 43, state: 'waiting' })])
    const cols = teamBoard({ known, chips, mine: myTickets([session({})], opts), me: 'You', group: 'state' })
    expect(cols.map((c) => [c.title, c.sub, c.cards.map((x) => x.key)])).toEqual([
      ['Working', '1 ticket', ['acme/web#42']],
      ['Waiting for a reply', '1 ticket', ['acme/web#43']],
      ['Idle', '0 tickets', []],
    ])
    expect(cols[0].cards[0].people.map((x) => x.name)).toEqual(['You', 'Dana Cruz'])
  })

  it('shows nothing about a ticket this Mac does not know, except the user’s own session on one', () => {
    const chips = chipsByTicket([p({ repo: 'acme/secret', number: 1 })])
    const cols = teamBoard({ known, chips, mine: myTickets([session({ issue: 99, name: 'spike' })], opts), me: 'You', group: 'person' })
    expect(cols).toHaveLength(1)
    expect(cols[0].cards[0].ticket).toEqual({ repo: 'acme/web', number: 99, title: 'spike', url: 'https://github.com/acme/web/issues/99', status: null })
    expect(teammatesShown(cols)).toBe(0)
    expect(teamBoard({ known, chips: {}, mine: [], me: 'You', group: 'person' })).toEqual([])
  })
})
