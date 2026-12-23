import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CliResult, PrLive, Session } from '@shared/types'
import type { GhRunner } from './ghc'
import { parseConfig } from '@shared/appConfig'
import { PrWatch, prStates, prStatesFor, type PrWatchDeps } from './prWatch'

const SID = '55555555-5555-4555-8555-555555555555'
const url = (n: number) => `https://github.com/acme/web/pull/${n}`
const sess = (state: Session['state'] = 'idle'): Session => ({ key: 'k1', sessionId: SID, name: 's', kind: 'background', bgId: 'k1', pid: 1, cwd: '/w', state, rawState: state, startedAt: 0, issue: null })
const live = (createdAt: number): PrLive => ({ number: 1, title: 't', url: '', state: 'OPEN', reviewDecision: null, ci: null, reviewCheck: null, buildCi: null, isDraft: false, createdAt, mergedAt: null, lastCommentAt: null })
const NOW = Date.parse('2026-10-03T10:30:00Z')
const tick = () => new Promise((r) => setTimeout(r, 0))

/** GitHub as a function of the query: `pr(i, heavy)` gives each aliased PR's fields; `viewer()` the login. Counts calls. */
function fakeGh(pr: (i: number, heavy: boolean) => object | null, viewer: () => string | null = () => 'me') {
  const calls: { heavy: boolean; n: number; ttl?: number }[] = []
  const gh: GhRunner = async (args, opts) => {
    const q = args.find((a) => a.startsWith('query='))!.slice(6)
    const n = (q.match(/ p\d+: /g) ?? []).length
    const heavy = q.includes('reviewThreads')
    calls.push({ heavy, n, ttl: opts?.ttl })
    const data: Record<string, unknown> = { viewer: viewer() ? { login: viewer() } : null }
    for (let i = 0; i < n; i++) data[`p${i}`] = pr(i, heavy) ? { pullRequest: pr(i, heavy) } : null
    return { code: 0, stdout: JSON.stringify({ data }), stderr: '' }
  }
  return { gh, calls }
}
const lightPr = { state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', baseRefName: 'dev', updatedAt: '2026-10-03T10:00:00Z', createdAt: '2026-10-03T10:25:00Z', author: { login: 'me' } }
const thread = (id: number, body: string) => ({ isResolved: false, comments: { nodes: [{ databaseId: id, updatedAt: 'u1', author: { login: 'bob' }, body }] } })
const withThreads = (...ts: object[]) => ({ ...lightPr, reviewThreads: { nodes: ts }, reviews: { nodes: [] }, comments: { nodes: [] } })
const withThread = (body: string) => withThreads(thread(1, body))

/** A watch past its first run (pr-watch.json there); `firstRun` starts with none. */
function make(gh: GhRunner, file = join(mkdtempSync(join(tmpdir(), 'pw-')), 'pr-watch.json'), firstRun = false, extra: Partial<PrWatchDeps> = {}) {
  const sent: string[] = []
  const deps: PrWatchDeps = { gh, paused: () => false, send: async (_s, t): Promise<CliResult> => (sent.push(t), { ok: true, message: 'sent' }), onChange: () => {}, ...extra }
  if (!firstRun && !existsSync(file)) writeFileSync(file, '{}')
  const w = new PrWatch(file, deps)
  w.load(NOW)
  return { w, sent, file, deps }
}
const one = (createdAt: number, n = 1) => ({ sessions: [sess()], sessionPrs: { [SID]: [url(n)] }, prLive: { [url(n)]: live(createdAt) } })

describe('PrWatch', () => {
  it('a shared PR: a watch a contributor started moves to the main session, and stays there', () => {
    const SID2 = '66666666-6666-4666-8666-666666666666'
    const { gh } = fakeGh(() => lightPr)
    const { w } = make(gh)
    const contributor = sess()
    const main: Session = { ...sess(), key: 'k2', bgId: 'k2', sessionId: SID2 }
    w.sync({ sessions: [contributor, main], sessionPrs: { [SID]: [url(1)] }, prLive: { [url(1)]: live(NOW - 60_000) } }, () => true, NOW)
    expect(w.info([contributor, main]).map((i) => i.sessionId)).toEqual([SID])
    w.sync({ sessions: [contributor, main], sessionPrs: { [SID2]: [url(1)] }, prLive: { [url(1)]: live(NOW - 60_000) } }, () => true, NOW, undefined, (u) => (u === url(1) ? 'k2' : null))
    expect(w.info([contributor, main]).map((i) => i.sessionId)).toEqual([SID2])
    // It is read as the main session's account from then on.
    const { w: w3 } = make(gh)
    w3.sync({ sessions: [{ ...contributor, account: 'bob-work' }, main], sessionPrs: { [SID]: [url(1)] }, prLive: { [url(1)]: live(NOW - 60_000) } }, () => true, NOW)
    w3.sync({ sessions: [contributor, { ...main, account: 'alice' }], sessionPrs: {}, prLive: {} }, () => true, NOW, undefined, () => 'k2')
    expect((w3 as unknown as { list: { account?: string }[] }).list[0].account).toBe('alice')
    // A main session that is not running does not take it.
    const { w: w2 } = make(gh)
    w2.sync({ sessions: [contributor, { ...main, state: 'done' }], sessionPrs: { [SID]: [url(1)] }, prLive: { [url(1)]: live(NOW - 60_000) } }, () => true, NOW, undefined, () => 'k2')
    expect(w2.info([contributor]).map((i) => i.sessionId)).toEqual([SID])
  })
  it('a session that gains an account after its watch began: the watch moves to that account', async () => {
    const SID2 = '66666666-6666-4666-8666-666666666666'
    const mine = (who: string) => fakeGh((_i, heavy) => (heavy ? { ...withThreads(), author: { login: who } } : { ...lightPr, author: { login: who } }), () => who)
    const a = mine('me')
    const b = mine('bob-work')
    const { w } = make(a.gh, undefined, false, { ghFor: (acct) => (acct === 'bob-work' ? b.gh : a.gh) })
    const st = { sessionPrs: { [SID2]: [url(2)] }, prLive: { [url(2)]: live(NOW - 60_000) } }
    const bob: Session = { ...sess(), key: 'k2', bgId: 'k2', sessionId: SID2 }
    w.sync({ ...st, sessions: [bob] }, () => true, NOW)
    w.sync({ ...st, sessions: [{ ...bob, account: 'bob-work' }] }, () => true, NOW)
    await w.poll(NOW)
    expect(a.calls).toEqual([])
    expect(w.info([bob]).map((i) => i.id)).toEqual([`pr:${url(2)}`])
  })
  it('a rate limit on one account skips only that account; the others are read and saved', async () => {
    const SID2 = '66666666-6666-4666-8666-666666666666'
    const a = fakeGh((_i, heavy) => (heavy ? withThreads() : lightPr))
    const limited: GhRunner = async () => ({ code: 1, stdout: '', stderr: 'API rate limit exceeded' })
    const b = fakeGh((_i, heavy) => (heavy ? withThreads() : lightPr), () => 'me')
    const { w, deps } = make(limited, undefined, false, { ghFor: (acct) => (acct === 'bob-work' ? b.gh : limited), paused: (o) => !!o && o.includes('rate limit') })
    void a
    const bob: Session = { ...sess(), key: 'k2', bgId: 'k2', sessionId: SID2, account: 'bob-work' }
    const alice: Session = { ...sess(), account: 'alice' }
    w.sync({ sessions: [alice, bob], sessionPrs: { [SID]: [url(1)], [SID2]: [url(2)] }, prLive: { [url(1)]: live(NOW - 60_000), [url(2)]: live(NOW - 60_000) } }, () => true, NOW)
    await w.poll(NOW)
    expect(b.calls.map((c) => c.heavy)).toEqual([false, true])
    expect(deps.paused()).toBe(false)
  })
  it('a runner that errors (not ready) is no data: the watch stays, no misses', async () => {
    const down: GhRunner = async () => ({ code: 1, stdout: '', stderr: 'not ready' })
    const { w } = make(down)
    w.sync(one(NOW - 60_000), () => true, NOW)
    for (let i = 0; i < 4; i++) await w.poll(NOW + i * 60_000)
    expect(w.info([sess()]).map((i) => i.id)).toEqual([`pr:${url(1)}`])
    expect((w as unknown as { list: { misses?: number }[] }).list[0].misses).toBeUndefined()
  })
  it("reads each account's PRs with its own runner, so each one's viewer is its own author", async () => {
    const SID2 = '66666666-6666-4666-8666-666666666666'
    const mine = (who: string) => fakeGh((_i, heavy) => (heavy ? { ...withThreads(), author: { login: who } } : { ...lightPr, author: { login: who } }), () => who)
    const a = mine('me')
    const b = mine('bob-work')
    const { w } = make(a.gh, undefined, false, { ghFor: (acct) => (acct === 'bob-work' ? b.gh : a.gh) })
    const bob: Session = { ...sess(), key: 'k2', bgId: 'k2', sessionId: SID2, account: 'bob-work' }
    const sessions = [sess(), bob]
    w.sync({ sessions, sessionPrs: { [SID]: [url(1)], [SID2]: [url(2)] }, prLive: { [url(1)]: live(NOW - 60_000), [url(2)]: live(NOW - 60_000) } }, () => true, NOW)
    await w.poll(NOW)
    expect(a.calls.map((c) => [c.heavy, c.n])).toEqual([[false, 1], [true, 1]])
    expect(b.calls.map((c) => [c.heavy, c.n])).toEqual([[false, 1], [true, 1]])
    // Read with the wrong account, bob's PR would have another author than the viewer and its watch would end.
    expect(w.info(sessions).map((i) => i.id).sort()).toEqual([`pr:${url(1)}`, `pr:${url(2)}`])
  })
  it('watches a new PR of a session, tells it about a new thread once its turn is over, and not again', async () => {
    const { gh } = fakeGh((_i, heavy) => (heavy ? withThread('rename x') : lightPr))
    const { w, sent, file } = make(gh)
    w.sync(one(NOW - 60_000), () => true, NOW)
    expect(w.info([sess()])).toMatchObject([{ id: `pr:${url(1)}`, sessionId: SID, description: 'PR watch · web#1' }])
    await w.poll(NOW)
    // What it found is listed for Details, and kept in memory only.
    expect(w.events(`pr:${url(1)}`)).toEqual([{ at: NOW, kind: 'thread', by: 'bob', text: 'rename x' }])
    expect((await import('node:fs')).readFileSync(file, 'utf8')).not.toContain('"log"')
    w.deliver([sess('working')], NOW)
    expect(sent).toEqual([])
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatch(/web#1: 1 new review thread\.[^]*: "rename x"/)
    await w.poll(NOW + 60_000)
    w.deliver([sess()], NOW + 60_000)
    await tick()
    expect(sent).toHaveLength(1)
  })
  it('first run (no pr-watch.json): what PRs already have is recorded silently, only later items go', async () => {
    let body = 'old'
    const { gh } = fakeGh((_i, heavy) => (heavy ? withThreads(thread(1, 'old'), ...(body === 'new' ? [thread(2, 'new')] : [])) : { ...lightPr, updatedAt: body }))
    const { w, sent } = make(gh, undefined, true)
    w.sync({ sessions: [sess()], sessionPrs: { [SID]: [url(1), url(2)] }, prLive: { [url(1)]: live(NOW - 60_000), [url(2)]: live(NOW - 86_400_000) } }, () => true, NOW)
    await w.poll(NOW)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual([])
    body = 'new'
    await w.poll(NOW + 60_000)
    w.deliver([sess()], NOW + 60_000)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('"new"')
    expect(sent[0]).not.toContain('"old"')
    // Past the first run's window a new PR is watched as usual.
    w.sync({ sessions: [sess()], sessionPrs: { [SID]: [url(3)] }, prLive: { [url(3)]: live(NOW + 59 * 60_000) } }, () => true, NOW + 60 * 60_000)
    body = 'newer'
    await w.poll(NOW + 60 * 60_000)
    w.deliver([sess()], NOW + 60 * 60_000)
    await tick()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('web#3')
  })
  it('baselines an old PR: one summary of what is there, never the items themselves, never again', async () => {
    const { gh } = fakeGh((_i, heavy) => (heavy ? withThread('old') : lightPr))
    const { w, sent } = make(gh)
    w.sync(one(NOW - 86_400_000), () => true, NOW)
    await w.poll(NOW)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('web#1: already has 1 unresolved review thread and 0 PR comments')
    expect(sent[0]).not.toContain('"old"')
    await w.poll(NOW + 11 * 60_000)
    w.deliver([sess()], NOW + 11 * 60_000)
    await tick()
    expect(sent).toHaveLength(1)
    // Nothing on it: no summary at all.
    const quiet = make(fakeGh((_i, heavy) => (heavy ? withThreads() : lightPr)).gh)
    quiet.w.sync(one(NOW - 86_400_000), () => true, NOW)
    await quiet.w.poll(NOW)
    quiet.w.deliver([sess()], NOW)
    await tick()
    expect(quiet.sent).toEqual([])
  })
  it('without a viewer login: delivers nothing and leaves seen alone (no silent baseline)', async () => {
    let viewer: string | null = null
    const { gh } = fakeGh((_i, heavy) => (heavy ? withThread('rename x') : lightPr), () => viewer)
    const { w, sent } = make(gh)
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    await w.poll(NOW + 11 * 60_000)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual([])
    expect(w.watched().size).toBe(1)
    viewer = 'me'
    await w.poll(NOW + 12 * 60_000)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('"rename x"')
    // An old PR read without a viewer is not baselined to nothing (which would flood it later).
    viewer = null
    const old = make(gh)
    old.w.sync(one(NOW - 86_400_000, 2), () => true, NOW)
    await old.w.poll(NOW)
    viewer = 'me'
    await old.w.poll(NOW + 60_000)
    old.w.deliver([sess()], NOW)
    await tick()
    expect(old.sent).toHaveLength(1)
    expect(old.sent[0]).toContain('already has 1 unresolved review thread')
    expect(old.sent[0]).not.toContain('new review thread')
  })
  it("same account (#158): a review by the watch's account reaches the session, its own reply does not", async () => {
    const mine = (id: number, body: string, at = 'u1') => ({ isResolved: false, comments: { nodes: [{ databaseId: id, updatedAt: at, author: { login: 'me' }, body }] } })
    let threads = [mine(1, 'Bug: target drops itemId')]
    let reviews: object[] = [{ databaseId: 7, state: 'COMMENTED', submittedAt: 's', author: { login: 'me' }, body: 'Two findings' }]
    const { gh } = fakeGh((_i, heavy) => (heavy ? { ...withThreads(...threads), reviews: { nodes: reviews } } : lightPr))
    const wrote = new Set<string>()
    const asked: string[] = []
    const { w, sent, file } = make(gh, undefined, false, { ownPost: (key) => (asked.push(key), (body) => wrote.has(body)) })
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    expect(asked).toEqual(['k1'])
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatch(/1 new review thread\.[^]*: "Bug: target drops itemId"/)
    expect(sent[0]).toContain('me: "Two findings"')
    // The session replies on the thread: the reply is its own, so nothing goes back to it.
    wrote.add('Fixed in abc.')
    threads = [mine(2, 'Fixed in abc.')]
    await w.poll(NOW + 11 * 60_000)
    w.deliver([sess()], NOW + 11 * 60_000)
    await tick()
    expect(sent).toHaveLength(1)
    // Recorded as its own: after a restart, with the transcript no help, it is still not news.
    const again = make(gh, file, false, { ownPost: () => (body) => body === 'never' })
    reviews = []
    await again.w.poll(NOW + 22 * 60_000)
    again.w.deliver([sess()], NOW + 22 * 60_000)
    await tick()
    expect(again.sent).toEqual([])
  })
  it('a watch saved before #158: what its account already has on the PR is not news, later items are', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'pw-')), 'pr-watch.json')
    const old = {
      url: url(1), owner: 'acme', repo: 'web', number: 1, sessionKey: 'k1', startedAt: NOW - 86_400_000, baseline: false,
      seen: [], updatedAt: 'old', mergeable: 'MERGEABLE', heavyAt: NOW - 86_400_000, stallAt: null, nudges: 0, pending: [], notes: [], events: 0, lastEventAt: null, ended: false,
    }
    writeFileSync(file, JSON.stringify({ watches: [old], done: [] }))
    const reply = (id: number, body: string) => ({ isResolved: false, comments: { nodes: [{ databaseId: id, updatedAt: 'u1', author: { login: 'me' }, body }] } })
    // Replies built by the shell (never in the transcript as posted) and an old self-review.
    let threads = [reply(1, 'Fixed in 1a2b3c4.')]
    const comments = { nodes: [{ databaseId: 2, updatedAt: 'u', author: { login: 'me' }, body: 'Self-review: fine' }] }
    const { gh } = fakeGh((_i, heavy) => (heavy ? { ...withThreads(...threads), comments } : lightPr))
    const { w, sent } = make(gh, file, false, { ownPost: () => () => false })
    await w.poll(NOW)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual([])
    // A new review by the same account after that is news.
    threads = [reply(1, 'Fixed in 1a2b3c4.'), reply(3, 'typo')]
    await w.poll(NOW + 11 * 60_000)
    w.deliver([sess()], NOW + 11 * 60_000)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatch(/1 new review thread\.[^]*: "typo"/)
  })
  it("without the session's transcript, items by its account are held back and counted for Details", async () => {
    const { gh } = fakeGh((_i, heavy) => (heavy ? { ...withThreads(), comments: { nodes: [{ databaseId: 3, updatedAt: 'u', author: { login: 'me' }, body: 'Please add a test' }] } } : lightPr))
    const { w, sent } = make(gh, undefined, false, { ownPost: () => null })
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual([])
    expect(w.info([sess()])[0]).toMatchObject({ unchecked: 1, okAt: NOW })
  })
  it('a failing read shows its error and when, and clears itself on the next good read', async () => {
    let down = true
    const ok = fakeGh((_i, heavy) => (heavy ? withThread('rename x') : lightPr))
    const gh: GhRunner = async (args, opts) => (down ? { code: 1, stdout: '', stderr: 'error connecting to api.github.com' } : ok.gh(args, opts))
    const { w, sent } = make(gh)
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    expect(w.info([sess()])[0]).toMatchObject({ error: 'error connecting to api.github.com', errorAt: NOW })
    expect(w.info([sess()])[0].okAt).toBeUndefined()
    down = false
    await w.poll(NOW + 60_000)
    const info = w.info([sess()])[0]
    expect(info.error).toBeUndefined()
    expect(info.okAt).toBe(NOW + 60_000)
    w.deliver([sess()], NOW + 60_000)
    await tick()
    expect(sent[0]).toContain('"rename x"')
  })
  it('an answer without a viewer, or without the PR, is a visible failure too', async () => {
    let viewer: string | null = null
    let pr: object | null = lightPr
    const { gh } = fakeGh((_i, heavy) => (pr && heavy ? withThreads() : pr), () => viewer)
    const { w } = make(gh)
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    expect(w.info([sess()])[0].error).toMatch(/no viewer/)
    viewer = 'me'
    pr = null
    await w.poll(NOW + 60_000)
    expect(w.info([sess()])[0].error).toBe('GitHub answered without this PR')
  })
  it('keeps its seen set across a restart: only the new item reaches the session', async () => {
    let threads = [thread(1, 'old thread')]
    const { gh } = fakeGh((_i, heavy) => (heavy ? withThreads(...threads) : lightPr))
    const a = make(gh)
    a.w.sync(one(NOW), () => true, NOW)
    await a.w.poll(NOW)
    a.w.deliver([sess()], NOW)
    await tick()
    expect(a.sent).toHaveLength(1)
    expect(a.sent[0]).toContain('old thread')
    const b = make(gh, a.file)
    threads = [thread(1, 'old thread'), thread(2, 'new thread')]
    await b.w.poll(NOW + 11 * 60_000)
    b.w.deliver([sess()], NOW)
    await tick()
    expect(b.sent).toHaveLength(1)
    expect(b.sent[0]).toMatch(/1 new review thread\.[^]*: "new thread"/)
    expect(b.sent[0]).not.toContain('old thread')
  })
  it('batches: one light query per 50 PRs, heavy only for changed ones, nothing while paused', async () => {
    const { gh, calls } = fakeGh(() => lightPr)
    const { w, deps } = make(gh)
    const urls = Array.from({ length: 60 }, (_, i) => url(i + 1))
    w.sync({ sessions: [sess()], sessionPrs: { [SID]: urls }, prLive: Object.fromEntries(urls.map((u) => [u, live(NOW)])) }, () => true, NOW)
    await w.poll(NOW)
    expect(calls.filter((c) => !c.heavy).map((c) => c.n)).toEqual([50, 10])
    expect(calls.filter((c) => c.heavy).every((c) => c.n <= 10)).toBe(true)
    calls.length = 0
    await w.poll(NOW + 60_000) // nothing changed, heavy not due
    expect(calls.filter((c) => c.heavy)).toEqual([])
    calls.length = 0
    deps.paused = () => true
    await w.poll(NOW + 120_000)
    expect(calls).toEqual([])
  })
  it('a failed heavy read keeps the seen set (no replay next time)', async () => {
    let fail = false
    const ok = fakeGh((_i, heavy) => (heavy ? withThread('x') : { ...lightPr, updatedAt: String(Math.random()) }))
    const gh: GhRunner = async (args, o) => (fail && args.some((a) => a.includes('reviewThreads')) ? { code: 1, stdout: '', stderr: 'HTTP 502' } : ok.gh(args, o))
    const { w, sent } = make(gh)
    w.sync(one(NOW - 86_400_000), () => true, NOW)
    await w.poll(NOW)
    fail = true
    await w.poll(NOW + 60_000)
    fail = false
    await w.poll(NOW + 120_000)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('already has 1 unresolved review thread')
    expect(sent[0]).not.toContain('new review thread')
  })
  it('a failed heavy read is retried next poll even though the light read already saw the change', async () => {
    let fail = false
    let threads: object[] = []
    let updatedAt = 'a'
    const ok = fakeGh((_i, heavy) => (heavy ? withThreads(...threads) : { ...lightPr, updatedAt }))
    const gh: GhRunner = async (args, o) => (fail && args.some((a) => a.includes('reviewThreads')) ? { code: 1, stdout: '', stderr: 'HTTP 502' } : ok.gh(args, o))
    const { w, sent } = make(gh)
    w.sync(one(NOW - 86_400_000), () => true, NOW)
    await w.poll(NOW)
    threads = [thread(5, 'late')]
    updatedAt = 'b'
    fail = true
    await w.poll(NOW + 60_000)
    fail = false
    await w.poll(NOW + 120_000)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('"late"')
  })
  it('ends on merge (after telling the session), and never restarts on a stale OPEN', async () => {
    const { gh } = fakeGh(() => ({ ...lightPr, state: 'MERGED' }))
    const ended: string[] = []
    const { w, sent } = make(gh, undefined, false, { ended: (u) => ended.push(u) })
    const st = one(NOW)
    w.sync(st, () => true, NOW)
    await w.poll(NOW)
    // The session's lane hears of it at once (Sources reads the PR again).
    expect(ended).toEqual([url(1)])
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual(['[MasterDeck PR watch] web#1: merged. The PR watch has ended.'])
    w.sync(st, () => true, NOW)
    expect(w.info([sess()])).toEqual([])
  })
  it('stops from Details and tells the session', async () => {
    const { gh } = fakeGh(() => lightPr)
    const { w, sent } = make(gh)
    w.sync(one(NOW), () => true, NOW)
    expect(w.stop(`pr:${url(1)}`)).toBe(true)
    expect(w.stop(`pr:${url(1)}`)).toBe(false)
    expect(w.events(`pr:${url(1)}`).map((e) => e.kind)).toEqual(['note'])
    expect(w.info([sess()])).toEqual([])
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual(['[MasterDeck PR watch] web#1: stopped from MasterDeck.'])
  })
  it("ends without a word when the PR is not the user's, and when turned off", async () => {
    const { gh } = fakeGh(() => ({ ...lightPr, author: { login: 'someone' } }))
    const { w, sent } = make(gh)
    w.sync(one(NOW), () => true, NOW)
    await w.poll(NOW)
    expect(w.watched().size).toBe(0)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toEqual([])
    const off = make(fakeGh(() => lightPr).gh)
    off.w.sync(one(NOW), () => true, NOW)
    off.w.sync(one(NOW), () => false, NOW)
    expect(off.w.watched().size).toBe(0)
  })
})

