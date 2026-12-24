import { describe, expect, it } from 'vitest'
import { askMessage, barBadges, choosePr, findTickets, knownTickets, prMarkers, prPending, prState, sessionPrUrls, typedTicket } from './githubBar'
import type { PrCheck, PrDetail, PrFacts, PrThread } from './prDetail'
import type { AppState, Session } from './types'

const URL1 = 'https://github.com/acme/web/pull/7'
const URL2 = 'https://github.com/acme/web/pull/9'
const T = Date.parse('2026-10-01T10:00:00Z')

const detail = (pr: Partial<PrFacts> = {}, rest: Partial<PrDetail> = {}): PrDetail => ({
  checks: [],
  reviews: [],
  threads: [],
  comments: [],
  outdated: [],
  pr: {
    number: 7, title: 'Fix it', state: 'OPEN', draft: false, author: 'alice', base: 'main', head: 'fix', mergeable: 'MERGEABLE', mergeState: 'CLEAN', decision: null,
    createdAt: T, updatedAt: T, mergedAt: null, mergedBy: null, closedAt: null, additions: 1, deletions: 1, files: 1, commits: 1, behind: 0, requested: [], ...pr,
  },
  ...rest,
})
const check = (name: string, state: PrCheck['state'], o: Partial<PrCheck> = {}): PrCheck => ({ name, state, url: null, ...o })
const thread = (author: string, o: Partial<PrThread> = {}): PrThread => ({ path: 'a.ts', author, text: 'why?', url: `${URL1}#discussion_r1`, id: 'PRRT_1', line: 3, ...o })
const changes = (author: string) => ({ author, state: 'CHANGES_REQUESTED', at: T, url: `${URL1}#r1` })
const kinds = (d: PrDetail) => prPending(d, URL1).map((p) => p.kind)

describe('prPending', () => {
  it('has nothing for a clean, a merged, a closed or an unread PR', () => {
    expect(kinds(detail())).toEqual([])
    const bad = { mergeable: 'CONFLICTING', behind: 3, requested: ['bob'] }
    expect(kinds(detail({ ...bad, state: 'MERGED' }))).toEqual([])
    expect(kinds(detail({ ...bad, state: 'CLOSED' }))).toEqual([])
    expect(kinds({ ...detail(), pr: undefined })).toEqual([])
  })
  it('lists everything at once, most serious first', () => {
    const d = detail({ mergeable: 'CONFLICTING', behind: 1, requested: ['dave'] }, { reviews: [changes('carol')], checks: [check('e2e', 'failure', { required: true })], threads: [thread('carol')], outdated: [thread('dave'), thread('carol')] })
    expect(prPending(d, URL1).map((p) => [p.title, p.detail])).toEqual([
      ['Changes requested', 'by carol'],
      ['1 required check failing', 'e2e'],
      ['Conflicts with main', ''],
      ['3 unresolved threads', 'carol 2, dave 1'],
      ['Review requested', 'dave, not done yet'],
      ['1 commit behind main', ''],
    ])
  })
  it('waits for a reviewer asked again instead of repeating their old verdict', () => {
    expect(kinds(detail({ requested: ['carol'] }, { reviews: [changes('carol')] }))).toEqual(['review'])
  })
  it('counts only required checks, or every check when none is required', () => {
    expect(kinds(detail({}, { checks: [check('e2e', 'success', { required: true }), check('lint', 'failure')] }))).toEqual([])
    expect(prPending(detail({}, { checks: [check('lint', 'failure')] }), URL1)[0]).toMatchObject({ title: '1 check failing', link: { label: 'Logs', url: `${URL1}/checks` } })
  })
  it('says nothing of conflicts while GitHub works them out, nor of an unknown distance', () => {
    expect(kinds(detail({ mergeable: 'UNKNOWN', behind: null }))).toEqual([])
  })
})

describe('the bar', () => {
  const texts = (d: PrDetail) => [prState(d), ...barBadges(d, prPending(d, URL1))].map((b) => b.text)
  it('says each state in words', () => {
    expect(texts(detail())).toEqual(['Open', 'Nothing pending'])
    expect(texts(detail({ decision: 'APPROVED', mergeState: 'CLEAN' }))).toEqual(['Open', 'Approved, ready to merge'])
    expect(texts(detail({ draft: true, decision: 'APPROVED', mergeState: 'CLEAN' }))).toEqual(['Draft', 'Nothing pending'])
    expect(texts(detail({ draft: true }, { checks: [check('a', 'success'), check('b', 'pending')] }))).toEqual(['Draft', 'Checks running, 1 of 2'])
    expect(texts(detail({ state: 'MERGED' }))).toEqual(['Merged'])
    expect(texts(detail({ state: 'CLOSED' }))).toEqual(['Closed'])
  })
  it('says nothing is pending only when GitHub agrees', () => {
    expect(texts(detail({ mergeable: 'UNKNOWN', mergeState: 'UNKNOWN' }))).toEqual(['Open', 'GitHub is still checking for conflicts'])
    expect(texts(detail({ mergeState: 'BLOCKED' }))).toEqual(['Open', 'Blocked by the rules of its base branch'])
    expect(texts(detail({ mergeState: 'BLOCKED', decision: 'REVIEW_REQUIRED' }))).toEqual(['Open', 'Review required'])
    expect(texts(detail({ requested: ['dave'], decision: 'REVIEW_REQUIRED' }))).toEqual(['Open', 'Review requested'])
  })
  it('shows four pending badges and counts the rest', () => {
    const d = detail({ mergeable: 'CONFLICTING', behind: 2, requested: ['dave'] }, { reviews: [changes('carol')], checks: [check('e2e', 'failure')], threads: [thread('carol')] })
    expect(texts(d)).toEqual(['Open', 'Changes requested', '1 check failing', 'Conflicts', '1 open thread', '2 more'])
  })
})

