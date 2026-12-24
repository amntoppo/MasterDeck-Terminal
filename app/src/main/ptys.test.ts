import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// node-pty is replaced for this whole file, before anything loads it: no test here can start a
// process, whatever PtyManager does (a red test included).
const spawned = vi.hoisted(() => [] as { file: string; args: string[]; cwd: string }[])
/** What each started process "prints": call one to feed its pane output. */
const outputs = vi.hoisted(() => [] as ((d: string) => void)[])
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string[], o: { cwd: string }) => {
    spawned.push({ file, args, cwd: o.cwd })
    return { onData: (cb: (d: string) => void) => void outputs.push(cb), onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {} }
  },
}))

import { Terminal } from '@xterm/headless'
import { PtyManager, startDir } from './ptys'

/** The screen a terminal of that size shows after `raw`, and where its cursor is. */
function drawn(raw: string, cols: number, rows: number): Promise<{ lines: string[]; x: number; y: number; alt: boolean }> {
  const t = new Terminal({ cols, rows, allowProposedApi: true })
  return new Promise((resolve) =>
    t.write(raw, () => {
      const b = t.buffer.active
      const lines = Array.from({ length: rows }, (_, y) => b.getLine(b.viewportY + y)?.translateToString(true) ?? '')
      resolve({ lines, x: b.cursorX, y: b.cursorY, alt: b.type === 'alternate' })
      t.dispose()
    }),
  )
}


describe('startDir', () => {
  it('expands ~, keeps a real folder, and falls back to home', () => {
    const d = mkdtempSync(join(tmpdir(), 'ws-'))
    expect(startDir(d)).toBe(d)
    expect(startDir('~')).toBe(homedir())
    expect(startDir(join(d, 'missing'))).toBe(homedir())
    expect(startDir(undefined)).toBe(homedir())
    expect(startDir('~nobody')).toBe(homedir()) // not "~/": left alone, and it doesn't exist
  })
})