describe('PrWatch hardening', () => {
  it('a comment saying "rate limit" in a good answer does not pause GitHub; the PR is processed', async () => {
    const { gh } = fakeGh((_i, heavy) => (heavy ? withThread('we hit the rate limit here') : lightPr))
    const seen: string[] = []
    const { w, sent, deps } = make(gh)
    deps.paused = (o) => (o ? (seen.push(o), /rate limit/i.test(o)) : false)
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    expect(seen.every((o) => !/rate limit/i.test(o))).toBe(true)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('"we hit the rate limit here"')
  })
  it('a rate-limited answer (stderr or GraphQL RATE_LIMITED) does pause', async () => {
    let paused = false
    const gh: GhRunner = async () => ({ code: 0, stdout: JSON.stringify({ data: null, errors: [{ type: 'RATE_LIMITED', message: 'x' }] }), stderr: '' })
    const { w, deps } = make(gh)
    deps.paused = (o) => (o && /rate limit/i.test(o) ? (paused = true) : paused)
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    expect(paused).toBe(true)
  })
  it('review offers step aside only for PRs whose session can take a message now', () => {
    const { w } = make(fakeGh(() => lightPr).gh)
    w.sync(one(NOW), () => true, NOW)
    expect([...w.watched([sess()], () => true)]).toEqual([url(1)])
    expect([...w.watched([sess()], () => false)]).toEqual([])
    expect([...w.watched([], () => true)]).toEqual([])
  })
  it('a session that stays busy gets one bounded message per PR, and the paste is capped', async () => {
    let n = 0
    const many = () => withThreads(...Array.from({ length: n }, (_, i) => thread(i + 1, `thread ${i + 1} ${'x'.repeat(150)}`)))
    const urls = Array.from({ length: 12 }, (_, i) => url(i + 1))
    const { gh } = fakeGh((_i, heavy) => (heavy ? many() : { ...lightPr, updatedAt: String(n) }))
    const { w, sent, file } = make(gh)
    w.sync({ sessions: [sess()], sessionPrs: { [SID]: urls }, prLive: Object.fromEntries(urls.map((u) => [u, live(NOW)])) }, () => true, NOW)
    for (let p = 0; p < 40; p++) {
      n = (p + 1) * 3
      await w.poll(NOW + p * 60_000)
      w.deliver([sess('working')], NOW)
    }
    const { readFileSync } = await import('node:fs')
    expect(readFileSync(file, 'utf8').length).toBeLessThan(400_000)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0].length).toBeLessThanOrEqual(6_500)
    expect(sent[0].match(/web#1: /g)).toHaveLength(1)
    expect(sent[0]).toContain('more')
    expect(sent[0]).toMatch(/\(\d+ more PR updates — check MasterDeck\)/)
    // The rest follows next time.
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(2)
  })
  it('does nothing before load(); a corrupt file is moved aside', async () => {
    const { mkdtempSync: mk, readdirSync, writeFileSync } = await import('node:fs')
    const dir = mk(join(tmpdir(), 'pw-'))
    const file = join(dir, 'pr-watch.json')
    const deps: PrWatchDeps = { gh: fakeGh(() => lightPr).gh, paused: () => false, send: async () => ({ ok: true, message: '' }), onChange: () => {} }
    const w = new PrWatch(file, deps)
    w.sync(one(NOW), () => true, NOW)
    expect(w.watched().size).toBe(0)
    expect(readdirSync(dir)).toEqual([])
    writeFileSync(file, '{not json')
    const err = console.error
    console.error = () => {}
    try {
      w.load()
    } finally {
      console.error = err
    }
    expect(readdirSync(dir).some((f) => /^pr-watch\.corrupt\.\d+\.json$/.test(f))).toBe(true)
    w.sync(one(NOW), () => true, NOW)
    expect(w.watched().size).toBe(1)
  })
})

