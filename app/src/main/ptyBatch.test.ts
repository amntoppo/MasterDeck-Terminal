import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FRONT_MS, HIDDEN_MAX, HIDDEN_MS, PtyBatch } from './ptyBatch'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function make(front: () => boolean) {
  const sent: [string, string, number][] = []
  const b = new PtyBatch((id, d, seq) => sent.push([id, d, seq]), front)
  return { b, sent }
}

describe('PtyBatch', () => {
  it('sends a question to the terminal at once, with what waited before it, from a hidden pane too', () => {
    vi.useFakeTimers()
    const sent: Array<[string, string, number]> = []
    const b = new PtyBatch((id, d, seq) => sent.push([id, d, seq]), () => false)
    b.push('p', 'hello', 5)
    expect(sent).toEqual([])
    b.push('p', '\x1b[6n', 9)
    expect(sent).toEqual([['p', 'hello\x1b[6n', 9]])
    b.push('q', '\x1b]11;?\x07', 12)
    expect(sent[1]).toEqual(['q', '\x1b]11;?\x07', 12])
    // Colours and cursor moves ask nothing.
    b.push('r', '\x1b[31mred\x1b[0m\x1b[2;5H', 30)
    expect(sent).toHaveLength(2)
    vi.useRealTimers()
  })

  it('sends a quiet front pane at once: a key\'s echo waits for nothing', () => {
    const { b, sent } = make(() => true)
    b.push('a', 'x', 1)
    expect(sent).toEqual([['a', 'x', 1]])
    vi.advanceTimersByTime(FRONT_MS)
    b.push('a', 'y', 2)
    expect(sent).toEqual([['a', 'x', 1], ['a', 'y', 2]])
  })

  it('gathers a front pane\'s burst into one message, in order, with the seq of its end', () => {
    const { b, sent } = make(() => true)
    b.push('a', 'one', 3)
    b.push('a', 'two', 6)
    b.push('a', 'three', 11)
    expect(sent).toEqual([['a', 'one', 3]])
    vi.advanceTimersByTime(FRONT_MS)
    expect(sent).toEqual([['a', 'one', 3], ['a', 'twothree', 11]])
  })

  it('holds a hidden pane\'s output and sends it a few times a second', () => {
    const { b, sent } = make(() => false)
    for (let i = 1; i <= 10; i++) b.push('a', 'f', i)
    expect(sent).toEqual([])
    vi.advanceTimersByTime(HIDDEN_MS)
    expect(sent).toEqual([['a', 'ffffffffff', 10]])
    b.push('a', 'g', 11)
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(HIDDEN_MS)
    expect(sent[1]).toEqual(['a', 'g', 11])
  })

  it('never lets a hidden pane\'s output grow into one huge message', () => {
    const { b, sent } = make(() => false)
    b.push('a', 'x'.repeat(HIDDEN_MAX - 1), HIDDEN_MAX - 1)
    expect(sent).toEqual([])
    b.push('a', 'xx', HIDDEN_MAX + 1)
    expect(sent).toHaveLength(1)
    expect(sent[0][1]).toHaveLength(HIDDEN_MAX + 1)
  })

  it('sends what waited as soon as the pane comes to the front', () => {
    let front = false
    const { b, sent } = make(() => front)
    b.push('a', 'held', 4)
    b.flush('a') // the window showed it
    expect(sent).toEqual([['a', 'held', 4]])
    // Or it is noticed at the next output.
    b.push('b', 'held', 4)
    front = true
    b.push('b', '!', 5)
    expect(sent[1]).toEqual(['b', 'held!', 5])
    vi.advanceTimersByTime(HIDDEN_MS * 2)
    expect(sent).toHaveLength(2) // the old timer sends nothing twice
  })

  it('keeps panes apart, and drops what waited for a closed one', () => {
    const { b, sent } = make(() => false)
    b.push('a', '1', 1)
    b.push('b', '2', 1)
    b.drop('a')
    vi.advanceTimersByTime(HIDDEN_MS)
    expect(sent).toEqual([['b', '2', 1]])
    b.push('a', 'new', 3) // a new pane under the same id starts clean
    b.flushAll()
    expect(sent[1]).toEqual(['a', 'new', 3])
  })
})
