import { randomUUID } from 'node:crypto'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { RewindRecord } from '@shared/rewind'
import { applyRewinds, canRewind, feedLine, filesAt, MAIN, nameLane, newVizState, setRewinds, vizDelta, wanted, type FileBackup, type LineRef, type VizAnswer, type VizDetail, type VizState, type VizTurn } from '@shared/visualize'

/**
 * Visualize (#189): a session's transcript (and its subagents') read into a `VizState`, a piece at
 * a time and only when a window asks. Each ask reads what the files gained since the last one, so a
 * long session is parsed once; nothing runs between asks (no timers, no watchers), and a session
 * nobody has looked at for a while is forgotten.
 */

const CHUNK = 1024 * 1024
/** A session not asked about for this long is dropped at the next ask of any session. */
const FORGET_MS = 10 * 60_000
/** Characters of an input or an output the side panel gets. */
const DETAIL_MAX = 30_000
const AROUND_TEXT_MAX = 4000
const NL = 0x0a

interface Follow {
  lane: string
  offset: number
  /** The bytes of an unfinished last line. */
  rest: Buffer
  named: boolean
}

interface Entry {
  sessionId: string
  path: string
  epoch: string
  state: VizState
  files: Map<string, Follow>
  usedAt: number
  /** One read at a time per session. */
  queue: Promise<unknown>
}

export interface AroundMessage {
  uuid: string
  role: string
  text: string
  at: number | null
}

/** A prompt the session can be rewound to (#200). */
export interface Checkpoint {
  turn: VizTurn & { uuid: string }
  /** Its whole text, as `/rewind` lists it. */
  text: string
  /** The prompts still in the conversation from it on, newest first. */
  since: string[]
  /** The file copies as they were before it; null: Claude Code kept none for it. */
  files: Map<string, FileBackup> | null
  /** Files changed since in ways Claude Code did not track. */
  untracked: boolean
  transcript: string
}

export class VizIndex {
  private entries = new Map<string, Entry>()

  constructor(
    /** The transcript of a session id, if it has one. */
    private transcriptOf: (sessionId: string) => string | null,
    /** The conversation around an entry of a transcript (the History reader's). */
    private around: (path: string, uuid: string) => Promise<{ messages: AroundMessage[]; focus: string | null } | null> = async () => null,
    private now: () => number = Date.now,
    /** The rewinds made from MasterDeck (all sessions': a transcript takes those of its own prompts). */
    private rewinds: () => RewindRecord[] = () => [],
  ) {}

  /** Sessions held in memory (for tests and the smoke check). */
  get size(): number {
    return this.entries.size
  }

  private entry(key: string, sessionId: string): Entry | null {
    const now = this.now()
    for (const [k, e] of this.entries) if (k !== key && now - e.usedAt > FORGET_MS) this.entries.delete(k)
    const path = this.transcriptOf(sessionId)
    if (!path) return null
    let e = this.entries.get(key)
    // A resume gave the session a new id and transcript: start over on that one.
    if (!e || e.sessionId !== sessionId || e.path !== path) {
      e = { sessionId, path, epoch: randomUUID(), state: newVizState(), files: new Map(), usedAt: now, queue: Promise.resolve() }
      this.entries.set(key, e)
    }
    e.usedAt = now
    return e
  }

  /** The session's subagent transcripts: `<transcript minus .jsonl>/subagents/agent-<id>.jsonl`. */
  private async subagents(e: Entry): Promise<{ path: string; id: string }[]> {
    const dir = join(dirname(e.path), e.sessionId, 'subagents')
    const names = await readdir(dir).catch(() => [] as string[])
    return names
      .filter((f) => f.startsWith('agent-') && f.endsWith('.jsonl'))
      .sort()
      .map((f) => ({ path: join(dir, f), id: f.slice('agent-'.length, -'.jsonl'.length) }))
  }

