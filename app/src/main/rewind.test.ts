import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FileBackup } from '@shared/visualize'
import { backupDir, driveRewind, rewindFiles, RewindStore, type RewindTarget } from './rewind'
import { makeRunner } from './run'

const RULE = '─'.repeat(40)
const EDGE = '▔'.repeat(40)

/** A stand-in for Claude Code's screen: prompt box, turn, `/rewind` list and page, with options that move as the real ones do. */
class FakeClaude {
  box = ''
  busy = false
  view: 'prompt' | 'list' | 'page' = 'prompt'
  at: number
  picked: string | null = null
  keys: string[] = []
  typed = false
  /** What an interrupt puts back in the box. */
  onInterrupt = ''
  menuOpens = true
  constructor(
    readonly prompts: { text: string; age: string }[],
    readonly codeChanged = true,
  ) {
    this.at = prompts.length
  }
  get options() {
    return this.codeChanged ? ['Restore code and conversation', 'Restore conversation', 'Restore code', 'Summarize from here', 'Never mind'] : ['Restore conversation', 'Summarize from here', 'Never mind']
  }
  write(d: string) {
    this.keys.push(d)
    if (this.view === 'prompt') {
      if (d === '\x1b') {
        if (this.busy) this.box = this.onInterrupt
        this.busy = false
      } else if (d === '\x15') this.box = ''
      else if (d === '\r') {
        if (this.box === '/rewind' && this.menuOpens) this.view = 'list'
        else this.picked = `sent:${this.box}`
        this.box = ''
      } else this.box += d
    } else if (this.view === 'list') {
      if (d === '\x1b[A') this.at = Math.max(0, this.at - 1)
      else if (d === '\x1b') this.view = 'prompt'
      else if (d === '\r') this.view = this.at < this.prompts.length ? 'page' : 'prompt'
    } else if (d === '\x1b') this.view = 'list'
    else if (/^\d$/.test(d)) {
      this.picked = `${this.options[Number(d) - 1]} @${this.at}`
      this.view = 'prompt'
    }
  }
  async rows() {
    if (this.view === 'list') {
      const row = (t: string) => (t.split('\n').length > 1 ? `${t.split('\n')[0]}…` : t.length > 30 ? `${t.slice(0, 30)}…` : t)
      return [EDGE, '  Rewind', '  Restore the code and/or conversation to the point before…', ...this.prompts.map((p, i) => `  ${i === this.at ? '❯' : ' '} ${row(p.text)}`), `  ${this.at === this.prompts.length ? '❯' : ' '} (current)`, '  ↑/↓ to navigate · enter to continue · esc to cancel']
    }
    if (this.view === 'page') {
      const p = this.prompts[this.at]
      return [EDGE, '  Rewind', '  Restore to the point before you sent this message:', ...p.text.split('\n').map((l) => `  │ ${l}`), `  │ (${p.age} ago)`, this.codeChanged ? '  The code will be restored +1 -1 in a.txt.' : '  The code will be unchanged.', ...this.options.map((o, i) => `  ${i ? ' ' : '❯'} ${i + 1}. ${o}`), '  enter to confirm · esc to go back']
    }
    return ['⏺ ok', RULE, `❯ ${this.box}`, RULE, `  ⏵⏵ accept edits on${this.busy ? ' · esc to interrupt' : ''}`]
  }
  touched() {
    return this.typed
  }
}

const NOW = 1_000_000_000
const min = 60_000
const P = [
  { text: 'Fix the redirect', age: '9m' },
  { text: 'Say hi', age: '7m' },
  { text: 'Say hi', age: '5m' },
  { text: 'A long prompt that the menu has to cut somewhere, first', age: '3m' },
  { text: 'Two lines\nof it', age: '1m' },
]
const target = (i: number, mayClear: string[] = []): RewindTarget => ({ text: P[i].text, at: NOW - parseInt(P[i].age) * min, since: P.slice(i).map((p) => p.text).reverse(), mayClear })
const go = (c: FakeClaude, i: number, mode: 'both' | 'conversation' | 'code', o: object = {}, mayClear: string[] = []) => driveRewind(c, target(i, mayClear), mode, { now: () => NOW, sleep: async () => {}, ...o })

