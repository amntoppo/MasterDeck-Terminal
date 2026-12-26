import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import * as pty from "node-pty";
import { Terminal } from "@xterm/headless";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { isSafeBgId, paneCommand } from "@shared/paneCommand";
import type { PaneSpec } from "@shared/types";
import type { PtyOpenResult } from "@shared/ipc";
import { isTyping } from "@shared/heldMessages";
import { claudeFolder } from "./remoteGuards";

const REPLAY_MAX = 200 * 1024;
/** Lines of scrollback the mirror keeps, and so the most a snapshot carries. */
const MIRROR_SCROLLBACK = 1000;
/** A snapshot longer than this (characters) is taken again with less scrollback: it must fit one frame to a browser. */
const SNAPSHOT_MAX = 400 * 1024;

/** A pane's screen kept by a terminal with no display, so a view that attaches late gets the screen, not raw output. */
interface Mirror {
  term: Terminal;
  serialize: SerializeAddon;
}

/** A terminal's side: at least 2, and never a size no screen has (it sizes the mirror's memory). */
const clampSize = (n: number) => Math.min(Math.max(Math.floor(n) || 2, 2), 1000);
function mirror(cols: number, rows: number): Mirror {
  const term = new Terminal({ cols, rows, scrollback: MIRROR_SCROLLBACK, allowProposedApi: true });
  const serialize = new SerializeAddon();
  // The addons are typed for the browser's Terminal; the one without a display has the same API for them.
  term.loadAddon(serialize as never);
  term.loadAddon(new Unicode11Addon() as never);
  term.unicode.activeVersion = "11";
  return { term, serialize };
}

/** The pane's raw output as views get it: the last `REPLAY_MAX` characters. */
const kept = (p: Pane): string => (p.buffer.length > REPLAY_MAX ? p.buffer.slice(-REPLAY_MAX) : p.buffer);

interface Pane {
  /** What it runs (`PaneSpec.kind`). */
  kind: PaneSpec["kind"];
  proc: pty.IPty | null;
  /** The raw output kept: up to twice `REPLAY_MAX` between cuts; read through `kept`. */
  buffer: string;
  /** Total characters emitted so far; lets a view drop data already in its replay. */
  seq: number;
  exited: boolean;
  /** Its size now, to render its screen as it stands (`screen`). */
  cols: number;
  rows: number;
  /** When the user last typed into it (`input`); 0: never. */
  inputAt: number;
  /** Its screen as it stands (`snapshot`); null if it could not be made. */
  mirror: Mirror | null;
}

/**
 * One PTY per pane id. Tabs keep their PTY while they exist so switching tabs keeps scrollback;
 * the output so far is replayed when a terminal view mounts again. Closing a pane kills only the
 * `claude attach` process; the background session keeps running.
 */
export class PtyManager {
  private panes = new Map<string, Pane>();

  /**
   * Whether a new pane keeps a mirror from its first output (a browser may attach: one is approved).
   * Without one nothing is parsed twice; the mirror is made from the raw output at the first attach.
   */
  mirrors: () => boolean = () => true;

  constructor(
    private env: () => NodeJS.ProcessEnv,
    private send: (channel: string, ...args: unknown[]) => void,
    private claude: () => string,
    /** An empty folder of its own for the Setup installer session (not the home folder to trust). */
    private installerDir: () => string = () => homedir(),
    /** The workflow builder's folder (its CLAUDE.md and drafts). */
    private builderDir: () => string = () => homedir(),
    /** The Board's ticket session: its folder, tab and account settings (one per tab with two or more accounts), or why not. */
    private ticketPane: (spec: { tab?: string; account?: string }) => { cwd: string; tab?: string; settings: string[] } | { error: string } = () => ({
      cwd: homedir(),
      settings: [],
    }),
    /** The workflow builder's account settings: the primary's with two or more accounts, else none. */
    private builderSettings: () => string[] = () => [],
    /** The Pull requests view's review session: its tab's folder and account settings, or why not. */
    private prReviewPane: (spec: { tab?: string; account?: string }) => { cwd: string; settings: string[] } | { error: string } = () => ({
      error: "no PR review here",
    }),
    /** Setup's "Let Claude do it" session folder (its CLAUDE.md and helper, written before it opens). */
    private setupDir: () => string = () => homedir(),
  ) {}

