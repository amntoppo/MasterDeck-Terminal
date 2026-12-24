import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const KEY = /^[0-9a-f-]{8,36}$/i
const NEW_MS = 10 * 60_000

/**
 * `team-hidden.json`: the Session.keys the user hid from their teams (session menu → Hide from
 * team, #143). A hidden session is never in the presence this Mac publishes. Written atomically.
 */
export class TeamHidden {
  private keys: Set<string> | null = null
  /** When a key was hidden in this run: a copy's key is hidden before any poll lists it, so prune leaves new ones be. */
  private added = new Map<string, number>()

  constructor(private file: string) {}

  private load(): Set<string> {
    if (this.keys) return this.keys
    this.keys = new Set()
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as unknown
      if (Array.isArray(raw)) for (const k of raw) if (typeof k === 'string' && KEY.test(k)) this.keys.add(k)
    } catch {
      // none yet, or unreadable: nothing is hidden
    }
    return this.keys
  }

  all(): string[] {
    return [...this.load()].sort()
  }

  set(): ReadonlySet<string> {
    return this.load()
  }

  /** Hide (true) or show (false) a session. False: the choice could not be saved, and is not in effect. */
  hide(key: string, hidden: boolean): boolean {
    if (!KEY.test(key)) return false
    const keys = this.load()
    if (hidden === keys.has(key)) return true
    if (hidden) keys.add(key)
    else keys.delete(key)
    if (hidden) this.added.set(key, Date.now())
    if (this.save()) return true
    // Not on disk: do not act on it either, or it would be gone after a restart without a word.
    if (hidden) keys.delete(key)
    else keys.add(key)
    return false
  }

  /** A copy of a hidden session (a resume as another account, a clone) is hidden too: the choice is about the work, not the id. */
  carry(oldKey: string, newKey: string): void {
    if (this.load().has(oldKey)) this.hide(newKey, true)
  }

  /** Forget sessions that are no longer listed (call only with a real session list). */
  prune(listed: Set<string>): void {
    const keys = this.load()
    const now = Date.now()
    const gone = [...keys].filter((k) => !listed.has(k) && now - (this.added.get(k) ?? 0) > NEW_MS)
    if (!gone.length) return
    for (const k of gone) keys.delete(k)
    this.save()
  }

  private save(): boolean {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.all()))
      renameSync(`${this.file}.tmp`, this.file)
      return true
    } catch (e) {
      console.error(`teams: could not write ${this.file}: ${String(e)}`)
      return false
    }
  }
}
