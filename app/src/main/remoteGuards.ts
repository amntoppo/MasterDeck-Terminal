import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { insideRoot } from '@shared/filePath'
import { isDiffBase, type DiffBase } from '@shared/sessionTabs'

/**
 * A call on a session's files (its tabs, Details → Diff / Files), from the window or the web app:
 * the folder is the listed session's own `cwd`, looked up by key, never a folder the caller names;
 * a path must stay inside it (`insideRoot`; main's reader then checks the real path) and a base is
 * one of the two the Diff tab offers.
 */
export function sessionFileCall(
  sessions: { key: string; cwd: string }[],
  key: unknown,
  want: { path?: unknown; base?: unknown } = {},
): { ok: true; root: string; path?: string; base?: DiffBase } | { ok: false; message: string } {
  const s = typeof key === 'string' ? sessions.find((x) => x.key === key) : undefined
  if (!s) return { ok: false, message: 'That session is not listed.' }
  if (!s.cwd) return { ok: false, message: 'That session has no folder.' }
  const out: { ok: true; root: string; path?: string; base?: DiffBase } = { ok: true, root: s.cwd }
  if ('path' in want) {
    const p = insideRoot(want.path)
    if (!p) return { ok: false, message: "Not a path in the session's folder." }
    out.path = p
  }
  if ('base' in want) {
    if (!isDiffBase(want.base)) return { ok: false, message: 'Not a diff base.' }
    out.base = want.base
  }
  return out
}

/**
 * A remote save merges over the full current settings (a malformed payload changes nothing) and never changes
 * remoteEnabled (settings saves replace the whole object), nor the Mac's theme (a browser keeps its own).
 */
export function remoteSettings(patch: unknown, current: object): Record<string, unknown> {
  const p = patch && typeof patch === 'object' && !Array.isArray(patch) ? (patch as Record<string, unknown>) : {}
  const c = current as { remoteEnabled?: unknown; theme?: unknown; autoDownloadUpdates?: unknown; updateChannel?: unknown; startView?: unknown; alwaysAllowWorktree?: unknown; notifyMobileSeen?: unknown }
  // A browser never updates the Mac, so it never changes how the Mac updates either. Open on
  // (startView) is the Mac's; a browser keeps its own (md.startView).
  return {
    ...current,
    ...p,
    remoteEnabled: c.remoteEnabled,
    theme: c.theme,
    autoDownloadUpdates: c.autoDownloadUpdates,
    updateChannel: c.updateChannel,
    startView: c.startView,
    // A standing permission for every session on the Mac: only the Mac's own window gives or takes it.
    alwaysAllowWorktree: c.alwaysAllowWorktree,
    // The Mac's own mark that its Mobile push cells were chosen: a browser cannot reset them to the defaults.
    notifyMobileSeen: c.notifyMobileSeen,
  }
}

/** Only dirs the deck already knows (workspace repos, session cwds); path.resolve normalises trailing slashes and `..`. */
export function knownDirsOnly(dirs: string[], known: Iterable<string>): string[] {
  const ok = new Set([...known].map((d) => resolve(d)))
  return dirs.map((d) => resolve(d)).filter((d) => ok.has(d))
}

/** A folder's real path (links followed), or null when it is not there. */
function real(dir: string): string | null {
  try {
    return realpathSync(dir)
  } catch {
    return null
  }
}

/**
 * The folder a draft is asked for (the Start dialog's Choose folder…). From the Mac's own window it
 * must be an absolute path to a folder that is there. From a browser only one of `known`, the
 * folders MasterDeck found itself (the web app's pick of the workspace repositories), compared as
 * real paths so a link cannot lead out of them; anything else is refused, never typed in.
 */
export function chosenFolder(
  remote: boolean,
  cwd: unknown,
  known: Iterable<string> = [],
): { ok: true; cwd?: string } | { ok: false; message: string } {
  if (cwd === undefined || cwd === null || cwd === '') return { ok: true }
  if (typeof cwd !== 'string') return { ok: false, message: 'not a folder on this Mac' }
  if (remote) {
    const want = isAbsolute(cwd) ? real(cwd) : null
    const hit = want === null ? undefined : [...known].find((k) => real(k) === want)
    return hit !== undefined
      ? { ok: true, cwd: hit }
      : { ok: false, message: `From the web app a session starts only in one of the workspace's repositories: ${cwd} is not one.` }
  }
  let dir = false
  try {
    dir = isAbsolute(cwd) && statSync(cwd).isDirectory()
  } catch {
    dir = false
  }
  return dir ? { ok: true, cwd } : { ok: false, message: `not a folder on this Mac: ${cwd}` }
}

/**
 * The folder **Open Claude there…** runs `claude` in, for the user to answer Claude Code's trust
 * prompt: only from the Mac's own window (a browser or a phone has no tab for it), and only an
 * absolute path to a folder that is there (anything else would start claude in another folder).
 */
export function claudeFolder(remote: boolean, cwd: unknown): { ok: true; cwd: string } | { ok: false; message: string } {
  if (remote) return { ok: false, message: 'Do this on your Mac: open Claude in that folder once and accept its prompt.' }
  if (typeof cwd !== 'string' || !cwd) return { ok: false, message: 'not a folder on this Mac' }
  const r = chosenFolder(false, cwd)
  return r.ok ? { ok: true, cwd } : r
}

