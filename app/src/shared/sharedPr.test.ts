import { describe, expect, it } from 'vitest'
import {
  applySharedOp, byPr, samePr, EMPTY_SHARED, parseSharedPrs, pruneShared, sharedAll, sharedBrief, sharedBriefs, sharedMessage, sharedOn, sharedPrUrl, sharedPrUrls,
  SHARED_MEMBERS_MAX, SHARED_PER_SESSION_MAX, type SharedPrFile, type SharedPrOp,
} from './sharedPr'

const URL = 'https://github.com/acme/web/pull/12'
const live = new Set(['a', 'b', 'c', 'd'])
function run(ops: SharedPrOp[], file: SharedPrFile = EMPTY_SHARED): SharedPrFile {
  let f = file
  for (const op of ops) {
    const r = applySharedOp(f, op, live, 1000)
    if (!r.ok) throw new Error(r.message)
    f = r.file
  }
  return f
}

describe('sharedPrUrl', () => {
  it('takes a link (any tab of it) or owner/repo#n', () => {
    expect(sharedPrUrl(URL)).toBe(URL)
    expect(sharedPrUrl(`${URL}/files?x=1`)).toBe(URL)
    expect(sharedPrUrl('github.com/acme/web/pull/12/')).toBe(URL)
    expect(sharedPrUrl(' acme/web#12 ')).toBe(URL)
    // GitHub ignores the case of owner and repository: one PR, one key.
    expect(sharedPrUrl('https://github.com/Acme/Web/pull/12')).toBe(URL)
    expect(sharedPrUrl('ACME/web#12')).toBe(URL)
  })
  it('refuses anything else', () => {
    for (const bad of ['', '12', 'https://github.com/acme/web/issues/12', 'https://evil.com/acme/web/pull/12', 'acme/web#0', '../x/y#1', 'https://github.com/acme/web/pull/12 && rm'])
      expect(sharedPrUrl(bad)).toBeNull()
  })
})

