import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** A read-only share link this Mac made (#214). `key` is the link's secret: it never leaves this file and the link itself. */
export interface ShareRecord {
  id: string
  key: string
  sessionKey: string
  /** The session's name when the link was made. */
  name: string
  createdAt: number
  expiresAt: number
  /** Ended on this Mac, the server not told yet (it could not be reached): nothing opens it, and it is told at the next connection. */
  revoked?: true
}
type Entry = ShareRecord & { userId: string }

const valid = (e: Partial<Entry> | null): e is Entry =>
  !!e && typeof e.id === 'string' && typeof e.key === 'string' && typeof e.sessionKey === 'string' && typeof e.userId === 'string' && Number.isFinite(e.expiresAt)

/**
 * The share links of this Mac (`shares.json`), each under the account that made it. Reading for an
 * account drops every other account's. The Mac's list decides: a link not in it opens nothing.
 */
export class ShareStore {
  private all: Entry[]
  constructor(private file: string) {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8')) as { shares?: unknown }
      this.all = Array.isArray(v.shares) ? (v.shares as Partial<Entry>[]).filter(valid) : []
    } catch {
      this.all = [] // missing or corrupt
    }
  }
  private mine(userId: string): Entry[] {
    if (this.all.some((e) => e.userId !== userId)) {
      this.all = this.all.filter((e) => e.userId === userId)
      this.save()
    }
    return this.all
  }
  /** The account's links that still open something. */
  open(userId: string, now: number): ShareRecord[] {
    return this.mine(userId).filter((e) => !e.revoked && e.expiresAt > now).map(strip)
  }
  get(userId: string, id: string, now: number): ShareRecord | null {
    return this.open(userId, now).find((e) => e.id === id) ?? null
  }
  /** Links ended here that the server still has to be told about. */
  untold(userId: string): string[] {
    return this.mine(userId).filter((e) => e.revoked).map((e) => e.id)
  }
  add(userId: string, r: ShareRecord): void {
    this.all = [...this.all.filter((e) => e.id !== r.id), { ...r, userId }]
    this.save()
  }
  /** Ended on this Mac; kept until the server is told (`told`). */
  revoke(id: string): void {
    const e = this.all.find((x) => x.id === id)
    if (!e || e.revoked) return
    e.revoked = true
    this.save()
  }
  /** The server knows the link is over (or it ran out): nothing more to keep. */
  told(id: string): void {
    if (!this.all.some((e) => e.id === id)) return
    this.all = this.all.filter((e) => e.id !== id)
    this.save()
  }
  /** Links whose time is over and that wait for nothing. */
  prune(now: number): string[] {
    const gone = this.all.filter((e) => !e.revoked && e.expiresAt <= now).map((e) => e.id)
    if (gone.length) {
      this.all = this.all.filter((e) => !gone.includes(e.id))
      this.save()
    }
    return gone
  }
  wipe(): void {
    if (!this.all.length) return
    this.all = []
    this.save()
  }
  /** Atomic, and readable by this user only: the file holds the links' keys. */
  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify({ shares: this.all }), { mode: 0o600 })
      chmodSync(tmp, 0o600)
      renameSync(tmp, this.file)
    } catch (e) {
      console.error(`shares: could not save: ${String(e)}`)
    }
  }
}
const strip = ({ userId: _u, ...r }: Entry): ShareRecord => r
