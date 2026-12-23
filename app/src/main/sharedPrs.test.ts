import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOG_TAIL_BYTES, SharedPrStore } from './sharedPrs'

const URL = 'https://github.com/acme/web/pull/12'
const live = new Set(['a', 'b'])
function make(dir = mkdtempSync(join(tmpdir(), 'spr-'))) {
  const s = new SharedPrStore(join(dir, 'shared-prs.json'), join(dir, 'shared-prs'))
  s.load()
  return { s, dir }
}

describe('SharedPrStore', () => {
  it('saves a change atomically, reads it back, and starts the work log once', () => {
    const { s, dir } = make()
    let changes = 0
    s.onChange(() => changes++)
    expect(s.act({ op: 'join', key: 'a', url: URL, role: 'main', tell: true }, live).ok).toBe(true)
    expect(s.act({ op: 'join', key: 'b', url: URL, role: 'contributor' }, live).ok).toBe(true)
    expect(changes).toBe(2)
    expect(readdirSync(dir).sort()).toEqual(['shared-prs', 'shared-prs.json'])
    const log = join(dir, 'shared-prs', 'acme__web__12.md')
    expect(readFileSync(log, 'utf8')).toContain('# Shared PR acme/web#12')
    appendFileSync(log, '- 2026-12-14 tests: abc123 adds the redirect tests\n')
    // A second join never rewrites a log a session already added to.
    s.act({ op: 'join', key: 'a', url: URL, role: 'contributor' }, live)
    expect(readFileSync(log, 'utf8')).toContain('abc123')
    const again = make(dir).s
    expect(again.of('b').map((o) => o.role)).toEqual(['contributor'])
    expect(again.views()[0]).toMatchObject({ url: URL, untold: ['a'], log })
  })

  it('a message typed in leaves the outbox', () => {
    const { s } = make()
    s.act({ op: 'join', key: 'a', url: URL, role: 'main', tell: true }, live)
    s.sent(s.outbox()[0])
    expect(s.outbox()).toEqual([])
  })

  it('reads the end of a long log from a whole line', () => {
    const { s, dir } = make()
    s.act({ op: 'join', key: 'a', url: URL, role: 'main' }, live)
    const log = join(dir, 'shared-prs', 'acme__web__12.md')
    const line = `- ${'x'.repeat(70)}\n`
    appendFileSync(log, line.repeat(Math.ceil((LOG_TAIL_BYTES * 2) / line.length)))
    const r = s.readLog(URL)
    expect(r.ok && r.cut).toBe(true)
    expect(r.ok && r.text.startsWith('- x')).toBe(true)
    expect(s.readLog('https://github.com/acme/web/pull/99').ok).toBe(false)
  })

  it('an unreadable file is moved aside and the store starts empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spr-'))
    writeFileSync(join(dir, 'shared-prs.json'), '{nope')
    const { s } = make(dir)
    expect(s.list()).toEqual([])
    expect(readdirSync(dir).some((n) => n.startsWith('shared-prs.corrupt-'))).toBe(true)
    expect(existsSync(join(dir, 'shared-prs.json'))).toBe(false)
  })

  it('prunes sessions no longer listed and merged PRs', () => {
    const { s } = make()
    s.act({ op: 'join', key: 'a', url: URL, role: 'main' }, live)
    s.prune(new Set(['a']), () => 'MERGED')
    expect(s.list()).toEqual([])
  })
})
