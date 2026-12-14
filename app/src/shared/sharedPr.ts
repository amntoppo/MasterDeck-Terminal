import { parsePrUrl } from './prSummary'

/**
 * Shared PRs: several sessions build on one PR. One main session owns it (its review comments,
 * the PR watch's news, its board moves); contributor sessions push commits to its branch and log
 * what they pushed, and never touch its review comments. Keyed by Session.key; a session can be on
 * several shared PRs (any repositories), with a role on each.
 */
export type SharedRole = 'main' | 'contributor'

export interface SharedPr {
  url: string
  owner: string
  repo: string
  number: number
  /** Session.key of the main session, or null while only contributors are on it. */
  main: string | null
  contributors: string[]
  createdAt: number
}

/** A message waiting for its session's next idle moment: its role (built from the PR as it is then), or that it left. */
export interface SharedOutbox {
  key: string
  url: string
  kind: 'role' | 'left'
}

export interface SharedPrFile {
  version: 1
  prs: SharedPr[]
  outbox: SharedOutbox[]
}

export type SharedPrOp =
  | { op: 'join'; key: string; url: string; role: SharedRole; tell?: boolean }
  /** Without `url`: every shared PR the session is on. */
  | { op: 'leave'; key: string; url?: string; tell?: boolean }
  | { op: 'tell'; key: string; url?: string }

/** Sessions on one PR, and shared PRs at once: well past any real use, a bound on the file. */
export const SHARED_MEMBERS_MAX = 12
export const SHARED_PRS_MAX = 50
/** Shared PRs one session can be on at once. */
export const SHARED_PER_SESSION_MAX = 8
const OUTBOX_MAX = 100

export const EMPTY_SHARED: SharedPrFile = { version: 1, prs: [], outbox: [] }

const KEY = /^[A-Za-z0-9._:-]{1,200}$/
const isKey = (k: unknown): k is string => typeof k === 'string' && KEY.test(k)

/**
 * A PR's canonical URL (https://github.com/o/r/pull/n, owner and repository in lower case: GitHub
 * ignores their case, and a link Claude Code recorded may be cased otherwise) from a link (any tab
 * of it) or `o/r#n`; null for anything else. Compare a URL from elsewhere with `samePr`.
 */
export function sharedPrUrl(input: string): string | null {
  const t = input.trim()
  const m =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(t) ?? /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(t)
  if (!m || m[1].startsWith('.') || m[2].startsWith('.') || Number(m[3]) < 1) return null
  return `https://github.com/${m[1].toLowerCase()}/${m[2].toLowerCase()}/pull/${Number(m[3])}`
}

/** Whether a PR URL from elsewhere (sessionPrs, prLive) is this shared PR's. */
export const samePr = (url: string, shared: string): boolean => sharedPrUrl(url) === shared

/** A value keyed by PR URL (prLive), found whatever the key's case. */
export function byPr<T>(map: Record<string, T>, shared: string): T | undefined {
  if (map[shared] !== undefined) return map[shared]
  for (const [k, v] of Object.entries(map)) if (samePr(k, shared)) return v
  return undefined
}

export const sharedLabel = (p: Pick<SharedPr, 'owner' | 'repo' | 'number'>): string => `${p.owner}/${p.repo}#${p.number}`

/** The work log's file name in `<home>/shared-prs/`. */
export const sharedLogName = (p: Pick<SharedPr, 'owner' | 'repo' | 'number'>): string => `${p.owner}__${p.repo}__${p.number}.md`

