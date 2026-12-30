import { SHARE_KEY_RE } from './e2e'
import { SHARE_ID_RE, SHARE_TTL_DEFAULT_S, SHARE_TTL_MAX_S } from './remote'
import type { AppState, Session } from './types'

/**
 * Read-only share links (#214): what travels inside a viewer's encrypted channel, and what the
 * owner's window sees of a link. The viewer's side of this table is the whole of what a viewer can
 * say: there is no message that types, answers, resizes or opens anything.
 */
export type ViewerToMac =
  /** The viewer's tab is in front (or not): a hidden one gets no output and is drawn afresh when it shows. */
  | { k: 'visible'; on: boolean }
  /** Draw the screen again from the start. */
  | { k: 'resync' }

export type ShareSession = 'live' | 'notRunning' | 'ended'

export type MacToViewer =
  | { k: 'hello'; v: 1; expiresAt: number }
  | { k: 'details'; d: ShareDetails }
  /** The pane's screen as it stands: the viewer resets its terminal to this size and writes `d`. A long one continues in `data`. */
  | { k: 'screen'; cols: number; rows: number; d: string }
  | { k: 'data'; d: string }
  | { k: 'size'; cols: number; rows: number }
  | { k: 'status'; session: ShareSession }
  /** The link is over on the Mac: revoked, ran out, or the owner signed out. */
  | { k: 'bye'; why: 'revoked' | 'expired' }

/** Everything about a session a viewer is told besides its terminal. Add a field here only with a decision: it leaves the Mac. */
export interface ShareDetails {
  name: string
  state: string
  ticket?: { repo: string; number: number; title?: string; url: string }
  prs: { url: string; repo: string; number: number; title?: string }[]
}

/** A link as the owner's window sees it (`AppState.shares`): never its key. */
export interface ShareView {
  id: string
  sessionKey: string
  /** The session's name when the link was made (the session may be gone). */
  name: string
  createdAt: number
  expiresAt: number
  /** Viewers connected now. */
  viewers: number
}

export const SHARE_TTLS: { s: number; label: string }[] = [
  { s: 3600, label: '1 hour' },
  { s: SHARE_TTL_DEFAULT_S, label: '24 hours' },
  { s: SHARE_TTL_MAX_S, label: '7 days' },
]
/** A lifetime the dialog may ask for; anything else is the default. */
export const shareTtl = (v: unknown): number => (SHARE_TTLS.some((t) => t.s === v) ? (v as number) : SHARE_TTL_DEFAULT_S)

/** The link: the id in the path (the server sees it), the key in the fragment (it never does). */
export const shareLink = (origin: string, id: string, key: string) => `${origin.replace(/\/+$/, '')}/share/${id}#${key}`

/** The id and key of a share page's address; null: not a share page; `bad`: one whose link is incomplete or damaged. */
export function parseShareLink(pathname: string, hash: string): { id: string; key: string } | 'bad' | null {
  const m = /^\/share(?:\/([^/]*))?\/?$/.exec(pathname)
  if (!m) return null
  const id = m[1] ?? '', key = hash.replace(/^#/, '')
  return SHARE_ID_RE.test(id) && SHARE_KEY_RE.test(key) ? { id, key } : 'bad'
}

// eslint-disable-next-line no-control-regex
const tidy = (v: unknown, max: number) => (typeof v === 'string' ? [...v.replace(/[\x00-\x1f\x7f-\x9f]/g, '')].slice(0, max).join('') : '')
const PR_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})\/pull\/(\d{1,9})$/
const MAX_PRS = 10

/**
 * What a viewer is told about the session: its name, state, ticket and PRs. Nothing else of the
 * state goes: not the folder, the account, costs, Needs you, notes or other sessions.
 */
export function shareDetails(s: Session, state: Pick<AppState, 'issues' | 'prs' | 'sessionPrs'>, issueRepo: string | null): ShareDetails {
  const d: ShareDetails = { name: tidy(s.name, 120) || 'Session', state: tidy(s.state, 40), prs: [] }
  const repo = s.issueRepo ?? issueRepo
  if (s.issue && repo && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo)) {
    const issue = state.issues.find((i) => i.number === s.issue && (i.repo ?? issueRepo) === repo)
    const title = tidy(issue?.title, 200)
    d.ticket = { repo, number: s.issue, ...(title ? { title } : {}), url: `https://github.com/${repo}/issues/${s.issue}` }
  }
  for (const url of state.sessionPrs[s.key] ?? []) {
    const m = PR_URL.exec(url)
    if (!m || d.prs.length >= MAX_PRS) continue
    const title = tidy(state.prs.find((p) => p.url === url)?.title, 200)
    d.prs.push({ url, repo: m[1], number: Number(m[2]), ...(title ? { title } : {}) })
  }
  return d
}

/** Details as the viewer page may draw them: what the channel carried, field by field (links only to github.com). */
export function cleanDetails(v: unknown): ShareDetails {
  const x = (v ?? {}) as Partial<ShareDetails>
  const out: ShareDetails = { name: tidy(x.name, 120) || 'Session', state: tidy(x.state, 40), prs: [] }
  const t = x.ticket
  if (t && typeof t === 'object' && Number.isInteger(t.number) && t.number > 0 && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(String(t.repo))) {
    const title = tidy(t.title, 200)
    out.ticket = { repo: t.repo, number: t.number, ...(title ? { title } : {}), url: `https://github.com/${t.repo}/issues/${t.number}` }
  }
  for (const p of Array.isArray(x.prs) ? x.prs : []) {
    const m = PR_URL.exec(String((p as { url?: unknown } | null)?.url ?? ''))
    if (!m || out.prs.length >= MAX_PRS) continue
    const title = tidy((p as { title?: unknown }).title, 200)
    out.prs.push({ url: m[0], repo: m[1], number: Number(m[2]), ...(title ? { title } : {}) })
  }
  return out
}

/** "ends in 23 h", "ends in 40 min", "ended". */
export function shareEnds(expiresAt: number, now: number): string {
  const ms = expiresAt - now
  if (ms <= 0) return 'ended'
  const min = Math.ceil(ms / 60_000)
  if (min < 60) return `ends in ${min} min`
  const h = Math.round(min / 60)
  return h < 48 ? `ends in ${h} h` : `ends in ${Math.round(h / 24)} days`
}

/** "Nobody watching", "1 watching", "3 watching". */
export const watching = (n: number) => (n > 0 ? `${n} watching` : 'Nobody watching')

/** How a session's state reads to a viewer. */
export function stateWord(state: string): string {
  const s = state.toLowerCase()
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]/g, ' ')
}
