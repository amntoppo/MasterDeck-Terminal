/**
 * Visualize (#189): what a Claude session did, read from its transcript. Main feeds transcript
 * lines into a `VizState` as the files grow (`feedLine`), the window asks for what changed since
 * its last ask (`vizDelta`) and keeps a `VizModel` (`mergeViz`); the views derive everything they
 * draw from that model with the pure functions below. Nothing here is in AppState.
 */
import { promptText, type RewindMode, type RewindRecord } from './rewind'

/** What a step is, for its colour and the filters. */
export type VizKind = 'read' | 'edit' | 'bash' | 'web' | 'mcp' | 'agent' | 'ask' | 'plan' | 'other'

export const VIZ_KINDS: VizKind[] = ['read', 'edit', 'bash', 'web', 'mcp', 'agent', 'ask', 'plan', 'other']

/** Plain names for the legend, and the theme token each kind is drawn in. */
export const KIND_INFO: Record<VizKind, { name: string; token: string }> = {
  read: { name: 'Read and search', token: 'accent' },
  edit: { name: 'Edit and write', token: 'green' },
  bash: { name: 'Commands', token: 'amber' },
  web: { name: 'Web', token: 'aqua' },
  mcp: { name: 'Connected tools (MCP)', token: 'violet' },
  agent: { name: 'Subagents', token: 'purple' },
  ask: { name: 'Waiting for you', token: 'orange' },
  plan: { name: 'Plan and to-dos', token: 'grey' },
  other: { name: 'Other', token: 'line-3' },
}

export type MarkerType = 'user' | 'deck' | 'notice' | 'error' | 'retry' | 'permission' | 'compact' | 'commit' | 'push' | 'pr' | 'review' | 'checks-ok' | 'checks-bad' | 'rewind'

export const MARKER_INFO: Record<MarkerType, { name: string; glyph: string; token: string }> = {
  user: { name: 'Your message', glyph: '●', token: 'accent' },
  deck: { name: 'MasterDeck message', glyph: '◆', token: 'claude' },
  notice: { name: 'Background work reported back', glyph: '○', token: 'muted' },
  error: { name: 'Error', glyph: '✕', token: 'red' },
  retry: { name: 'Retry', glyph: '↻', token: 'amber' },
  permission: { name: 'Permission', glyph: '⚑', token: 'orange' },
  compact: { name: 'Compaction', glyph: '▼', token: 'purple' },
  commit: { name: 'Commit', glyph: '✓', token: 'green' },
  push: { name: 'Push', glyph: '▲', token: 'green' },
  pr: { name: 'Pull request', glyph: '⬥', token: 'green' },
  rewind: { name: 'Rewind', glyph: '↺', token: 'claude' },
  // From GitHub, not the transcript (#197: prMarkers in shared/githubBar.ts).
  review: { name: 'Review', glyph: '◈', token: 'orange' },
  'checks-ok': { name: 'Checks passed', glyph: '◇', token: 'green' },
  'checks-bad': { name: 'Checks failed', glyph: '◇', token: 'red' },
}

export const MAIN = 'main'
export const BG = 'bg'

export interface VizFileTouch {
  path: string
  op: 'read' | 'edit'
  add?: number
  del?: number
  /** When a rewind put the file back to before this edit. */
  undoneAt?: number
}

/** One tool call (or a background command it left running). */
export interface VizStep {
  id: string
  /** `main`, `agent:<id>` or `bg`. */
  lane: string
  kind: VizKind
  /** The tool's name as people say it (`Read`, `Bash`, `create_issue (github)`). */
  tool: string
  /** Its input in a line: the command, path, pattern or address. */
  label: string
  start: number
  /** null: no result yet. */
  end: number | null
  /** The main agent's turn it belongs to (-1: before the first prompt). */
  turn: number
  error?: string
  /** Refused by a permission rule, a hook or the user. */
  denied?: true
  /** Characters of its result. */
  bytes?: number
  files?: VizFileTouch[]
  /** The lane of the subagent it started. */
  agent?: string
  /** The background step it started (`bg:<task id>`). */
  bg?: string
  /** When a rewind took it out of the conversation (#200). */
  rewoundAt?: number
  rev: number
}

export interface VizMarker {
  id: string
  lane: string
  at: number
  type: MarkerType
  text: string
  /** The turn a prompt's marker opened. */
  turn?: number
  rewoundAt?: number
  /** A rewind of the conversation: the moment it went back to. */
  back?: number
  rev: number
}

/** A prompt and the work that followed, in the main lane. */
export interface VizTurn {
  id: string
  n: number
  start: number
  /** null: still going (or the session ended inside it). */
  end: number | null
  /** The last thing seen in it: where an open turn ends when the session is no longer running. */
  last: number
  from: 'user' | 'deck' | 'notice'
  prompt: string
  /** The prompt's transcript entry: the checkpoint Claude Code can rewind to. */
  uuid?: string
  rewoundAt?: number
  rev: number
}

export interface VizUsage {
  id: string
  lane: string
  at: number
  /** Every token of this message: input, output, cache writes and reads. */
  tokens: number
  /** What the model was sent: the context's size at that moment. */
  context: number
  rev: number
}

