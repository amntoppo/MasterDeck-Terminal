import { describe, expect, it } from 'vitest'
import { sameData, share } from './shareState'

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))

describe('share', () => {
  const state = {
    sessions: [
      { key: 'a', name: 'one', stats: { cost: 1, dirs: ['x', 'y'] } },
      { key: 'b', name: 'two', stats: { cost: 2, dirs: [] } },
    ],
    board: { columns: ['To Do'], cards: [{ number: 1, labels: ['bug'] }] },
    health: { agents: 'ok' },
    note: null as string | null,
  }

  it('an unchanged state is the same object', () => {
    expect(share(state, copy(state))).toBe(state)
  })

  it('keeps every unchanged part and takes what changed', () => {
    const next = copy(state)
    next.sessions[1].stats.cost = 3
    const out = share(state, next)
    expect(out).not.toBe(state)
    expect(out).toEqual(next)
    expect(out.sessions).not.toBe(state.sessions)
    expect(out.sessions[0]).toBe(state.sessions[0])
    expect(out.sessions[1]).not.toBe(state.sessions[1])
    expect(out.sessions[1].stats.dirs).toBe(state.sessions[1].stats.dirs)
    expect(out.board).toBe(state.board)
    expect(out.health).toBe(state.health)
  })

  it('sees a longer, a shorter and a reordered list', () => {
    const more = copy(state)
    more.sessions.push({ key: 'c', name: 'three', stats: { cost: 0, dirs: [] } })
    const a = share(state, more)
    expect(a.sessions).toHaveLength(3)
    expect(a.sessions[0]).toBe(state.sessions[0])
    const less = copy(state)
    less.sessions.pop()
    const b = share(state, less)
    expect(b.sessions).toHaveLength(1)
    expect(b.sessions).not.toBe(state.sessions)
    expect(b.sessions[0]).toBe(state.sessions[0])
    const swapped = copy(state)
    swapped.sessions.reverse()
    expect(share(state, swapped)).toEqual(swapped)
  })

  it('sees a key that came, went or changed kind', () => {
    const came = { ...copy(state), extra: 1 }
    expect(share(state as never, came as never)).toEqual(came)
    const { health: _h, ...went } = copy(state)
    const out = share(state as never, went as never) as Record<string, unknown>
    expect(out).toEqual(went)
    expect('health' in out).toBe(false)
    expect(share(state, { ...copy(state), note: 'x' }).note).toBe('x')
    expect(share({ a: [1] } as never, { a: { 0: 1 } } as never)).toEqual({ a: { 0: 1 } })
    expect(share({ a: { b: 1 } } as never, { a: null } as never)).toEqual({ a: null })
    expect(share({ a: undefined } as never, {} as never)).toEqual({})
  })

  it('never changes the earlier state', () => {
    const before = copy(state)
    const next = copy(state)
    next.board.cards[0].labels.push('p1')
    next.sessions[0].name = 'renamed'
    share(state, next)
    expect(state).toEqual(before)
  })

  it('takes the first state as it is', () => {
    const next = copy(state)
    expect(share(null as never, next)).toBe(next)
  })
})

describe('sameData', () => {
  it('compares by data, not by reference', () => {
    expect(sameData({ a: [1, { b: 2 }], c: null }, { a: [1, { b: 2 }], c: null })).toBe(true)
    expect(sameData({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false)
    expect(sameData([1, 2], [1, 2, 3])).toBe(false)
    expect(sameData({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(sameData({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(sameData([], {})).toBe(false)
    expect(sameData(null, {})).toBe(false)
    expect(sameData('x', 'x')).toBe(true)
  })
})
