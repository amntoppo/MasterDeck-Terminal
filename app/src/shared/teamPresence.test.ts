import { describe, it, expect } from 'vitest'
import { PRESENCE_MAX, type PresenceEntry, type TeamInfo } from './remote'
import type { Session } from './types'
import {
  ago, chipLine, chipsByTicket, cleanTeams, freshChips, initials, presenceEntries, presenceState, sendPlan,
  PRESENCE_RETRY_MS, PRESENCE_SEND_MS, PRESENCE_STALE_MS, PRESENCE_TIME_MS, type PresenceInput,
} from './teamPresence'

const S = (o: Partial<Session> = {}): Session => ({
  key: 'aaaaaaaa', sessionId: 'sid-1', name: 'secret session name', kind: 'background', bgId: 'aaaaaaaa', pid: 4242, cwd: '/Users/dana/work/acme-web',
  state: 'working', rawState: 'running', startedAt: 1_000_000, issue: 42, issueRepo: null, ...o,
})
const I = (o: Partial<PresenceInput> = {}): PresenceInput => ({
  sessions: [S()], lastActivity: { 'sid-1': 1_805_999 }, needsYou: new Set(), hidden: new Set(), primaryRepo: 'Acme/Web', primaryLogin: 'dana-acme', ...o,
})
const team = (o: Partial<TeamInfo> = {}): TeamInfo => ({ id: 't1', name: 'acme web', role: 'member', sharePresence: true, ...o })
const E = (o: Partial<PresenceEntry> = {}): PresenceEntry => ({ repo: 'acme/web', number: 42, state: 'working', at: 60_000, ...o })

describe('presenceEntries', () => {
  it('an entry is the ticket, the state, the time to the minute and the login: nothing else of the session', () => {
    // A session with every field set, and text a team must never see.
    const full = S({ waitingOn: 'a Monitor on deploy-prod', busyWith: 'npm run secret-task', asking: 'Should I delete the customers table?', account: 'dana-acme', ghActive: true, clonedFrom: { key: 'bbbbbbbb', name: 'other' } })
    const got = presenceEntries(I({ sessions: [full] }))
    expect(got).toEqual([{ repo: 'acme/web', number: 42, state: 'waiting', at: 1_800_000, login: 'dana-acme' }])
    expect(Object.keys(got[0]).sort()).toEqual(['at', 'login', 'number', 'repo', 'state'])
    const text = JSON.stringify(got)
    for (const secret of ['secret', 'Users', 'Monitor', 'customers', 'sid-1', 'aaaaaaaa', '4242']) expect(text).not.toContain(secret)
  })
  it('only running sessions linked to a ticket, and not the hidden ones', () => {
    const sessions = [
      S({ key: 'k1', sessionId: 's1', issue: null }),
      S({ key: 'k2', sessionId: 's2', issue: 7, state: 'done' }),
      S({ key: 'k3', sessionId: 's3', issue: 8, state: 'suspended' }),
      S({ key: 'k4', sessionId: 's4', issue: 9 }),
      S({ key: 'k5', sessionId: 's5', issue: 10, state: 'idle' }),
    ]
    expect(presenceEntries(I({ sessions, hidden: new Set(['k4']) })).map((e) => e.number)).toEqual([10])
  })
  it('states: working, waiting (asks, needs input, a Needs-you item), idle; background work is working', () => {
    expect(presenceState(S({ state: 'working' }), false)).toBe('working')
    expect(presenceState(S({ state: 'idle' }), false)).toBe('idle')
    expect(presenceState(S({ state: 'idle', busyWith: 'an agent' }), false)).toBe('working')
    expect(presenceState(S({ state: 'idle', asking: 'Which one?' }), false)).toBe('waiting')
    expect(presenceState(S({ state: 'needs-input' }), false)).toBe('waiting')
    expect(presenceState(S({ state: 'working' }), true)).toBe('waiting')
    expect(presenceState(S({ state: 'done' }), true)).toBeNull()
  })
  it('another repo is named in full and lowercased; a session account wins over the primary login', () => {
    expect(presenceEntries(I({ sessions: [S({ issueRepo: 'Acme/API', account: 'sam-acme' })] }))[0]).toMatchObject({ repo: 'acme/api', login: 'sam-acme' })
  })
  it('no primary repo and no repo on the session: nothing (a ticket needs its repository)', () => {
    expect(presenceEntries(I({ primaryRepo: '' }))).toEqual([])
  })
  it('two sessions on one ticket are one entry: the most active state, the later time', () => {
    const sessions = [S({ key: 'k1', sessionId: 's1', state: 'idle' }), S({ key: 'k2', sessionId: 's2', state: 'working' })]
    expect(presenceEntries(I({ sessions, lastActivity: { s1: 600_000, s2: 120_000 } }))).toEqual([{ repo: 'acme/web', number: 42, state: 'working', at: 600_000, login: 'dana-acme' }])
  })
  it('keeps the most recently active when over the limit, in a steady order', () => {
    const sessions = Array.from({ length: PRESENCE_MAX + 5 }, (_, n) => S({ key: `k${n}`, sessionId: `s${n}`, issue: n + 1 }))
    const lastActivity = Object.fromEntries(sessions.map((s, n) => [s.sessionId, (n + 1) * 60_000]))
    const got = presenceEntries(I({ sessions, lastActivity }))
    expect(got).toHaveLength(PRESENCE_MAX)
    expect(got[0].number).toBe(6)
    expect(got.map((e) => e.number)).toEqual([...got.map((e) => e.number)].sort((a, b) => a - b))
  })
  it('a login that is not a GitHub login is left out', () => {
    expect(presenceEntries(I({ primaryLogin: 'not a login!' }))[0]).not.toHaveProperty('login')
  })
})

