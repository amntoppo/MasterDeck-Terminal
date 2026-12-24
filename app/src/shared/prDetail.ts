import { safeRef, type PrRef } from './prWatch'

/**
 * A PR in depth, for Session details → GitHub (#103): its checks, the latest review of each
 * reviewer, unresolved review threads and comments. Read once when its row opens (and again when
 * the PR changes), never kept in AppState.
 */

export type CheckState = 'success' | 'failure' | 'pending' | 'neutral'

export interface PrCheck {
  name: string
  state: CheckState
  url: string | null
  /** Branch protection asks for it. */
  required?: true
  /** When it finished (ms). */
  at?: number
}
export interface PrReview {
  author: string
  /** APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED */
  state: string
  at: number | null
  url: string | null
}
export interface PrThread {
  path: string
  author: string
  text: string
  url: string | null
  /** GraphQL id (`PRRT_…`): what a session replies to and resolves it by. */
  id?: string
  line?: number | null
}
export interface PrComment {
  author: string
  at: number | null
  text: string
  url: string | null
}
/** The PR itself, for Visualize's GitHub bar (#197). */
export interface PrFacts {
  number: number
  title: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  draft: boolean
  author: string
  base: string
  head: string
  /** MERGEABLE, CONFLICTING, UNKNOWN (GitHub is still working it out). */
  mergeable: string
  /** CLEAN, BLOCKED, BEHIND, ... */
  mergeState: string
  decision: string | null
  createdAt: number | null
  updatedAt: number | null
  mergedAt: number | null
  mergedBy: string | null
  closedAt: number | null
  additions: number
  deletions: number
  files: number
  commits: number
  /** Commits its base has and it does not; null: not known (its base is gone). */
  behind: number | null
  /** Who was asked for a review and has not given it: people, and teams by name. */
  requested: string[]
}
export interface PrDetail {
  checks: PrCheck[]
  reviews: PrReview[]
  threads: PrThread[]
  comments: PrComment[]
  /** Absent from a Mac older than #197, as `outdated`. */
  pr?: PrFacts
  /** Unresolved threads whose code changed since. */
  outdated?: PrThread[]
  /** The account it was read as: the one the session posts as. */
  viewer?: string
}

export const TEXT_MAX = 300

// ponytail: windows of the newest 100 checks, 50 reviews, 100 threads and 50 comments; page if a PR outgrows them.
// Never put the word for a GraphQL write in here: ghcache would take the read for one.
const fields = (n: number) =>
  'number title state isDraft baseRefName headRefName mergeable mergeStateStatus reviewDecision createdAt updatedAt mergedAt closedAt additions deletions changedFiles author{login} mergedBy{login} ' +
  // The PR's own ref: the head branch of a fork is not in this repository.
  `allCommits:commits{totalCount} baseRef{compare(headRef:"refs/pull/${n}/head"){behindBy}} ` +
  'reviewRequests(first:20){nodes{requestedReviewer{__typename ... on User{login} ... on Bot{login} ... on Mannequin{login} ... on Team{name}}}} ' +
  `commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{__typename ... on CheckRun{name status conclusion detailsUrl completedAt isRequired(pullRequestNumber:${n})} ... on StatusContext{context state targetUrl createdAt isRequired(pullRequestNumber:${n})}}}}}}} ` +
  'reviews(last:50){nodes{state submittedAt url author{login}}} ' +
  'reviewThreads(last:100){nodes{id line isResolved isOutdated path comments(last:1){nodes{body url author{login}}}}} ' +
  'comments(last:50){nodes{createdAt body url author{login}}}'

export function prDetailQuery(ref: PrRef): string {
  if (!safeRef(ref)) throw new Error('unsafe PR reference')
  return `query{viewer{login} repository(owner:"${ref.owner}",name:"${ref.repo}"){pullRequest(number:${ref.number}){${fields(ref.number)}}}}`
}