describe('applySharedOp', () => {
  it('makes a main session and contributors, and tells each', () => {
    const f = run([
      { op: 'join', key: 'a', url: URL, role: 'main', tell: true },
      { op: 'join', key: 'b', url: 'acme/web#12', role: 'contributor', tell: true },
    ])
    expect(f.prs).toHaveLength(1)
    expect(f.prs[0]).toMatchObject({ url: URL, owner: 'acme', repo: 'web', number: 12, main: 'a', contributors: ['b'] })
    expect(f.outbox.map((o) => `${o.key} ${o.kind}`)).toEqual(['a role', 'b role'])
  })

  it('a new main session turns the old one into a contributor and tells everyone', () => {
    const f = run([
      { op: 'join', key: 'a', url: URL, role: 'main' },
      { op: 'join', key: 'b', url: URL, role: 'contributor' },
      { op: 'join', key: 'c', url: URL, role: 'contributor' },
      { op: 'join', key: 'b', url: URL, role: 'main', tell: true },
    ])
    expect(f.prs[0].main).toBe('b')
    expect(f.prs[0].contributors.sort()).toEqual(['a', 'c'])
    expect(f.outbox.map((o) => o.key).sort()).toEqual(['a', 'b', 'c'])
  })

  it('a session can be on several shared PRs in different repositories, with a role on each', () => {
    const api = 'https://github.com/acme/api/pull/3'
    const f = run([
      { op: 'join', key: 'a', url: URL, role: 'main', tell: true },
      { op: 'join', key: 'a', url: api, role: 'contributor', tell: true },
      { op: 'join', key: 'b', url: api, role: 'main' },
    ])
    expect(sharedAll(f.prs, 'a').map((o) => `${o.pr.repo} ${o.role}`)).toEqual(['web main', 'api contributor'])
    expect(sharedOn(f.prs, 'a', api)?.role).toBe('contributor')
    expect(f.outbox).toEqual([
      { key: 'a', url: URL, kind: 'role' },
      { key: 'a', url: api, kind: 'role' },
    ])
  })

  it('leave with a PR leaves that one; without, every one', () => {
    const api = 'https://github.com/acme/api/pull/3'
    const two = run([
      { op: 'join', key: 'a', url: URL, role: 'main' },
      { op: 'join', key: 'a', url: api, role: 'main', tell: true },
    ])
    const one = run([{ op: 'leave', key: 'a', url: 'acme/web#12', tell: true }], two)
    expect(one.prs.map((p) => p.url)).toEqual([api])
    expect(one.outbox).toEqual([{ key: 'a', url: api, kind: 'role' }, { key: 'a', url: URL, kind: 'left' }])
    expect(run([{ op: 'leave', key: 'a' }], two).prs).toEqual([])
    expect(applySharedOp(two, { op: 'leave', key: 'a', url: 'nope' }, live, 0).ok).toBe(false)
  })

  it('tell with a PR queues that one; without, every one', () => {
    const api = 'https://github.com/acme/api/pull/3'
    const two = run([
      { op: 'join', key: 'a', url: URL, role: 'main' },
      { op: 'join', key: 'a', url: api, role: 'contributor' },
    ])
    expect(run([{ op: 'tell', key: 'a', url: api }], two).outbox).toEqual([{ key: 'a', url: api, kind: 'role' }])
    expect(run([{ op: 'tell', key: 'a' }], two).outbox.map((o) => o.url)).toEqual([URL, api])
    expect(applySharedOp(two, { op: 'tell', key: 'b', url: api }, live, 0).ok).toBe(false)
  })

  it(`a session is on ${SHARED_PER_SESSION_MAX} shared PRs at most`, () => {
    const ops: SharedPrOp[] = Array.from({ length: SHARED_PER_SESSION_MAX }, (_, i) => ({ op: 'join', key: 'a', url: `acme/r${i}#1`, role: 'main' }))
    const f = run(ops)
    expect(applySharedOp(f, { op: 'join', key: 'a', url: 'acme/more#1', role: 'main' }, live, 0).ok).toBe(false)
    // A role change on a PR it is on still works.
    expect(applySharedOp(f, { op: 'join', key: 'a', url: 'acme/r0#1', role: 'contributor' }, live, 0).ok).toBe(true)
  })

  it('leaving drops an emptied PR and any message still waiting', () => {
    const f = run([
      { op: 'join', key: 'a', url: URL, role: 'main', tell: true },
      { op: 'leave', key: 'a' },
    ])
    expect(f.prs).toEqual([])
    expect(f.outbox).toEqual([])
    const told = run([{ op: 'join', key: 'a', url: URL, role: 'main' }, { op: 'leave', key: 'a', tell: true }])
    expect(told.outbox).toEqual([{ key: 'a', url: URL, kind: 'left' }])
  })

  it('tell queues the role again, once', () => {
    const f = run([{ op: 'join', key: 'a', url: URL, role: 'main' }, { op: 'tell', key: 'a' }, { op: 'tell', key: 'a' }])
    expect(f.outbox).toEqual([{ key: 'a', url: URL, kind: 'role' }])
  })

  it('refuses a session that is not running, a bad link, and too many sessions', () => {
    expect(applySharedOp(EMPTY_SHARED, { op: 'join', key: 'zz', url: URL, role: 'main' }, live, 0).ok).toBe(false)
    expect(applySharedOp(EMPTY_SHARED, { op: 'join', key: 'a', url: 'nope', role: 'main' }, live, 0).ok).toBe(false)
    expect(applySharedOp(EMPTY_SHARED, { op: 'join', key: 'a', url: URL, role: 'boss' } as never, live, 0).ok).toBe(false)
    expect(applySharedOp(EMPTY_SHARED, null as never, live, 0).ok).toBe(false)
    const many = new Set(Array.from({ length: SHARED_MEMBERS_MAX + 1 }, (_, i) => `k${i}`))
    let f = EMPTY_SHARED
    for (let i = 0; i < SHARED_MEMBERS_MAX; i++) {
      const r = applySharedOp(f, { op: 'join', key: `k${i}`, url: URL, role: 'contributor' }, many, 0)
      if (!r.ok) throw new Error(r.message)
      f = r.file
    }
    expect(applySharedOp(f, { op: 'join', key: `k${SHARED_MEMBERS_MAX}`, url: URL, role: 'contributor' }, many, 0).ok).toBe(false)
  })

  it('the same role again changes nothing', () => {
    const f = run([{ op: 'join', key: 'a', url: URL, role: 'main' }])
    const r = applySharedOp(f, { op: 'join', key: 'a', url: URL, role: 'main', tell: true }, live, 0)
    expect(r.ok && r.file).toBe(f)
  })
})

