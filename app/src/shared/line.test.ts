import { describe, expect, it } from 'vitest'
import { ACK_TIMEOUT_MS, createLine, DIRECT_MAX, GAP_TIMEOUT_MS, HELD_CHARS_MAX, type Direct, type Line } from './line'

/** One side of a line, with a clock and timers the test moves. */
function side() {
  const relay: string[] = []
  const got: string[] = []
  let lost = 0
  let t = 0
  const timers: { at: number; f: () => void }[] = []
  const line = createLine({
    relay: (d) => void relay.push(d),
    deliver: (d) => void got.push(d),
    onLost: () => void lost++,
    now: () => t,
    timer: (f, ms) => {
      const x = { at: t + ms, f }
      timers.push(x)
      return x
    },
    clearTimer: (x) => {
      const i = timers.indexOf(x as (typeof timers)[number])
      if (i >= 0) timers.splice(i, 1)
    },
  })
  const pass = (ms: number) => {
    t += ms
    for (let due = timers.filter((x) => x.at <= t); due.length; due = timers.filter((x) => x.at <= t)) {
      timers.splice(timers.indexOf(due[0]), 1)
      due[0].f()
    }
  }
  return { line, relay, got, pass, lost: () => lost }
}
/** A direct connection whose messages the test carries by hand. */
function wire() {
  const out: string[] = []
  let closed = false
  let up = true
  const d: Direct = { send: (s) => (up ? (out.push(s), true) : false), close: () => void (closed = true) }
  return { d, out, closed: () => closed, down: () => void (up = false) }
}
const carry = (from: string[], to: (s: string) => void) => {
  for (const s of from.splice(0)) to(s)
}

