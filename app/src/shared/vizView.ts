import { formatSpan, isRewound, MAIN, stepShown, todosAt, vizFiles, vizRange, type FileRow, type TodoStatus, type VizFilter, type VizKind, type VizModel, type VizStats, type VizStep, type VizTurn } from './visualize'
import type { SessionState } from './types'

/**
 * What the Visualize tab's lists and top line show (#198), derived from the model (`visualize.ts`).
 * Pure: the components only draw these rows.
 */

/** The colour families: a step's colour says what sort of work it is, its icon says which tool. */
export type VizFamily = 'look' | 'change' | 'agent' | 'wait' | 'rest'
export const FAMILIES: { id: VizFamily; name: string; kinds: VizKind[]; icon: VizKind }[] = [
  { id: 'look', name: 'Look up', kinds: ['read', 'web'], icon: 'read' },
  { id: 'change', name: 'Change files', kinds: ['edit'], icon: 'edit' },
  { id: 'agent', name: 'Subagents', kinds: ['agent'], icon: 'agent' },
  { id: 'rest', name: 'Commands and other', kinds: ['bash', 'mcp', 'plan', 'other'], icon: 'bash' },
  { id: 'wait', name: 'Waiting for you', kinds: ['ask'], icon: 'ask' },
]

/** A row of the Timeline's or the Flow's list. */
export type ListRow =
  | { type: 'turn'; id: string; label: string; from: VizTurn['from'] | 'start'; steps: number; ms: number | null; /** Its prompt (absent: work before the first one). */ turn?: VizTurn }
  | { type: 'step'; id: string; step: VizStep; depth: number }
  /** Steps folded into one row: lookups in a row (`look`), or a subagent's or background work's own steps (`inner`). */
  | { type: 'fold'; id: string; of: 'look' | 'inner'; steps: VizStep[]; errors: number; ms: number; depth: number; open: boolean }
  | { type: 'todo'; id: string; label: string; status: TodoStatus; steps: VizStep[]; errors: number; ms: number; open: boolean }

export interface RowOptions {
  /** Replay's moment (null: everything). */
  upTo?: number | null
  /** What the user opened or closed; anything else opens by its default. */
  open?: ReadonlyMap<string, boolean>
  /** Steps whose row must be there: the current one, the picked one. */
  reveal?: readonly (string | null)[]
}

/** A subagent's steps show without a click up to this many. */
const INNER_OPEN = 6

interface Node {
  step: VizStep
  /** Steps it started: a subagent's, or the background command's. */
  inner: Node[]
}
interface TurnNodes {
  id: string
  label: string
  from: VizTurn['from'] | 'start'
  start: number
  end: number | null
  turn?: VizTurn
  nodes: Node[]
}

const flat = (nodes: Node[]): VizStep[] => nodes.flatMap((n) => [n.step, ...flat(n.inner)])
/** A refusal counts as its step's failure here: the row says which it was. */
const errorsIn = (steps: VizStep[]): number => steps.reduce((n, s) => n + (s.error ? 1 : 0), 0)
const took = (steps: VizStep[]): number => steps.reduce((n, s) => n + (s.end === null ? 0 : s.end - s.start), 0)

/** Every step under the prompt it belongs to, with a subagent's steps under the call that started it. */
function turnNodes(m: VizModel, f: VizFilter, upTo: number | null): TurnNodes[] {
  const limit = upTo ?? Infinity
  const byLane = new Map<string, VizStep[]>()
  const byId = new Map<string, VizStep>()
  for (const s of m.steps) {
    if (s.start > limit) continue
    byId.set(s.id, s)
    const list = byLane.get(s.lane)
    if (list) list.push(s)
    else byLane.set(s.lane, [s])
  }
  const placed = new Set<string>()
  // A step the filter hides leaves the ones it started in its place.
  const nodes = (steps: VizStep[]): Node[] => {
    const out: Node[] = []
    for (const s of steps) {
      if (placed.has(s.id)) continue
      placed.add(s.id)
      const inner: Node[] = []
      if (s.agent) inner.push(...nodes(byLane.get(s.agent) ?? []))
      const bg = s.bg ? byId.get(s.bg) : undefined
      if (bg) inner.push(...nodes([bg]))
      if (stepShown(s, f)) out.push({ step: s, inner })
      else out.push(...inner)
    }
    return out
  }
  const roots = nodes(byLane.get(MAIN) ?? [])
  // Work nobody in the main lane is known to have started.
  const orphans = nodes(m.steps.filter((s) => s.start <= limit && !placed.has(s.id)))
  const all = orphans.length ? [...roots, ...orphans].sort((a, b) => a.step.start - b.step.start) : roots

  const turns: TurnNodes[] = m.turns.filter((t) => t.start <= limit).map((t) => ({ id: t.id, label: t.prompt, from: t.from, start: t.start, end: t.end, turn: t, nodes: [] }))
  const early: TurnNodes = { id: 't-1', label: 'Before the first prompt', from: 'start', start: 0, end: null, nodes: [] }
  const byTurn = new Map(m.turns.map((t, i) => [t.n, turns[i]]))
  let i = -1
  for (const n of all) {
    while (i + 1 < turns.length && turns[i + 1].start <= n.step.start) i++
    const home = (n.step.lane === MAIN ? byTurn.get(n.step.turn) : undefined) ?? turns[i] ?? early
    home.nodes.push(n)
  }
  return early.nodes.length ? [early, ...turns] : turns
}

