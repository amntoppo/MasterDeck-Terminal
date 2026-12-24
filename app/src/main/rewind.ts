import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { promptDraft } from '@shared/heldMessages'
import {
  confirmMatches,
  parseRewindConfirm,
  parseRewindList,
  parseRewinds,
  REWIND_LABEL,
  rewindMenuOpen,
  rewindOption,
  rowMatches,
  screenBusy,
  type RewindFile,
  type RewindMode,
  type RewindRecord,
  type RewindResult,
} from '@shared/rewind'
import type { FileBackup } from '@shared/visualize'
import type { Runner } from './run'

/**
 * Rewind from the timeline (#200): the main process's side. `driveRewind` works Claude Code's own
 * `/rewind` menu in the session's terminal; `rewindFiles` says beforehand what it will do to the
 * files, from the copies Claude Code saved. MasterDeck never writes a file or the transcript itself.
 */

const UP = '\x1b[A'
const ESC = '\x1b'
const ENTER = '\r'
const CLEAR = '\x15'

/** The session's terminal: its open tab, or a hidden `claude attach`. */
export interface RewindTerminal {
  write(d: string): void
  /** The visible rows; `undim`: only what the user typed is left in the prompt box. */
  rows(undim?: boolean): Promise<string[]>
  /** The user typed into it since this started: stop. */
  touched(): boolean
}

export interface RewindTarget {
  /** The prompt's whole text, as `/rewind` lists it. */
  text: string
  /** When it was sent. */
  at: number
  /** The prompts still in the conversation from this one on, newest first (this one last): tells apart two that read the same. */
  since: string[]
  /** Texts MasterDeck's rewinds left in the prompt box: they may be cleared. Anything else in it is the user's. */
  mayClear: string[]
}

export interface RewindOpts {
  interrupt?: boolean
  /** The session is working, as the app sees it. */
  working?: boolean
  now?: () => number
  sleep?: (ms: number) => Promise<unknown>
}

/** The list can hold every prompt of a long session: a step up at a time, this many at most. */
const MAX_UPS = 1000
const POLL = 60

export async function driveRewind(t: RewindTerminal, target: RewindTarget, mode: RewindMode, o: RewindOpts = {}): Promise<RewindResult> {
  const now = o.now ?? Date.now
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  /** Read until `get` finds something, for `ms` at most. */
  const until = async <T>(get: () => Promise<T | null>, ms: number): Promise<T | null> => {
    for (let waited = 0; ; waited += POLL) {
      const v = await get()
      if (v !== null) return v
      if (waited >= ms) return null
      await sleep(POLL)
    }
  }
  const draft = async () => promptDraft(await t.rows(true))
  const list = async () => parseRewindList(await t.rows())
  const confirm = async () => parseRewindConfirm(await t.rows())
  /** Close the menu, whichever page it is on: nothing was restored. */
  const back = async (message: string): Promise<RewindResult> => {
    for (let i = 0; i < 2 && rewindMenuOpen(await t.rows()); i++) {
      t.write(ESC)
      await sleep(300)
    }
    return { ok: false, message }
  }
  const TYPED = 'You typed in its terminal, so the rewind stopped. Nothing was restored.'

  if (o.working || screenBusy(await t.rows())) {
    if (!o.interrupt) return { ok: false, busy: true, message: 'The session is working. Interrupt it, or wait until it is idle.' }
    t.write(ESC)
    await sleep(600)
    if (!(await until(async () => (screenBusy(await t.rows()) ? null : true), 15_000))) return { ok: false, busy: true, message: 'The session did not stop. Nothing was restored.' }
    await sleep(400)
  }

  const typed = await until(draft, 3000)
  if (typed === null) return { ok: false, message: 'Its prompt is not on screen (a question or a menu is open). Open its Terminal tab, close that, and try again.' }
  if (typed) {
    // A rewind leaves the old prompt in the box, and so does an interrupt before the first answer.
    const same = (a: string) => a.replace(/\s+/g, ' ').trim() === typed.replace(/\s+/g, ' ').trim()
    if (!target.mayClear.some(same)) return { ok: false, message: 'There is text in its prompt. Send it or clear it first, so it is not lost.' }
    for (let i = 0; i <= typed.split('\n').length * 2 && (await draft()); i++) {
      t.write(CLEAR)
      await sleep(80)
    }
    if (await draft()) return { ok: false, message: 'There is text in its prompt that could not be cleared. Clear it and try again.' }
  }
  if (t.touched()) return { ok: false, message: TYPED }

  t.write('/rewind')
  if (!(await until(async () => ((await draft()) === '/rewind' ? true : null), 3000))) {
    if ((await draft()) === '/rewind') t.write(CLEAR)
    return { ok: false, message: 'Claude Code did not take the /rewind command. Try it in its Terminal tab.' }
  }
  if (t.touched()) return { ok: false, message: TYPED }
  await sleep(150)
  t.write(ENTER)
  let at = await until(list, 6000)
  if (!at) return back('Claude Code did not open its rewind menu. Its terminal may be too small: open its Terminal tab, make it taller, and try again.')

  // Up from the newest: this prompt is the n-th row that reads like it.
  let seen = 0
  for (let i = 0; ; i++) {
    if (at.selected !== null && rowMatches(at.selected, target.text)) {
      const row = at.selected
      seen++
      if (seen >= Math.max(1, target.since.filter((p) => rowMatches(row, p)).length)) break
    }
    if (i >= MAX_UPS) return back('This prompt is too far back to reach in Claude Code’s rewind menu.')
    if (t.touched()) return back(TYPED)
    const before: string = at.key
    t.write(UP)
    const next = await until(async () => {
      const l = await list()
      return l && l.key !== before ? l : null
    }, 900)
    if (!next) return back('Claude Code no longer lists this prompt (the conversation was compacted or resumed since). Nothing was restored.')
    at = next
  }

  if (t.touched()) return back(TYPED)
  t.write(ENTER)
  const page = await until(confirm, 4000)
  if (!page) return back('Claude Code’s confirmation did not show. Its terminal may be too small: make it taller and try again.')
  if (!confirmMatches(page, target.text, target.at, now())) return back('Claude Code’s menu showed another prompt than the one you picked. Nothing was restored.')
  const key = rewindOption(page, mode)
  if (!key) return back(mode === 'code' ? 'Claude Code has no code to restore for this prompt.' : `Claude Code does not offer “${REWIND_LABEL[mode]}” here. Nothing was restored.`)
  if (t.touched()) return back(TYPED)
  t.write(key)
  // Done when the prompt box is back.
  const done = await until(async () => (rewindMenuOpen(await t.rows()) || (await draft()) === null ? null : true), 20_000)
  if (!done) return { ok: false, message: 'Claude Code did not finish the rewind. Look at its Terminal tab.' }
  return { ok: true, message: mode === 'code' ? 'Code restored.' : mode === 'both' ? 'Code and conversation restored.' : 'Conversation restored.' }
}

