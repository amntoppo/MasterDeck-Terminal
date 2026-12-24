import type { TeamPresence } from '@shared/remote'
import { PRESENCE_CACHE_MS } from '@shared/teamPresence'
import { cleanTickets, isTeamId, teamRequest, type TeamAnswer, type TeamDetail, type TeamRow } from '@shared/teams'

export interface TeamClientOpts {
  /** The backend's address. */
  base: string
  /** This Mac's device token, or null when signed out. */
  token: () => string | null
  fetch?: typeof fetch
  now?: () => number
}

const SIGNED_OUT = 'Sign in to MasterDeck to use teams.'
const TIMEOUT_MS = 15_000

/**
 * Settings → Team and the Board's presence read, as this Mac's account (its device token). Every
 * call is one of a fixed set (`teamRequest`): the window never names a path. A failure is a
 * message for the user, never a throw.
 */
export class TeamClient {
  private cache: { key: string; at: number; entries: TeamPresence[] } | null = null
  private asking: { key: string; p: Promise<TeamAnswer<{ entries: TeamPresence[] }>> } | null = null
  /** Raised by forget(): a read that started before it is neither kept nor shared. */
  private gen = 0

  constructor(private o: TeamClientOpts) {}

  private async call(method: string, path: string, body?: unknown): Promise<TeamAnswer<{ data: unknown }>> {
    const token = this.o.token()
    if (!token) return { ok: false, message: SIGNED_OUT }
    try {
      const r = await (this.o.fetch ?? fetch)(this.o.base + path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const data = (await r.json().catch(() => null)) as { error?: unknown } | null
      if (r.ok) return { ok: true, data }
      // An older server has no teams: say so, not "not found".
      if (r.status === 404 && path === '/v1/teams') return { ok: false, message: 'Teams are not available on this server yet.' }
      if (r.status === 401) return { ok: false, message: SIGNED_OUT }
      return { ok: false, message: typeof data?.error === 'string' && data.error.length <= 200 ? sentence(data.error) : `The server answered ${r.status}.` }
    } catch {
      return { ok: false, message: 'Could not reach MasterDeck’s server.' }
    }
  }

  async list(): Promise<TeamAnswer<{ teams: TeamRow[] }>> {
    const r = await this.call('GET', '/v1/teams')
    if (!r.ok) return r
    const teams = (r.data as { teams?: unknown } | null)?.teams
    return Array.isArray(teams) ? { ok: true, teams: cleanRows(teams) } : { ok: false, message: 'The server sent an answer MasterDeck does not understand.' }
  }

  async get(id: unknown): Promise<TeamAnswer<{ team: TeamDetail }>> {
    if (!isTeamId(id)) return { ok: false, message: 'That team is not known.' }
    const r = await this.call('GET', `/v1/teams/${id}`)
    if (!r.ok) return r
    const team = cleanDetail(r.data)
    return team ? { ok: true, team } : { ok: false, message: 'The server sent an answer MasterDeck does not understand.' }
  }

  async act(op: unknown): Promise<TeamAnswer<{ id?: string; teamDeleted?: boolean }>> {
    const q = teamRequest(op)
    if (!q) return { ok: false, message: 'That is not something MasterDeck can ask for.' }
    const r = await this.call(q.method, q.path, q.body)
    if (!r.ok) return r
    this.forget()
    const d = r.data as { id?: unknown; teamDeleted?: unknown } | null
    return { ok: true, ...(typeof d?.id === 'string' ? { id: d.id } : {}), ...(d?.teamDeleted === true ? { teamDeleted: true } : {}) }
  }

  /**
   * Teammates on these tickets. An answer is kept PRESENCE_CACHE_MS and a read in flight is shared,
   * so the window and a browser tab showing the same Board cost one request.
   */
  async presence(tickets: unknown): Promise<TeamAnswer<{ entries: TeamPresence[] }>> {
    const list = cleanTickets(tickets)
    if (!list.length) return { ok: true, entries: [] }
    const key = list.map((t) => `${t.repo}#${t.number}`).join(' ')
    const now = this.o.now?.() ?? Date.now()
    if (this.cache && this.cache.key === key && now - this.cache.at < PRESENCE_CACHE_MS) return { ok: true, entries: this.cache.entries }
    if (this.asking?.key === key) return this.asking.p
    const gen = this.gen
    const p = (async (): Promise<TeamAnswer<{ entries: TeamPresence[] }>> => {
      const r = await this.call('POST', '/v1/presence/query', { tickets: list })
      if (!r.ok) return r
      // Asked as an account that has since signed out, or before a change to a team: not for showing.
      if (gen !== this.gen) return { ok: false, message: 'Asked before a change; ask again.' }
      const entries = cleanPresence((r.data as { entries?: unknown } | null)?.entries)
      this.cache = { key, at: this.o.now?.() ?? Date.now(), entries }
      return { ok: true, entries }
    })()
    this.asking = { key, p }
    try {
      return await p
    } finally {
      if (this.asking?.p === p) this.asking = null
    }
  }

  /** Signed out, or another account: nothing read for the last one may be shown. */
  forget(): void {
    this.cache = null
    this.asking = null
    this.gen++
  }
}

const sentence = (s: string) => {
  const t = s.charAt(0).toUpperCase() + s.slice(1)
  return /[.!?]$/.test(t) ? t : t + '.'
}

// eslint-disable-next-line no-control-regex
const tidy = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, max) : '')

