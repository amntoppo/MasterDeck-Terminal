import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Sources } from './sources'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'md-polling-'))
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

type Call = { file: string; args: string[] }

function make(answer: (c: Call) => { code: number; stdout: string; stderr: string } | Promise<{ code: number; stdout: string; stderr: string }> = () => ({ code: 1, stdout: '', stderr: 'no' })) {
  const p = (n: string) => join(dir, n)
  const paths = { libDir: dir, bundledTee: p('tee'), installedTee: p('tee2'), home: dir, statsDir: p('stats'), claudeSettings: p('settings.json'), projectsDir: p('projects'), ledger: p('ledger'), masterWorkspace: dir, python: 'python3', babysitState: p('bs'), ticketLinks: p('links.json'), bundledSkills: p('skills'), skillsDir: p('skills2'), config: p('config.json') }
  const calls: Call[] = []
  const run = async (file: string, args: string[]) => {
    calls.push({ file, args })
    return answer({ file, args })
  }
  const src = new Sources(paths as never, run as never, {} as never, () => {})
  const priv = src as unknown as Record<string, any>
  const git = () => calls.filter((c) => c.file === 'git')
  return { src, priv, calls, git, paths }
}

const session = (id: string, cwd: string) => ({ sessionId: id, key: id.slice(0, 8), name: id, cwd, state: 'working', kind: 'background' })

describe('the open tabs\' details', () => {
  it('asks git for the tab in front at every pass, for the other open tabs every 30 s', async () => {
    const { src, priv, git } = make(() => ({ code: 0, stdout: '', stderr: '' }))
    mkdirSync(join(dir, 'a'))
    mkdirSync(join(dir, 'b'))
    priv.rawSessions = [session('aaaaaaaa-1', join(dir, 'a')), session('bbbbbbbb-1', join(dir, 'b'))]
    priv.visible = new Set(['aaaaaaaa-1', 'bbbbbbbb-1'])
    priv.focused = 'aaaaaaaa-1'
    const dirsAsked = () => git().filter((c) => c.args[0] === 'status').length
    await priv.pollDetails()
    expect(dirsAsked()).toBe(2) // the first pass reads both
    await priv.pollDetails()
    await priv.pollDetails()
    expect(dirsAsked()).toBe(4) // only the one in front since
    priv.gitAt['bbbbbbbb-1'] = Date.now() - 31_000
    await priv.pollDetails()
    expect(dirsAsked()).toBe(6)
    src.stop()
  })

  it('reads a status line file again only when it changed', async () => {
    const { src, priv, paths } = make()
    mkdirSync(paths.statsDir)
    const file = join(paths.statsDir, 'aaaaaaaa-1.json')
    writeFileSync(file, JSON.stringify({ cost: { total_cost_usd: 1 }, workspace: { current_dir: dir } }) + '\n')
    priv.rawSessions = [session('aaaaaaaa-1', dir)]
    priv.visible = new Set(['aaaaaaaa-1'])
    await priv.pollDetails()
    const first = priv.stats['aaaaaaaa-1']
    await priv.pollDetails()
    expect(priv.stats['aaaaaaaa-1']).toBe(first) // the same parsed object: no second read
    writeFileSync(file, JSON.stringify({ cost: { total_cost_usd: 2 }, workspace: { current_dir: dir } }) + '\n')
    utimesSync(file, new Date(), new Date(Date.now() + 5_000))
    await priv.pollDetails()
    expect(priv.stats['aaaaaaaa-1']).not.toBe(first)
    src.stop()
  })
})

describe('the session list', () => {
  it('is not asked again while an answer is still out', async () => {
    let release: () => void = () => {}
    const { src, priv, calls } = make(
      () => new Promise((r) => (release = () => r({ code: 0, stdout: '[]', stderr: '' }))),
    )
    const agents = () => calls.filter((c) => c.args[0] === 'agents').length
    const first = priv.pollAgents()
    void priv.pollAgents()
    void priv.pollAgents()
    expect(agents()).toBe(1)
    release()
    await first
    void priv.pollAgents()
    expect(agents()).toBe(2)
    release()
    src.stop()
  })

  it('refreshAgents answers with a read that started after the call', async () => {
    const releases: Array<() => void> = []
    const { src, priv, calls } = make(
      () => new Promise((r) => releases.push(() => r({ code: 0, stdout: '[]', stderr: '' }))),
    )
    const agents = () => calls.filter((c) => c.args[0] === 'agents').length
    void priv.pollAgents()
    let done = 0
    const a = src.refreshAgents().then(() => done++)
    const b = src.refreshAgents().then(() => done++)
    expect(agents()).toBe(1)
    releases[0]()
    await new Promise((r) => setTimeout(r, 10))
    // The read that was out is in; the callers still wait for the one started after them.
    expect(done).toBe(0)
    expect(agents()).toBe(2)
    releases[1]()
    await Promise.all([a, b])
    expect(done).toBe(2)
    expect(agents()).toBe(2)
    src.stop()
  })
})