/** Files over this are not compared line by line. */
const DIFF_MAX_BYTES = 5 * 1024 * 1024

const read = (p: string) => readFile(p).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : Promise.reject(e)))

/** Where Claude Code keeps a session's saved copies: `file-history/<session>` beside `projects/`. */
export const backupDir = (transcript: string, sessionId: string) => join(dirname(dirname(dirname(transcript))), 'file-history', sessionId)

/** The real path of a tracked file (Claude Code names it relative to the session's folder when inside). */
export function trackedPath(path: string, b: FileBackup, cwd: string): string {
  return b.dir ? join(b.dir, basename(path)) : isAbsolute(path) ? path : join(cwd, path)
}

/** What turns the file as it is now into the saved copy: + and − as the rewind will change it. */
export async function restoreDiff(run: Runner, now: string | null, saved: string | null): Promise<{ add: number; del: number; binary: boolean; patch: string }> {
  // git reads /dev/null as "no file" on every platform.
  const r = await run('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--numstat', '--patch', '--', now ?? '/dev/null', saved ?? '/dev/null'], { timeoutMs: 15_000 })
  const n = /^(\d+|-)\t(\d+|-)\t/.exec(r.stdout)
  const at = r.stdout.indexOf('diff --git ')
  return { add: Number(n?.[1]) || 0, del: Number(n?.[2]) || 0, binary: n?.[1] === '-', patch: at >= 0 ? r.stdout.slice(at) : '' }
}

export interface RestoreFile extends RewindFile {
  /** The saved copy; null: the file did not exist then. */
  saved: string | null
  /** The path as the session's tools may have named it, when that differs. */
  also?: string
}

/** The files a rewind of the code will change: those that differ now from their saved copies. */
/**
 * `path` as shown inside the folder `cwd` (forward slashes), or null outside it. Node's own paths, not
 * `relativeTo`: that one reads paths a session printed and knows only `/`, so on Windows it found nothing.
 */
function relIn(cwd: string, path: string): string | null {
  const r = relative(cwd, path)
  return !r || r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r) ? null : r.split(sep).join('/')
}

export async function rewindFiles(run: Runner, files: Map<string, FileBackup>, dir: string, cwd: string): Promise<RestoreFile[]> {
  const out: RestoreFile[] = []
  for (const [name, b] of files) {
    const path = trackedPath(name, b, cwd)
    // A name from a record, never a path of its own.
    const saved = b.name === null ? null : join(dir, basename(b.name))
    const have = await read(path)
    const want = saved === null ? null : await read(saved)
    const base = { path, rel: relIn(cwd, path), saved }
    const named = isAbsolute(name) ? name : join(cwd, name)
    const also = named === path ? {} : { also: named }
    if (saved !== null && want === null) {
      out.push({ ...base, ...also, change: 'changed', add: 0, del: 0, missing: true })
      continue
    }
    if (have === null ? want === null : want !== null && have.equals(want)) continue
    const big = Math.max(have?.length ?? 0, want?.length ?? 0) > DIFF_MAX_BYTES
    const d = big ? { add: 0, del: 0, binary: true } : await restoreDiff(run, have === null ? null : path, saved)
    out.push({ ...base, ...also, change: want === null ? 'deleted' : have === null ? 'recreated' : 'changed', add: d.add, del: d.del, ...(d.binary ? { binary: true as const } : {}) })
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : 1))
}

export async function tooBigToDiff(f: RestoreFile): Promise<boolean> {
  const size = async (p: string | null) => (p ? ((await stat(p).catch(() => null))?.size ?? 0) : 0)
  return Math.max(await size(f.path), await size(f.saved)) > DIFF_MAX_BYTES
}

/** ponytail: the newest records of all sessions; an older code-only rewind loses its marker. */
const KEEP = 500

/** `rewinds.json`: rewinds made from MasterDeck. Claude Code's transcript shows them late or not at all. */
export class RewindStore {
  private recs: RewindRecord[] | null = null
  constructor(private file: string) {}

  list(): RewindRecord[] {
    if (!this.recs) {
      try {
        this.recs = parseRewinds(JSON.parse(readFileSync(this.file, 'utf8')))
      } catch {
        this.recs = []
      }
    }
    return this.recs
  }

  add(r: RewindRecord): void {
    this.recs = [...this.list(), r].slice(-KEEP)
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.recs, null, 1))
      renameSync(`${this.file}.tmp`, this.file)
    } catch (e) {
      console.error(`rewinds: ${String(e)}`)
    }
  }
}