const filtered = (f: VizFilter): boolean => f.errorsOnly || f.hidden.length > 0 || f.lane !== null

/** The step rows of one level, lookups in a row folded, each step's inner work after it. */
function stepRows(nodes: Node[], depth: number, o: RowOptions, out: ListRow[]): void {
  const isOpen = (id: string, steps: VizStep[], byDefault: boolean) => o.open?.get(id) ?? (byDefault || steps.some((s) => o.reveal?.includes(s.id)))
  // Only finished, clean lookups that started nothing fold: a failure or a running step is never hidden in one.
  const folds = (n: Node) => (n.step.kind === 'read' || n.step.kind === 'web') && !n.step.error && n.step.end !== null && !n.inner.length
  for (let i = 0; i < nodes.length; ) {
    let j = i
    while (j < nodes.length && folds(nodes[j])) j++
    if (j - i > 1) {
      const steps = nodes.slice(i, j).map((n) => n.step)
      const id = `look:${steps[0].id}`
      const open = isOpen(id, steps, false)
      out.push({ type: 'fold', id, of: 'look', steps, errors: 0, ms: took(steps), depth, open })
      if (open) for (const s of steps) out.push({ type: 'step', id: s.id, step: s, depth: depth + 1 })
      i = j
      continue
    }
    const n = nodes[i++]
    out.push({ type: 'step', id: n.step.id, step: n.step, depth })
    if (!n.inner.length) continue
    const steps = flat(n.inner)
    // One step needs no fold of its own (a background command under the call that started it).
    if (steps.length === 1) {
      stepRows(n.inner, depth + 1, o, out)
      continue
    }
    const id = `inner:${n.step.id}`
    const open = isOpen(id, steps, steps.length <= INNER_OPEN)
    out.push({ type: 'fold', id, of: 'inner', steps, errors: errorsIn(steps), ms: took(steps), depth: depth + 1, open })
    if (open) stepRows(n.inner, depth + 2, o, out)
  }
}

const turnRow = (t: TurnNodes, now: number | null): ListRow => ({
  type: 'turn',
  id: t.id,
  label: t.label,
  from: t.from,
  ...(t.turn ? { turn: t.turn } : {}),
  steps: flat(t.nodes).length,
  ms: t.from === 'start' ? null : t.end !== null ? t.end - t.start : now !== null ? Math.max(0, now - t.start) : null,
})

/** The Timeline's list: what happened, in order, under your messages. `now` while the session runs. */
export function storyRows(m: VizModel, f: VizFilter, now: number | null, o: RowOptions = {}): ListRow[] {
  const out: ListRow[] = []
  for (const t of turnNodes(m, f, o.upTo ?? null)) {
    if (!t.nodes.length && filtered(f)) continue
    out.push(turnRow(t, o.upTo == null ? now : null))
    stepRows(t.nodes, 0, o, out)
  }
  return out
}

/**
 * The Flow's list: why it happened. Under each message its to-dos, and under each to-do the steps
 * done while it was the one in progress; steps outside any to-do sit under the message itself.
 */