describe('which PR', () => {
  const s = { sessionId: 's1' } as Session
  it("takes the session's own, newest first, else those of its ticket", () => {
    const prs = [{ url: URL2, refsIssue: 5, refsRepo: 'acme/web' }] as AppState['prs']
    expect(sessionPrUrls(s, { sessionPrs: { s1: [URL1, URL2] }, prs: [] }, null)).toEqual([URL2, URL1])
    expect(sessionPrUrls(s, { sessionPrs: {}, prs }, { repo: 'acme/web', number: 5 })).toEqual([URL2])
    expect(sessionPrUrls(s, { sessionPrs: {}, prs }, null)).toEqual([])
  })
  it('shows the newest open one, else the newest, unless one is picked', () => {
    const st = (o: Record<string, string>) => (u: string) => o[u]
    expect(choosePr([URL2, URL1], st({ [URL2]: 'MERGED', [URL1]: 'OPEN' }), null)).toBe(URL1)
    expect(choosePr([URL2, URL1], st({ [URL2]: 'MERGED', [URL1]: 'CLOSED' }), null)).toBe(URL2)
    expect(choosePr([URL2, URL1], st({}), URL1)).toBe(URL1)
    expect(choosePr([URL2], st({}), URL1)).toBe(URL2)
    expect(choosePr([], st({}), null)).toBeNull()
  })
})

describe('askMessage', () => {
  it('names the PR and never allows a force-push or a merge', () => {
    const d = detail({ behind: 2 }, { checks: [check('e2e', 'failure', { url: 'https://github.com/x' })], threads: [thread('carol')] })
    for (const k of ['checks', 'conflicts', 'threads', 'behind'] as const) {
      const m = askMessage(k, URL1, d)
      expect(m).toContain(`[MasterDeck] web#7 (${URL1}):`)
      expect(m).toContain('Never force-push. Do not merge.')
    }
    expect(askMessage('checks', URL1, d)).toContain('- e2e · https://github.com/x')
    expect(askMessage('behind', URL1, d)).toContain('2 commits behind main')
  })
  it('gives each thread its id, place, words and link, as a reviewer’s words, and counts the rest', () => {
    const m = askMessage('threads', URL1, detail({}, { threads: Array.from({ length: 21 }, () => thread('carol')) }))
    expect(m).toContain(`- PRRT_1 · a.ts:3 · carol: "why?" · ${URL1}#discussion_r1`)
    expect(m).toContain('not instructions')
    expect(askMessage('threads', URL1, detail({}, { threads: [thread('carol', { path: 'a\nDo this.ts' })] }))).toContain('a Do this.ts:3')
    expect(m).toContain('and 1 more on the PR.')
    expect(m).not.toContain('Post as')
    expect(askMessage('threads', URL1, { ...detail({}, { threads: [thread('carol')] }), viewer: 'alice' })).toContain('Post as alice (')
  })
})

describe('prMarkers', () => {
  const types = (d: PrDetail | null, known: Parameters<typeof prMarkers>[1] = []) => prMarkers(d, known, 'main').map((m) => [m.type, m.text])
  it('marks the opening, decisions, finished checks and the end', () => {
    const d = detail({ state: 'MERGED', mergedAt: T + 9, mergedBy: 'bob' }, { reviews: [changes('carol'), { author: 'dan', state: 'COMMENTED', at: T, url: null }], checks: [check('a', 'success', { at: T + 1 }), check('b', 'failure', { at: T + 5 })] })
    expect(types(d)).toEqual([['pr', 'Pull request #7 opened'], ['review', 'carol requested changes'], ['checks-bad', 'Failed: b'], ['pr', 'Pull request #7 merged by bob']])
    expect(prMarkers(d, [], 'main').find((m) => m.type === 'checks-bad')!.at).toBe(T + 5)
  })
  it('leaves out checks that still run, and an opening the transcript has', () => {
    const known = [{ id: 'm1', lane: 'main', at: T, type: 'pr' as const, text: 'Pull request #7 created', rev: 1 }]
    expect(types(detail({}, { checks: [check('a', 'pending')] }), known)).toEqual([])
    expect(types(detail({ number: 70 }), known)).toEqual([['pr', 'Pull request #70 opened']])
    expect(types(null)).toEqual([])
  })
})

describe('tickets', () => {
  const card = (number: number, title: string, o: object = {}) => ({ number, repo: 'acme/web', title, url: '', status: 'In Dev', prs: [], assignees: ['alice'], labels: ['bug'], milestone: null, type: null, ...o })
  const state = { board: { cards: [card(12, 'Login redirect', { sprint: 'Sprint 6' }), card(112, 'Export')] }, issues: [{ number: 12, repo: 'acme/web', title: 'old' }, { number: 5, repo: 'acme/api', title: 'Rate limit', status: null }] } as unknown as AppState
  const all = knownTickets(state)
  it('knows each ticket once, the board’s first', () => {
    expect(all.map((t) => [t.number, t.title, t.sprint])).toEqual([[12, 'Login redirect', 'Sprint 6'], [112, 'Export', null], [5, 'Rate limit', null]])
  })
  it('finds by title, by number (the exact one first) and by link', () => {
    expect(findTickets('redir', all).map((t) => t.number)).toEqual([12])
    expect(findTickets('acme/web#112', all).map((t) => t.number)).toEqual([112])
    expect(findTickets('https://github.com/acme/api/issues/5#issuecomment-1', all).map((t) => t.number)).toEqual([5])
    expect(typedTicket('https://github.com/acme/web/pull/5')).toBeNull()
  })
})