  /** Feed what `path` gained since the last read. False: the file shrank (rewritten). */
  private async follow(e: Entry, path: string, lane: string): Promise<boolean> {
    const size = (await stat(path).catch(() => null))?.size
    if (size === undefined) return true
    let f = e.files.get(path)
    if (!f) {
      f = { lane, offset: 0, rest: Buffer.alloc(0), named: false }
      e.files.set(path, f)
    }
    if (size < f.offset) return false
    if (size === f.offset) return true
    const fh = await open(path, 'r')
    try {
      while (f.offset < size) {
        const len = Math.min(CHUNK, size - f.offset)
        const buf = Buffer.alloc(len)
        const { bytesRead } = await fh.read(buf, 0, len, f.offset)
        if (bytesRead <= 0) break
        const data = f.rest.length ? Buffer.concat([f.rest, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead)
        // Where `data` starts in the file.
        const base = f.offset - f.rest.length
        f.offset += bytesRead
        let from = 0
        for (let nl = data.indexOf(NL, from); nl >= 0; nl = data.indexOf(NL, from)) {
          // Lines are cut on bytes, so a character split over two chunks is never decoded in halves;
          // a request record (megabytes) is skipped on its first bytes, undecoded.
          if (nl > from && wanted(data.toString('latin1', from, Math.min(nl, from + 32)))) {
            feedLine(e.state, lane, data.toString('utf8', from, nl), { file: path, offset: base + from, length: nl - from })
          }
          from = nl + 1
        }
        f.rest = Buffer.from(data.subarray(from))
        // Let the app breathe between chunks.
        await new Promise((r) => setImmediate(r))
      }
    } finally {
      await fh.close()
    }
    return true
  }

  private async refresh(e: Entry): Promise<boolean> {
    setRewinds(e.state, this.rewinds())
    const ok = await this.readFiles(e)
    // Those the transcript has not gone past yet: Claude Code writes nothing until the next prompt.
    if (ok) applyRewinds(e.state, this.now())
    return ok
  }

  /** The checkpoint of prompt `uuid`, read up to date; null: not a prompt this session can go back to. */
  async checkpoint(key: string, sessionId: string, uuid: string): Promise<Checkpoint | null> {
    const e = this.entry(key, sessionId)
    if (!e) return null
    return this.run(e, async () => {
      if (!(await this.refresh(e))) return null
      const st = e.state
      const turn = st.turns.find((t) => t.uuid === uuid)
      const text = st.prompts.get(uuid)
      if (!canRewind(turn) || text === undefined) return null
      const on = st.turns.filter((t) => t.n >= turn.n && canRewind(t))
      const snap = st.snaps.get(uuid)
      return {
        turn,
        text,
        since: on.map((t) => st.prompts.get(t.uuid ?? '') ?? t.prompt).reverse(),
        files: snap ? filesAt(st, uuid, await this.line(snap)) : null,
        untracked: on.some((t) => st.untracked.has(t.uuid ?? '')),
        transcript: e.path,
      }
    })
  }

  private async readFiles(e: Entry): Promise<boolean> {
    if (!(await this.follow(e, e.path, MAIN))) return false
    for (const sub of await this.subagents(e)) {
      const lane = `agent:${sub.id}`
      if (!(await this.follow(e, sub.path, lane))) return false
      const f = e.files.get(sub.path)
      if (f && !f.named && e.state.lanes.has(lane)) {
        // Its type and what it was asked, from the file Claude Code keeps beside it.
        const meta = await readFile(sub.path.replace(/\.jsonl$/, '.meta.json'), 'utf8')
          .then((t) => JSON.parse(t) as Record<string, unknown>)
          .catch(() => null)
        if (meta) {
          nameLane(e.state, lane, typeof meta.agentType === 'string' ? meta.agentType : 'Subagent', typeof meta.description === 'string' ? meta.description : '')
          f.named = true
        }
      }
    }
    return true
  }

  private run<T>(e: Entry, job: () => Promise<T>): Promise<T> {
    const next = e.queue.then(job, job)
    e.queue = next.catch(() => undefined)
    return next
  }

  /**
   * What changed after `since` for the window that holds `epoch`'s model (another epoch, or none:
   * everything), at most `max` items; the files are brought up to date first.
   */
  async read(key: string, sessionId: string, since: number, epoch: string, max: number, maxChars = Infinity): Promise<VizAnswer> {
    const first = this.entry(key, sessionId)
    if (!first) return { ok: false, message: 'This session has no transcript yet.' }
    return this.run(first, async () => {
      let e = first
      try {
        if (!(await this.refresh(e))) {
          // A transcript that shrank was rewritten: read it again from the start, under a new epoch.
          this.entries.delete(key)
          const again = this.entry(key, sessionId)
          if (!again) return { ok: false, message: 'This session has no transcript yet.' }
          e = again
          await this.refresh(e)
        }
      } catch (err) {
        return { ok: false, message: `The transcript could not be read: ${err instanceof Error ? err.message : String(err)}` }
      }
      return vizDelta(e.state, e.epoch, epoch === e.epoch && Number.isFinite(since) ? since : 0, max, maxChars)
    })
  }

  private async line(ref: LineRef | undefined): Promise<Record<string, unknown> | null> {
    if (!ref) return null
    const fh = await open(ref.file, 'r').catch(() => null)
    if (!fh) return null
    try {
      const buf = Buffer.alloc(ref.length)
      const { bytesRead } = await fh.read(buf, 0, ref.length, ref.offset)
      const d = JSON.parse(buf.toString('utf8', 0, bytesRead))
      return d && typeof d === 'object' ? (d as Record<string, unknown>) : null
    } catch {
      return null
    } finally {
      await fh.close()
    }
  }

  /** A step's whole input and output, read back from its two transcript lines. */
  async detail(key: string, stepId: string, around: boolean): Promise<VizDetail> {
    const e = this.entries.get(key)
    const step = e?.state.steps.get(stepId)
    if (!e || !step) return { ok: false, message: 'That step is no longer loaded. Open Visualize again.' }
    e.usedAt = this.now()
    const w = e.state.where.get(stepId)
    if (!w?.use) return { ok: false, message: 'This step has no call of its own: it is what a command left running.' }
    const blocks = (d: Record<string, unknown> | null): Record<string, unknown>[] => {
      const c = (d?.message as { content?: unknown } | undefined)?.content
      return Array.isArray(c) ? c.filter((b): b is Record<string, unknown> => !!b && typeof b === 'object') : []
    }
    const use = blocks(await this.line(w.use)).find((b) => b.type === 'tool_use' && b.id === stepId)
    if (!use) return { ok: false, message: 'The transcript no longer holds this step.' }
    const resultLine = await this.line(w.result)
    const res = blocks(resultLine).find((b) => b.type === 'tool_result' && b.tool_use_id === stepId)
    let cut = false
    const fit = (s: string) => {
      if (s.length <= DETAIL_MAX) return s
      cut = true
      return s.slice(0, DETAIL_MAX)
    }
    const text = (c: unknown): string =>
      typeof c === 'string'
        ? c
        : Array.isArray(c)
          ? c.map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : b && typeof b === 'object' && (b as { type?: unknown }).type === 'image' ? '[image]' : '')).filter(Boolean).join('\n')
          : ''
    const out: VizDetail = { ok: true, tool: step.tool, input: fit(JSON.stringify(use.input ?? {}, null, 2)), output: res ? fit(text(res.content)) : null, cut }
    out.cut = cut
    if (around) {
      const uuid = typeof resultLine?.uuid === 'string' ? resultLine.uuid : w.uuid
      const win = uuid ? await this.around(w.use.file, uuid).catch(() => null) : null
      if (win) {
        out.around = win.messages.map((m) => ({ uuid: m.uuid, role: m.role, at: m.at ?? 0, text: m.text.length > AROUND_TEXT_MAX ? `${m.text.slice(0, AROUND_TEXT_MAX)}…` : m.text }))
        out.focus = win.focus
      }
    }
    return out
  }
}