describe('sendPlan', () => {
  const base = { now: 1_000_000, sentAt: 0, next: [E()] }
  it('nothing before the server sent teams, and nothing while no team shares', () => {
    expect(sendPlan({ ...base, teams: null, sent: null })).toEqual({ do: 'none' })
    expect(sendPlan({ ...base, teams: [], sent: null })).toEqual({ do: 'none' })
    expect(sendPlan({ ...base, teams: [team({ sharePresence: false })], sent: null })).toEqual({ do: 'none' })
  })
  it('the first set of a connection goes at once, also when empty (it replaces what was there)', () => {
    expect(sendPlan({ ...base, teams: [team()], sent: null })).toEqual({ do: 'send', entries: [E()] })
    expect(sendPlan({ ...base, teams: [team()], sent: null, next: [] })).toEqual({ do: 'send', entries: [] })
  })
  it('an unchanged set is not sent again', () => {
    expect(sendPlan({ ...base, teams: [team()], sent: [E()] })).toEqual({ do: 'none' })
  })
  it('a change waits out the gap since the last send', () => {
    const next = [E({ state: 'idle' })]
    expect(sendPlan({ ...base, teams: [team()], sent: [E()], sentAt: base.now - 4000, next })).toEqual({ do: 'wait', ms: PRESENCE_SEND_MS - 4000 })
    expect(sendPlan({ ...base, teams: [team()], sent: [E()], sentAt: base.now - PRESENCE_SEND_MS, next })).toEqual({ do: 'send', entries: next })
  })
  it('a set that differs only in its times goes at most every five minutes', () => {
    const next = [E({ at: 120_000 })]
    expect(sendPlan({ ...base, teams: [team()], sent: [E()], sentAt: base.now - 60_000, next })).toEqual({ do: 'wait', ms: PRESENCE_TIME_MS - 60_000 })
    expect(sendPlan({ ...base, teams: [team()], sent: [E()], sentAt: base.now - PRESENCE_TIME_MS, next })).toEqual({ do: 'send', entries: next })
  })
  it('sharing switched off: one empty set if something was sent, then nothing', () => {
    const off = [team({ sharePresence: false })]
    expect(sendPlan({ ...base, teams: off, sent: [E()], sentAt: 0 })).toEqual({ do: 'send', entries: [] })
    expect(sendPlan({ ...base, teams: off, sent: [] })).toEqual({ do: 'none' })
  })
  it('after the server asked for it again, the set waits for the pause', () => {
    expect(sendPlan({ ...base, teams: [team()], sent: null, holdUntil: base.now + PRESENCE_RETRY_MS })).toEqual({ do: 'wait', ms: PRESENCE_RETRY_MS })
  })
})

describe('the reading side', () => {
  const P = (o = {}) => ({ teamId: 't1', team: 'acme web', userId: 'u1', name: 'Dana Cruz', login: 'dana-acme', repo: 'Acme/Web', number: 42, state: 'idle' as const, at: 60_000, ...o })
  it('groups by ticket, the most active teammate first', () => {
    const got = chipsByTicket([P(), P({ userId: 'u2', name: 'Sam', state: 'working' }), P({ number: 7 })])
    expect(Object.keys(got).sort()).toEqual(['acme/web#42', 'acme/web#7'])
    expect(got['acme/web#42'].map((c) => c.name)).toEqual(['Sam', 'Dana Cruz'])
  })
  it('a kept answer is shown until it is five minutes old', () => {
    expect(freshChips({ at: 1000, chips: 'x' }, 1000 + PRESENCE_STALE_MS - 1)).toBe('x')
    expect(freshChips({ at: 1000, chips: 'x' }, 1000 + PRESENCE_STALE_MS)).toBeNull()
    expect(freshChips(null, 5)).toBeNull()
  })
  it('says who, what and when', () => {
    expect(chipLine({ userId: 'u1', name: 'Dana Cruz', login: 'dana-acme', team: 'acme web', state: 'waiting', at: 0 }, 1)).toBe('Dana Cruz (dana-acme) · waiting for a reply · acme web')
    expect(ago(60_000, 60_000 + 30_000)).toBe('just now')
    expect(ago(60_000, 60_000 + 5 * 60_000)).toBe('5 min ago')
    expect(ago(60_000, 60_000 + 3 * 3_600_000)).toBe('3 h ago')
    expect(ago(60_000, 60_000 + 50 * 3_600_000)).toBe('2 d ago')
    expect(initials('Dana Cruz')).toBe('DC')
    expect(initials('dana@acme.test')).toBe('D')
    expect(initials('')).toBe('?')
  })
  it('teams off the wire are checked and cleaned', () => {
    expect(cleanTeams('x')).toBeNull()
    expect(cleanTeams([{ id: 't1', name: 'acme\u0007 web', role: 'admin', sharePresence: 1 }, { id: '../x', name: 'n', role: 'admin' }, { id: 't2', name: 'n', role: 'owner' }, null])).toEqual([
      { id: 't1', name: 'acme web', role: 'admin', sharePresence: false },
    ])
  })
})