describe('parseSharedPrs', () => {
  it('keeps valid entries only, and a session once per PR (on several PRs is fine)', () => {
    const f = parseSharedPrs({
      prs: [
        { url: URL, main: 'a', contributors: ['b', 'a', 7, 'b'] },
        { url: 'https://github.com/acme/api/pull/3', main: 'b', contributors: ['c'] },
        { url: 'not a pr', main: 'd' },
        { url: URL, main: 'd' },
      ],
      outbox: [{ key: 'a', url: URL, kind: 'role' }, { key: 'a', url: URL, kind: 'shout' }],
    })
    expect(f.prs).toEqual([
      { url: URL, owner: 'acme', repo: 'web', number: 12, main: 'a', contributors: ['b'], createdAt: 0 },
      { url: 'https://github.com/acme/api/pull/3', owner: 'acme', repo: 'api', number: 3, main: 'b', contributors: ['c'], createdAt: 0 },
    ])
    expect(f.outbox).toEqual([{ key: 'a', url: URL, kind: 'role' }])
    expect(parseSharedPrs('x')).toEqual(EMPTY_SHARED)
  })
})

describe('pruneShared', () => {
  const f = run([
    { op: 'join', key: 'a', url: URL, role: 'main', tell: true },
    { op: 'join', key: 'b', url: URL, role: 'contributor' },
    { op: 'join', key: 'c', url: 'https://github.com/acme/api/pull/3', role: 'main' },
  ])
  it('drops sessions no longer listed and their messages', () => {
    const next = pruneShared(f, new Set(['b', 'c']), () => 'OPEN')!
    expect(next.prs[0]).toMatchObject({ main: null, contributors: ['b'] })
    expect(next.outbox).toEqual([])
  })
  it('ends merged and closed PRs', () => {
    const next = pruneShared(f, live, (u) => (u === URL ? 'MERGED' : null))!
    expect(next.prs.map((p) => p.url)).toEqual(['https://github.com/acme/api/pull/3'])
  })
  it('null when nothing changed', () => {
    expect(pruneShared(f, live, () => 'OPEN')).toBeNull()
  })
})

describe('sharedPrUrls', () => {
  const f = run([
    { op: 'join', key: 'a', url: URL, role: 'main' },
    { op: 'join', key: 'b', url: URL, role: 'contributor' },
  ])
  it('a session leading two shared PRs has both', () => {
    const g = run([{ op: 'join', key: 'a', url: 'acme/api#3', role: 'main' }], f)
    expect(sharedPrUrls([], 'a', g.prs)).toEqual([URL, 'https://github.com/acme/api/pull/3'])
  })
  it('a shared PR is its main session alone', () => {
    expect(sharedPrUrls([], 'a', f.prs)).toEqual([URL])
    expect(sharedPrUrls([URL, 'https://github.com/acme/web/pull/9'], 'b', f.prs)).toEqual(['https://github.com/acme/web/pull/9'])
    expect(sharedPrUrls([URL], 'z', f.prs)).toEqual([])
  })
  it('a main session that ended owns nothing: the PR stays where it was', () => {
    expect(sharedPrUrls([URL], 'b', f.prs, (k) => k !== 'a')).toEqual([URL])
  })
  it('matches a PR whatever the case of its owner and repository', () => {
    expect(sharedPrUrls(['https://github.com/Acme/Web/pull/12'], 'b', f.prs)).toEqual([])
    expect(sharedPrUrls(['https://github.com/Acme/Web/pull/12'], 'a', f.prs)).toEqual(['https://github.com/Acme/Web/pull/12'])
  })
  it('with no main session, the PR stays where it was', () => {
    const g = run([{ op: 'join', key: 'b', url: URL, role: 'contributor' }])
    expect(sharedPrUrls([URL], 'b', g.prs)).toEqual([URL])
  })
})

