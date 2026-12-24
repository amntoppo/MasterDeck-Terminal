import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { PresenceEntry, TeamInfo } from '@shared/remote'
import { PRESENCE_RETRY_MS, PRESENCE_SEND_MS, PRESENCE_UNKNOWN_MS } from '@shared/teamPresence'
import { TeamPresencePublisher } from './teamPresence'

const T: TeamInfo[] = [{ id: 't1', name: 'acme web', role: 'member', sharePresence: true }]
const E = (o: Partial<PresenceEntry> = {}): PresenceEntry => ({ repo: 'acme/web', number: 42, state: 'working', at: 60_000, ...o })

describe('TeamPresencePublisher', () => {
  let sent: PresenceEntry[][]
  let up: boolean
  let p: TeamPresencePublisher
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    sent = []
    up = true
    p = new TeamPresencePublisher({ send: (e) => (up ? (sent.push(e), true) : false) })
  })
  afterEach(() => {
    p.stop()
    vi.useRealTimers()
  })

  it('says nothing until the server sent teams, then sends the set once', () => {
    p.onTeams(null)
    p.onEntries([E()])
    vi.advanceTimersByTime(60_000)
    expect(sent).toEqual([])
    p.onTeams(T)
    expect(sent).toEqual([[E()]])
    p.onEntries([E()])
    vi.advanceTimersByTime(60_000)
    expect(sent).toHaveLength(1)
  })
  it('a server that never sends teams gets nothing (an older backend)', () => {
    p.onEntries([E()])
    p.onEntries([E({ state: 'idle' })])
    vi.advanceTimersByTime(600_000)
    expect(sent).toEqual([])
  })
  it('changes within the gap go as one message with the latest set', () => {
    p.onEntries([E()])
    p.onTeams(T)
    p.onEntries([E({ state: 'idle' })])
    p.onEntries([E({ state: 'waiting' })])
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(PRESENCE_SEND_MS)
    expect(sent).toEqual([[E()], [E({ state: 'waiting' })]])
  })
  it('a dropped line starts over: the next teams message sends the set again', () => {
    p.onEntries([E()])
    p.onTeams(T)
    p.onTeams(null)
    p.onEntries([E({ state: 'idle' })])
    expect(sent).toHaveLength(1)
    p.onTeams(T)
    expect(sent[1]).toEqual([E({ state: 'idle' })])
  })
  it('sharing switched off sends one empty set', () => {
    p.onEntries([E()])
    p.onTeams(T)
    // The server dropped the rows when the switch went off; the empty set follows within the gap.
    p.onTeams([{ ...T[0], sharePresence: false }])
    vi.advanceTimersByTime(PRESENCE_SEND_MS)
    expect(sent).toEqual([[E()], []])
    p.onEntries([E({ state: 'idle' })])
    vi.advanceTimersByTime(600_000)
    expect(sent).toHaveLength(2)
  })
  it('a team that starts sharing gets the set, though it did not change', () => {
    p.onEntries([E()])
    p.onTeams(T)
    vi.advanceTimersByTime(60_000)
    const B: TeamInfo = { id: 't2', name: 'acme ops', role: 'member', sharePresence: false }
    p.onTeams([...T, B]) // joined, not sharing: nothing to give it
    vi.advanceTimersByTime(60_000)
    expect(sent).toHaveLength(1)
    p.onTeams([...T, { ...B, sharePresence: true }])
    expect(sent).toEqual([[E()], [E()]])
    // Right after a send it waits out the gap.
    p.onTeams([...T, { ...B, sharePresence: true }, { id: 't3', name: 'x', role: 'member', sharePresence: true }])
    expect(sent).toHaveLength(2)
    vi.advanceTimersByTime(PRESENCE_SEND_MS)
    expect(sent).toHaveLength(3)
  })
  it('nothing is sent before a set was built from a session list', () => {
    p.onTeams(T)
    p.onUnknown()
    vi.advanceTimersByTime(600_000)
    p.onUnknown()
    expect(sent).toEqual([])
    p.onEntries([])
    expect(sent).toEqual([[]])
  })
  it('five minutes without a readable session list empties the set', () => {
    p.onEntries([E()])
    p.onTeams(T)
    p.onUnknown()
    vi.advanceTimersByTime(PRESENCE_UNKNOWN_MS - 1)
    p.onUnknown()
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(1)
    p.onUnknown()
    expect(sent).toEqual([[E()], []])
    p.onEntries([E()])
    vi.advanceTimersByTime(PRESENCE_SEND_MS)
    expect(sent).toHaveLength(3)
  })
  it('sends again after the pause when the server stored nothing', () => {
    p.onEntries([E()])
    p.onTeams(T)
    p.retry()
    vi.advanceTimersByTime(PRESENCE_RETRY_MS - 1)
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(sent).toHaveLength(2)
  })
  it('a send that did not go out is not counted as sent', () => {
    up = false
    p.onTeams(T)
    p.onEntries([E()])
    expect(sent).toEqual([])
    up = true
    p.onEntries([E()])
    expect(sent).toEqual([[E()]])
  })
})