export function flowList(m: VizModel, f: VizFilter, now: number | null, o: RowOptions = {}): ListRow[] {
  const upTo = o.upTo ?? null
  const turns = turnNodes(m, f, upTo)
  // The last word on each to-do: a later list may have dropped it.
  const status = new Map<string, TodoStatus>()
  for (const l of m.todos) {
    if (upTo !== null && l.at > upTo) break
    for (const t of l.items) status.set(t.text, t.status)
  }
  const list = todosAt(m, upTo)
  // The to-do in progress as the steps go by: both are in time order.
  let li = -1
  const doingAt = (at: number): string | undefined => {
    while (li + 1 < m.todos.length && m.todos[li + 1].at <= at) li++
    return m.todos[li]?.items.find((t) => t.status === 'in_progress')?.text
  }
  const used = new Set<string>()
  const groups = turns.map((t) => {
    const items: ({ node: Node } | { todo: string; nodes: Node[] })[] = []
    const mine = new Map<string, Node[]>()
    for (const n of t.nodes) {
      const doing = doingAt(n.step.start)
      if (!doing || n.step.kind === 'plan') {
        items.push({ node: n })
        continue
      }
      used.add(doing)
      const have = mine.get(doing)
      if (have) have.push(n)
      else {
        const nodes = [n]
        mine.set(doing, nodes)
        items.push({ todo: doing, nodes })
      }
    }
    return { turn: t, items }
  })
  const out: ListRow[] = []
  groups.forEach(({ turn, items }, gi) => {
    const last = gi === groups.length - 1
    // Items of the list no step ran under (not started, or done in passing): after the last message's work.
    const rest = last && !filtered(f) ? list.filter((t) => !used.has(t.text)) : []
    if (!items.length && filtered(f)) return
    out.push(turnRow(turn, upTo === null ? now : null))
    let loose: Node[] = []
    const flush = () => {
      stepRows(loose, 0, o, out)
      loose = []
    }
    const todo = (label: string, nodes: Node[]) => {
      const steps = flat(nodes)
      const id = `${turn.id}/todo:${label}`
      const st = status.get(label) ?? 'pending'
      const open = steps.length > 0 && (o.open?.get(id) ?? steps.some((s) => o.reveal?.includes(s.id)))
      out.push({ type: 'todo', id, label, status: st, steps, errors: errorsIn(steps), ms: took(nodes.map((n) => n.step)), open })
      if (open) stepRows(nodes, 1, o, out)
    }
    for (const it of items) {
      if ('node' in it) loose.push(it.node)
      else {
        flush()
        todo(it.todo, it.nodes)
      }
    }
    flush()
    for (const t of rest) todo(t.text, [])
  })
  return out
}

/** The row that shows step (or prompt) `id`: its own, else the fold or to-do holding it (-1: not in the list). */
export function rowOfStep(rows: readonly ListRow[], id: string): number {
  let holder = -1
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if ((r.type === 'step' || r.type === 'turn') && r.id === id) return i
    if ((r.type === 'fold' || r.type === 'todo') && r.steps.some((s) => s.id === id)) holder = i
  }
  return holder
}

/** The Files view: edited files, most changed first, then those only read. */
export function fileLists(m: VizModel, cwd: string, f: VizFilter, upTo: number | null): { changed: FileRow[]; read: FileRow[]; add: number; del: number } {
  const all = vizFiles(m, cwd, f, upTo).flatMap((g) => g.files)
  const by = (weight: (r: FileRow) => number) => (a: FileRow, b: FileRow) => weight(b) - weight(a) || (a.path < b.path ? -1 : 1)
  const changed = all.filter((r) => r.edits > 0).sort(by((r) => r.add + r.del))
  return { changed, read: all.filter((r) => r.edits === 0).sort(by((r) => r.reads)), add: changed.reduce((n, r) => n + r.add, 0), del: changed.reduce((n, r) => n + r.del, 0) }
}

/** The steps that read or edited `path`, oldest first; an edit a rewind put back is not one (as in `vizFiles`). */
export function fileSteps(m: VizModel, path: string, f: VizFilter, upTo: number | null): VizStep[] {
  return m.steps.filter((s) => (upTo === null || s.start <= upTo) && stepShown(s, f) && s.files?.some((t) => t.path === path && !(t.undoneAt !== undefined && t.undoneAt <= (upTo ?? Infinity))))
}

/** Lines a step added and removed, over all its files (null: it edited none). */
export function stepLines(s: VizStep): { add: number; del: number } | null {
  const edits = s.files?.filter((t) => t.op === 'edit') ?? []
  return edits.length ? { add: edits.reduce((n, t) => n + (t.add ?? 0), 0), del: edits.reduce((n, t) => n + (t.del ?? 0), 0) } : null
}