describe('createLine', () => {
  it('sends plain frames over the relay until told to number, and reads both', () => {
    const a = side(), b = side()
    a.line.send('hs')
    a.line.number()
    a.line.send('x')
    a.line.send('y')
    expect(a.relay).toEqual(['hs', '1.x', '2.y'])
    carry(a.relay, b.line.onRelay)
    expect(b.got).toEqual(['hs', 'x', 'y'])
  })

  it('puts frames back in order whichever way they came, and drops second copies', () => {
    const b = side()
    b.line.onRelay('0.a')
    b.line.onDirect('3.d')
    b.line.onDirect('2.c')
    expect(b.got).toEqual(['a'])
    b.line.onRelay('1.b')
    b.line.onRelay('2.c')
    b.line.onRelay('0.a')
    expect(b.got).toEqual(['a', 'b', 'c', 'd'])
    for (const bad of ['x.y', '-1.z', '1.5.q', 'a.zz']) b.line.onRelay(bad)
    expect(b.got).toHaveLength(4)
  })

  it('uses the direct connection once attached, the relay for a frame too long for it', () => {
    const a = side(), w = wire()
    a.line.number()
    a.line.attach(w.d)
    expect(a.line.direct()).toBe(true)
    a.line.send('small')
    a.line.send('L'.repeat(DIRECT_MAX + 1))
    a.line.send('again')
    expect(w.out).toEqual(['0.small', '2.again'])
    expect(a.relay).toEqual([`1.${'L'.repeat(DIRECT_MAX + 1)}`])
  })

  it('a direct connection that ends: what was not confirmed goes over the relay, nothing twice at the far end', () => {
    const a = side(), b = side(), wa = wire(), wb = wire()
    a.line.number()
    a.line.attach(wa.d)
    b.line.attach(wb.d)
    for (const f of ['p', 'q', 'r']) a.line.send(f)
    // p and q arrive and are confirmed; r is lost with the connection.
    for (const s of wa.out.splice(0, 2)) b.line.onDirect(s)
    b.pass(250)
    expect(wb.out).toEqual(['a.2'])
    carry(wb.out, a.line.onDirect)
    a.line.detach()
    expect(a.relay).toEqual(['2.r'])
    a.line.send('s')
    expect(a.relay).toEqual(['2.r', '3.s'])
    carry(a.relay, b.line.onRelay)
    expect(b.got).toEqual(['p', 'q', 'r', 's'])
    expect(a.lost()).toBe(0) // told by the owner, not found out
  })

  it('unconfirmed copies sent again are dropped by their number', () => {
    const a = side(), b = side(), wa = wire()
    a.line.number()
    a.line.attach(wa.d)
    a.line.send('p')
    a.line.send('q')
    carry(wa.out, b.line.onDirect) // both arrived, the confirmation never came back
    a.line.detach()
    carry(a.relay, b.line.onRelay)
    expect(b.got).toEqual(['p', 'q'])
  })

  it('a silent direct connection is given up after the wait, and the relay takes over', () => {
    const a = side(), w = wire()
    a.line.number()
    a.line.attach(w.d)
    a.line.send('p')
    a.pass(ACK_TIMEOUT_MS - 1)
    expect([a.lost(), w.closed()]).toEqual([0, false])
    a.pass(1)
    expect([a.lost(), w.closed(), a.line.direct()]).toEqual([1, true, false])
    expect(a.relay).toEqual(['0.p'])
  })

  it('a confirmed connection is not given up, however long it is quiet', () => {
    const a = side(), w = wire()
    a.line.number()
    a.line.attach(w.d)
    a.line.send('p')
    a.line.onDirect('a.1')
    a.pass(ACK_TIMEOUT_MS * 3)
    expect(a.lost()).toBe(0)
    a.line.onDirect('a.9') // more than was sent: ignored
    a.line.send('q')
    a.pass(ACK_TIMEOUT_MS)
    expect(a.lost()).toBe(1)
  })

  it('a send the connection refuses loses it at once, and the frame still arrives', () => {
    const a = side(), w = wire()
    a.line.number()
    a.line.attach(w.d)
    w.down()
    a.line.send('p')
    expect([a.lost(), a.relay]).toEqual([1, ['0.p']])
  })

  it('confirms every 32 direct frames without waiting', () => {
    const b = side(), w = wire()
    b.line.attach(w.d)
    for (let i = 0; i < 32; i++) b.line.onDirect(`${i}.f`)
    expect(w.out).toEqual(['a.32'])
    expect(b.got).toHaveLength(32)
  })

  it('closed: nothing more is sent or delivered, the connection is closed', () => {
    const a = side(), w = wire()
    a.line.number()
    a.line.attach(w.d)
    a.line.send('p')
    a.line.close()
    a.line.send('q')
    a.line.onRelay('0.x')
    expect([w.closed(), a.relay, a.got]).toEqual([true, [], []])
  })

  it('two sides talk through a connection that comes and goes: every frame once, in order', () => {
    const a = side(), b = side()
    let wa = wire(), wb = wire()
    const lines: [Line, Line] = [a.line, b.line]
    lines.forEach((l) => l.number())
    const want: string[] = []
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    for (let i = 0; i < 600; i++) {
      const r = rnd()
      if (r < 0.05) {
        wa = wire()
        wb = wire()
        a.line.attach(wa.d)
        b.line.attach(wb.d)
      } else if (r < 0.08) {
        // The connection dies with whatever it still carried.
        wa.out.length = wb.out.length = 0
        a.line.detach()
        b.line.detach()
      } else if (r < 0.6) {
        want.push(`f${i}`)
        a.line.send(`f${i}`)
      } else if (r < 0.75) carry(wa.out, b.line.onDirect)
      else if (r < 0.85) carry(a.relay, b.line.onRelay)
      else if (r < 0.95) carry(wb.out, a.line.onDirect)
      else b.pass(250)
    }
    a.line.detach()
    carry(a.relay, b.line.onRelay)
    expect(b.got).toEqual(want)
  })

  it('a frame that never comes breaks the line instead of holding the rest for ever', () => {
    const timers: { f: () => void; ms: number }[] = []
    const got: string[] = [], why: string[] = []
    const l = createLine({ relay: () => {}, deliver: (d) => got.push(d), onBroken: (w) => why.push(w), timer: (f, ms) => timers.push({ f, ms }), clearTimer: () => {} })
    l.onRelay('0.a')
    l.onRelay('2.c') // 1 is lost
    l.onRelay('3.d')
    expect(got).toEqual(['a'])
    timers.filter((t) => t.ms === GAP_TIMEOUT_MS).at(-1)!.f()
    expect(why).toEqual(['a frame never came'])
    l.onRelay('1.b') // too late: nothing more is delivered
    expect(got).toEqual(['a'])
  })

  it('a gap that fills in time is no failure', () => {
    const timers: { f: () => void; ms: number }[] = []
    const got: string[] = [], why: string[] = []
    const l = createLine({ relay: () => {}, deliver: (d) => got.push(d), onBroken: (w) => why.push(w), timer: (f, ms) => timers.push({ f, ms }), clearTimer: () => {} })
    l.onRelay('1.b')
    l.onRelay('0.a')
    for (const t of timers.filter((t) => t.ms === GAP_TIMEOUT_MS)) t.f()
    expect(got).toEqual(['a', 'b'])
    expect(why).toEqual([])
  })

  it('too many characters waiting for a frame break the line', () => {
    const why: string[] = []
    const l = createLine({ relay: () => {}, deliver: () => {}, onBroken: (w) => why.push(w), timer: () => 0, clearTimer: () => {} })
    const big = 'x'.repeat(HELD_CHARS_MAX / 4)
    for (let n = 1; n <= 5 && !why.length; n++) l.onRelay(`${n}.${big}`)
    expect(why).toEqual(['too much waiting for a frame'])
  })
})