/** Whatever was on disk, as a valid file (bad entries dropped). */
export function parseSharedPrs(raw: unknown): SharedPrFile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...EMPTY_SHARED, prs: [], outbox: [] }
  const r = raw as { prs?: unknown; outbox?: unknown }
  const prs: SharedPr[] = []
  for (const x of Array.isArray(r.prs) ? r.prs : []) {
    const p = x as Partial<SharedPr>
    const url = typeof p?.url === 'string' ? sharedPrUrl(p.url) : null
    const ref = url ? parsePrUrl(url) : null
    if (!url || !ref || prs.some((q) => q.url === url)) continue
    // A session is on a PR once: main or contributor.
    const seen = new Set<string>()
    const main = isKey(p.main) ? p.main : null
    if (main) seen.add(main)
    const contributors = (Array.isArray(p.contributors) ? p.contributors : []).filter((k): k is string => isKey(k) && !seen.has(k) && !!seen.add(k))
    if (!main && !contributors.length) continue
    prs.push({ url, ...ref, main, contributors: contributors.slice(0, SHARED_MEMBERS_MAX), createdAt: typeof p.createdAt === 'number' ? p.createdAt : 0 })
  }
  const outbox = (Array.isArray(r.outbox) ? r.outbox : [])
    .filter((o): o is SharedOutbox => isKey(o?.key) && typeof o?.url === 'string' && (o.kind === 'role' || o.kind === 'left'))
    .slice(-OUTBOX_MAX)
  return { version: 1, prs: prs.slice(0, SHARED_PRS_MAX), outbox }
}

export interface SharedOn {
  pr: SharedPr
  role: SharedRole
}

/** Every shared PR this session is on, with its role there, in the order they were shared. */
export function sharedAll(prs: SharedPr[], key: string): SharedOn[] {
  const out: SharedOn[] = []
  for (const pr of prs) {
    if (pr.main === key) out.push({ pr, role: 'main' })
    else if (pr.contributors.includes(key)) out.push({ pr, role: 'contributor' })
  }
  return out
}

/** This session's role on one PR, or null. */
export function sharedOn(prs: SharedPr[], key: string, url: string): SharedOn | null {
  return sharedAll(prs, key).find((o) => o.pr.url === url) ?? null
}

const without = (pr: SharedPr, key: string): SharedPr => ({
  ...pr,
  main: pr.main === key ? null : pr.main,
  contributors: pr.contributors.filter((k) => k !== key),
})
const empty = (pr: SharedPr) => !pr.main && !pr.contributors.length
const queue = (outbox: SharedOutbox[], o: SharedOutbox): SharedOutbox[] =>
  [...outbox.filter((x) => x.key !== o.key || x.url !== o.url), o].slice(-OUTBOX_MAX)

export type SharedOpResult = { ok: true; file: SharedPrFile; message: string } | { ok: false; message: string }

/**
 * One change asked from Details → GitHub → Shared PR. `live` are the sessions that may take part
 * (listed and not done). A new main session turns the old one into a contributor; both are told.
 */