const roleOf = (v: unknown): 'admin' | 'member' => (v === 'admin' ? 'admin' : 'member')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** The teams list, row by row: the window draws these, so a row it could not draw is dropped here. */
export function cleanRows(v: unknown[]): TeamRow[] {
  const out: TeamRow[] = []
  for (const x of v as Partial<TeamRow>[]) {
    if (!x || !isTeamId(x.id)) continue
    out.push({ id: x.id, name: tidy(x.name, 60) || 'Team', role: roleOf(x.role), sharePresence: x.sharePresence === true, members: Math.max(1, num(x.members)) })
  }
  return out
}

export function cleanDetail(v: unknown): TeamDetail | null {
  const t = v as Partial<TeamDetail> | null
  if (!t || !isTeamId(t.id) || !Array.isArray(t.members)) return null
  const members = (t.members as Partial<TeamDetail['members'][number]>[])
    .filter((m) => !!m && isTeamId(m.userId))
    .map((m) => ({ userId: m.userId!, name: tidy(m.name, 80), email: tidy(m.email, 254), role: roleOf(m.role), joinedAt: num(m.joinedAt) }))
  const invites = Array.isArray(t.invites)
    ? (t.invites as Partial<NonNullable<TeamDetail['invites']>[number]>[])
        .filter((i) => !!i && isTeamId(i.id))
        .map((i) => ({ id: i.id!, email: tidy(i.email, 254), role: roleOf(i.role), createdAt: num(i.createdAt), expiresAt: num(i.expiresAt) }))
    : undefined
  return { id: t.id, name: tidy(t.name, 60) || 'Team', role: roleOf(t.role), members, ...(invites ? { invites } : {}) }
}

/** What the server sent, field by field: names are drawn in the window. */
export function cleanPresence(v: unknown): TeamPresence[] {
  if (!Array.isArray(v)) return []
  const out: TeamPresence[] = []
  for (const x of v as Partial<TeamPresence>[]) {
    if (!x || typeof x.repo !== 'string' || !Number.isInteger(x.number) || (x.state !== 'working' && x.state !== 'waiting' && x.state !== 'idle')) continue
    out.push({
      teamId: tidy(x.teamId, 64),
      team: tidy(x.team, 60),
      userId: tidy(x.userId, 64),
      name: tidy(x.name, 80) || 'A teammate',
      login: tidy(x.login, 39) || null,
      repo: tidy(x.repo, 141).toLowerCase(),
      number: x.number as number,
      state: x.state,
      at: Number.isFinite(x.at) ? (x.at as number) : 0,
    })
    if (out.length >= 2000) break
  }
  return out
}