describe('sharedBrief and sharedMessage', () => {
  const f = run([
    { op: 'join', key: 'a', url: URL, role: 'main' },
    { op: 'join', key: 'b', url: URL, role: 'contributor' },
  ])
  const ctx = { name: (k: string) => ({ a: 'auth-fix', b: 'tests' })[k] ?? null, branch: 'feat/auth', log: '/home/x/shared-prs/acme__web__12.md' }
  it('tells the main session it alone handles review comments', () => {
    const t = sharedBrief(f.prs[0], 'main', 'a', ctx)
    expect(t).toContain('main session for acme/web#12')
    expect(t).toContain('tests')
    expect(t).toContain('You alone handle its review comments')
    expect(t).toContain('origin/feat/auth')
    expect(t).toContain(ctx.log)
  })
  it('tells a contributor where to push, what never to do, and where to log', () => {
    const t = sharedBrief(f.prs[0], 'contributor', 'b', ctx)
    expect(t).toContain('Its main session is auth-fix')
    expect(t).toContain('git push origin HEAD:feat/auth')
    expect(t).toContain('Never force-push, and never open a new PR')
    expect(t).toContain('Do not reply to or resolve review comments')
    expect(t).toContain(ctx.log)
  })
  it('names how to find the branch when it is not known', () => {
    expect(sharedBrief(f.prs[0], 'contributor', 'b', { ...ctx, branch: null })).toContain('gh pr view 12 --repo acme/web --json headRefName')
  })
  it('messages are MasterDeck messages, never a slash command', () => {
    const brief = sharedBrief(f.prs[0], 'main', 'a', ctx)
    const one = sharedMessage([{ kind: 'role', brief }])
    const both = sharedMessage([{ kind: 'left', pr: { owner: 'acme', repo: 'api', number: 3 } }, { kind: 'role', brief }])
    for (const m of [one, both]) expect(m.startsWith('[MasterDeck ')).toBe(true)
    expect(one).toBe(`[MasterDeck shared PR] ${brief}`)
    // Everything waiting goes in one message, never two pastes in one turn.
    expect(both).toContain('no longer part of the shared PR acme/api#3')
    expect(both.indexOf('acme/api#3')).toBeLessThan(both.indexOf(brief))
    expect(both.match(/\[MasterDeck/g)).toHaveLength(1)
    expect(sharedOn(f.prs, 'b', URL)?.role).toBe('contributor')
  })
  it('sharedBriefs: one brief as it is; two or more with the line that keeps them apart', () => {
    expect(sharedBriefs([])).toBeNull()
    expect(sharedBriefs(['x'])).toBe('x')
    const t = sharedBriefs(['x', 'y'])!
    expect(t).toContain('You are on 2 shared PRs')
    expect(t).toContain('its own worktree on its own branch')
    expect(t.endsWith('x\n\ny')).toBe(true)
  })
})

describe('samePr and byPr', () => {
  it('find a PR keyed in another case', () => {
    expect(samePr('https://github.com/Acme/Web/pull/12', URL)).toBe(true)
    expect(samePr('https://github.com/acme/web/pull/13', URL)).toBe(false)
    expect(byPr({ 'https://github.com/Acme/Web/pull/12': 'MERGED' }, URL)).toBe('MERGED')
    expect(byPr({}, URL)).toBeUndefined()
  })
})