  /** `remote`: asked by a browser, which gets an existing pane only as the kind it really is. */
  open(id: string, spec: PaneSpec, cols: number, rows: number, remote = false): PtyOpenResult {
    const existing = this.panes.get(id);
    if (existing && remote && existing.kind !== spec?.kind)
      // Else a pane the browser may not open (claude in a folder, gh login) could be had by its
      // id, asked for as a shell.
      return { ok: false, replay: "", seq: 0, exited: true, message: "that terminal is open on the Mac only" };
    if (existing) {
      // An exited pane stays exited until the user asks to reattach (close, then open). A view
      // that remounts must not silently start a new `claude attach`, which resumes a parked session.
      // cols 0: a view that is not on screen; it must not resize what another view shows.
      if (!existing.exited && cols > 0 && rows > 0) this.resize(id, cols, rows);
      return {
        ok: true,
        replay: kept(existing),
        seq: existing.seq,
        exited: existing.exited,
      };
    }
    const testNoMaster =
      process.env.MASTERDECK_TEST_NO_MASTER_ATTACH === "1" &&
      id.startsWith("master:");
    if (
      spec.kind === "attach" &&
      (process.env.MASTERDECK_TEST_NO_ATTACH === "1" || testNoMaster)
    ) {
      return {
        ok: false,
        replay: "",
        seq: 0,
        exited: true,
        message: "attach disabled for this test run",
      };
    }
    if (spec.kind === "attach" && !isSafeBgId(spec.bgId)) {
      return {
        ok: false,
        replay: "",
        seq: 0,
        exited: true,
        message: `refusing unsafe background id ${spec.bgId}`,
      };
    }
    if (spec.kind === "claude-here") {
      // Never anywhere else: `startDir` falls back to home, where Claude Code would ask to trust home.
      const dir = claudeFolder(false, spec.cwd);
      if (!dir.ok) return { ok: false, replay: "", seq: 0, exited: true, message: dir.message };
    }
    const ticket = spec.kind === "ticket-builder" ? this.ticketPane(spec) : null;
    if (ticket && "error" in ticket)
      return { ok: false, replay: "", seq: 0, exited: true, message: ticket.error };
    const review = spec.kind === "pr-review" ? this.prReviewPane(spec) : null;
    if (review && "error" in review)
      return { ok: false, replay: "", seq: 0, exited: true, message: review.error };
    const cmd = paneCommand(
      ticket && spec.kind === "ticket-builder" ? { ...spec, tab: ticket.tab } : spec,
      process.platform,
      process.env.SHELL,
      this.claude(),
      ticket?.settings ?? review?.settings ?? (spec.kind === "builder" ? this.builderSettings() : []),
    );
    if (spec.kind === "installer") {
      cmd.cwd = this.installerDir();
      mkdirSync(cmd.cwd, { recursive: true });
    }
    if (spec.kind === "builder") {
      cmd.cwd = this.builderDir();
      mkdirSync(cmd.cwd, { recursive: true });
    }
    if (spec.kind === "setup-claude") {
      cmd.cwd = this.setupDir();
      mkdirSync(cmd.cwd, { recursive: true });
    }
    if (ticket) {
      cmd.cwd = ticket.cwd;
      mkdirSync(cmd.cwd, { recursive: true });
    }
    if (review) {
      cmd.cwd = review.cwd;
      mkdirSync(cmd.cwd, { recursive: true });
    }
    const pane: Pane = {
      kind: spec.kind,
      proc: null,
      buffer: "",
      seq: 0,
      exited: false,
      cols: cols > 0 ? Math.max(cols, 2) : 120,
      rows: rows > 0 ? Math.max(rows, 2) : 34,
      inputAt: 0,
      mirror: null,
    };
    // Kept from the start only where a browser may come (`mirrors`); else made at the first one's attach.
    if (this.mirrors()) this.mirrorOf(pane);
    this.panes.set(id, pane);
    try {
      const proc = pty.spawn(cmd.file, cmd.args, {
        name: "xterm-256color",
        cols: pane.cols,
        rows: pane.rows,
        cwd: startDir(cmd.cwd),
        env: {
          ...this.env(),
          TERM: "xterm-256color",
          COLORTERM: "truecolor",
        } as Record<string, string>,
      });
      pane.proc = proc;
      // A closed pane's process can still emit while a new pane reuses its id; drop those events.
      const current = () => this.panes.get(id) === pane;
      proc.onData((d) => {
        if (!current()) return;
        // Cut only once it holds twice what is kept: a cut copies the whole text, and a working
        // session's output comes in many small pieces (readers take the last REPLAY_MAX: `kept`).
        pane.buffer += d;
        if (pane.buffer.length > 2 * REPLAY_MAX) pane.buffer = pane.buffer.slice(-REPLAY_MAX);
        pane.seq += d.length;
        this.send(`pty:data:${id}`, d, pane.seq);
        try {
          pane.mirror?.term.write(d);
        } catch {
          // A mirror that cannot take more (xterm refuses past 50 MB waiting) is dropped: the pane's own
          // output must never depend on it. The next browser gets a new one from the raw output.
          this.dropMirror(pane);
        }
      });
      proc.onExit(({ exitCode }) => {
        pane.exited = true;
        pane.proc = null;
        if (current()) this.send(`pty:exit:${id}`, exitCode);
      });
      return { ok: true, replay: "", seq: 0, exited: false };
    } catch (e) {
      pane.exited = true;
      return {
        ok: false,
        replay: "",
        seq: 0,
        exited: true,
        message: `could not start ${cmd.file}: ${String(e)}`,
      };
    }
  }

