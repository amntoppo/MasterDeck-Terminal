import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AssignRequest, QueueEdit } from '@shared/ipc'
import { MASTER_NAME } from '@shared/derive'
import { CommandInput, type Command, type CommandResult, type SessionRead } from '@shared/remote'
import { sameTicket, type Ticket } from '@shared/ticket'
import { isNotTrusted, remoteTrustMessage } from '@shared/trust'
import type { AppState, CliResult, DraftAssign, Session } from '@shared/types'

export interface RemoteDeps {
  state(): AppState | null
  /**
   * While `state()` is null: why the session list cannot load (`claude agents` fails), a final
   * answer; null while it is only loading (answered transiently, run again later).
   */
  notLoaded?(): string | null
  /** The inbox's act + sources.changed(), as the inboxAct IPC handler does. */
  inboxAct(itemId: string, type: string, payload: Record<string, unknown>): Promise<CliResult>
  draftAssign(t: Ticket): Promise<{ ok: true; draft: DraftAssign } | { ok: false; message: string }>
  startAssign(req: AssignRequest): Promise<CliResult>
  /** `claude stop <bgId>` without the confirm dialog, then refresh the session list. */
  stopBg(bgId: string): Promise<CliResult>
  resume(sessionId: string, name: string, cwd: string | null): Promise<CliResult>
  sendNow(s: Session, text: string): Promise<CliResult>
  queueEdit(sessionId: string, edit: QueueEdit): CliResult
  setManualStatus(key: string, status: unknown): CliResult
  /** isMulti(getConfig()): two or more accounts in the config (ahead of state.ghAccounts at startup). */
  isMulti(): boolean
  /** The logins in the config. */
  configLogins(): string[]
  /** The Board's own status move (the `board:setStatus` handler): as the board's account, then the card noted as moved. Absent: this build cannot. */
  moveCard?(t: Ticket & { project?: string | null }, status: string): Promise<CliResult>
  /** The session's last turns from its transcript; null when it has none to read. Absent: this build cannot read. */
  readTurns?(s: Session, turns: number): SessionRead | null
}

/** `transient`: not a final answer (MasterDeck is still loading); the caller runs it again later. */
export type RemoteOutcome = CommandResult & { status?: 'stale'; transient?: true }

const KEEP = 500
const LOADING = 'MasterDeck is still loading; try again'
const MASTER_MSG = 'master-agent cannot be controlled remotely'
const STALE: RemoteOutcome = { ok: false, status: 'stale', message: 'that is no longer waiting on you' }

/**
 * Commands from the remote backend, run through the same functions as the window's buttons. Each
 * command id runs once: its outcome is kept (the last 500, in `remote-done.json`) and returned again
 * if the backend re-sends it after a reconnect.
 */
export class RemoteCommands {
  private done = new Map<string, RemoteOutcome>()
  private running = new Map<string, Promise<RemoteOutcome>>()

  constructor(
    private deps: RemoteDeps,
    private file: string,
  ) {
    try {
      const rows = JSON.parse(readFileSync(file, 'utf8')) as [string, RemoteOutcome][]
      if (Array.isArray(rows)) for (const [id, r] of rows) if (typeof id === 'string' && r && typeof r === 'object') this.done.set(id, r)
    } catch {
      // first run
    }
  }

  /**
   * Outcomes are recorded after the handler finishes, so a crash mid-run means at-least-once on
   * redelivery (the command may run again).
   */
  run(cmd: Command): Promise<RemoteOutcome> {
    const prev = this.done.get(cmd.id) ?? this.readBack(cmd.id)
    if (prev) return Promise.resolve(prev)
    const inflight = this.running.get(cmd.id)
    if (inflight) return inflight
    const p = this.checked(cmd)
      .catch((e): RemoteOutcome => ({ ok: false, message: `failed: ${String(e)}` }))
      .then((r) => {
        // A read is not remembered: what it returned is a conversation, which is not kept in this file, and it may
        // run twice without harm. Remembering each would also push the run-once records of real commands out.
        if (!r.transient && cmd.type !== 'session.read') this.remember(cmd.id, r)
        this.running.delete(cmd.id)
        return r
      })
    this.running.set(cmd.id, p)
    return p
  }