/**
 * The checkout the Start dialog's **Create worktree** makes a worktree in: only from the Mac's own
 * window (git runs in a folder on this Mac), and only an absolute path to a folder that is there.
 */
export function worktreeFolder(remote: boolean, cwd: unknown): { ok: true; cwd: string } | { ok: false; message: string } {
  if (remote) return { ok: false, message: 'A worktree is made from the Mac: start this ticket there, or start without one.' }
  if (typeof cwd !== 'string' || !cwd) return { ok: false, message: 'not a folder on this Mac' }
  const r = chosenFolder(false, cwd)
  return r.ok ? { ok: true, cwd } : r
}

/**
 * An inbox action as the `inboxAct` handler passes it on. The paired web app's actions take the
 * same path as the window's (reply, approve and the rest, unchanged); only **Open Claude there…**
 * (`trust`), which opens a tab on the Mac, and a meeting item's Open, Match again and Try again, are
 * refused for a browser, whatever the item allows.
 */
export function inboxActCall(
  remote: boolean,
  id: unknown,
  type: unknown,
  payload: unknown,
): { ok: true; id: string; type: string; payload: Record<string, unknown> } | { ok: false; message: string } {
  if (typeof id !== 'string' || typeof type !== 'string') return { ok: false, message: 'bad inbox action' }
  if (remote && type === 'trust') return claudeFolder(true, null) as { ok: false; message: string }
  // A meeting is opened, matched or transcribed again from the Mac's window only (meetings:* are blocked for a browser).
  if (remote && (type === 'rematch' || type === 'retry' || (type === 'open' && id.startsWith('meeting:')))) return { ok: false, message: 'Do this in MasterDeck on the Mac.' }
  return { ok: true, id, type, payload: payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {} }
}

/** The part of the Updater the update:* handlers call (main/updater.ts). */
interface UpdaterCalls {
  state(): unknown
  check(): Promise<unknown>
  download(): Promise<unknown>
  remindLater(): unknown
}

/**
 * update:* (in-app updates, #122): the Mac's window only. DECK_ACCESS blocks them for the web; a
 * call that reaches main from a browser anyway gets null (Restart: a refusal) and runs nothing.
 */
export function updateHandlers(updater: () => UpdaterCalls | null, restart: () => Promise<{ ok: boolean; message?: string }>) {
  return {
    state: async (remote: boolean) => (remote ? null : (updater()?.state() ?? null)),
    check: async (remote: boolean) => (remote ? null : ((await updater()?.check()) ?? null)),
    download: async (remote: boolean) => (remote ? null : ((await updater()?.download()) ?? null)),
    later: async (remote: boolean) => (remote ? null : (updater()?.remindLater() ?? null)),
    restart: async (remote: boolean) => (remote ? { ok: false, message: "Updates are the Mac's own" } : restart()),
  }
}

/**
 * The PTY size rule (spec §4, changed by #192): one size per PTY. A pane the Mac's window does not
 * show takes the latest browser size. A pane it shows has the window's size, until someone types
 * into it from a browser: then it takes that browser's size (`typed`), and keeps it until the Mac
 * types into it, shows or resizes it again, or the browser's view goes (`remoteGone`). The window
 * reports a shown pane with cols > 0 (ptyOpen/ptyResize) and a hidden one with 0.
 * ponytail: one flag per pane id; two Mac views of one pane (split) hiding one clears it until the other resizes.
 * ponytail: a browser that disconnects holding a size keeps it until the Mac's next key, show or resize.
 */
export class MacPanes {
  /** The panes the window shows, at the size it last gave. */
  private shown = new Map<string, Size>()
  /** The size a browser's view last asked for. */
  private wanted = new Map<string, Size>()
  /** Shown panes whose size a browser holds. */
  private lent = new Set<string>()
  /** A ptyOpen/ptyResize from the Mac's window: it has the pane's size (again). */
  local(id: string, cols: number, rows = 0): void {
    if (cols > 0) this.shown.set(id, [cols, rows])
    else this.shown.delete(id)
    this.lent.delete(id)
  }
  /** Whether the window shows the pane now. */
  shows(id: string): boolean {
    return this.shown.has(id)
  }
  closed(id: string): void {
    this.shown.delete(id)
    this.wanted.delete(id)
    this.lent.delete(id)
  }
  /** The size a browser may apply now, or null (the Mac shows the pane and has its size, or no size given). */
  remoteSize(id: string, cols: number, rows: number): Size | null {
    if (!(cols > 0 && rows > 0)) return null
    this.wanted.set(id, [cols, rows])
    return this.shown.has(id) && !this.lent.has(id) ? null : [cols, rows]
  }
  /** A browser's view of the pane went (hidden, closed): the size the pane goes back to, or null. */
  remoteGone(id: string): Size | null {
    this.wanted.delete(id)
    return this.lent.delete(id) ? this.back(id) : null
  }
  /** Someone typed into the pane (`remote`: from a browser): the size it takes now, or null (no change). */
  typed(id: string, remote: boolean): Size | null {
    if (!remote) return this.lent.delete(id) ? this.back(id) : null
    const want = this.wanted.get(id)
    if (!want || !this.shown.has(id) || this.lent.has(id)) return null
    this.lent.add(id)
    return want
  }
  private back(id: string): Size | null {
    const s = this.shown.get(id)
    return s && s[0] > 0 && s[1] > 0 ? s : null
  }
}
type Size = [number, number]