export interface VizCost {
  id: string
  at: number
  /** The session's cost so far, as Claude Code counts it. */
  usd: number
  rev: number
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed'
export interface VizTodo {
  text: string
  status: TodoStatus
}
/** The whole to-do list after a change. */
export interface VizTodos {
  id: string
  at: number
  items: VizTodo[]
  rev: number
}

export interface VizLane {
  id: string
  kind: 'main' | 'agent' | 'bg'
  name: string
  /** What the subagent was asked, in a line. */
  detail?: string
  start: number
  end: number
  rev: number
}

/** Where a step's call and result sit in a transcript file: main reads them back for the side panel. */
export interface LineRef {
  file: string
  offset: number
  length: number
}

export interface VizState {
  rev: number
  steps: Map<string, VizStep>
  markers: VizMarker[]
  turns: VizTurn[]
  usage: VizUsage[]
  costs: VizCost[]
  todos: VizTodos[]
  lanes: Map<string, VizLane>
  /** Per step: its call's line and its result's. */
  where: Map<string, { use?: LineRef; result?: LineRef; uuid?: string }>
  /** Assistant message ids whose usage is counted (a message is written on several lines). */
  counted: Set<string>
  /** The to-do list now, and task ids for TaskCreate / TaskUpdate. */
  todoNow: (VizTodo & { id?: string })[]
  /** The last time seen in the main transcript: lines without one (cost records) happen "then". */
  lastAt: number
  lastCost: number
  /** The turn each entry of the main transcript is in: a prompt whose parent is in an older turn was sent after a rewind. */
  turnOf: Map<string, number>
  /** Per prompt (uuid): its whole text, and where Claude Code's file snapshot for it sits. */
  prompts: Map<string, string>
  snaps: Map<string, LineRef>
  /** Files first saved during the turn after a prompt. */
  firstSaves: Map<string, { path: string; backup: FileBackup }[]>
  /** Every file Claude Code ever saved: its oldest copy. */
  oldest: Map<string, FileBackup>
  /** Prompts in whose turn files changed that Claude Code did not track. */
  untracked: Set<string>
  /** Rewinds made from MasterDeck, oldest first, not on the timeline yet; and the ids of those that are. */
  rewinds: RewindRecord[]
  rewindsDone: Set<string>
}

/** A saved copy of a file, as Claude Code records it (`file-history-snapshot`, `file-history-delta`). */
export interface FileBackup {
  /** null: the file did not exist. */
  name: string | null
  /** The folder the file is in. */
  dir: string | null
}

export function newVizState(): VizState {
  return {
    rev: 0,
    steps: new Map(),
    markers: [],
    turns: [],
    usage: [],
    costs: [],
    todos: [],
    lanes: new Map(),
    where: new Map(),
    counted: new Set(),
    todoNow: [],
    lastAt: 0,
    lastCost: -1,
    turnOf: new Map(),
    prompts: new Map(),
    snaps: new Map(),
    firstSaves: new Map(),
    oldest: new Map(),
    untracked: new Set(),
    rewinds: [],
    rewindsDone: new Set(),
  }
}

const LABEL_MAX = 160
const TEXT_MAX = 200
const TODO_MAX = 140
const TODOS_MAX = 60

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** One line, no control characters, at most `max` characters. */
export function clip(s: string, max = LABEL_MAX): string {
  // eslint-disable-next-line no-control-regex
  const one = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

export function kindOf(tool: string): VizKind {
  if (tool.startsWith('mcp__') || tool === 'ListMcpResourcesTool' || tool === 'ReadMcpResourceTool' || tool === 'ReadMcpResourceDirTool') return 'mcp'
  switch (tool) {
    case 'Read':
    case 'Grep':
    case 'Glob':
    case 'LS':
    case 'NotebookRead':
    case 'ToolSearch':
      return 'read'
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit':
      return 'edit'
    case 'Bash':
    case 'BashOutput':
    case 'KillShell':
    case 'KillBash':
    case 'TaskOutput':
    case 'TaskStop':
    case 'Monitor':
      return 'bash'
    case 'WebFetch':
    case 'WebSearch':
      return 'web'
    case 'Agent':
    case 'Task':
      return 'agent'
    case 'AskUserQuestion':
    case 'ExitPlanMode':
      return 'ask'
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TaskList':
    case 'TaskGet':
    case 'EnterPlanMode':
      return 'plan'
    default:
      return 'other'
  }
}

/** `mcp__github__create_issue` → `create_issue (github)`; other names as they are. */
export function toolName(tool: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool)
  return m ? `${m[2]} (${m[1].replace(/_/g, ' ')})` : tool
}

/** A tool call's input in a line: what a person would call "what it ran". */
export function inputSummary(tool: string, input: unknown): string {
  const i = obj(input)
  const first = (...keys: string[]) => {
    for (const k of keys) if (typeof i[k] === 'string' && i[k]) return i[k] as string
    return ''
  }
  switch (tool) {
    case 'Bash':
    case 'Monitor':
      return clip(first('command', 'description'))
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit':
    case 'NotebookRead':
      return clip(first('file_path', 'notebook_path', 'path'))
    case 'Grep':
    case 'Glob':
      return clip([first('pattern'), first('path') && `in ${first('path')}`].filter(Boolean).join(' '))
    case 'WebFetch':
      return clip(first('url'))
    case 'WebSearch':
    case 'ToolSearch':
      return clip(first('query'))
    case 'Agent':
    case 'Task':
      return clip([first('subagent_type'), first('description')].filter(Boolean).join(': '))
    case 'Skill':
      return clip([first('skill'), first('args')].filter(Boolean).join(' '))
    case 'AskUserQuestion':
      return clip(str(obj(arr(i.questions)[0]).question))
    case 'TodoWrite':
      return `${arr(i.todos).length} to-dos`
    case 'TaskCreate':
      return clip(first('subject'))
    case 'TaskUpdate':
      return clip([`#${first('taskId')}`, first('status')].filter(Boolean).join(' → '))
    case 'SendMessage':
      return clip([first('to', 'recipient') && `to ${first('to', 'recipient')}`, first('summary')].filter(Boolean).join(': '))
    case 'TaskStop':
    case 'TaskOutput':
    case 'KillShell':
    case 'BashOutput':
      return clip(first('task_id', 'shell_id', 'bash_id'))
    default: {
      const v = Object.values(i).find((x) => typeof x === 'string' && x)
      return clip(str(v))
    }
  }
}

function touch(state: VizState): number {
  return ++state.rev
}

function contentText(c: unknown): string {
  if (typeof c === 'string') return c
  return arr(c)
    .map((b) => str(obj(b).text))
    .filter(Boolean)
    .join('\n')
}

/** + and − lines of patch hunks (`structuredPatch`, `bashEditDiff`). */
function countHunks(hunks: unknown): { add: number; del: number } {
  let add = 0
  let del = 0
  for (const h of arr(hunks))
    for (const l of arr(obj(h).lines)) {
      if (typeof l !== 'string') continue
      if (l.startsWith('+')) add++
      else if (l.startsWith('-')) del++
    }
  return { add, del }
}

const lineCount = (s: string) => (s ? s.split('\n').length - (s.endsWith('\n') ? 1 : 0) : 0)

function lane(state: VizState, id: string, at: number): VizLane {
  let l = state.lanes.get(id)
  if (!l) {
    l = { id, kind: id === MAIN ? 'main' : id === BG ? 'bg' : 'agent', name: id === MAIN ? 'Main agent' : id === BG ? 'Background' : 'Subagent', start: at, end: at, rev: touch(state) }
    state.lanes.set(id, l)
  } else if (at > l.end || at < l.start) {
    if (at > l.end) l.end = at
    if (at < l.start) l.start = at
    l.rev = touch(state)
  }
  return l
}

/** What a subagent's lane is called: its type and what it was asked (its `.meta.json`, or the Agent call). */
export function nameLane(state: VizState, id: string, name: string, detail: string): void {
  const l = state.lanes.get(id)
  if (!l) return
  const n = clip(name, 60) || 'Subagent'
  const d = clip(detail, 120)
  if (l.name === n && (l.detail ?? '') === d) return
  l.name = n
  if (d) l.detail = d
  l.rev = touch(state)
}

function marker(state: VizState, laneId: string, at: number, type: MarkerType, text: string, extra: Partial<VizMarker> = {}): void {
  state.markers.push({ id: `m${state.markers.length}`, lane: laneId, at, type, text: clip(text, TEXT_MAX), ...extra, rev: touch(state) })
}

function openTurn(state: VizState): VizTurn | null {
  const t = state.turns[state.turns.length - 1]
  return t && t.end === null ? t : null
}

function startTurn(state: VizState, at: number, from: VizTurn['from'], prompt: string, uuid: string): void {
  const open = openTurn(state)
  if (open) {
    // No turn_duration came (an interrupt, an old Claude Code): it ended with its last line.
    open.end = Math.max(open.start, Math.min(open.last, at))
    open.rev = touch(state)
  }
  const n = state.turns.length
  state.turns.push({ id: `t${n}`, n, start: at, end: null, last: at, from, prompt: clip(prompt, TEXT_MAX), ...(uuid ? { uuid } : {}), rev: touch(state) })
}

/** What happened stays although the conversation went back: commits, pushes and PRs are not undone. */
const KEPT_MARKERS = new Set<MarkerType>(['commit', 'push', 'pr', 'rewind'])

/** Mark a rewind to before turn `n`: what it undid is greyed, never removed. */
function rewindTo(state: VizState, n: number, at: number, mode: RewindMode | null, files: string[]): void {
  const turn = state.turns[n]
  if (!turn) return
  const from = turn.start
  if (mode !== 'code') {
    for (const t of state.turns.slice(n)) {
      if (t.rewoundAt !== undefined || t.start > at) continue
      t.rewoundAt = at
      // An interrupted turn ends here.
      if (t.end === null) t.end = Math.max(t.start, Math.min(t.last, at))
      t.rev = touch(state)
    }
    for (const s of state.steps.values()) {
      if (s.rewoundAt !== undefined || s.lane === BG || s.start > at) continue
      // A subagent's calls carry no turn: those since the prompt.
      if (s.lane === MAIN ? s.turn < n : s.start < from) continue
      s.rewoundAt = at
      s.rev = touch(state)
    }
    for (const k of state.markers) {
      if (k.rewoundAt !== undefined || KEPT_MARKERS.has(k.type) || k.at < from || k.at > at) continue
      k.rewoundAt = at
      k.rev = touch(state)
    }
    // A prompt taken back before Claude did anything (interrupted at once) is greyed, and no event.
    if (mode === null && !state.usage.some((u) => u.at >= from && u.at <= at)) return
  }
  const back = new Set(files)
  if (back.size)
    for (const s of state.steps.values()) {
      if (s.start < from || s.start > at || !s.files) continue
      let hit = false
      s.files = s.files.map((f) => (f.op === 'edit' && f.undoneAt === undefined && back.has(f.path) ? ((hit = true), { ...f, undoneAt: at }) : f))
      if (hit) s.rev = touch(state)
    }
  const what = mode === null ? 'Rewound in the terminal' : mode === 'both' ? 'Code and conversation restored' : mode === 'code' ? 'Code restored' : 'Conversation restored'
  marker(state, MAIN, at, 'rewind', `${what} to before “${clip(turn.prompt, 90)}”`, mode === 'code' ? {} : { back: from })
}

/** Rewinds made from MasterDeck, for this transcript: each goes on the timeline when its time comes. */
export function setRewinds(state: VizState, recs: RewindRecord[]): void {
  state.rewinds = recs.filter((r) => !state.rewindsDone.has(r.id)).sort((a, b) => a.at - b.at)
}

/** Put the rewinds made up to `now` on the timeline. */
export function applyRewinds(state: VizState, now: number): void {
  while (state.rewinds.length && state.rewinds[0].at <= now) {
    const r = state.rewinds.shift()!
    const n = state.turns.findIndex((t) => t.uuid === r.uuid)
    if (n < 0) continue
    state.rewindsDone.add(r.id)
    rewindTo(state, n, r.at, r.mode, r.files)
  }
}

/** A prompt that goes on from an older turn than the last: the session was rewound in its terminal. */
function noticeRewind(state: VizState, parent: unknown, at: number): void {
  const last = state.turns.length - 1
  if (last < 0) return
  const k = parent === null ? -1 : state.turnOf.get(str(parent))
  if (k === undefined || k >= last) return
  const n = state.turns.findIndex((t, i) => i > k && t.rewoundAt === undefined)
  if (n >= 0) rewindTo(state, n, at - 1, null, [])
}

const backupOf = (v: unknown): FileBackup => {
  const b = obj(v)
  return { name: typeof b.backupFileName === 'string' ? b.backupFileName : null, dir: str(b.realParentDir) || null }
}

/** Claude Code's file checkpoints: which saved copy each file had at each prompt. */
function historyLine(state: VizState, d: Obj, ref: LineRef | null): void {
  if (d.type === 'file-history-delta') {
    const path = str(d.trackingPath)
    const id = str(d.snapshotMessageId)
    if (!path || !id) return
    const backup = backupOf(d.backup)
    const list = state.firstSaves.get(id)
    if (list) list.push({ path, backup })
    else state.firstSaves.set(id, [{ path, backup }])
    if (!state.oldest.has(path)) state.oldest.set(path, backup)
    return
  }
  const id = str(d.messageId)
  const snap = obj(d.snapshot)
  if (!id) return
  if (ref) state.snaps.set(id, ref)
  if (snap.hasUntrackedChanges === true) state.untracked.add(id)
  for (const [path, b] of Object.entries(obj(snap.trackedFileBackups))) if (!state.oldest.has(path)) state.oldest.set(path, backupOf(b))
}

/** The files a rewind to before prompt `uuid` puts back, each with the copy it had then. `line`: that prompt's snapshot, parsed. */
export function filesAt(state: VizState, uuid: string, line: unknown): Map<string, FileBackup> {
  const out = new Map(state.oldest)
  for (const [path, b] of Object.entries(obj(obj(obj(line).snapshot).trackedFileBackups))) out.set(path, backupOf(b))
  for (const f of state.firstSaves.get(uuid) ?? []) out.set(f.path, f.backup)
  return out
}

/** The turns Claude Code can rewind to now: prompts still in the conversation, not background work reporting back. */
export function canRewind(t: VizTurn | null | undefined): t is VizTurn & { uuid: string } {
  return !!t && !!t.uuid && t.from !== 'notice' && t.rewoundAt === undefined
}

/** The checkpoint for a moment on the timeline: the last prompt at or before it. */
export function checkpointAt(m: Pick<VizModel, 'turns'>, at: number): VizTurn | null {
  let best: VizTurn | null = null
  for (const t of m.turns) {
    if (t.start > at) break
    if (canRewind(t)) best = t
  }
  return best
}

/** The checkpoint for a step: the prompt it came from. A step already rewound has none. */
export function checkpointOf(m: Pick<VizModel, 'turns'>, s: VizStep): VizTurn | null {
  return s.rewoundAt !== undefined ? null : checkpointAt(m, s.start)
}

/** What a rewind of the conversation to before `turn` takes out of it, and what stays done. */
export function rewindUndoes(m: VizModel, turn: VizTurn): { turns: number; steps: number; kept: { commits: number; pushes: number; prs: number } } {
  const since = (k: MarkerType) => m.markers.filter((x) => x.type === k && x.at >= turn.start).length
  return {
    turns: m.turns.filter((t) => t.n >= turn.n && t.rewoundAt === undefined && t.from !== 'notice').length,
    steps: m.steps.filter((s) => s.lane !== BG && s.rewoundAt === undefined && s.start >= turn.start).length,
    kept: { commits: since('commit'), pushes: since('push'), prs: since('pr') },
  }
}

/** Is it rewound at `upTo` (replay's moment; null: now)? */
export const isRewound = (x: { rewoundAt?: number }, upTo: number | null = null): boolean => x.rewoundAt !== undefined && x.rewoundAt <= (upTo ?? Infinity)

function pushTodos(state: VizState, at: number): void {
  const items = state.todoNow.slice(0, TODOS_MAX).map((t) => ({ text: t.text, status: t.status }))
  state.todos.push({ id: `d${state.todos.length}`, at, items, rev: touch(state) })
}

const TODO_STATES = new Set(['pending', 'in_progress', 'completed'])
const todoStatus = (v: unknown): TodoStatus => (TODO_STATES.has(str(v)) ? (v as TodoStatus) : 'pending')

/** A prompt that is not a person's: slash-command echoes, local command output, reminders. */
const HARNESS_TEXT = /^(<(local-command-|bash-(input|stdout|stderr)|system-reminder|artifact-content)|\[Request interrupted by user)/

/** A user line that is text (not tool results): who it is from and what the timeline shows for it. */
function promptOf(d: Obj, text: string): { from: VizTurn['from']; marker: MarkerType; text: string } | null {
  const origin = obj(d.origin)
  const t = text.trim()
  if (!t || d.isMeta === true || d.isCompactSummary === true || d.isVisibleInTranscriptOnly === true) return null
  if (origin.kind === 'task-notification' || t.startsWith('<task-notification>')) {
    const status = /<status>([^<]*)<\/status>/.exec(t)?.[1] ?? ''
    const summary = /<summary>([^<]*)<\/summary>/.exec(t)?.[1] ?? ''
    return { from: 'notice', marker: 'notice', text: summary || `Background work ${status || 'reported back'}` }
  }
  if (origin.kind === 'peer') {
    if (origin.handback === true) return { from: 'notice', marker: 'notice', text: `Subagent ${str(origin.name) || ''} reported back`.replace(/\s+/g, ' ') }
    return { from: 'notice', marker: 'notice', text: `Message from another session${str(origin.name) ? ` (${str(origin.name)})` : ''}` }
  }
  if ((origin.kind === 'plugin' && origin.name === 'masterdeck') || t.startsWith('[MasterDeck')) return { from: 'deck', marker: 'deck', text: t }
  const command = /<command-name>([^<]*)<\/command-name>/.exec(t)
  if (command) {
    const args = /<command-args>([^<]*)<\/command-args>/.exec(t)?.[1] ?? ''
    return { from: 'user', marker: 'user', text: `${command[1]} ${args}`.trim() }
  }
  if (HARNESS_TEXT.test(t)) return null
  return { from: 'user', marker: 'user', text: t }
}

function endBg(state: VizState, taskId: string, at: number, failed: boolean): void {
  const s = state.steps.get(`bg:${taskId}`)
  if (!s || s.end !== null) return
  s.end = at
  if (failed) s.error = 'Failed'
  s.rev = touch(state)
}

function assistantLine(state: VizState, laneId: string, d: Obj, at: number, ref: LineRef | null): void {
  const m = obj(d.message)
  const turn = openTurn(state)
  // Usage once per message id: Claude Code writes a message on several lines as it streams.
  const u = obj(m.usage)
  const mid = str(m.id) || str(d.requestId) || str(d.uuid)
  if (m.usage && mid && !state.counted.has(mid)) {
    state.counted.add(mid)
    const context = num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens)
    const tokens = context + num(u.output_tokens)
    if (tokens > 0) state.usage.push({ id: `u${state.usage.length}`, lane: laneId, at, tokens, context, rev: touch(state) })
  }
  if (d.isApiErrorMessage === true) marker(state, laneId, at, 'error', contentText(m.content) || 'The API answered with an error')
  for (const raw of arr(m.content)) {
    const b = obj(raw)
    if (b.type !== 'tool_use' || typeof b.id !== 'string' || state.steps.has(b.id)) continue
    const tool = str(b.name) || 'tool'
    const input = obj(b.input)
    const step: VizStep = {
      id: b.id,
      lane: laneId,
      kind: kindOf(tool),
      tool: toolName(tool),
      label: inputSummary(tool, input),
      start: at,
      end: null,
      turn: laneId === MAIN && turn ? turn.n : -1,
      rev: touch(state),
    }
    const path = str(input.file_path) || str(input.notebook_path)
    if (path && (tool === 'Read' || tool === 'NotebookRead')) step.files = [{ path, op: 'read' }]
    if (path && step.kind === 'edit') step.files = [{ path, op: 'edit' }]
    state.steps.set(step.id, step)
    state.where.set(step.id, { ...(ref ? { use: ref } : {}), uuid: str(d.uuid) || undefined })
    if (laneId !== MAIN) continue
    // The to-do list: TodoWrite replaces it; TaskUpdate changes one item (TaskCreate adds at its result, which has the id).
    if (tool === 'TodoWrite') {
      state.todoNow = arr(input.todos)
        .map((t) => ({ text: clip(str(obj(t).content) || str(obj(t).subject), TODO_MAX), status: todoStatus(obj(t).status) }))
        .filter((t) => t.text)
      pushTodos(state, at)
    } else if (tool === 'TaskUpdate') {
      const id = str(input.taskId)
      const i = state.todoNow.findIndex((t) => t.id === id)
      if (i >= 0) {
        if (input.status === 'deleted') state.todoNow.splice(i, 1)
        else {
          if (TODO_STATES.has(str(input.status))) state.todoNow[i].status = input.status as TodoStatus
          if (str(input.subject)) state.todoNow[i].text = clip(str(input.subject), TODO_MAX)
        }
        pushTodos(state, at)
      }
    } else if (tool === 'TaskStop' || tool === 'KillShell' || tool === 'KillBash') {
      const id = str(input.task_id) || str(input.shell_id) || str(input.bash_id)
      if (id) endBg(state, id, at, false)
    }
  }
}

function resultBlock(state: VizState, laneId: string, d: Obj, b: Obj, at: number, ref: LineRef | null): void {
  const step = state.steps.get(str(b.tool_use_id))
  if (!step) return
  const w = state.where.get(step.id)
  if (w && ref) w.result = ref
  const text = contentText(b.content)
  const r = obj(d.toolUseResult)
  step.end = Math.max(step.start, at)
  step.bytes = text.length
  step.rev = touch(state)
  const decision = obj(d.permissionDecision)
  const interrupted = d.toolDenialKind === 'interrupted'
  if (interrupted) step.error = 'Interrupted: the session ended before this finished'
  else if (decision.decision === 'reject' || (typeof d.toolDenialKind === 'string' && d.toolDenialKind)) {
    step.denied = true
    step.error = clip(text, TEXT_MAX) || 'Not allowed'
    const by = decision.source === 'hook' ? 'a hook' : decision.source === 'user' ? 'you' : 'a permission rule'
    marker(state, laneId, at, 'permission', `${step.tool} was refused by ${by}: ${step.label}`)
  } else if (b.is_error === true) step.error = clip(text.replace(/^<tool_use_error>/, ''), TEXT_MAX) || 'Failed'
  else if (decision.decision === 'accept' && decision.source === 'user') marker(state, laneId, at, 'permission', `You allowed ${step.tool}: ${step.label}`)

  // Files: an edit's + and − lines, and the files a command changed.
  const edits: VizFileTouch[] = []
  if (step.kind === 'edit' && !step.error) {
    const path = str(r.filePath) || step.files?.[0]?.path || ''
    const n = r.type === 'create' ? { add: lineCount(str(r.content)), del: 0 } : countHunks(r.structuredPatch)
    if (path) edits.push({ path, op: 'edit', ...n })
  }
  for (const f of arr(obj(r.bashEditDiff).files)) {
    const path = str(obj(f).filePath)
    if (path) edits.push({ path, op: 'edit', ...countHunks(obj(f).hunks) })
  }
  if (edits.length) step.files = edits
  else if (step.error && step.kind === 'edit') delete step.files

  // What it left running, and who it started.
  const bgId = str(r.backgroundTaskId) || (step.tool === 'Monitor' ? str(r.taskId) || str(r.task_id) : '')
  if (bgId && !step.error) {
    lane(state, BG, at)
    const id = `bg:${bgId}`
    step.bg = id
    if (!state.steps.has(id))
      state.steps.set(id, { id, lane: BG, kind: 'bash', tool: step.tool === 'Monitor' ? 'Monitor' : 'Background command', label: step.label, start: at, end: null, turn: step.turn, rev: touch(state) })
  }
  const agentId = str(r.agentId)
  if (agentId && step.kind === 'agent') {
    // An async subagent's call ends at its launch: the main agent goes on, and the subagent's own lane shows its work.
    step.agent = `agent:${agentId}`
  }
  const git = obj(r.gitOperation)
  if (git.commit) marker(state, laneId, at, 'commit', `Commit ${clip(str(obj(git.commit).sha).slice(0, 8) + ' ' + str(obj(git.commit).subject || obj(git.commit).message), 120)}`.trim())
  else if (!step.error && step.tool === 'Bash' && /(^|[;&|(]\s*)git\b[^;&|]*\scommit\b/.test(step.label)) marker(state, laneId, at, 'commit', 'Commit')
  if (git.push) marker(state, laneId, at, 'push', `Pushed ${str(obj(git.push).branch)}`.trim())
  const pr = obj(git.pr)
  if (git.pr && pr.action !== 'commented') marker(state, laneId, at, 'pr', `Pull request #${num(pr.number)} ${str(pr.action)}`.trim())

  if (laneId === MAIN && step.tool === 'TaskCreate' && !step.error) {
    const task = obj(r.task)
    const text2 = clip(str(task.subject) || step.label, TODO_MAX)
    if (text2) {
      state.todoNow.push({ id: str(task.id) || undefined, text: text2, status: 'pending' })
      pushTodos(state, at)
    }
  }
}

function userLine(state: VizState, laneId: string, d: Obj, at: number, ref: LineRef | null): void {
  const m = obj(d.message)
  const c = m.content
  let text = typeof c === 'string' ? c : ''
  for (const raw of arr(c)) {
    const b = obj(raw)
    if (b.type === 'tool_result') resultBlock(state, laneId, d, b, at, ref)
    else if (b.type === 'text' && !text) text = str(b.text)
  }
  if (laneId !== MAIN || !text) return
  const origin = obj(d.origin)
  // A background command finished: its block ends here.
  if (origin.kind === 'task-notification' || text.startsWith('<task-notification>')) {
    const id = /<task-id>([^<]+)<\/task-id>/.exec(text)?.[1]
    const status = /<status>([^<]*)<\/status>/.exec(text)?.[1] ?? ''
    if (id) endBg(state, id, at, /fail|error/i.test(status))
  }
  const p = promptOf(d, text)
  if (!p) return
  noticeRewind(state, d.parentUuid, at)
  marker(state, laneId, at, p.marker, p.text, { turn: state.turns.length })
  const uuid = str(d.uuid)
  if (uuid && p.from !== 'notice') state.prompts.set(uuid, promptText(text))
  startTurn(state, at, p.from, p.text, uuid)
}

function systemLine(state: VizState, laneId: string, d: Obj, at: number): void {
  const sub = str(d.subtype)
  if (sub === 'compact_boundary') {
    const meta = obj(d.compactMetadata)
    const pre = num(meta.preTokens)
    const post = num(meta.postTokens)
    const how = meta.trigger === 'manual' ? 'you asked' : 'automatic'
    marker(state, laneId, at, 'compact', `Conversation compacted (${how})${pre ? `: ${shortTokens(pre)}${post ? ` → ${shortTokens(post)}` : ''} tokens` : ''}`)
  } else if (sub === 'api_error') {
    const n = num(d.retryAttempt)
    marker(state, laneId, at, 'retry', `The API call failed${n ? `; retry ${n}` : ''}${num(d.retryInMs) ? ` in ${Math.round(num(d.retryInMs) / 1000)} s` : ''}`)
  } else if (sub === 'permission_retry') marker(state, laneId, at, 'permission', clip(str(d.content)) || 'A refused call was allowed and tried again')
  else if (sub === 'turn_duration' && laneId === MAIN) {
    const t = openTurn(state)
    if (t) {
      t.end = Math.max(t.start, at)
      t.rev = touch(state)
    }
  }
}

/**
 * Could this line hold something for the view? Checked on its first characters, before the line
 * is decoded and parsed: Claude Code's request records (`api-request…`) are megabytes long and
 * hold nothing the view draws.
 */
export function wanted(head: string): boolean {
  return !head.startsWith('{"type":"api-request')
}

/**
 * One transcript line into the state. `laneId` is `main` for the session's own transcript and
 * `agent:<id>` for a subagent's; `ref` is where the line sits, kept for the side panel.
 */
export function feedLine(state: VizState, laneId: string, line: string, ref: LineRef | null = null): void {
  if (!line || !wanted(line.slice(0, 32))) return
  let d: Obj
  try {
    d = obj(JSON.parse(line))
  } catch {
    return
  }
  if (d.type === 'cost-state') {
    const usd = num(d.totalCostUSD)
    if (laneId === MAIN && usd > 0 && usd !== state.lastCost && state.lastAt) {
      state.lastCost = usd
      state.costs.push({ id: `c${state.costs.length}`, at: state.lastAt, usd, rev: touch(state) })
    }
    return
  }
  if (laneId === MAIN && (d.type === 'file-history-snapshot' || d.type === 'file-history-delta')) return historyLine(state, d, ref)
  const at = typeof d.timestamp === 'string' ? Date.parse(d.timestamp) : NaN
  if (!Number.isFinite(at)) return
  if (laneId === MAIN) {
    applyRewinds(state, at)
    readLine(state, laneId, d, at, ref)
    // After it is read: a prompt belongs to the turn it opened. Attachments count too, a prompt can follow one.
    if (typeof d.uuid === 'string' && !state.turnOf.has(d.uuid)) state.turnOf.set(d.uuid, state.turns.length - 1)
  } else readLine(state, laneId, d, at, ref)
}

function readLine(state: VizState, laneId: string, d: Obj, at: number, ref: LineRef | null): void {
  if (d.type !== 'user' && d.type !== 'assistant' && d.type !== 'system') return
  // A compact summary keeps its first message's old time: it is not activity then.
  if (d.isCompactSummary === true) return
  lane(state, laneId, at)
  if (laneId === MAIN) state.lastAt = Math.max(state.lastAt, at)
  if (d.type === 'assistant') assistantLine(state, laneId, d, at, ref)
  else if (d.type === 'user') userLine(state, laneId, d, at, ref)
  else systemLine(state, laneId, d, at)
  // After the line is read: a new prompt closes the turn before it at that turn's own last line.
  if (laneId === MAIN) {
    const t = openTurn(state)
    // Resent with its new end: a window that follows a session which stops mid-turn has the turn's real length.
    if (t && at > t.last) {
      t.last = at
      t.rev = touch(state)
    }
  }
}

// ---------------------------------------------------------------------------------------------
// What the window asks for and keeps.

export interface VizDelta {
  ok: true
  /** A new value means "forget what you have": the transcript was read again from the start. */
  epoch: string
  /** Pass back as `since`. */
  cursor: number
  /** More changed than fits one answer: ask again at once. */
  more: boolean
  steps: VizStep[]
  markers: VizMarker[]
  turns: VizTurn[]
  usage: VizUsage[]
  costs: VizCost[]
  todos: VizTodos[]
  lanes: VizLane[]
}

export type VizAnswer = VizDelta | { ok: false; message: string }

/** Everything changed after `since`, oldest change first, at most `max` items. */
export function vizDelta(state: VizState, epoch: string, since: number, max: number, maxChars = Infinity): VizDelta {
  type Tagged = { rev: number; put: (d: VizDelta) => void }
  const changed: Tagged[] = []
  const add = <T extends { rev: number }>(items: Iterable<T>, pick: (d: VizDelta) => T[]) => {
    for (const it of items) if (it.rev > since) changed.push({ rev: it.rev, put: (d) => pick(d).push(it) })
  }
  add(state.steps.values(), (d) => d.steps)
  add(state.markers, (d) => d.markers)
  add(state.turns, (d) => d.turns)
  add(state.usage, (d) => d.usage)
  add(state.costs, (d) => d.costs)
  add(state.todos, (d) => d.todos)
  add(state.lanes.values(), (d) => d.lanes)
  changed.sort((a, b) => a.rev - b.rev)
  let cut = changed.slice(0, Math.max(1, max))
  // A count alone does not bound a page: a to-do list is kilobytes, a command can name hundreds of
  // files. With a budget, the page ends before the item that would pass it (one item always goes).
  if (Number.isFinite(maxChars)) {
    let size = 0
    let n = 0
    for (const c of cut) {
      const one: VizDelta = { ok: true, epoch: '', cursor: 0, more: false, steps: [], markers: [], turns: [], usage: [], costs: [], todos: [], lanes: [] }
      c.put(one)
      size += JSON.stringify(one).length
      if (n > 0 && size > maxChars) break
      n++
    }
    cut = cut.slice(0, n)
  }
  const out: VizDelta = { ok: true, epoch, cursor: cut.length ? cut[cut.length - 1].rev : Math.max(since, 0), more: changed.length > cut.length, steps: [], markers: [], turns: [], usage: [], costs: [], todos: [], lanes: [] }
  if (!changed.length) out.cursor = Math.min(Math.max(since, 0), state.rev)
  for (const c of cut) c.put(out)
  return out
}

export interface VizModel {
  epoch: string
  cursor: number
  steps: VizStep[]
  markers: VizMarker[]
  turns: VizTurn[]
  usage: VizUsage[]
  costs: VizCost[]
  todos: VizTodos[]
  lanes: VizLane[]
}

export const emptyModel = (): VizModel => ({ epoch: '', cursor: 0, steps: [], markers: [], turns: [], usage: [], costs: [], todos: [], lanes: [] })

function mergeById<T extends { id: string }>(have: T[], got: T[], order: (a: T, b: T) => number): T[] {
  if (!got.length) return have
  const byId = new Map(have.map((x) => [x.id, x]))
  for (const g of got) byId.set(g.id, g)
  return [...byId.values()].sort(order)
}

/** The model after an answer: changed items replace their old selves; a new epoch starts over. */
export function mergeViz(model: VizModel, d: VizDelta): VizModel {
  const m = d.epoch === model.epoch ? model : emptyModel()
  const at = <T extends { at: number; id: string }>(a: T, b: T) => a.at - b.at || (a.id < b.id ? -1 : 1)
  const startOf = <T extends { start: number; id: string }>(a: T, b: T) => a.start - b.start || (a.id < b.id ? -1 : 1)
  return {
    epoch: d.epoch,
    cursor: d.cursor,
    steps: mergeById(m.steps, d.steps, startOf),
    markers: mergeById(m.markers, d.markers, at),
    turns: mergeById(m.turns, d.turns, (a, b) => a.n - b.n),
    usage: mergeById(m.usage, d.usage, at),
    costs: mergeById(m.costs, d.costs, at),
    todos: mergeById(m.todos, d.todos, at),
    lanes: mergeById(m.lanes, d.lanes, laneOrder),
  }
}

/** Main first, subagents in the order they started, background last. */
export function laneOrder(a: VizLane, b: VizLane): number {
  const rank = (l: VizLane) => (l.kind === 'main' ? 0 : l.kind === 'agent' ? 1 : 2)
  return rank(a) - rank(b) || a.start - b.start || (a.id < b.id ? -1 : 1)
}

/** What the side panel shows for one step. */
export type VizDetail =
  | {
      ok: true
      tool: string
      /** The call's input, as JSON. */
      input: string
      /** Its result's text; null when there is none yet. */
      output: string | null
      /** Either was cut to fit. */
      cut: boolean
      /** The conversation around it (asked with `around`). */
      around?: { uuid: string; role: string; text: string; at: number }[]
      /** The entry of `around` that is this step. */
      focus?: string | null
    }
  | { ok: false; message: string }

// ---------------------------------------------------------------------------------------------
// What the views draw, derived from the model.

export interface VizFilter {
  /** Kinds switched off. */
  hidden: VizKind[]
  /** One lane only, or null for all. */
  lane: string | null
  errorsOnly: boolean
}

export const NO_VIZ_FILTER: VizFilter = { hidden: [], lane: null, errorsOnly: false }

export function stepShown(s: VizStep, f: VizFilter): boolean {
  if (f.lane !== null && s.lane !== f.lane) return false
  if (f.errorsOnly && !s.error) return false
  return !f.hidden.includes(s.kind)
}

/** When the session's work ends on the timeline: its last line, or `now` while it runs. */
export function vizRange(m: VizModel, now: number, live: boolean): { start: number; end: number } {
  let start = Infinity
  let end = -Infinity
  for (const l of m.lanes) {
    if (l.start < start) start = l.start
    if (l.end > end) end = l.end
  }
  if (!Number.isFinite(start)) return { start: now, end: now }
  return { start, end: live ? Math.max(end, now) : end }
}

/** [start, end] of a stretch of work. */
export type Stretch = [number, number]

/** Idle gaps longer than this are folded on the timeline. */
export const IDLE_FOLD_MS = 3 * 60_000

/**
 * The stretches the session was doing something in (a step running, a message), merged when less
 * than `fold` apart. The timeline folds the gaps between them to a fixed width, so two days of
 * waiting do not squeeze twenty minutes of work into a pixel.
 */
export function workStretches(m: VizModel, range: { start: number; end: number }, now: number, live: boolean, fold = IDLE_FOLD_MS): Stretch[] {
  const spans: Stretch[] = []
  for (const s of m.steps) {
    // Waiting is not work: a background command and a question to the user count for the moments
    // they start and end, so hours of `npm run dev` or of an unanswered question still fold.
    if (s.lane === BG || s.kind === 'ask') {
      spans.push([s.start, s.start])
      if (s.end !== null) spans.push([s.end, s.end])
      continue
    }
    // A step with no result in a session that stopped: it is not still working.
    const end = s.end ?? (live ? now : s.start)
    spans.push([s.start, Math.max(s.start, Math.min(range.end, end))])
  }
  for (const t of m.turns) {
    spans.push([t.start, t.start])
    if (t.end !== null) spans.push([t.end, t.end])
  }
  for (const k of m.markers) spans.push([k.at, k.at])
  for (const u of m.usage) spans.push([u.at, u.at])
  if (!spans.length) return range.end > range.start ? [[range.start, range.end]] : []
  spans.sort((a, b) => a[0] - b[0])
  const out: Stretch[] = []
  for (const s of spans) {
    const last = out[out.length - 1]
    if (last && s[0] - last[1] <= fold) last[1] = Math.max(last[1], s[1])
    else out.push([s[0], s[1]])
  }
  if (live) {
    const last = out[out.length - 1]
    if (now - last[1] <= fold) last[1] = Math.max(last[1], now)
    else out.push([now, now])
  }
  return out
}

/**
 * Time ↔ pixels with idle gaps folded: every stretch of work is drawn to scale (`pxPerMs`), every
 * gap between two stretches takes `gapPx`. With one stretch it is a plain linear scale.
 */
export class TimeScale {
  /** Pixels before each stretch at scale 1 ms = 1 unit, and gap counts. */
  private before: number[] = []
  readonly workMs: number

  constructor(
    readonly stretches: Stretch[],
    readonly pxPerMs: number,
    readonly gapPx: number,
  ) {
    let acc = 0
    for (const s of stretches) {
      this.before.push(acc)
      acc += s[1] - s[0]
    }
    this.workMs = acc
  }

  get width(): number {
    return this.workMs * this.pxPerMs + Math.max(0, this.stretches.length - 1) * this.gapPx
  }

  /** The stretch `t` is in, or the one before the gap it is in (-1: before everything). */
  private index(t: number): number {
    let lo = 0
    let hi = this.stretches.length - 1
    let at = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (this.stretches[mid][0] <= t) {
        at = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return at
  }

  x(t: number): number {
    const i = this.index(t)
    if (i < 0) return 0
    const [a, b] = this.stretches[i]
    const base = this.before[i] * this.pxPerMs + i * this.gapPx
    if (t <= b) return base + (t - a) * this.pxPerMs
    const next = this.stretches[i + 1]
    const end = base + (b - a) * this.pxPerMs
    if (!next) return end
    return end + ((t - b) / (next[0] - b)) * this.gapPx
  }

  /** The time at pixel `x` (inside a folded gap: spread over it). */
  t(x: number): number {
    if (!this.stretches.length) return 0
    if (x <= 0) return this.stretches[0][0]
    for (let i = 0; i < this.stretches.length; i++) {
      const [a, b] = this.stretches[i]
      const base = this.before[i] * this.pxPerMs + i * this.gapPx
      const end = base + (b - a) * this.pxPerMs
      if (x <= end) return this.pxPerMs > 0 ? a + (x - base) / this.pxPerMs : a
      const next = this.stretches[i + 1]
      if (!next) return b
      if (x < end + this.gapPx) return b + ((x - end) / this.gapPx) * (next[0] - b)
    }
    return this.stretches[this.stretches.length - 1][1]
  }

  /** The folded gaps as [x, from, to]. */
  gaps(): { x: number; from: number; to: number }[] {
    const out: { x: number; from: number; to: number }[] = []
    for (let i = 0; i + 1 < this.stretches.length; i++) out.push({ x: this.x(this.stretches[i][1]), from: this.stretches[i][1], to: this.stretches[i + 1][0] })
    return out
  }
}

/** The to-do list as it was at `t` (null: now). */
export function todosAt(m: VizModel, t: number | null): VizTodo[] {
  if (t === null) return m.todos[m.todos.length - 1]?.items ?? []
  let out: VizTodo[] = []
  for (const d of m.todos) {
    if (d.at > t) break
    out = d.items
  }
  return out
}

export interface VizStats {
  start: number
  end: number
  /** In turns (the agent working) and between them (waiting for a prompt). */
  activeMs: number
  waitingMs: number
  turns: number
  /** Turns and steps still in the conversation; `rewound`: the steps that are not. */
  steps: number
  rewound: number
  byKind: Record<VizKind, number>
  errors: number
  retries: number
  denied: number
  compactions: number
  subagents: number
  tokens: number
  /** The main agent's context at the last message. */
  context: number
  cost: number | null
  todo: { done: number; doing: number; pending: number }
  commits: number
}

/** The stats strip's figures up to `upTo` (null: everything; `now` ends an open turn while live). */
export function vizStats(m: VizModel, now: number, live: boolean, upTo: number | null = null): VizStats {
  const limit = upTo ?? Infinity
  const range = vizRange(m, now, live)
  const end = Math.min(range.end, limit)
  const byKind = Object.fromEntries(VIZ_KINDS.map((k) => [k, 0])) as Record<VizKind, number>
  let steps = 0
  let rewound = 0
  let errors = 0
  let denied = 0
  for (const s of m.steps) {
    if (s.start > limit || s.lane === BG) continue
    if (isRewound(s, upTo)) {
      rewound++
      continue
    }
    steps++
    byKind[s.kind]++
    if (s.denied) denied++
    else if (s.error && (s.end ?? Infinity) <= limit) errors++
  }
  let activeMs = 0
  let turns = 0
  m.turns.forEach((t, i) => {
    if (t.start > limit) return
    if (!isRewound(t, upTo)) turns++
    const next = m.turns[i + 1]
    const tEnd = t.end ?? (next ? next.start : live ? now : t.last)
    activeMs += Math.max(0, Math.min(tEnd, end) - t.start)
  })
  let tokens = 0
  let context = 0
  // A rewound conversation is as long as it was at the point it went back to. The tokens were spent all the same.
  const gone = m.markers.filter((k) => k.type === 'rewind' && k.back !== undefined && k.at <= limit)
  for (const u of m.usage) {
    if (u.at > limit) break
    tokens += u.tokens
    if (u.lane === MAIN && !gone.some((k) => u.at >= k.back! && u.at <= k.at)) context = u.context
  }
  let cost: number | null = null
  for (const c of m.costs) {
    if (c.at > limit) break
    cost = c.usd
  }
  const count = (type: MarkerType) => m.markers.reduce((n, k) => n + (k.type === type && k.at <= limit && !isRewound(k, upTo) ? 1 : 0), 0)
  const todos = todosAt(m, upTo)
  const total = Math.max(0, end - range.start)
  return {
    start: range.start,
    end,
    activeMs: Math.min(activeMs, total),
    waitingMs: Math.max(0, total - activeMs),
    turns,
    steps,
    rewound,
    byKind,
    errors: errors + count('error'),
    retries: count('retry'),
    denied,
    compactions: count('compact'),
    subagents: m.lanes.filter((l) => l.kind === 'agent' && l.start <= limit).length,
    tokens,
    context,
    cost,
    todo: { done: todos.filter((t) => t.status === 'completed').length, doing: todos.filter((t) => t.status === 'in_progress').length, pending: todos.filter((t) => t.status === 'pending').length },
    commits: count('commit'),
  }
}

/** `n` running totals of the tokens used, evenly spaced over the session: the strip's sparkline. */
export function tokenSeries(m: VizModel, range: { start: number; end: number }, n = 40, upTo: number | null = null): number[] {
  const out = new Array<number>(n).fill(0)
  const span = Math.max(1, range.end - range.start)
  const limit = upTo ?? Infinity
  for (const u of m.usage) {
    if (u.at > limit) break
    const i = Math.min(n - 1, Math.max(0, Math.floor(((u.at - range.start) / span) * n)))
    out[i] += u.tokens
  }
  for (let i = 1; i < n; i++) out[i] += out[i - 1]
  return out
}

export interface FileRow {
  /** As the transcript names it (absolute). */
  path: string
  /** Inside the session's folder: the path its file and diff tabs open; else null. */
  rel: string | null
  name: string
  reads: number
  edits: number
  add: number
  del: number
  last: number
}

export interface FolderGroup {
  folder: string
  files: FileRow[]
  reads: number
  edits: number
  add: number
  del: number
}

/** `p` under `root` as a relative path, or null. */
function under(root: string, p: string): string | null {
  const r = root.replace(/\/+$/, '')
  if (!r || !p.startsWith(`${r}/`)) return null
  const rel = p.slice(r.length + 1)
  return rel && !rel.split('/').includes('..') ? rel : null
}

/**
 * The files map: every file a step read or edited up to `upTo`, grouped by folder (shown relative
 * to the session's folder when inside it), most edited first.
 */
export function vizFiles(m: VizModel, cwd: string, f: VizFilter = NO_VIZ_FILTER, upTo: number | null = null): FolderGroup[] {
  const limit = upTo ?? Infinity
  const rows = new Map<string, FileRow>()
  for (const s of m.steps) {
    if (!s.files || s.start > limit || (f.lane !== null && s.lane !== f.lane)) continue
    for (const t of s.files) {
      // Put back by a rewind: the edit is no longer in the file.
      if (t.undoneAt !== undefined && t.undoneAt <= limit) continue
      let r = rows.get(t.path)
      if (!r) {
        r = { path: t.path, rel: under(cwd, t.path), name: t.path.slice(t.path.lastIndexOf('/') + 1), reads: 0, edits: 0, add: 0, del: 0, last: s.start }
        rows.set(t.path, r)
      }
      if (t.op === 'read') r.reads++
      else {
        r.edits++
        r.add += t.add ?? 0
        r.del += t.del ?? 0
      }
      r.last = Math.max(r.last, s.start)
    }
  }
  const groups = new Map<string, FolderGroup>()
  for (const r of rows.values()) {
    const shown = r.rel ?? r.path
    const folder = shown.includes('/') ? shown.slice(0, shown.lastIndexOf('/')) : r.rel !== null ? '.' : '/'
    let g = groups.get(folder)
    if (!g) {
      g = { folder, files: [], reads: 0, edits: 0, add: 0, del: 0 }
      groups.set(folder, g)
    }
    g.files.push(r)
    g.reads += r.reads
    g.edits += r.edits
    g.add += r.add
    g.del += r.del
  }
  const weight = (x: { edits: number; add: number; del: number; reads: number }) => x.edits * 1000 + x.add + x.del + x.reads
  for (const g of groups.values()) g.files.sort((a, b) => weight(b) - weight(a) || (a.name < b.name ? -1 : 1))
  return [...groups.values()].sort((a, b) => weight(b) - weight(a) || (a.folder < b.folder ? -1 : 1))
}

export interface FlowNode {
  id: string
  type: 'turn' | 'todo' | 'step'
  label: string
  /** A step's tool, a turn's sender. */
  tag: string
  kind?: VizKind
  step?: VizStep
  /** A prompt's turn. */
  turn?: VizTurn
  start: number
  end: number | null
  errors: number
  /** Steps under it (itself included for a step). */
  count: number
  children: FlowNode[]
}

/**
 * The flow graph as a tree: each prompt, under it the to-do item being worked on (when the agent
 * keeps a list) and the tool calls, and under a subagent's call that subagent's own calls.
 */
export function flowTree(m: VizModel, f: VizFilter = NO_VIZ_FILTER): FlowNode[] {
  const byLane = new Map<string, VizStep[]>()
  for (const s of m.steps) {
    if (s.lane === BG) continue
    const list = byLane.get(s.lane)
    if (list) list.push(s)
    else byLane.set(s.lane, [s])
  }
  const seen = new Set<string>()
  const node = (s: VizStep): FlowNode | null => {
    const kids: FlowNode[] = []
    if (s.agent && !seen.has(s.agent)) {
      seen.add(s.agent)
      for (const c of byLane.get(s.agent) ?? []) {
        const k = node(c)
        if (k) kids.push(k)
      }
    }
    // A filtered-out call still shows when something under it passes.
    if (!kids.length && !stepShown(s, { ...f, lane: null })) return null
    return {
      id: s.id,
      type: 'step',
      label: s.label,
      tag: s.tool,
      kind: s.kind,
      step: s,
      start: s.start,
      end: s.end,
      errors: (s.error ? 1 : 0) + kids.reduce((n, k) => n + k.errors, 0),
      count: 1 + kids.reduce((n, k) => n + k.count, 0),
      children: kids,
    }
  }
  const group = (id: string, steps: VizStep[]): FlowNode[] => {
    const out: FlowNode[] = []
    let todo: FlowNode | null = null
    for (const s of steps) {
      const n = node(s)
      if (!n) continue
      const doing = s.kind === 'plan' ? undefined : todosAt(m, s.start).find((t) => t.status === 'in_progress')
      if (!doing) {
        todo = null
        out.push(n)
        continue
      }
      if (!todo || todo.label !== doing.text) {
        todo = { id: `${id}/todo${out.length}`, type: 'todo', label: doing.text, tag: 'To-do', start: s.start, end: s.end, errors: 0, count: 0, children: [] }
        out.push(todo)
      }
      todo.children.push(n)
      todo.end = s.end
      todo.errors += n.errors
      todo.count += n.count
    }
    return out
  }
  const main = byLane.get(MAIN) ?? []
  const out: FlowNode[] = []
  const turnNode = (id: string, label: string, tag: string, start: number, end: number | null, steps: VizStep[], turn?: VizTurn) => {
    const children = group(id, steps)
    if (!children.length && (f.errorsOnly || f.hidden.length > 0 || f.lane !== null)) return
    out.push({ id, type: 'turn', label, tag, ...(turn ? { turn } : {}), start, end, errors: children.reduce((n, k) => n + k.errors, 0), count: children.reduce((n, k) => n + k.count, 0), children })
  }
  const early = main.filter((s) => s.turn < 0)
  if (early.length) turnNode('t-1', 'Before the first prompt', 'Start', early[0].start, early[early.length - 1].end, early)
  const from = { user: 'You', deck: 'MasterDeck', notice: 'Reported back' } as const
  for (const t of m.turns) {
    turnNode(t.id, t.prompt, from[t.from], t.start, t.end, main.filter((s) => s.turn === t.n), t)
  }
  // One subagent's lane alone: its calls under its own heading, whoever started it.
  if (f.lane !== null && f.lane !== MAIN) {
    const l = m.lanes.find((x) => x.id === f.lane)
    out.length = 0
    seen.clear()
    seen.add(f.lane)
    const children = (byLane.get(f.lane) ?? []).map(node).filter((n): n is FlowNode => !!n)
    if (l) out.push({ id: l.id, type: 'turn', label: l.detail ?? l.name, tag: l.name, start: l.start, end: l.end, errors: children.reduce((n, k) => n + k.errors, 0), count: children.reduce((n, k) => n + k.count, 0), children })
  }
  return out
}

/** The ids from a root down to the node holding step `stepId` (empty: not in the tree). */
export function flowPath(tree: FlowNode[], stepId: string): string[] {
  const walk = (nodes: FlowNode[], trail: string[]): string[] | null => {
    for (const n of nodes) {
      const here = [...trail, n.id]
      if (n.type === 'step' && n.id === stepId) return here
      const below = walk(n.children, here)
      if (below) return below
    }
    return null
  }
  return walk(tree, []) ?? []
}

export interface FlowRow {
  node: FlowNode
  depth: number
  open: boolean
}

/** The tree as the rows on screen: a node's children follow it only when it is open. */
export function flowRows(tree: FlowNode[], open: ReadonlySet<string>): FlowRow[] {
  const out: FlowRow[] = []
  const walk = (nodes: FlowNode[], depth: number) => {
    for (const n of nodes) {
      const isOpen = n.children.length > 0 && open.has(n.id)
      out.push({ node: n, depth, open: isOpen })
      if (isOpen) walk(n.children, depth + 1)
    }
  }
  walk(tree, 0)
  return out
}

/** Replay's stops, in order: every step's start and every marker. */
export function replayStops(m: VizModel): number[] {
  const out: number[] = []
  for (const s of m.steps) out.push(s.start)
  for (const k of m.markers) out.push(k.at)
  out.sort((a, b) => a - b)
  return out.filter((t, i) => i === 0 || t !== out[i - 1])
}

/** The step the session was on at `t` (null: its newest): the last one started by then. */
export function stepAt(m: VizModel, t: number | null): VizStep | null {
  let best: VizStep | null = null
  for (const s of m.steps) {
    if (s.lane === BG) continue
    if (t !== null && s.start > t) break
    if (!isRewound(s, t)) best = s
  }
  return best
}

export function shortTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)}k`
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 2 : n < 1e8 ? 1 : 0)}M`
  return `${(n / 1e9).toFixed(2)}B`
}

/** A label with the session's folder taken off its paths: `/work/acme/src/a.ts` → `src/a.ts`. */
export function shortLabel(label: string, cwd: string): string {
  const root = cwd.replace(/\/+$/, '')
  return root.length > 1 ? label.split(`${root}/`).join('') : label
}

/** `850 ms`, `4.2 s`, `3m 05s`, `2h 14m`, `3d 4h`. */
export function formatSpan(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  const s = ms / 1000
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

export function formatSize(chars: number): string {
  if (chars < 1000) return `${chars} chars`
  if (chars < 1e6) return `${(chars / 1e3).toFixed(chars < 1e4 ? 1 : 0)}k chars`
  return `${(chars / 1e6).toFixed(1)}M chars`
}