/** The top line: what the session is doing now, or what it needs from you. */
export interface NowLine {
  tone: 'work' | 'ask' | 'rest' | 'done'
  icon: VizKind | 'message' | 'check'
  title: string
  detail: string
  /** The detail is a command, a path or a pattern. */
  code: boolean
  /** How long it has been so (null: not known). */
  ms: number | null
}

const TESTS = /\b(tests?|vitest|jest|mocha|pytest|rspec|playwright|cypress)\b/i
const DOING: Record<VizKind, string> = {
  read: 'Looking something up',
  edit: 'Editing a file',
  bash: 'Running a command',
  web: 'Reading the web',
  mcp: 'Using a connected tool',
  agent: 'A subagent is working',
  ask: 'Waiting for your answer',
  plan: 'Updating the plan',
  other: 'Working',
}
export const doingNow = (s: VizStep): string => (s.kind === 'bash' && TESTS.test(s.label) ? 'Running tests' : DOING[s.kind])

export interface NowSession {
  state: SessionState
  waitingOn?: string | null
  busyWith?: string | null
  asking?: string | null
}

export function nowLine(m: VizModel, s: NowSession, now: number): NowLine {
  // What was rewound is no longer what the session is on.
  const prompt = m.turns.filter((t) => !isRewound(t)).pop()?.prompt ?? ''
  const range = vizRange(m, 0, false)
  let running: VizStep | null = null
  for (const x of m.steps) if (x.lane === MAIN && x.end === null && !isRewound(x)) running = x
  const since = (t: number) => Math.max(0, now - t)
  const quiet = m.steps.length || m.turns.length ? since(range.end) : null
  if (s.state === 'needs-input')
    return running
      ? { tone: 'ask', icon: 'ask', title: running.kind === 'ask' ? DOING.ask : 'Waiting for you', detail: running.label || running.tool, code: running.kind !== 'ask', ms: since(running.start) }
      : { tone: 'ask', icon: 'ask', title: 'Waiting for you', detail: s.asking ?? 'Open the Terminal to answer', code: false, ms: quiet }
  if (s.state === 'done' || s.state === 'suspended')
    return { tone: 'done', icon: s.state === 'done' ? 'check' : 'message', title: s.state === 'done' ? 'Finished' : 'Not running', detail: prompt, code: false, ms: Math.max(0, range.end - range.start) }
  if (s.state === 'idle') {
    if (s.asking) return { tone: 'ask', icon: 'ask', title: 'Asked you something', detail: s.asking, code: false, ms: quiet }
    if (s.waitingOn) return { tone: 'rest', icon: 'message', title: `Waiting on ${s.waitingOn}`, detail: prompt, code: false, ms: quiet }
    return { tone: 'rest', icon: 'message', title: 'Ready for your next message', detail: prompt, code: false, ms: quiet }
  }
  if (running) return { tone: 'work', icon: running.kind, title: doingNow(running), detail: running.label || running.tool, code: true, ms: since(running.start) }
  if (s.busyWith) return { tone: 'work', icon: 'bash', title: 'Working in the background', detail: s.busyWith, code: true, ms: null }
  return { tone: 'work', icon: 'other', title: 'Thinking', detail: prompt, code: false, ms: quiet }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The Timeline in a sentence or two, for a screen reader (the drawing itself says nothing to it). */
export function timelineSummary(st: VizStats): string {
  const problems = [st.errors > 0 && `${st.errors} failed`, st.denied > 0 && `${st.denied} refused`].filter(Boolean).join(', ')
  return [
    `${count(st.steps, 'step')} by the main agent${st.subagents ? ` and ${count(st.subagents, 'subagent')}` : ''} in ${count(st.turns, 'turn')} over ${formatSpan(st.end - st.start)}.`,
    problems ? `${problems}.` : 'Nothing failed.',
    st.rewound > 0 && `${count(st.rewound, 'more step')} ${st.rewound === 1 ? 'was' : 'were'} rewound.`,
    st.todo.done + st.todo.doing + st.todo.pending > 0 && `${st.todo.done} of ${count(st.todo.done + st.todo.doing + st.todo.pending, 'to-do')} done.`,
    'The list below has every step.',
  ]
    .filter(Boolean)
    .join(' ')
}