type J = Record<string, unknown>
const o = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {})
const nodes = (v: unknown): J[] => (Array.isArray(o(v).nodes) ? (o(v).nodes as unknown[]).map(o) : [])
const s = (v: unknown): string => (typeof v === 'string' ? v : '')
const login = (v: unknown): string => s(o(v).login) || 'ghost'
const time = (v: unknown): number | null => {
  const t = Date.parse(s(v))
  return Number.isFinite(t) ? t : null
}
const link = (v: unknown): string | null => (/^https:\/\//.test(s(v)) ? s(v) : null)

/** One line of at most TEXT_MAX characters, with control and direction characters taken out. */
export function clipLine(t: string, max = TEXT_MAX): string {
  // eslint-disable-next-line no-control-regex
  const flat = t.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

const extra = (n: J, at: number | null): Pick<PrCheck, 'required' | 'at'> => ({ ...(n.isRequired === true ? { required: true as const } : {}), ...(at !== null ? { at } : {}) })

function checkRun(n: J): PrCheck {
  const status = s(n.status)
  const c = s(n.conclusion)
  const state: CheckState =
    status !== 'COMPLETED'
      ? 'pending'
      : c === 'SUCCESS'
        ? 'success'
        : c === 'NEUTRAL' || c === 'SKIPPED' || c === 'STALE'
          ? 'neutral'
          : 'failure'
  return { name: s(n.name) || 'check', state, url: link(n.detailsUrl), ...extra(n, state === 'pending' ? null : time(n.completedAt)) }
}

function statusContext(n: J): PrCheck {
  const st = s(n.state)
  const state: CheckState = st === 'SUCCESS' ? 'success' : st === 'PENDING' || st === 'EXPECTED' ? 'pending' : 'failure'
  return { name: s(n.context) || 'status', state, url: link(n.targetUrl), ...extra(n, state === 'pending' ? null : time(n.createdAt)) }
}

const CHECK_ORDER: CheckState[] = ['failure', 'pending', 'success', 'neutral']

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function prFacts(p: J): PrFacts | null {
  if (typeof p.number !== 'number') return null
  const state = s(p.state)
  const behind = o(o(p.baseRef).compare).behindBy
  return {
    number: p.number,
    title: clipLine(s(p.title)),
    state: state === 'MERGED' || state === 'CLOSED' ? state : 'OPEN',
    draft: p.isDraft === true,
    author: login(p.author),
    base: s(p.baseRefName),
    head: s(p.headRefName),
    mergeable: s(p.mergeable) || 'UNKNOWN',
    mergeState: s(p.mergeStateStatus) || 'UNKNOWN',
    decision: s(p.reviewDecision) || null,
    createdAt: time(p.createdAt),
    updatedAt: time(p.updatedAt),
    mergedAt: time(p.mergedAt),
    mergedBy: s(o(p.mergedBy).login) || null,
    closedAt: time(p.closedAt),
    additions: count(p.additions),
    deletions: count(p.deletions),
    files: count(p.changedFiles),
    commits: count(o(p.allCommits).totalCount),
    behind: typeof behind === 'number' ? behind : null,
    requested: nodes(p.reviewRequests).map((r) => s(o(r.requestedReviewer).login) || s(o(r.requestedReviewer).name)).filter(Boolean),
  }
}

/** The answer to `prDetailQuery`; null when it holds no PR (gone, no access, not JSON). */
export function parsePrDetail(text: string): PrDetail | null {
  let pr: J
  let viewer = ''
  try {
    const data = o(o(JSON.parse(text)).data)
    pr = o(o(data.repository).pullRequest)
    viewer = s(o(data.viewer).login)
  } catch {
    return null
  }
  if (!Object.keys(pr).length) return null
  const commit = o(nodes(pr.commits)[0]?.commit)
  const checks = nodes(o(o(commit.statusCheckRollup).contexts))
    .map((n) => (n.__typename === 'StatusContext' ? statusContext(n) : checkRun(n)))
    .sort((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state) || a.name.localeCompare(b.name))
  // The latest review of each reviewer (GitHub lists them oldest first); a lone COMMENTED after a
  // decision does not hide that decision.
  const byAuthor = new Map<string, PrReview>()
  for (const r of nodes(pr.reviews)) {
    const review = { author: login(r.author), state: s(r.state), at: time(r.submittedAt), url: link(r.url) }
    if (!review.state || review.state === 'PENDING') continue
    const had = byAuthor.get(review.author)
    if (had && review.state === 'COMMENTED' && had.state !== 'COMMENTED') continue
    byAuthor.set(review.author, review)
  }
  const reviews = [...byAuthor.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  const open = nodes(pr.reviewThreads).filter((t) => t.isResolved !== true)
  const thread = (t: J): PrThread => {
    const c = nodes(t.comments)[0] ?? {}
    return { path: s(t.path), author: login(c.author), text: clipLine(s(c.body)), url: link(c.url), ...(s(t.id) ? { id: s(t.id), line: typeof t.line === 'number' ? t.line : null } : {}) }
  }
  const threads = open.filter((t) => t.isOutdated !== true).map(thread).reverse()
  const outdated = open.filter((t) => t.isOutdated === true).map(thread).reverse()
  const comments = nodes(pr.comments)
    .map((c) => ({ author: login(c.author), at: time(c.createdAt), text: clipLine(s(c.body)), url: link(c.url) }))
    .reverse()
  const facts = prFacts(pr)
  return { checks, reviews, threads, comments, outdated, ...(facts ? { pr: facts } : {}), ...(viewer ? { viewer } : {}) }
}

export function checkCounts(checks: PrCheck[]): { passed: number; failed: number; pending: number } {
  return {
    passed: checks.filter((c) => c.state === 'success' || c.state === 'neutral').length,
    failed: checks.filter((c) => c.state === 'failure').length,
    pending: checks.filter((c) => c.state === 'pending').length,
  }
}

/** What one PR's line shows, as Session details reads it from prLive and the snapshot. */
export interface PrStatusLine {
  done: boolean
  ci: 'success' | 'failure' | 'pending' | null
  threads: number
  review: string | null
}

export type PrWorst = 'ci-failing' | 'changes' | 'threads' | 'ci-running' | 'ok' | 'done' | null

/** The worst of the open PRs, for the collapsed Pull requests row; 'done' when every PR ended. */
export function worstPrStatus(rows: PrStatusLine[]): PrWorst {
  if (!rows.length) return null
  const open = rows.filter((r) => !r.done)
  if (!open.length) return 'done'
  if (open.some((r) => r.ci === 'failure')) return 'ci-failing'
  if (open.some((r) => r.review === 'CHANGES_REQUESTED')) return 'changes'
  if (open.some((r) => r.threads > 0)) return 'threads'
  if (open.some((r) => r.ci === 'pending')) return 'ci-running'
  return 'ok'
}
