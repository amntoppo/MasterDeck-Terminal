import { describe, expect, it } from 'vitest'
import { applyPart, StateParts } from './statePart'
import type { AppState } from './types'

const st = (o: Record<string, unknown>) => o as unknown as AppState
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))

describe('StateParts', () => {
  it('sends everything first, then only what changed, and nothing for the same state', () => {
    const parts = new StateParts()
    const a = st({ sessions: [{ key: 'a', cost: 1 }], board: { cards: [1, 2] }, health: { agents: 'ok' } })
    expect(parts.next(a)).toEqual({ set: a, gone: [] })
    expect(parts.next(copy(a))).toBeNull()
    const b = st({ ...copy(a), sessions: [{ key: 'a', cost: 2 }] })
    expect(parts.next(b)).toEqual({ set: { sessions: [{ key: 'a', cost: 2 }] }, gone: [] })
    expect(parts.next(copy(b))).toBeNull()
  })

  it('says which parts went, and treats an undefined part as absent', () => {
    const parts = new StateParts()
    parts.next(st({ sessions: [], repoView: { cards: [] } }))
    expect(parts.next(st({ sessions: [], repoView: undefined }))).toEqual({ set: {}, gone: ['repoView'] })
    expect(parts.next(st({ sessions: [] }))).toBeNull()
    expect(parts.next(st({ sessions: [], repoView: { cards: [] } }))).toEqual({ set: { repoView: { cards: [] } }, gone: [] })
  })

  it('applied in order, the parts give the window the state the Mac built', () => {
    const parts = new StateParts()
    const states = [
      st({ sessions: [1], board: { a: 1 }, note: null }),
      st({ sessions: [1, 2], board: { a: 1 }, note: null }),
      st({ sessions: [1, 2], board: { a: 2 }, note: 'x', extra: true }),
      st({ sessions: [], board: { a: 2 } }),
    ]
    let win = copy(states[0])
    parts.next(states[0])
    for (const s of states.slice(1)) {
      const p = parts.next(s)
      if (p) win = applyPart(win, copy(p))
      expect(win).toEqual(copy(s))
    }
  })

  it('a window that read a state whole is sent what differs from that state', () => {
    const parts = new StateParts()
    parts.next(st({ sessions: [1], note: 'a' }))
    // A state the window never got as a part, but then read whole.
    parts.next(st({ sessions: [1], note: 'b' }))
    expect(parts.next(st({ sessions: [1], note: 'a' }))).toEqual({ set: { note: 'a' }, gone: [] })
  })

  it('applyPart leaves the earlier state as it was', () => {
    const base = st({ sessions: [1], board: { a: 1 } })
    const out = applyPart(base, { set: st({ sessions: [2] }), gone: ['board'] })
    expect(base).toEqual({ sessions: [1], board: { a: 1 } })
    expect(out).toEqual({ sessions: [2] })
  })
})