describe('the ledger\'s timer', () => {
  it('reads the file only when it changed, or after a minute', () => {
    const { src, priv, paths } = make()
    writeFileSync(paths.ledger, JSON.stringify({ proposals: [] }))
    const read = vi.spyOn(priv, 'readLedger')
    priv.pollLedger()
    expect(read).toHaveBeenCalledTimes(1)
    priv.pollLedger()
    priv.pollLedger()
    expect(read).toHaveBeenCalledTimes(1)
    writeFileSync(paths.ledger, JSON.stringify({ proposals: [], more: true }))
    priv.pollLedger()
    expect(read).toHaveBeenCalledTimes(2)
    priv.ledgerSeen.at = Date.now() - 61_000
    priv.pollLedger()
    expect(read).toHaveBeenCalledTimes(3)
    src.stop()
  })
})

describe('a waiting session\'s screen', () => {
  it('is read at the first passes, then every 20 s while the session writes nothing', async () => {
    const { src, priv } = make()
    const s = { ...session('aaaaaaaa-1', dir), state: 'needs-input', bgId: 'aaaaaaaa' }
    priv.lastSessions = [s]
    const read = vi.spyOn(src, 'readMenu').mockResolvedValue(null)
    for (let i = 0; i < 6; i++) await src.pollMenus()
    expect(read).toHaveBeenCalledTimes(3)
    priv.menuReads.get(s.key).at = Date.now() - 21_000
    await src.pollMenus()
    expect(read).toHaveBeenCalledTimes(4)
    // The session wrote: its screen may have changed, so the eager reads start again.
    priv.lastWrite[s.sessionId] = 123
    for (let i = 0; i < 6; i++) await src.pollMenus()
    expect(read).toHaveBeenCalledTimes(7)
    // After an answer the screen is read now, whatever was read before.
    await src.pollMenus(true)
    expect(read).toHaveBeenCalledTimes(8)
    src.stop()
  })
})

describe('quiet mode', () => {
  it('keeps the session list at 3 s, reads the details every 30 s, and those at once when someone looks again', () => {
    vi.useFakeTimers()
    const { src, priv } = make()
    const agents = vi.spyOn(priv, 'pollAgents').mockResolvedValue(undefined)
    const details = vi.spyOn(priv, 'pollDetails').mockResolvedValue(undefined)
    for (const m of ['refreshGithub', 'pollMenus', 'pollReview', 'scanAllStats', 'pollDeck', 'pollLoops', 'writeTicketContext', 'readLedger', 'pollLedger', 'loadConfig']) if (priv[m]) vi.spyOn(priv, m).mockImplementation(() => undefined as never)
    src.start()
    agents.mockClear()
    details.mockClear()
    vi.advanceTimersByTime(30_000)
    expect(agents).toHaveBeenCalledTimes(10)
    expect(details).toHaveBeenCalledTimes(10)
    src.setQuiet(true)
    agents.mockClear()
    details.mockClear()
    vi.advanceTimersByTime(60_000)
    expect(agents).toHaveBeenCalledTimes(20)
    expect(details).toHaveBeenCalledTimes(2)
    src.setQuiet(false)
    expect(agents).toHaveBeenCalledTimes(20)
    expect(details).toHaveBeenCalledTimes(3)
    src.stop()
  })
})

describe('a poll that read nothing new', () => {
  it('gives no new state, until something changed or 12 s passed', async () => {
    vi.useFakeTimers()
    let out = '[]'
    const { src, priv } = make(() => ({ code: 0, stdout: out, stderr: '' }))
    const emit = vi.spyOn(priv, 'emit').mockImplementation(() => undefined)
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(1)
    await priv.pollAgents()
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(1)
    out = JSON.stringify([{ id: 'aaaaaaaa', sessionId: 'aaaaaaaa-1111-4111-8111-111111111111', cwd: dir, kind: 'background', name: 'a', state: 'idle', startedAt: 1 }])
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(2)
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(12_000)
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(3)
    await priv.pollDetails()
    await priv.pollDetails()
    expect(emit).toHaveBeenCalledTimes(4)
    // What the owner reads for each state counts too.
    src.idleSig = () => 'a mod started'
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(5)
    src.stop()
  })

  it('a read after a failed one is news, also with the same answer', async () => {
    let fail = false
    const { src, priv } = make(() => (fail ? { code: 1, stdout: '', stderr: 'timed out' } : { code: 0, stdout: '[]', stderr: '' }))
    const emit = vi.spyOn(priv, 'emit').mockImplementation(() => undefined)
    await priv.pollAgents()
    fail = true
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(2)
    fail = false
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(3)
    await priv.pollAgents()
    expect(emit).toHaveBeenCalledTimes(3)
    src.stop()
  })
})
