import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  applySharedOp, EMPTY_SHARED, parseSharedPrs, pruneShared, sharedAll, sharedLogHeader, sharedLogName,
  type SharedLogAnswer, type SharedOutbox, type SharedPr, type SharedPrFile, type SharedOn, type SharedPrOp, type SharedPrView,
} from '@shared/sharedPr'

/** The tail of a work log the GitHub tab shows. */
export const LOG_TAIL_BYTES = 32 * 1024

/**
 * `<home>/shared-prs.json` (shared/sharedPr.ts) and each shared PR's work log,
 * `<home>/shared-prs/<owner>__<repo>__<n>.md`, which contributor sessions append to.
 */
export class SharedPrStore {
  private file: SharedPrFile = EMPTY_SHARED
  private listeners: (() => void)[] = []

  constructor(
    private path: string,
    private logDir: string,
  ) {}

  load(): void {
    let text: string
    try {
      text = readFileSync(this.path, 'utf8')
    } catch {
      return // none yet
    }
    try {
      this.file = parseSharedPrs(JSON.parse(text))
    } catch (e) {
      const aside = `${this.path.replace(/\.json$/, '')}.corrupt-${Date.now()}.json`
      try {
        renameSync(this.path, aside)
      } catch {
        // overwritten by the next save
      }
      console.error(`shared PRs: ${this.path} unreadable (${String(e)}); moved to ${aside}`)
    }
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn)
  }

  list(): SharedPr[] {
    return this.file.prs
  }

  /** Every shared PR this session is on, with its role there. */
  of(key: string): SharedOn[] {
    return sharedAll(this.file.prs, key)
  }

  views(): SharedPrView[] {
    return this.file.prs.map((p) => ({ ...p, untold: this.file.outbox.filter((o) => o.url === p.url && o.kind === 'role').map((o) => o.key), log: this.logPath(p) }))
  }

  logPath(p: Pick<SharedPr, 'owner' | 'repo' | 'number'>): string {
    return join(this.logDir, sharedLogName(p))
  }

  act(op: SharedPrOp, live: Set<string>, now = Date.now()): { ok: boolean; message: string } {
    const r = applySharedOp(this.file, op, live, now)
    if (!r.ok) return r
    if (r.file === this.file) return { ok: true, message: r.message }
    if (!this.save(r.file)) return { ok: false, message: 'Could not save the change.' }
    for (const p of r.file.prs) this.ensureLog(p)
    return { ok: true, message: r.message }
  }

  /** Call only with a real session list (never an empty one while loading). */
  prune(listed: Set<string>, prState: (url: string) => string | null): void {
    const next = pruneShared(this.file, listed, prState)
    if (next) this.save(next)
  }

  /** Messages waiting for their session's next idle moment. */
  outbox(): SharedOutbox[] {
    return this.file.outbox
  }

  /** A message was typed in (or no longer applies). */
  sent(o: SharedOutbox): void {
    const outbox = this.file.outbox.filter((x) => !(x.key === o.key && x.url === o.url && x.kind === o.kind))
    if (outbox.length !== this.file.outbox.length) this.save({ ...this.file, outbox })
  }

  /** The end of a PR's work log (the newest lines). */
  readLog(url: string): SharedLogAnswer {
    const p = this.file.prs.find((x) => x.url === url)
    if (!p) return { ok: false, message: 'Not a shared PR.' }
    const path = this.logPath(p)
    try {
      const size = statSync(path).size
      const start = Math.max(0, size - LOG_TAIL_BYTES)
      const buf = Buffer.alloc(size - start)
      const fd = openSync(path, 'r')
      try {
        readSync(fd, buf, 0, buf.length, start)
      } finally {
        closeSync(fd)
      }
      let text = buf.toString('utf8')
      // Start at a whole line when the head was cut.
      if (start > 0) text = text.slice(text.indexOf('\n') + 1)
      return { ok: true, text, path, cut: start > 0 }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true, text: '', path, cut: false }
      return { ok: false, message: 'Could not read the work log.' }
    }
  }

  private ensureLog(p: SharedPr): void {
    const path = this.logPath(p)
    try {
      if (existsSync(path)) return
      mkdirSync(dirname(path), { recursive: true })
      // `wx`: a log a session already started is never overwritten.
      appendFileSync(path, sharedLogHeader(p), { flag: 'wx' })
    } catch {
      // the session makes it with its first line
    }
  }

  private save(next: SharedPrFile): boolean {
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      writeFileSync(`${this.path}.tmp`, JSON.stringify(next, null, 1))
      renameSync(`${this.path}.tmp`, this.path)
    } catch (e) {
      console.error(`shared PRs: could not write ${this.path}: ${String(e)}`)
      return false
    }
    this.file = next
    for (const fn of this.listeners) fn()
    return true
  }
}
