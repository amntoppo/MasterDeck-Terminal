/**
 * Teams (#143): the shapes Settings → Team shows and the one rule for what the window may ask the
 * backend. The backend decides everything (who is an admin, who may see what); this only keeps a
 * malformed request from leaving the Mac.
 */
import { PRESENCE_REPO_RE } from './remote'
import { PRESENCE_QUERY_MAX } from './teamPresence'

export type TeamRole = 'admin' | 'member'

export interface TeamRow {
  id: string
  name: string
  role: TeamRole
  sharePresence: boolean
  members: number
}

export interface TeamMember {
  userId: string
  name: string
  email: string
  role: TeamRole
  joinedAt: number
}

export interface TeamInvite {
  id: string
  email: string
  role: TeamRole
  createdAt: number
  expiresAt: number
}

export interface TeamDetail {
  id: string
  name: string
  role: TeamRole
  members: TeamMember[]
  /** Admins only: the open invites. */
  invites?: TeamInvite[]
}

export type TeamAnswer<T> = ({ ok: true } & T) | { ok: false; message: string }

export type TeamOp =
  | { op: 'create'; name: string }
  | { op: 'rename'; team: string; name: string }
  | { op: 'delete'; team: string }
  | { op: 'invite'; team: string; email: string; role: TeamRole }
  | { op: 'revokeInvite'; team: string; invite: string }
  | { op: 'share'; team: string; on: boolean }
  | { op: 'role'; team: string; user: string; role: TeamRole }
  | { op: 'remove'; team: string; user: string }

export interface TeamRequest {
  method: 'POST' | 'PATCH' | 'DELETE'
  path: string
  body?: unknown
}

const ID = /^[A-Za-z0-9_-]{1,64}$/
const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v)
const role = (v: unknown): v is TeamRole => v === 'admin' || v === 'member'
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f-\x9f]/
export const TEAM_NAME_MAX = 60

export function teamNameError(name: string): string | null {
  const n = name.trim()
  if (!n) return 'Give the team a name.'
  if (n.length > TEAM_NAME_MAX) return `A team name has at most ${TEAM_NAME_MAX} characters.`
  return CONTROL.test(n) ? 'A team name cannot have control characters.' : null
}

export function emailError(email: string): string | null {
  const e = email.trim()
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? null : 'Enter an email address.'
}

export const isTeamId = id

/** The backend call for an op, or null when the op is malformed. Ids are checked, so a path cannot be bent. */
export function teamRequest(o: unknown): TeamRequest | null {
  const op = o as Partial<Record<string, unknown>> | null
  if (!op || typeof op !== 'object') return null
  const name = typeof op.name === 'string' && !teamNameError(op.name) ? op.name.trim() : null
  switch (op.op) {
    case 'create':
      return name ? { method: 'POST', path: '/v1/teams', body: { name } } : null
    case 'rename':
      return id(op.team) && name ? { method: 'PATCH', path: `/v1/teams/${op.team}`, body: { name } } : null
    case 'delete':
      return id(op.team) ? { method: 'DELETE', path: `/v1/teams/${op.team}` } : null
    case 'invite':
      return id(op.team) && typeof op.email === 'string' && !emailError(op.email) && role(op.role)
        ? { method: 'POST', path: `/v1/teams/${op.team}/invites`, body: { email: op.email.trim().toLowerCase(), role: op.role } }
        : null
    case 'revokeInvite':
      return id(op.team) && id(op.invite) ? { method: 'DELETE', path: `/v1/teams/${op.team}/invites/${op.invite}` } : null
    case 'share':
      return id(op.team) && typeof op.on === 'boolean' ? { method: 'PATCH', path: `/v1/teams/${op.team}/me`, body: { sharePresence: op.on } } : null
    case 'role':
      return id(op.team) && id(op.user) && role(op.role) ? { method: 'PATCH', path: `/v1/teams/${op.team}/members/${op.user}`, body: { role: op.role } } : null
    case 'remove':
      return id(op.team) && id(op.user) ? { method: 'DELETE', path: `/v1/teams/${op.team}/members/${op.user}` } : null
    default:
      return null
  }
}

/** Ops that take something away for good: the window asks first. */
export function teamOpConfirm(o: TeamOp, ctx: { team: string; who?: string; self?: boolean; lastMember?: boolean }): { title: string; detail: string; button: string } | null {
  if (o.op === 'delete') return { title: `Delete the team "${ctx.team}"?`, detail: 'Its members lose it and nothing is shared with it any more. This cannot be undone.', button: 'Delete team' }
  if (o.op === 'remove' && ctx.self)
    return ctx.lastMember
      ? { title: `Leave "${ctx.team}"?`, detail: 'You are its last member, so the team is deleted.', button: 'Leave and delete' }
      : { title: `Leave "${ctx.team}"?`, detail: 'The team no longer sees which tickets your sessions work on, and you no longer see theirs.', button: 'Leave team' }
  if (o.op === 'remove') return { title: `Remove ${ctx.who ?? 'this member'} from "${ctx.team}"?`, detail: 'They lose the team at once. You can invite them again.', button: 'Remove' }
  return null
}

export interface TicketRef {
  repo: string
  number: number
}

/** The tickets of a presence read, cleaned: lowercased, checked, no doubles, at most PRESENCE_QUERY_MAX. */
export function cleanTickets(v: unknown): TicketRef[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const out: TicketRef[] = []
  for (const x of v as Partial<TicketRef>[]) {
    if (!x || typeof x.repo !== 'string' || !Number.isInteger(x.number) || (x.number as number) <= 0) continue
    const repo = x.repo.toLowerCase()
    const k = `${repo}#${x.number}`
    if (!PRESENCE_REPO_RE.test(repo) || seen.has(k)) continue
    seen.add(k)
    out.push({ repo, number: x.number as number })
    if (out.length >= PRESENCE_QUERY_MAX) break
  }
  return out.sort((a, b) => a.repo.localeCompare(b.repo) || a.number - b.number)
}
