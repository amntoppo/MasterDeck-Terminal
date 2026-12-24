import { describe, expect, it, vi } from 'vitest'
import type { DirectCmd, DirectEvent } from '@shared/directPort'
import { DirectWindow } from './directWindow'

function setup(make = true) {
  const sent: DirectCmd[] = []
  const events: DirectEvent[] = []
  let made = 0, destroyed = 0
  const w = new DirectWindow({
    create: () => (make ? (made++, { send: (_ch, c) => void sent.push(c), destroy: () => void destroyed++ }) : null),
    onEvent: (e) => void events.push(e),
    idleMs: 1000,
  })
  return { w, sent, events, made: () => made, destroyed: () => destroyed }
}

describe('DirectWindow', () => {
  it('makes the window on the first offer, and holds what it is told until the page is ready', () => {
    const x = setup()
    x.w.signal('k1', { ice: '{}' }) // a candidate with no attempt: nothing
    expect(x.made()).toBe(0)
    x.w.signal('k1', { sdp: 'offer' })
    x.w.signal('k1', { ice: '{}' })
    expect([x.made(), x.sent]).toEqual([1, []])
    x.w.onMessage({ t: 'ready' })
    expect(x.sent).toEqual([
      { t: 'signal', key: 'k1', m: { sdp: 'offer' } },
      { t: 'signal', key: 'k1', m: { ice: '{}' } },
    ])
    x.w.signal('k2', { sdp: 'offer2' })
    expect(x.made()).toBe(1)
  })

  it('passes on what an end did, only for an attempt it knows; sends only to an open end', () => {
    const x = setup()
    x.w.signal('k1', { sdp: 'offer' })
    x.w.onMessage({ t: 'ready' })
    expect(x.w.send('k1', 'f')).toBe(false)
    x.w.onMessage({ t: 'signal', key: 'k1', m: { sdp: 'answer' } })
    x.w.onMessage({ t: 'signal', key: 'k1', m: { sdp: 5 } as never })
    x.w.onMessage({ t: 'open', key: 'nope' })
    x.w.onMessage({ t: 'open', key: 'k1' })
    x.w.onMessage({ t: 'message', key: 'k1', s: '0.abc' })
    x.w.onMessage({ t: 'message', key: 'k1', s: 7 as never })
    expect(x.w.send('k1', 'f')).toBe(true)
    expect(x.events).toEqual([
      { t: 'signal', key: 'k1', m: { sdp: 'answer', ice: undefined } },
      { t: 'open', key: 'k1' },
      { t: 'message', key: 'k1', s: '0.abc' },
    ])
    expect(x.sent.at(-1)).toEqual({ t: 'send', key: 'k1', s: 'f' })
    x.w.onMessage({ t: 'closed', key: 'k1' })
    expect(x.events.at(-1)).toEqual({ t: 'closed', key: 'k1' })
    expect(x.w.send('k1', 'f')).toBe(false)
  })

  it('closes the window a while after its last end went, and makes it again when needed', () => {
    vi.useFakeTimers()
    try {
      const x = setup()
      x.w.signal('k1', { sdp: 'o' })
      x.w.onMessage({ t: 'ready' })
      x.w.close('k1')
      expect(x.sent.at(-1)).toEqual({ t: 'close', key: 'k1' })
      vi.advanceTimersByTime(500)
      x.w.signal('k2', { sdp: 'o' }) // used again in time: kept
      vi.advanceTimersByTime(2000)
      expect(x.destroyed()).toBe(0)
      x.w.close('k2')
      vi.advanceTimersByTime(1000)
      expect(x.destroyed()).toBe(1)
      x.w.signal('k3', { sdp: 'o' })
      expect(x.made()).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a window that went takes every end with it; one that cannot be made ends the attempt', () => {
    const x = setup()
    x.w.signal('k1', { sdp: 'o' })
    x.w.signal('k2', { sdp: 'o' })
    x.w.gone()
    expect(x.events).toEqual([{ t: 'closed', key: 'k1' }, { t: 'closed', key: 'k2' }])
    const y = setup(false)
    y.w.signal('k1', { sdp: 'o' })
    expect(y.events).toEqual([{ t: 'closed', key: 'k1' }])
  })
})