export function applySharedOp(file: SharedPrFile, op: SharedPrOp, live: Set<string>, now: number): SharedOpResult {
  if (!op || typeof op !== 'object' || !isKey((op as { key?: unknown }).key)) return { ok: false, message: 'bad session' }
  const key = op.key
  const on = sharedAll(file.prs, key)
  const pick = (url: unknown): SharedOn[] | null => {
    if (url === undefined) return on
    const u = typeof url === 'string' ? sharedPrUrl(url) : null
    return u ? on.filter((o) => o.pr.url === u) : null
  }
  if (op.op === 'tell') {
    const which = pick(op.url)
    if (!which) return { ok: false, message: 'Not a GitHub pull request link.' }
    if (!which.length) return { ok: false, message: op.url === undefined ? 'This session is on no shared PR.' : 'This session is not on that shared PR.' }
    let outbox = file.outbox
    for (const o of which) outbox = queue(outbox, { key, url: o.pr.url, kind: 'role' })
    return { ok: true, file: { ...file, outbox }, message: 'It is told at its next idle moment.' }
  }
  if (op.op === 'leave') {
    const which = pick(op.url)
    if (!which) return { ok: false, message: 'Not a GitHub pull request link.' }
    if (!which.length) return { ok: true, file, message: 'This session is not on that shared PR.' }
    const gone = new Set(which.map((o) => o.pr.url))
    const prs = file.prs.map((p) => (gone.has(p.url) ? without(p, key) : p)).filter((p) => !empty(p))
    let outbox = file.outbox.filter((o) => o.key !== key || !gone.has(o.url))
    if (op.tell) for (const u of gone) outbox = queue(outbox, { key, url: u, kind: 'left' })
    return { ok: true, file: { ...file, prs, outbox }, message: `Left ${which.map((o) => sharedLabel(o.pr)).join(', ')}.` }
  }
  if (op.op !== 'join' || (op.role !== 'main' && op.role !== 'contributor')) return { ok: false, message: 'bad request' }
  if (!live.has(key)) return { ok: false, message: 'Only a running session can join a shared PR.' }
  const url = typeof op.url === 'string' ? sharedPrUrl(op.url) : null
  const ref = url ? parsePrUrl(url) : null
  if (!url || !ref) return { ok: false, message: 'Not a GitHub pull request link.' }
  const had = on.find((o) => o.pr.url === url)
  if (had?.role === op.role) return { ok: true, file, message: 'No change.' }
  if (!had && on.length >= SHARED_PER_SESSION_MAX) return { ok: false, message: `A session can be on at most ${SHARED_PER_SESSION_MAX} shared PRs.` }
  let outbox = file.outbox
  let prs = file.prs
  const old = prs.find((p) => p.url === url)
  if (!old && prs.length >= SHARED_PRS_MAX) return { ok: false, message: `At most ${SHARED_PRS_MAX} shared PRs.` }
  let pr: SharedPr = old ? without(old, key) : { url, ...ref, main: null, contributors: [], createdAt: now }
  const told = [key]
  if (op.role === 'main') {
    const was = pr.main
    if (was) {
      pr = { ...pr, contributors: [...pr.contributors, was] }
      told.push(was)
    }
    pr = { ...pr, main: key }
  } else pr = { ...pr, contributors: [...pr.contributors, key] }
  if ((pr.main ? 1 : 0) + pr.contributors.length > SHARED_MEMBERS_MAX) return { ok: false, message: `At most ${SHARED_MEMBERS_MAX} sessions on one PR.` }
  // Everyone on it hears who the main session is now; a contributor joining tells only itself.
  if (op.role === 'main') told.push(...pr.contributors.filter((k) => !told.includes(k)))
  prs = old ? prs.map((p) => (p.url === url ? pr : p)) : [...prs, pr]
  if (op.tell) for (const k of told) outbox = queue(outbox, { key: k, url, kind: 'role' })
  const label = sharedLabel(pr)
  return { ok: true, file: { ...file, prs, outbox }, message: op.role === 'main' ? `Main session for ${label}.` : `Builds on ${label}.` }
}

/**
 * Drop sessions that are no longer listed (call only with a real session list) and PRs that were
 * merged or closed. Null when nothing changed.
 */
export function pruneShared(file: SharedPrFile, listed: Set<string>, prState: (url: string) => string | null): SharedPrFile | null {
  let changed = false
  const prs: SharedPr[] = []
  for (const p of file.prs) {
    const st = prState(p.url)
    if (st === 'MERGED' || st === 'CLOSED') {
      changed = true
      continue
    }
    const main = p.main && listed.has(p.main) ? p.main : null
    const contributors = p.contributors.filter((k) => listed.has(k))
    if (main !== p.main || contributors.length !== p.contributors.length) changed = true
    if (main || contributors.length) prs.push({ ...p, main, contributors })
  }
  const outbox = file.outbox.filter((o) => listed.has(o.key))
  if (outbox.length !== file.outbox.length) changed = true
  return changed ? { ...file, prs, outbox } : null
}

/**
 * The URLs a session counts as its PRs: a shared PR belongs to its main session alone, so the PR
 * watch, review offers and board moves reach that one, and a contributor whose branch is the PR's
 * does not take it over.
 */
export function sharedPrUrls(urls: string[], key: string, prs: SharedPr[], running: (key: string) => boolean = () => true): string[] {
  // A main session that ended owns nothing: the PR stays with whoever has it, so its news reaches someone.
  const others = new Set(prs.filter((p) => p.main && p.main !== key && running(p.main)).map((p) => p.url))
  const out = urls.filter((u) => !others.has(sharedPrUrl(u) ?? u))
  for (const p of prs) if (p.main === key && !out.some((u) => samePr(u, p.url))) out.push(p.url)
  return out
}

export interface SharedBriefCtx {
  /** Session names by key. */
  name: (key: string) => string | null
  /** The PR's head branch, when known. */
  branch: string | null
  /** The work log's path on this Mac. */
  log: string
}