describe('PtyManager', () => {
  beforeEach(() => void ((spawned.length = 0), (outputs.length = 0)))
  it('with no browser approved a pane keeps no mirror; the first attach makes one from the raw output', async () => {
    const { m, tmp } = manager()
    m.mirrors = () => false
    m.open('p1', { kind: 'shell', cwd: tmp }, 40, 6)
    outputs[0]('\x1b[31mred\x1b[0m line\r\nsecond')
    expect((m as any).panes.get('p1').mirror).toBeNull()
    const r = await m.attach('p1', { kind: 'shell', cwd: tmp }, 0, 0, true)
    expect(r).toMatchObject({ ok: true, seq: '\x1b[31mred\x1b[0m line\r\nsecond'.length })
    expect(r.replay).toContain('red')
    expect(r.replay).toContain('second')
    // From here it follows the output like any mirror.
    outputs[0]('\r\nthird')
    expect((await m.snapshot('p1'))!.replay).toContain('third')
  })

  it('a mirror that throws is dropped and the output still reaches the window', async () => {
    const { m, tmp, sent } = manager()
    m.open('p1', { kind: 'shell', cwd: tmp }, 40, 6)
    const pane = (m as any).panes.get('p1')
    pane.mirror.term.write = () => {
      throw new Error('write data discarded')
    }
    outputs[0]('still here')
    expect(pane.mirror).toBeNull()
    expect(sent.filter((ch) => ch === 'pty:data:p1')).toHaveLength(1)
  })

  it('a browser that attaches late gets the screen as it stands, not the raw output (#192)', async () => {
    const { m, tmp } = manager()
    // A new pane has nothing to show yet.
    expect(await m.attach('p1', { kind: 'shell', cwd: tmp }, 40, 6, true)).toMatchObject({ ok: true, replay: '', seq: 0 })
    // A full-screen program: the alternate screen, colours, a box, then far more output than the raw replay keeps.
    const start = '\x1b[?1049h\x1b[H\x1b[31m┌──┐\x1b[0m\r\n│hi│\r\n└──┘'
    outputs[0](start)
    const noise = '\x1b[5;1Hspin \x1b[K'
    let total = start.length
    // 480 KB in pieces of 16 KB, as a pty delivers a burst.
    const piece = noise.repeat(1000)
    for (let i = 0; i < 30; i++, total += piece.length) outputs[0](piece)
    outputs[0]('\x1b[5;1Hdone\x1b[K')
    total += '\x1b[5;1Hdone\x1b[K'.length
    const r = await m.attach('p1', { kind: 'shell', cwd: tmp }, 0, 0, true)
    expect(r).toMatchObject({ ok: true, seq: total })
    expect(r.replay.length).toBeLessThan(2000) // one screen, not 200 KB of redraws
    const screen = await drawn(r.replay, 40, 6)
    expect(screen).toEqual({ lines: ['┌──┐', '│hi│', '└──┘', '', 'done', ''], x: 4, y: 4, alt: true })
    // The Mac's window still gets the raw output: its own views replay it as before.
    expect(m.open('p1', { kind: 'shell', cwd: tmp }, 0, 0).replay.endsWith('done\x1b[K')).toBe(true)
  })
  it('a snapshot follows the size of the pane', async () => {
    const { m, tmp } = manager()
    m.open('p1', { kind: 'shell', cwd: tmp }, 20, 4)
    outputs[0]('0123456789abcdefghij0123456789')
    m.resize('p1', 30, 4)
    const s = await m.snapshot('p1')
    expect((await drawn(s!.replay, 30, 4)).lines[0]).toBe('0123456789abcdefghij0123456789')
    expect(await m.snapshot('nope')).toBeNull()
  })
  function manager() {
    const sent: string[] = []
    const tmp = mkdtempSync(join(tmpdir(), 'ws-'))
    const m = new PtyManager(() => ({}), (ch) => sent.push(ch), () => join(tmp, 'no-such-claude'))
    return { m, spawned, sent, tmp }
  }
  it('never opens claude for a trust prompt anywhere but the folder asked for', () => {
    const { m, spawned, sent, tmp } = manager()
    // startDir would fall back to home: Claude Code would then ask to trust the home folder.
    const gone = join(tmp, 'missing')
    expect(m.open('p1', { kind: 'claude-here', cwd: gone }, 80, 24)).toMatchObject({ ok: false, exited: true, message: `not a folder on this Mac: ${gone}` })
    expect(m.open('p2', { kind: 'claude-here', cwd: 'relative/x' }, 80, 24)).toMatchObject({ ok: false })
    expect(m.isAlive('p1')).toBe(false)
    expect([spawned, sent]).toEqual([[], []])
    expect(m.open('p3', { kind: 'claude-here', cwd: tmp }, 80, 24)).toMatchObject({ ok: true })
    expect(spawned).toEqual([{ file: join(tmp, 'no-such-claude'), args: [], cwd: tmp }])
  })
  it("a browser is never handed the window's claude pane by asking for it as a shell", () => {
    const { m, spawned, tmp } = manager()
    const id = `claude:${tmp}`
    expect(m.open(id, { kind: 'claude-here', cwd: tmp }, 80, 24)).toMatchObject({ ok: true })
    expect(m.open(id, { kind: 'shell', cwd: tmp }, 80, 24, true)).toEqual({ ok: false, replay: '', seq: 0, exited: true, message: 'that terminal is open on the Mac only' })
    expect(m.open(id, { kind: 'attach', bgId: 'abcd1234' }, 80, 24, true)).toMatchObject({ ok: false })
    // The window itself remounts its own pane as before.
    expect(m.open(id, { kind: 'claude-here', cwd: tmp }, 80, 24)).toMatchObject({ ok: true, exited: false })
    expect(spawned.length).toBe(1)
  })
  it('a browser still shares a pane of the kind it asks for', () => {
    const { m, spawned, tmp } = manager()
    expect(m.open('sh:1', { kind: 'shell', cwd: tmp }, 80, 24)).toMatchObject({ ok: true })
    expect(m.open('sh:1', { kind: 'shell', cwd: tmp }, 80, 24, true)).toMatchObject({ ok: true, exited: false })
    expect(m.open('sh:1', { kind: 'builder', resume: false }, 80, 24, true)).toMatchObject({ ok: false })
    expect(spawned.length).toBe(1)
  })
  it("the workflow builder runs with the primary account's settings, and only it", () => {
    const tmp = mkdtempSync(join(tmpdir(), 'ws-'))
    const primary = ['--settings', '/a/alice.settings.json']
    const m = new PtyManager(() => ({}), () => {}, () => 'claude', () => tmp, () => tmp,
      () => ({ cwd: tmp, tab: 't1', settings: ['--settings', '/a/bob-work.settings.json'] }), () => primary)
    m.open('wb', { kind: 'builder', resume: false }, 80, 24)
    m.open('tb', { kind: 'ticket-builder', resume: false, tab: 't1', account: 'bob-work' }, 80, 24)
    m.open('in', { kind: 'installer', tools: [] }, 80, 24)
    expect(spawned.map((s) => s.args.slice(0, 4))).toEqual([
      ['-n', 'md-workflow-builder', ...primary],
      ['-n', 'md-ticket-builder-t1', '--settings', '/a/bob-work.settings.json'],
      [expect.not.stringContaining('--settings')],
    ])
  })
})
