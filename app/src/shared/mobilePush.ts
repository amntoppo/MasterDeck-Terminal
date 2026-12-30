import { permissionKey, type PermissionPrompt } from './ask'
import type { InboxItem } from './inbox'
import { isMeetingNotice, type NotifyTypeId } from './notifications'
import { NOTIFY_BODY_MAX, NOTIFY_TITLE_MAX, type DesktopMsg } from './remote'

/**
 * Mobile push (#223): what the Mac sends for one notification, and the phones of the account as
 * the Account panel lists them. The server applies each phone's own switches; this decides what
 * may leave the Mac at all.
 */

export type NotifyMsg = Extract<DesktopMsg, { t: 'notify' }>

/** The longest permission question a notification carries: past it the phone has no Allow / Deny. */
const QUESTION_MAX = 1500
const ITEM_ID_MAX = 100

// eslint-disable-next-line no-control-regex
const oneLine = (s: string): string => s.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/\s+/g, ' ').trim()
const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

export interface MobileNoteIn {
  id: string
  type: NotifyTypeId | 'test'
  title: string
  body: string
  sessionKey?: string
  url?: string
  /** The Needs-you item it is about, when it is one. */
  item?: Pick<InboxItem, 'id' | 'kind' | 'detail'> | null
  /** That item's session waits on a permission prompt: the phone can allow or deny from the notification. */
  permission?: PermissionPrompt | null
  /** Open Needs-you items a phone can see. */
  badge?: number
}

/**
 * The message for the server, or null when this stays on the Mac: a meeting's items and notices
 * (their text is the meeting's), and an API item (the server tells the phones about those itself,
 * also when no Mac is there).
 */
export function mobileNote(n: MobileNoteIn): NotifyMsg | null {
  if (n.type === 'meeting' || n.type === 'update') return null
  if (n.item && (n.item.kind === 'meeting' || n.item.kind === 'external' || isMeetingNotice(n.item))) return null
  const title = cut(oneLine(n.title), NOTIFY_TITLE_MAX)
  if (!title) return null
  const question = n.permission ? `permission:${permissionKey(n.permission)}` : ''
  const opts = n.permission?.options ?? []
  const options = opts.length
  // Allow is the prompt's first option ("Yes"), Deny its last ("No"): Claude Code's order. A prompt read off
  // the screen can be any "Do you want to …?" menu, so the buttons are given only when the words say so.
  const yesNo = options >= 2 && options <= 9 && /^yes\b/i.test(opts[0]!.trim()) && /^no\b/i.test(opts[options - 1]!.trim())
  // The server takes ids up to 100 characters; a longer one would cost the whole note, so it goes without.
  const itemId = n.item && n.item.id.length <= ITEM_ID_MAX ? n.item.id : undefined
  return {
    t: 'notify',
    id: n.id,
    type: n.type,
    title,
    body: cut(n.body, NOTIFY_BODY_MAX),
    ...(n.sessionKey ? { sessionKey: n.sessionKey } : {}),
    ...(itemId ? { itemId } : {}),
    ...(n.url && /^https:\/\//.test(n.url) && n.url.length <= 500 ? { url: n.url } : {}),
    ...(n.badge === undefined ? {} : { badge: Math.max(0, Math.min(999, Math.floor(n.badge))) }),
    ...(itemId && n.permission && yesNo && question.length <= QUESTION_MAX ? { permission: { question, allow: 0, deny: options - 1 } } : {}),
  }
}

/** A phone signed in to the account. */
export interface PhoneRow {
  id: string
  name: string
  platform: 'ios' | 'android' | 'other'
  createdAt: number | null
  lastUsedAt: number | null
}

export const isPhoneId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(v)

/** The server's list, kept only as far as it is well-formed. */
export function cleanPhones(raw: unknown): PhoneRow[] {
  if (!Array.isArray(raw)) return []
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const out: PhoneRow[] = []
  for (const r of raw.slice(0, 20)) {
    const o = r && typeof r === 'object' ? (r as Record<string, unknown>) : {}
    if (!isPhoneId(o.id)) continue
    out.push({
      id: o.id,
      name: cut(oneLine(typeof o.name === 'string' ? o.name : ''), 80) || 'Phone',
      platform: o.platform === 'ios' || o.platform === 'android' ? o.platform : 'other',
      createdAt: num(o.createdAt),
      lastUsedAt: num(o.lastUsedAt),
    })
  }
  return out
}

export type PhoneAnswer<T = object> = ({ ok: true } & T) | { ok: false; message: string }
