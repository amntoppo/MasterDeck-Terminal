import { describe, expect, it } from 'vitest'
import { afterSeq, createLatency } from './latency'

describe('createLatency', () => {
  it('times a key to the next output; output with no key waiting counts nothing', () => {
    const l = createLatency()
    expect(l.stats()).toBeNull()
    l.output(5)
    l.key(100)
    l.key(110) // still waiting for the first key's output
    l.output(180)
    l.output(190)
    l.key(1000)
    l.output(1020)
    expect(l.stats()).toEqual({ n: 2, p50: 80, p95: 80, max: 80 })
  })
  it('a key that brought no output is forgotten', () => {
    const l = createLatency(500, 2000)
    l.key(0)
    l.output(5000)
    expect(l.stats()).toBeNull()
    l.key(0)
    l.key(6000)
    l.output(6040)
    expect(l.stats()).toEqual({ n: 1, p50: 40, p95: 40, max: 40 })
  })
  it('keeps the latest samples only, and resets', () => {
    const l = createLatency(3)
    for (const ms of [500, 10, 20, 30]) {
      l.key(0)
      l.output(ms)
    }
    expect(l.stats()).toEqual({ n: 3, p50: 20, p95: 30, max: 30 })
    l.reset()
    expect(l.stats()).toBeNull()
  })
})

describe('afterSeq', () => {
  it('keeps only what the replay did not already hold', () => {
    expect(afterSeq('abcdef', 106, 100)).toBe('abcdef')
    expect(afterSeq('abcdef', 106, 90)).toBe('abcdef')
    expect(afterSeq('abcdef', 106, 103)).toBe('def') // the chunk straddles the replay's end
    expect(afterSeq('abcdef', 106, 106)).toBe('')
    expect(afterSeq('abcdef', 106, 200)).toBe('')
  })
})