  /**
   * The backend validates too, but a client token is less trusted than the desktop: check the
   * command against the same wire contract here and run the parsed (defaulted) form.
   */
  private async checked(cmd: Command): Promise<RemoteOutcome> {
    const { id, createdAt, by, ...input } = cmd
    const parsed = CommandInput.safeParse(input)
    if (!parsed.success) return { ok: false, message: 'bad command' }
    return this.exec({ ...parsed.data, id, createdAt, by })
  }

  /** Another instance (an earlier launch) may have run it since this one loaded. */
  private readBack(id: string): RemoteOutcome | undefined {
    try {
      const rows = JSON.parse(readFileSync(this.file, 'utf8')) as [string, RemoteOutcome][]
      return rows.find(([x]) => x === id)?.[1]
    } catch {
      return undefined
    }
  }

  private remember(id: string, r: RemoteOutcome): void {
    this.done.set(id, r)
    while (this.done.size > KEEP) this.done.delete(this.done.keys().next().value!)
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(`${this.file}.tmp`, JSON.stringify([...this.done]))
      renameSync(`${this.file}.tmp`, this.file)
    } catch (e) {
      console.error('remote-done write failed', e)
      // kept in memory; the file is written again next time
    }
  }

  private async exec(cmd: Command): Promise<RemoteOutcome> {
    const st = this.deps.state()
    if (!st) {
      // A failing `claude agents` is answered at once: a transient answer would hold CloudSync's queue a minute per command.
      const why = this.deps.notLoaded?.() ?? null
      return why ? { ok: false, message: why } : { ok: false, transient: true, message: LOADING }
    }
    const by = `remote:${cmd.by}`.slice(0, 40)
    const session = (key: string) => st.sessions.find((s) => s.key === key)
    switch (cmd.type) {
      case 'inbox.act':
      case 'inbox.snooze':
      case 'inbox.dismiss': {
        const live = [...st.inbox.open, ...st.inbox.snoozed].some((e) => e.item.id === cmd.itemId)
        if (!live) return STALE
        if (cmd.type === 'inbox.snooze') return this.deps.inboxAct(cmd.itemId, 'snooze', { minutes: cmd.args.minutes, by })
        if (cmd.type === 'inbox.dismiss') return this.deps.inboxAct(cmd.itemId, 'dismiss', { by })
        const { action, ...rest } = cmd.args
        return this.deps.inboxAct(cmd.itemId, action, { ...rest, by })
      }
      case 'session.start': {
        // One account: the field is dropped and the session starts as today (F7). Two or more: it must be a configured
        // login that is healthy now; ghAccounts lags the config, so an unlisted one fails closed (never dropped).
        let account: string | undefined
        if (cmd.args.account && this.deps.isMulti()) {
          const want = cmd.args.account.toLowerCase()
          const login = this.deps.configLogins().find((l) => l.toLowerCase() === want)
          if (!login) return { ok: false, message: `${cmd.args.account} is not a GitHub account connected on this Mac` }
          const st2 = (st.ghAccounts ?? []).find((a) => a.login.toLowerCase() === want)
          if (!st2) return { ok: false, message: 'GitHub accounts are still loading on this Mac; try again in a few seconds' }
          if (!st2.healthy) return { ok: false, message: `${login} is not a GitHub account connected on this Mac` }
          account = login
        }
        const d = await this.deps.draftAssign({ repo: cmd.args.repo ?? null, number: cmd.args.issue })
        if (!d.ok) return { ok: false, message: d.message }
        const prompt = cmd.args.prompt?.trim()
        const req: AssignRequest = {
          issue: d.draft.issue,
          repo: d.draft.repo ?? null,
          name: d.draft.name,
          cwd: d.draft.cwd,
          prompt: prompt || d.draft.prompt,
          proposalId: d.draft.proposalId,
          edited: !!prompt,
          approved: false,
          ...(cmd.args.model ? { model: cmd.args.model } : {}),
          ...(account ? { account } : {}),
        }
        const r = await this.deps.startAssign(req)
        // No tab can open on a phone: say where to fix it. The held start is in Needs you (Try again).
        return !r.ok && isNotTrusted(r.message) ? { ok: false, message: remoteTrustMessage(req.cwd) } : r
      }
      case 'session.stop': {
        const s = session(cmd.args.key)
        if (!s) return { ok: false, message: 'session not found' }
        if (s.name === MASTER_NAME) return { ok: false, message: MASTER_MSG }
        if (!s.bgId) return { ok: false, message: `${s.name} runs in another terminal; only background sessions can be stopped remotely` }
        return this.deps.stopBg(s.bgId)
      }
      case 'session.resume': {
        const s = session(cmd.args.key)
        if (!s) return { ok: false, message: 'session not found' }
        if (s.name === MASTER_NAME) return { ok: false, message: MASTER_MSG }
        if (s.state !== 'done' && s.state !== 'suspended') return { ok: false, message: `${s.name} is ${s.state}, not stopped` }
        return this.deps.resume(s.sessionId, s.name, s.cwd)
      }
      case 'session.send': {
        const s = session(cmd.args.key)
        if (!s || s.state === 'done') return { ok: false, message: 'session not found' }
        if (s.name === MASTER_NAME) return { ok: false, message: MASTER_MSG }
        if (s.state === 'needs-input') return { ok: false, message: `${s.name} is waiting on a prompt; answer it from Needs you instead` }
        if (s.state === 'suspended') return { ok: false, message: `${s.name} is suspended; resume it first` }
        if (cmd.args.via === 'now' || s.state === 'idle') return this.deps.sendNow(s, cmd.args.text)
        if (!st.hooks.queue)
          return { ok: false, message: "nothing runs /queue on this machine (no complete queue hook is installed), so a queued message would never be sent; send it now instead" }
        return this.deps.queueEdit(s.sessionId, { op: 'add', text: cmd.args.text })
      }
      case 'queue.edit': {
        const s = session(cmd.args.key)
        if (!s) return { ok: false, message: 'session not found' }
        if (s.name === MASTER_NAME) return { ok: false, message: MASTER_MSG }
        const { ok, message } = this.deps.queueEdit(s.sessionId, cmd.args.edit as QueueEdit)
        return { ok, message }
      }
      case 'session.setStatus': {
        const s = session(cmd.args.key)
        if (!s || s.state === 'done') return { ok: false, message: 'session not found' }
        if (s.name === MASTER_NAME) return { ok: false, message: MASTER_MSG }
        return this.deps.setManualStatus(cmd.args.key, cmd.args.status)
      }
      case 'card.move': {
        const card = st.board?.cards.find((c) => sameTicket(c, { repo: cmd.args.repo ?? null, number: cmd.args.issue }))
        if (!card) return { ok: false, message: 'that ticket is not on the board' }
        // A card with no board has columns MasterDeck works out: there is nothing to write.
        if (card.derived || !card.project) return { ok: false, message: 'that ticket is not on a GitHub board, so it cannot be moved' }
        const want = cmd.args.status.trim().toLowerCase()
        // The card's own board's columns: two boards may spell a column differently.
        const columns = st.board!.projects?.find((p) => p.key === card.project)?.columns ?? st.board!.columns
        const column = columns.find((c) => c.toLowerCase() === want)
        if (!column) return { ok: false, message: `the board has no column "${cmd.args.status.trim()}"` }
        if (card.status === column) return { ok: true, message: `already in ${column}` }
        if (!this.deps.moveCard) return { ok: false, message: 'unsupported: card.move' }
        const r = await this.deps.moveCard({ repo: card.repo ?? null, number: card.number, project: card.project }, column)
        return { ok: r.ok, message: r.message }
      }
      case 'session.read': {
        const s = session(cmd.args.key)
        if (!s) return { ok: false, message: 'session not found' }
        const read = this.deps.readTurns?.(s, cmd.args.turns) ?? null
        if (!read || !read.turns.length) return { ok: false, message: `${s.name} has nothing to read yet` }
        return { ok: true, message: `${read.turns.length} turn${read.turns.length === 1 ? '' : 's'}`, data: read }
      }
      default:
        return { ok: false, message: `unsupported: ${(cmd as { type: string }).type}` }
    }
  }
}