  /** The last output of a pane (for spotting a prompt before typing into it). */
  tail(id: string, chars = 8000): string {
    return this.panes.get(id)?.buffer.slice(-chars) ?? "";
  }

  /** The panes whose id starts with `prefix`. */
  ids(prefix: string): string[] {
    return [...this.panes.keys()].filter((id) => id.startsWith(prefix));
  }

  /** A pane whose process is still running. */
  isAlive(id: string): boolean {
    const p = this.panes.get(id);
    return !!p && !p.exited && !!p.proc;
  }

  /** A pane with this id exists, running or exited. */
  has(id: string): boolean {
    return this.panes.has(id);
  }

  /** The pane's size now. */
  size(id: string): { cols: number; rows: number } | null {
    const p = this.panes.get(id);
    return p ? { cols: p.cols, rows: p.rows } : null;
  }

  /** The pane's output so far and its size: its screen as it stands, once rendered. */
  screen(id: string): { raw: string; cols: number; rows: number; seq: number } | null {
    const p = this.panes.get(id);
    return p ? { raw: kept(p), cols: p.cols, rows: p.rows, seq: p.seq } : null;
  }

  /**
   * `open` for a browser: a pane that already ran answers with its screen as it stands (`snapshot`)
   * instead of its raw output, which starts anywhere and was drawn at whatever size it had then.
   */
  async attach(id: string, spec: PaneSpec, cols: number, rows: number, remote = false): Promise<PtyOpenResult> {
    const r = this.open(id, spec, cols, rows, remote);
    if (!remote || !r.ok) return r;
    const s = await this.snapshot(id);
    return s ? { ...r, replay: s.replay, seq: s.seq } : r;
  }

  /**
   * The pane's screen now as output that draws it (scrollback, screen, cursor, modes, the alternate
   * screen), and the `seq` it stands at: output after it continues from exactly there.
   */
  snapshot(id: string): Promise<{ replay: string; seq: number } | null> {
    const p = this.panes.get(id);
    const m = p && (p.mirror ?? this.mirrorOf(p));
    if (!p || !m) return Promise.resolve(null);
    const seq = p.seq;
    return new Promise((resolve) => {
      // Writes are parsed in order: this callback runs once everything up to `seq` is on the mirror, and before anything later.
      m.term.write("", () => {
        try {
          let replay = "";
          for (const scrollback of [MIRROR_SCROLLBACK, 200, 0]) {
            replay = m.serialize.serialize({ scrollback });
            if (replay.length <= SNAPSHOT_MAX) break;
          }
          resolve({ replay, seq });
        } catch {
          resolve(null);
        }
      });
    });
  }

  /**
   * The pane's mirror, made if there is none: from the raw output kept (the last `REPLAY_MAX`
   * characters, so a mode set before that is not known to it; the program's next redraw is).
   */
  private mirrorOf(pane: Pane): Mirror | null {
    if (pane.mirror) return pane.mirror;
    try {
      pane.mirror = mirror(pane.cols, pane.rows);
      if (pane.buffer) pane.mirror.term.write(kept(pane));
    } catch {
      pane.mirror = null; // no mirror: a late view gets the raw output, as before
    }
    return pane.mirror;
  }

  private dropMirror(pane: Pane): void {
    const m = pane.mirror;
    pane.mirror = null;
    try {
      m?.term.dispose();
    } catch {
      // already gone
    }
  }

  /** When the user last typed into the pane (0: never). */
  inputAt(id: string): number {
    return this.panes.get(id)?.inputAt ?? 0;
  }

  /** Keys from a terminal view (the user, in the window or a browser); MasterDeck's own typing uses `write`. */
  input(id: string, data: string): void {
    const p = this.panes.get(id);
    if (p && isTyping(data)) p.inputAt = Date.now();
    p?.proc?.write(data);
  }

  write(id: string, data: string): void {
    this.panes.get(id)?.proc?.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    const p = this.panes.get(id);
    if (p && p.proc) {
      p.cols = clampSize(cols);
      p.rows = clampSize(rows);
      try {
        p.mirror?.term.resize(p.cols, p.rows);
      } catch {
        // a mirror that cannot follow is only a worse snapshot
      }
    }
    try {
      p?.proc?.resize(clampSize(cols), clampSize(rows));
    } catch {
      // resizing an exiting pty throws; harmless
    }
  }

  close(id: string): void {
    const p = this.panes.get(id);
    this.panes.delete(id);
    p?.mirror?.term.dispose();
    try {
      p?.proc?.kill();
    } catch {
      // already gone
    }
  }

  closeAll(): void {
    for (const id of [...this.panes.keys()]) this.close(id);
  }
}

/** Where a terminal starts: `~` expanded; home when the folder is missing (a node-pty spawn would fail). */
export function startDir(cwd: string | undefined): string {
  const home = homedir();
  const dir = cwd?.replace(/^~(?=$|[\\/])/, home);
  return dir && existsSync(dir) ? dir : home;
}