/** What a session on a shared PR must know: the SessionStart block and the message typed in. */
export function sharedBrief(pr: SharedPr, role: SharedRole, self: string, ctx: SharedBriefCtx): string {
  const label = sharedLabel(pr)
  const branch = ctx.branch ?? '<its head branch>'
  const findBranch = ctx.branch ? '' : ` (gh pr view ${pr.number} --repo ${pr.owner}/${pr.repo} --json headRefName)`
  const names = (keys: string[]) => keys.filter((k) => k !== self).map((k) => ctx.name(k) ?? k.slice(0, 8))
  if (role === 'main') {
    const others = names(pr.contributors)
    return [
      `Shared PR: you are the main session for ${label} (${pr.url}).`,
      others.length
        ? `Other sessions build on it and push commits to its branch ${branch}: ${others.join(', ')}.`
        : `Other sessions may build on it and push commits to its branch ${branch}.`,
      '- You alone handle its review comments: reply to them, fix them (or leave a fix to the session whose code it is, through the user), and resolve them. MasterDeck sends this PR\'s review news to you only.',
      `- Before you push: git fetch, then rebase onto origin/${branch}${findBranch}. Never force-push.`,
      `- The contributing sessions log what they pushed in ${ctx.log}. Read it before you answer a review comment about code you did not write.`,
    ].join('\n')
  }
  const main = pr.main ? (ctx.name(pr.main) ?? pr.main.slice(0, 8)) : null
  return [
    `Shared PR: build on ${label} (${pr.url}).${main ? ` Its main session is ${main}.` : ' It has no main session yet.'}`,
    `- Work on its branch ${branch}${findBranch}, not on the default branch: make a worktree from origin/${branch}, commit there and run the checks.`,
    `- To push: git fetch origin ${branch}, git rebase origin/${branch}, then git push origin HEAD:${branch}. If the push is rejected, fetch, rebase and try again. Never force-push, and never open a new PR.`,
    '- Do not reply to or resolve review comments on this PR: the main session handles them.',
    `- After each push, add a line to ${ctx.log}: the date, your session name, the commits and what they change.`,
  ].join('\n')
}

/**
 * The SessionStart block for every shared PR a session is on: one brief each, and with two or more
 * a line that keeps their work apart.
 */
export function sharedBriefs(briefs: string[]): string | null {
  if (!briefs.length) return null
  if (briefs.length === 1) return briefs[0]
  return [
    `You are on ${briefs.length} shared PRs. Each has its own rules below; keep each PR's work in its own worktree on its own branch, and never push a commit meant for one to another's branch.`,
    ...briefs,
  ].join('\n\n')
}

export type SharedPart = { kind: 'left'; pr: Pick<SharedPr, 'owner' | 'repo' | 'number'> } | { kind: 'role'; brief: string }

/**
 * The one message typed into a session for everything waiting for it (its roles, PRs it left), so
 * it never gets a second paste in the turn the first one started. Never starts with / or !.
 */
export function sharedMessage(parts: SharedPart[]): string {
  const text = parts.map((p) =>
    p.kind === 'left'
      ? `You are no longer part of the shared PR ${sharedLabel(p.pr)}. The rules MasterDeck gave you for it no longer apply.`
      : p.brief,
  )
  return `[MasterDeck shared PR] ${text.join('\n\n')}`.trim()
}

/** The first lines of a new work log. */
export function sharedLogHeader(pr: Pick<SharedPr, 'owner' | 'repo' | 'number' | 'url'>): string {
  return `# Shared PR ${sharedLabel(pr)}\n\n${pr.url}\n\nOne line per push by a contributing session: date, session, commits, what they change.\n\n`
}

/** What AppState carries per shared PR (the renderer and the web app). */
export interface SharedPrView extends SharedPr {
  /** Keys with a message still waiting for their session's next idle moment. */
  untold: string[]
  log: string
}

/** The end of a shared PR's work log (the newest lines), for the GitHub tab. */
export type SharedLogAnswer = { ok: true; text: string; path: string; cut: boolean } | { ok: false; message: string }