describe('driving /rewind', () => {
  it.each(['both', 'conversation', 'code'] as const)('restores %s to the prompt picked', async (mode) => {
    const c = new FakeClaude(P)
    expect((await go(c, 0, mode)).ok).toBe(true)
    expect(c.picked).toBe(`${{ both: 'Restore code and conversation', conversation: 'Restore conversation', code: 'Restore code' }[mode]} @0`)
  })

  it('tells two prompts that read the same apart, and finds cut and multi-line ones', async () => {
    for (const i of [1, 2, 3, 4]) {
      const c = new FakeClaude(P)
      await go(c, i, 'conversation')
      expect(c.picked).toBe(`Restore conversation @${i}`)
    }
  })

  it('never presses a Summarize option when the code options are gone', async () => {
    const both = new FakeClaude(P, false)
    expect((await go(both, 1, 'both')).ok).toBe(true)
    expect(both.picked).toBe('Restore conversation @1')
    const code = new FakeClaude(P, false)
    expect(await go(code, 1, 'code')).toMatchObject({ ok: false, message: expect.stringMatching(/no code to restore/) })
    expect([code.picked, code.view]).toEqual([null, 'prompt'])
  })

  it('leaves a session at work alone, or interrupts it when asked', async () => {
    const c = new FakeClaude(P)
    c.busy = true
    expect(await go(c, 1, 'both')).toMatchObject({ ok: false, busy: true })
    expect(c.keys).toEqual([])
    c.onInterrupt = 'Two lines of it'
    expect((await go(c, 1, 'both', { interrupt: true }, ['Two lines\nof it'])).ok).toBe(true)
    expect(c.keys[0]).toBe('\x1b')
    expect(c.picked).toBe('Restore code and conversation @1')
  })

  it("never touches the user's text in the prompt box", async () => {
    const c = new FakeClaude(P)
    c.box = 'my own words'
    expect(await go(c, 1, 'both')).toMatchObject({ ok: false, message: expect.stringMatching(/text in its prompt/) })
    expect([c.keys, c.box]).toEqual([[], 'my own words'])
    // What an earlier rewind left there may go.
    c.box = 'Say hi'
    expect((await go(c, 0, 'both', {}, ['Say hi'])).ok).toBe(true)
  })

  it('stops, with the menu closed, when the prompt is not listed or is another one', async () => {
    const gone = new FakeClaude(P.slice(3))
    expect(await go(gone, 0, 'both')).toMatchObject({ ok: false, message: expect.stringMatching(/no longer lists/) })
    expect([gone.picked, gone.view]).toEqual([null, 'prompt'])
    const other = new FakeClaude(P.map((p) => ({ ...p, age: '3h' })))
    expect(await go(other, 0, 'both')).toMatchObject({ ok: false, message: expect.stringMatching(/another prompt/) })
    expect([other.picked, other.view]).toEqual([null, 'prompt'])
  })

  it('stops when the user types into the terminal, and when the menu does not open', async () => {
    const c = new FakeClaude(P)
    const write = c.write.bind(c)
    c.write = (d) => (write(d), void (c.typed = c.view === 'list'))
    expect(await go(c, 0, 'both')).toMatchObject({ ok: false, message: expect.stringMatching(/You typed/) })
    expect([c.picked, c.view]).toEqual([null, 'prompt'])
    const shut = new FakeClaude(P)
    shut.menuOpens = false
    expect((await go(shut, 0, 'both')).ok).toBe(false)
  })
})

describe('what a rewind does to the files', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'md-rewind-'))
    mkdirSync(join(dir, 'work/sub'), { recursive: true })
    mkdirSync(join(dir, 'saved'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('compares each file with its saved copy', { timeout: 20_000 }, async () => {
    const w = join(dir, 'work')
    const put = (p: string, t: string) => writeFileSync(join(dir, p), t)
    put('work/a.txt', 'one\nTWO\nthree\n')
    put('saved/a@v1', 'one\ntwo\n')
    put('work/same.txt', 'x\n')
    put('saved/same@v1', 'x\n')
    put('work/sub/new.txt', 'new\n')
    put('saved/gone@v1', 'back\n')
    const b = (name: string | null, d = w): FileBackup => ({ name, dir: d })
    const files = await rewindFiles(
      makeRunner(() => process.env),
      new Map([['a.txt', b('a@v1')], ['same.txt', b('same@v1')], ['sub/new.txt', b(null, join(w, 'sub'))], ['gone.txt', b('gone@v1')], ['lost.txt', b('lost@v1')], ['never.txt', b(null)]]),
      join(dir, 'saved'),
      w,
    )
    expect(files.map((f) => [f.rel, f.change, f.add, f.del, !!f.missing])).toEqual([
      ['a.txt', 'changed', 1, 2, false],
      ['gone.txt', 'recreated', 1, 0, false],
      ['lost.txt', 'changed', 0, 0, true],
      ['sub/new.txt', 'deleted', 0, 1, false],
    ])
  })

  it('finds the copies beside the projects folder and keeps its records', () => {
    expect(backupDir('/c/projects/-work-acme/s1.jsonl', 's1')).toBe(join('/c', 'file-history', 's1'))
    const file = join(dir, 'home/rewinds.json')
    const rec = { id: 'r1', at: 5, uuid: 'u1', mode: 'code' as const, files: ['/work/acme/a.ts'] }
    new RewindStore(file).add(rec)
    expect(new RewindStore(file).list()).toEqual([rec])
  })
})