describe('PrWatch partial answers', () => {
  /** gh exits 1 on a partial error: PR `bad` comes back null with a NOT_FOUND, the others in full. */
  function partialGh(bad: number, body: string) {
    const gh: GhRunner = async (args) => {
      const q = args.find((a) => a.startsWith('query='))!
      const heavy = q.includes('reviewThreads')
      const data: Record<string, unknown> = { viewer: { login: 'me' } }
      for (const m of q.matchAll(/ (p\d+): repository\([^)]*\)\{pullRequest\(number:(\d+)\)/g))
        data[m[1]] = Number(m[2]) === bad ? null : { pullRequest: heavy ? withThread(body) : lightPr }
      const j = { data }
      return { code: 1, stdout: JSON.stringify({ ...j, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve' }] }), stderr: 'gh: Could not resolve to a Repository' }
    }
    return gh
  }
  const three = () => ({ sessions: [sess()], sessionPrs: { [SID]: [url(1), url(2), url(3)] }, prLive: Object.fromEntries([1, 2, 3].map((n) => [url(n), live(NOW - 60_000)])) })
  it('one inaccessible PR does not starve its batch, and a "rate limit" comment does not pause', async () => {
    let paused = false
    const { w, sent, deps } = make(partialGh(2, 'we hit the rate limit here'))
    deps.paused = (o) => (o && /rate limit/i.test(o) ? (paused = true) : paused)
    w.sync(three(), () => true, NOW)
    await w.poll(NOW)
    expect(paused).toBe(false)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('web#1: 1 new review thread')
    expect(sent[0]).toContain('web#3: 1 new review thread')
    expect(sent[0]).not.toContain('web#2')
  })
  it('a PR unreadable three polls running ends with one line', async () => {
    const { w, sent } = make(partialGh(2, 'x'))
    w.sync(three(), () => true, NOW)
    for (let p = 0; p < 3; p++) await w.poll(NOW + p * 60_000)
    expect([...w.watched()].sort()).toEqual([url(1), url(3)])
    w.deliver([sess()], NOW)
    await tick()
    expect(sent[0]).toContain("[MasterDeck PR watch] web#2: MasterDeck can't read this PR any more (3 tries). The PR watch has ended.")
  })
  it('drops what makes no message (a stall past its nudges) instead of retrying an empty send', async () => {
    const stalled = { ...lightPr, reviewThreads: { nodes: [] }, reviews: { nodes: [] }, comments: { nodes: [{ databaseId: 9, updatedAt: '2026-10-03T09:00:00Z', author: { login: 'claude[bot]' }, body: 'Claude is reviewing\n- [ ] step' }] } }
    let calls = 0
    const { gh } = fakeGh((_i, heavy) => (heavy ? stalled : lightPr))
    const { w, file, deps } = make(gh)
    deps.send = async () => (calls++, { ok: true, message: '' })
    w.sync(one(NOW - 60_000), () => true, NOW)
    const { readFileSync, writeFileSync } = await import('node:fs')
    await w.poll(NOW)
    // Saved with its nudges used up: the stall item makes no text.
    const j = JSON.parse(readFileSync(file, 'utf8'))
    j.watches[0].nudges = 3
    writeFileSync(file, JSON.stringify(j))
    const b = make(gh, file)
    b.deps.send = deps.send
    b.w.deliver([sess()], NOW)
    await tick()
    b.w.deliver([sess()], NOW)
    await tick()
    expect(calls).toBe(0)
    expect(b.w.info([sess()])[0].queued).toBe(0)
  })
})

describe('prStates', () => {
  it('one light call per 50 PRs through ghc, cached five minutes', async () => {
    const { gh, calls } = fakeGh(() => ({ ...lightPr, isDraft: true }))
    const urls = Array.from({ length: 51 }, (_, i) => url(i + 1))
    const out = await prStates(gh, [...urls, 'https://example.com/x'])
    expect(calls.map((c) => [c.heavy, c.n, c.ttl])).toEqual([[false, 50, 300], [false, 1, 300]])
    expect(out[url(1)]).toEqual({ state: 'OPEN', isDraft: true })
    expect(Object.keys(out)).toHaveLength(51)
  })
})

describe('prStatesFor', () => {
  it("asks each account's runner about its own PRs only", async () => {
    const cfg = parseConfig({ accounts: [
      { login: 'alice', primary: true, owner: 'acme', issueRepo: 'web', repos: ['acme/web'] },
      { login: 'bob-work', owner: 'globex', issueRepo: 'app', repos: ['globex/app'] },
    ] })
    const asked: Record<string, number> = {}
    const ghFor = (login: string): GhRunner => async (args) => {
      const q = args.find((a) => a.startsWith('query='))!.slice(6)
      const n = (q.match(/ p\d+: /g) ?? []).length
      asked[login] = (asked[login] ?? 0) + n
      const data: Record<string, unknown> = {}
      for (let i = 0; i < n; i++) data[`p${i}`] = { pullRequest: { ...lightPr, author: { login } } }
      return { code: 0, stdout: JSON.stringify({ data }), stderr: '' }
    }
    const got = await prStatesFor(ghFor, cfg, [url(1), 'https://github.com/globex/app/pull/2', url(3)])
    expect(asked).toEqual({ alice: 2, 'bob-work': 1 })
    expect(Object.keys(got).sort()).toEqual([url(1), url(3), 'https://github.com/globex/app/pull/2'].sort())
  })

  it("one account's failing read does not drop the others' answers", async () => {
    const cfg = parseConfig({ accounts: [
      { login: 'alice', primary: true, owner: 'acme', issueRepo: 'web', repos: ['acme/web'] },
      { login: 'bob-work', owner: 'globex', issueRepo: 'app', repos: ['globex/app'] },
    ] })
    let bobThrows = false
    const ghFor = (login: string): GhRunner => async (args) => {
      if (login === 'bob-work' && bobThrows) throw new Error('spawn failed')
      if (login === 'bob-work') return { code: 1, stdout: '', stderr: 'GitHub account bob-work needs to log in again' }
      const q = args.find((a) => a.startsWith('query='))!.slice(6)
      const n = (q.match(/ p\d+: /g) ?? []).length
      const data: Record<string, unknown> = {}
      for (let i = 0; i < n; i++) data[`p${i}`] = { pullRequest: lightPr }
      return { code: 0, stdout: JSON.stringify({ data }), stderr: '' }
    }
    const urls = [url(1), 'https://github.com/globex/app/pull/2']
    expect(Object.keys(await prStatesFor(ghFor, cfg, urls))).toEqual([url(1)])
    bobThrows = true
    expect(Object.keys(await prStatesFor(ghFor, cfg, urls))).toEqual([url(1)])
  })
})

describe('PrWatch: threads the session handles (#177)', () => {
  /** A thread with an id; `by` and `body`: its last comment (another body is another comment, with its own id). */
  const idThread = (id: string, by: string, body: string, resolved = false) => ({
    id, path: 'src/a.ts', line: 3, isResolved: resolved, first: { nodes: [{ url: `https://github.com/acme/web/pull/1#${id}` }] },
    comments: { nodes: [{ databaseId: Number(id.slice(-1)) + 10 * body.length, updatedAt: `u-${by}`, author: { login: by }, body }] },
  })
  /** GitHub whose threads (and updatedAt) the test changes between polls. */
  function liveGh() {
    const pr = { threads: [] as object[], updatedAt: '2026-10-03T10:00:00Z' }
    const { gh } = fakeGh((_i, heavy) => (heavy ? { ...withThreads(...pr.threads), updatedAt: pr.updatedAt } : { ...lightPr, updatedAt: pr.updatedAt }))
    return { gh, pr }
  }
  const replies = new Set<string>()
  const ownPost = () => (body: string) => replies.has(body)
  async function delivered() {
    const g = liveGh()
    g.pr.threads = [idThread('PRRT_1', 'bob', 'rename x'), idThread('PRRT_2', 'bob', 'why not y?'), idThread('PRRT_3', 'bob', 'product call?')]
    const m = make(g.gh, undefined, false, { ownPost })
    m.w.sync(one(NOW - 60_000), () => true, NOW)
    await m.w.poll(NOW)
    m.w.deliver([sess()], NOW)
    await tick()
    return { ...g, ...m }
  }
  it('delivers ids, places and links; outcomes show in Details; one reminder after the turn for threads with no reply', async () => {
    const { w, sent, pr } = await delivered()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('- PRRT_1 · src/a.ts:3 · bob: "rename x" · https://github.com/acme/web/pull/1#PRRT_1')
    expect(sent[0]).toContain('Post as me')
    expect(w.info([sess()])[0].threads?.map((t) => [t.id, t.outcome])).toEqual([['PRRT_1', 'pending'], ['PRRT_2', 'pending'], ['PRRT_3', 'pending']])
    // The session works: resolves 1 (fixed), resolves 2 (no change needed), replies on 3 and leaves it open.
    w.deliver([sess('working')], NOW + 5_000)
    replies.add('Waiting on the owner: which one?')
    pr.threads = [idThread('PRRT_1', 'me', 'Fixed in abc', true), idThread('PRRT_2', 'me', 'Not needed', true), idThread('PRRT_3', 'me', 'Waiting on the owner: which one?')]
    pr.updatedAt = '2026-10-03T10:40:00Z'
    w.deliver([sess()], NOW + 60_000)
    await w.poll(NOW + 61_000)
    expect(w.info([sess()])[0].threads?.map((t) => [t.id, t.outcome])).toEqual([['PRRT_1', 'resolved'], ['PRRT_2', 'resolved'], ['PRRT_3', 'open']])
    // Replied and left open: Needs you, not a reminder.
    expect(w.openThreads()).toMatchObject([{ url: url(1), repo: 'web', number: 1, threads: [{ id: 'PRRT_3' }] }])
    w.deliver([sess()], NOW + 62_000)
    await tick()
    expect(sent).toHaveLength(1)
  })
  it('a thread left without a reply gets one reminder, and only one', async () => {
    const { w, sent, pr } = await delivered()
    w.deliver([sess('working')], NOW + 5_000)
    pr.threads = [idThread('PRRT_1', 'me', 'Fixed', true), idThread('PRRT_2', 'bob', 'why not y?'), idThread('PRRT_3', 'bob', 'product call?')]
    w.deliver([sess()], NOW + 60_000)
    await w.poll(NOW + 61_000)
    w.deliver([sess()], NOW + 62_000)
    await tick()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('web#1: 2 review threads you were sent still have no reply and are not resolved: PRRT_2')
    expect(sent[1]).toContain('PRRT_3')
    expect(sent[1]).not.toContain('PRRT_1 ')
    // Another turn and more reads: never a second reminder.
    w.deliver([sess('working')], NOW + 70_000)
    w.deliver([sess()], NOW + 120_000)
    await w.poll(NOW + 180_000)
    await w.poll(NOW + 30 * 60_000)
    w.deliver([sess()], NOW + 31 * 60_000)
    await tick()
    expect(sent).toHaveLength(2)
    expect(w.info([sess()])[0].threads?.find((t) => t.id === 'PRRT_2')).toMatchObject({ outcome: 'pending', reminded: true })
  })
  it('a reviewer on the same account, fixed without a reply (outdated now): pending and reminded, never "replied"', async () => {
    const g = liveGh()
    g.pr.threads = [idThread('PRRT_1', 'me', 'rename x')]
    const { w, sent } = make(g.gh, undefined, false, { ownPost })
    w.sync(one(NOW - 60_000), () => true, NOW)
    await w.poll(NOW)
    w.deliver([sess()], NOW)
    await tick()
    expect(sent).toHaveLength(1)
    w.deliver([sess('working')], NOW + 5_000)
    g.pr.threads = [{ ...idThread('PRRT_1', 'me', 'rename x'), isOutdated: true }]
    g.pr.updatedAt = '2026-10-03T10:40:00Z'
    w.deliver([sess()], NOW + 60_000)
    await w.poll(NOW + 61_000)
    expect(w.info([sess()])[0].threads?.[0].outcome).toBe('pending')
    expect(w.openThreads()).toEqual([])
    w.deliver([sess()], NOW + 62_000)
    await tick()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('1 review thread you were sent still has no reply')
  })
  it('a shared PR that moved to another main session: no reminder to one that never got the threads', async () => {
    const { w, sent } = await delivered()
    const main: Session = { ...sess(), key: 'k2', bgId: 'k2', sessionId: '66666666-6666-4666-8666-666666666666' }
    w.deliver([sess('working'), main], NOW + 5_000)
    w.sync({ sessions: [sess(), main], sessionPrs: {}, prLive: {} }, () => true, NOW + 6_000, undefined, () => 'k2')
    for (const at of [NOW + 60_000, NOW + 11 * 60_000, NOW + 12 * 60_000]) {
      w.deliver([sess(), main], at)
      await w.poll(at + 1_000)
    }
    w.deliver([sess(), main], NOW + 13 * 60_000)
    await tick()
    expect(sent).toHaveLength(1)
  })
  it('no check while the turn goes on; a turn never seen starting is checked after 10 minutes', async () => {
    const { w, sent } = await delivered()
    // Still idle (the message did not start a turn we saw): not yet.
    w.deliver([sess()], NOW + 60_000)
    await w.poll(NOW + 61_000)
    w.deliver([sess()], NOW + 62_000)
    await tick()
    expect(sent).toHaveLength(1)
    w.deliver([sess()], NOW + 11 * 60_000)
    await w.poll(NOW + 11 * 60_000 + 1)
    w.deliver([sess()], NOW + 11 * 60_000 + 2)
    await tick()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('3 review threads you were sent still have no reply')
  })
  it('a turn that ended with background work running (a Monitor) counts as over', async () => {
    const { w, sent } = await delivered()
    w.deliver([sess('working')], NOW + 5_000)
    w.deliver([{ ...sess('working'), waitingOn: 'monitor: CI' }], NOW + 60_000)
    await w.poll(NOW + 61_000)
    w.deliver([{ ...sess('working'), waitingOn: 'monitor: CI' }], NOW + 62_000)
    await tick()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('still have no reply')
  })
  it('the follow-up and outcomes survive a restart', async () => {
    const { w, file, pr, gh } = await delivered()
    w.deliver([sess('working')], NOW + 5_000)
    const b = make(gh, file, false, { ownPost })
    expect(b.w.info([sess()])[0].threads).toHaveLength(3)
    b.w.deliver([sess()], NOW + 60_000)
    pr.threads = []
    await b.w.poll(NOW + 61_000)
    b.w.deliver([sess()], NOW + 62_000)
    await tick()
    expect(b.sent).toHaveLength(1)
    expect(b.sent[0]).toContain('3 review threads you were sent')
  })
})

describe('PrWatch: watches the user asked for (#182)', () => {
  const ask = (n = 7, o: Partial<Parameters<PrWatch['start']>[0]> = {}) => ({ url: url(n), owner: 'acme', repo: 'web', number: n, tabId: 'prs-1', tabName: 'Team', account: null, title: 'Fix it', head: 'h1', ...o })
  /** The review session's side, recorded. */
  function review(ok = true) {
    const said: string[] = []
    const told: string[] = []
    const rereviews: string[] = []
    const stopped: string[] = []
    const r: NonNullable<PrWatchDeps['review']> = {
      say: (_w, t) => (said.push(t), { ok, message: ok ? 'typed' : 'busy' }),
      rereview: (w) => rereviews.push(w.url),
      notify: (w, kind, head) => told.push(`${kind}:${w.number}${head ? `@${head}` : ''}`),
      stopped: (w) => stopped.push(w.url),
    }
    return { r, said, told, rereviews, stopped }
  }
  // Someone else's PR (bob's), read as "me".
  const bobs = (o: object = {}) => ({ ...lightPr, author: { login: 'bob' }, title: 'Fix it', headRefOid: 'h1', ...o })

  it('one watch per PR: a second start reuses it, and a session’s own watch counts', () => {
    const { w } = make(fakeGh(() => null).gh)
    expect(w.start(ask(), null, NOW)).toMatchObject({ ok: true, message: 'Watching' })
    expect(w.start(ask(), null, NOW)).toMatchObject({ ok: true, reused: true })
    w.sync(one(NOW - 60_000), () => true, NOW)
    expect(w.start(ask(1), null, NOW)).toMatchObject({ reused: true })
    expect(w.rows([sess()]).map((r) => [r.number, r.manual])).toEqual([[7, true], [1, false]])
  })
  it('persists across a restart, with its tab and target', () => {
    const { w, file } = make(fakeGh(() => null).gh)
    w.start(ask(), null, NOW)
    const again = make(fakeGh(() => null).gh, file).w
    expect(again.rows([])).toMatchObject([{ url: url(7), manual: true, tabId: 'prs-1', tabName: 'Team', title: 'Fix it', target: { review: 'prs-1' } }])
  })
  /** One PR's fields for both reads: the light read sees what the full one does. */
  const both = (cur: () => object) => fakeGh((_i, h) => (h ? { reviewThreads: { nodes: [] }, reviews: { nodes: [] }, comments: { nodes: [] }, ...cur() } : cur()))
  it('does not end because the PR is someone else’s, and starts quiet', async () => {
    let cur: object = bobs({ reviewThreads: { nodes: [thread(1, 'old')] } })
    const rv = review()
    const { w } = make(both(() => cur).gh, undefined, false, { review: rv.r })
    w.start(ask(), null, NOW)
    await w.poll(NOW)
    w.deliver([], NOW)
    expect(w.rows([])).toHaveLength(1)
    expect(rv.said).toEqual([])
    cur = bobs({ updatedAt: 'later', reviewThreads: { nodes: [thread(1, 'old'), thread(2, 'new one')] } })
    await w.poll(NOW + 60_000)
    w.deliver([], NOW + 60_000)
    expect(rv.said).toHaveLength(1)
    expect(rv.said[0]).toMatch(/^\[MasterDeck PR watch\] acme\/web#7 "Fix it" has 1 new comment: bob \(on a line\): "new one"/)
  })
  it('no session owns it: the account’s own posts are the review session’s, never news', async () => {
    const mine = { isResolved: false, comments: { nodes: [{ databaseId: 9, updatedAt: 'u', author: { login: 'me' }, body: 'my review note' }] } }
    let cur: object = bobs()
    const rv = review()
    const { w } = make(both(() => cur).gh, undefined, false, { review: rv.r, ownPost: () => () => false })
    w.start(ask(), null, NOW)
    await w.poll(NOW)
    cur = bobs({ updatedAt: 'later', reviewThreads: { nodes: [mine] } })
    await w.poll(NOW + 60_000)
    w.deliver([], NOW + 60_000)
    expect(rv.said).toEqual([])
  })
  it('a busy review session keeps the news for the next try', async () => {
    let cur: object = bobs()
    const rv = review(false)
    const { w } = make(both(() => cur).gh, undefined, false, { review: rv.r })
    w.start(ask(), null, NOW)
    await w.poll(NOW)
    cur = bobs({ updatedAt: 'later', comments: { nodes: [{ databaseId: 3, updatedAt: 'u', author: { login: 'carol' }, body: 'lgtm?' }] } })
    await w.poll(NOW + 60_000)
    w.deliver([], NOW + 60_000)
    w.deliver([], NOW + 61_000)
    expect(rv.said).toHaveLength(2)
    expect((w as unknown as { list: { pending: unknown[] }[] }).list[0].pending).toHaveLength(1)
  })
  it('new commits ask for a review; ready to merge is told once per head; a merge ends it in Needs you', async () => {
    let l: object = bobs()
    const heavy = () => ({ ...l, reviewThreads: { nodes: [] }, reviews: { nodes: [] }, comments: { nodes: [] } })
    const rv = review()
    const { w } = make(fakeGh((_i, h) => (h ? heavy() : l)).gh, undefined, false, { review: rv.r })
    w.start(ask(), null, NOW)
    await w.poll(NOW)
    expect(rv.rereviews).toEqual([])
    l = bobs({ headRefOid: 'h2', updatedAt: 'u2' })
    await w.poll(NOW + 60_000)
    expect(rv.rereviews).toEqual([url(7)])
    const ready = { headRefOid: 'h2', reviewDecision: 'APPROVED', mergeStateStatus: 'CLEAN', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] } }
    l = bobs({ ...ready, updatedAt: 'u2' })
    await w.poll(NOW + 120_000)
    await w.poll(NOW + 180_000)
    expect(rv.told).toEqual(['ready:7@h2'])
    l = bobs({ ...ready, state: 'MERGED', updatedAt: 'u3' })
    await w.poll(NOW + 240_000)
    expect(rv.told).toEqual(['ready:7@h2', 'merged:7'])
    expect(rv.stopped).toEqual([url(7)])
    w.deliver([], NOW + 240_000)
    expect(rv.said).toEqual([])
    expect(w.rows([])).toEqual([])
  })
  it('owned by a session: its news goes there; when the session ends it falls back to the review session', async () => {
    let cur: object = bobs()
    const rv = review()
    const { w, sent } = make(both(() => cur).gh, undefined, false, { review: rv.r })
    w.start(ask(), null, NOW)
    w.sync({ sessions: [sess()], sessionPrs: {}, prLive: {} }, () => false, NOW, (u) => (u === url(7) ? sess() : null))
    expect(w.rows([sess()])[0].target).toEqual({ session: { key: 'k1', name: 's' } })
    // The tab's review session stops reviewing the PR's pushes once a session owns it.
    expect(rv.stopped).toEqual([url(7)])
    // The session's own switch being off does not drop the user's watch.
    expect(w.rows([sess()])).toHaveLength(1)
    await w.poll(NOW)
    cur = bobs({ updatedAt: 'later', comments: { nodes: [{ databaseId: 3, updatedAt: 'u', author: { login: 'carol' }, body: 'please rename' }] } })
    await w.poll(NOW + 60_000)
    w.deliver([sess()], NOW + 60_000)
    await tick()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('web#7: 1 new PR comment: carol: "please rename"')
    w.deliver([sess('done')], NOW + 70_000)
    expect(w.rows([])[0].target).toEqual({ review: 'prs-1' })
  })
  it('stops from the eye (an automatic one is kept stopped), and a new start undoes the stop', () => {
    const rv = review()
    const { w } = make(fakeGh(() => null).gh, undefined, false, { review: rv.r })
    w.sync(one(NOW - 60_000), () => true, NOW)
    expect(w.stop(`pr:${url(1)}`)).toBe(true)
    w.sync(one(NOW - 60_000), () => true, NOW)
    expect(w.info([sess()])).toEqual([])
    expect(w.start(ask(1), null, NOW)).toMatchObject({ ok: true, message: 'Watching' })
    expect(w.rows([sess()]).map((r) => r.manual)).toEqual([true])
    w.stop(`pr:${url(1)}`)
    expect(rv.stopped).toEqual([url(1)])
  })
  it('a closed tab ends the watches it routed to its review session, not those a session owns', () => {
    const { w } = make(fakeGh(() => null).gh)
    w.start(ask(7), null, NOW)
    w.start(ask(8), sess(), NOW)
    w.forgetTab('prs-1')
    expect(w.rows([sess()]).map((r) => [r.number, r.tabId])).toEqual([[8, null]])
  })
})
