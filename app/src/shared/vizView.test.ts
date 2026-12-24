import { describe, expect, it } from 'vitest'
import { blend, contrast, DARK, LIGHT, type Token } from './themes'
import { applyRewinds, emptyModel, feedLine, KIND_INFO, MARKER_INFO, mergeViz, nameLane, newVizState, NO_VIZ_FILTER, setRewinds, VIZ_KINDS, vizDelta, vizStats, type VizModel, type VizState } from './visualize'
import { FAMILIES, fileLists, fileSteps, flowList, nowLine, rowOfStep, stepLines, storyRows, timelineSummary, type ListRow } from './vizView'

const T0 = Date.parse('2026-10-01T10:00:00.000Z')
const at = (s: number) => new Date(T0 + s * 1000).toISOString()
const line = (o: object) => JSON.stringify(o)
const user = (s: number, content: unknown, extra: object = {}) => line({ parentUuid: null, type: 'user', uuid: `u${s}`, timestamp: at(s), message: { role: 'user', content }, ...extra })
const prompt = (s: number, text: string, parentUuid: string | null = 'p') => user(s, text, { origin: { kind: 'human' }, parentUuid })
const use = (s: number, id: string, name: string, input: object) =>
  line({ parentUuid: 'p', type: 'assistant', uuid: `a${s}-${id}`, timestamp: at(s), message: { id: `m${id}`, role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } })
const result = (s: number, id: string, extra: object = {}, isError = false) =>
  user(s, [{ type: 'tool_result', tool_use_id: id, content: isError ? 'Exit code 1' : 'ok', ...(isError ? { is_error: true } : {}) }], extra)
const system = (s: number, subtype: string) => line({ parentUuid: 'p', type: 'system', subtype, uuid: `s${s}`, timestamp: at(s) })
const todos = (s: number, id: string, items: [string, string][]) => [use(s, id, 'TodoWrite', { todos: items.map(([content, status]) => ({ content, status })) }), result(s, id)]
const read = (s: number, id: string, path = `/work/acme/${id}.ts`) => [use(s, id, 'Read', { file_path: path }), result(s + 1, id)]
const edit = (s: number, id: string, path: string, add: number, del: number) => [
  use(s, id, 'Edit', { file_path: path }),
  result(s + 1, id, { toolUseResult: { filePath: path, structuredPatch: [{ lines: [...Array(del).fill('-a'), ...Array(add).fill('+b')] }] } }),
]
const build = (lines: string[], lane = 'main', state: VizState = newVizState()) => (lines.forEach((l) => feedLine(state, lane, l)), state)
const model = (state: VizState): VizModel => mergeViz(emptyModel(), vizDelta(state, 'e1', 0, 100_000))
/** A row in a word or two. */
const short = (r: ListRow): string =>
  r.type === 'turn' ? `# ${r.label}` : r.type === 'step' ? `${'.'.repeat(r.depth)}${r.id}` : r.type === 'fold' ? `${'.'.repeat(r.depth)}${r.of}[${r.steps.length}]${r.open ? ' open' : ''}` : `* ${r.label} ${r.status}[${r.steps.length}]${r.open ? ' open' : ''}`

const PLAN = (a: string, b: string, c: string): [string, string][] => [['Find it', a], ['Fix it', b], ['Open the PR', c]]
/** Lookups, a plan, a subagent, an edit, a failing test run, a second message, one to-do left. */
const state = build([
  prompt(0, 'Fix the redirect'),
  ...read(1, 'r1'),
  ...read(3, 'r2'),
  ...todos(5, 'd1', PLAN('in_progress', 'pending', 'pending')),
  use(6, 'ag', 'Agent', { subagent_type: 'Explore', description: 'Find callers' }),
  result(20, 'ag', { toolUseResult: { agentId: 'x' } }),
  ...todos(21, 'd2', PLAN('completed', 'in_progress', 'pending')),
  ...edit(22, 'e1', '/work/acme/src/a.ts', 6, 2),
  use(24, 'b1', 'Bash', { command: 'npm test -- a' }),
  result(30, 'b1', {}, true),
  system(31, 'turn_duration'),
  prompt(100, 'Try again'),
  ...edit(101, 'e2', '/work/acme/src/a.ts', 1, 1),
  ...read(103, 'r3'),
])
build([...read(7, 's1'), ...read(9, 's2'), ...edit(11, 's3', '/work/acme/src/b.ts', 1, 0)], 'agent:x', state)
nameLane(state, 'agent:x', 'Explore', 'Find callers')
const m = model(state)

describe('the story', () => {
  it('groups steps under your messages, folds lookups and nests a subagent', () => {
    expect(storyRows(m, NO_VIZ_FILTER, null).map(short)).toEqual(['# Fix the redirect', 'look[2]', 'd1', 'ag', '.inner[3] open', '..look[2]', '..s3', 'd2', 'e1', 'b1', '# Try again', 'e2', 'r3'])
  })
  it('opens what the user opened, and what holds the picked step', () => {
    const id = 'look:r1'
    expect(storyRows(m, NO_VIZ_FILTER, null, { open: new Map([[id, true]]) }).map(short).slice(1, 4)).toEqual(['look[2] open', '.r1', '.r2'])
    expect(storyRows(m, NO_VIZ_FILTER, null, { reveal: ['r2'] }).map(short)[1]).toBe('look[2] open')
    expect(storyRows(m, NO_VIZ_FILTER, null, { reveal: ['r2'], open: new Map([[id, false]]) }).map(short)[1]).toBe('look[2]')
  })
  it('never folds a failed or a running lookup', () => {
    const x = model(build([prompt(0, 'go'), use(1, 'a', 'Read', { file_path: '/a' }), result(2, 'a', {}, true), ...read(3, 'b'), use(5, 'c', 'Read', { file_path: '/c' })]))
    expect(storyRows(x, NO_VIZ_FILTER, null).map(short)).toEqual(['# go', 'a', 'b', 'c'])
  })
  it('follows the filter: a hidden call leaves what it started, a message with nothing left goes', () => {
    expect(storyRows(m, { ...NO_VIZ_FILTER, errorsOnly: true }, null).map(short)).toEqual(['# Fix the redirect', 'b1'])
    expect(storyRows(m, { ...NO_VIZ_FILTER, lane: 'agent:x' }, null).map(short)).toEqual(['# Fix the redirect', 'look[2]', 's3'])
    expect(storyRows(m, { ...NO_VIZ_FILTER, hidden: ['read', 'agent', 'plan'] }, null).map(short)).toEqual(['# Fix the redirect', 's3', 'e1', 'b1', '# Try again', 'e2'])
  })
  it('stops at replay\'s moment', () => {
    expect(storyRows(m, NO_VIZ_FILTER, null, { upTo: T0 + 5000 }).map(short)).toEqual(['# Fix the redirect', 'look[2]', 'd1'])
  })
  it('shows a background command under the call that left it running, and a subagent nobody is known to have started', () => {
    const st = build([prompt(0, 'go'), use(1, 'bg1', 'Bash', { command: 'npm run dev' }), result(2, 'bg1', { toolUseResult: { backgroundTaskId: 'b7' } })])
    build(read(5, 'lost'), 'agent:q', st)
    expect(storyRows(model(st), NO_VIZ_FILTER, null).map(short)).toEqual(['# go', 'bg1', '.bg:b7', 'lost'])
  })
  it('times a message to its end, or to now while it runs', () => {
    const turns = (now: number | null) => storyRows(m, NO_VIZ_FILTER, now).flatMap((r) => (r.type === 'turn' ? [[r.steps, r.ms]] : []))
    expect(turns(T0 + 110_000)).toEqual([[10, 31_000], [2, 10_000]])
    expect(turns(null)[1]).toEqual([2, null])
  })
})

describe('the flow', () => {
  it('puts steps under the to-do in progress, with its last status, and lists what is not started', () => {
    expect(flowList(m, NO_VIZ_FILTER, null).map(short)).toEqual([
      '# Fix the redirect', 'look[2]', 'd1', '* Find it completed[4]', 'd2', '* Fix it in_progress[2]',
      '# Try again', '* Fix it in_progress[2]', '* Open the PR pending[0]',
    ])
  })
  it('opens the to-do of the current step', () => {
    expect(flowList(m, NO_VIZ_FILTER, null, { reveal: ['r3'] }).map(short).slice(-4)).toEqual(['* Fix it in_progress[2] open', '.e2', '.r3', '* Open the PR pending[0]'])
  })
  it('is the steps alone for a session with no to-dos', () => {
    const x = model(build([prompt(0, 'go'), ...edit(1, 'a', '/work/acme/a.ts', 1, 0)]))
    expect(flowList(x, NO_VIZ_FILTER, null).map(short)).toEqual(['# go', 'a'])
  })
  it('leaves out to-dos with no matching step under a filter', () => {
    expect(flowList(m, { ...NO_VIZ_FILTER, errorsOnly: true }, null).map(short)).toEqual(['# Fix the redirect', '* Fix it in_progress[1]'])
  })
  it('shows each to-do as it stood at replay\'s moment', () => {
    expect(flowList(m, NO_VIZ_FILTER, null, { upTo: T0 + 8000 }).filter((r) => r.type === 'todo').map(short)).toEqual(['* Find it in_progress[2]', '* Fix it pending[0]', '* Open the PR pending[0]'])
  })
})

describe('rows and steps', () => {
  it('finds the row that shows a step, or what holds it', () => {
    const rows = storyRows(m, NO_VIZ_FILTER, null)
    expect([rowOfStep(rows, 'e1'), rowOfStep(rows, 'r2'), rowOfStep(rows, 's2'), rowOfStep(rows, 'nope')]).toEqual([8, 1, 5, -1])
  })
  it('lists changed files first, then those only read, under the filter', () => {
    const f = fileLists(m, '/work/acme', NO_VIZ_FILTER, null)
    expect(f.changed.map((r) => [r.rel, r.add, r.del])).toEqual([['src/a.ts', 7, 3], ['src/b.ts', 1, 0]])
    expect([f.read.length, f.add, f.del]).toEqual([5, 8, 3])
    expect(fileLists(m, '/work/acme', { ...NO_VIZ_FILTER, lane: 'agent:x' }, null).changed.map((r) => r.rel)).toEqual(['src/b.ts'])
    expect(fileSteps(m, '/work/acme/src/a.ts', NO_VIZ_FILTER, null).map((s) => s.id)).toEqual(['e1', 'e2'])
    expect(fileSteps(m, '/work/acme/src/a.ts', NO_VIZ_FILTER, T0 + 50_000).map((s) => s.id)).toEqual(['e1'])
    expect(stepLines(m.steps.find((s) => s.id === 'e1')!)).toEqual({ add: 6, del: 2 })
    expect(stepLines(m.steps.find((s) => s.id === 'b1')!)).toBeNull()
  })
})

describe('the top line', () => {
  const now = T0 + 120_000
  const running = model(build([prompt(0, 'go'), use(60, 't', 'Bash', { command: 'npm test' })]))
  it('says what runs, for how long', () => {
    expect(nowLine(running, { state: 'working' }, now)).toMatchObject({ tone: 'work', icon: 'bash', title: 'Running tests', detail: 'npm test', ms: 60_000 })
    expect(nowLine(m, { state: 'working' }, now)).toMatchObject({ title: 'Thinking', detail: 'Try again' })
    expect(nowLine(m, { state: 'working', busyWith: 'npm run dev' }, now)).toMatchObject({ title: 'Working in the background', detail: 'npm run dev' })
  })
  it('puts what needs you first', () => {
    expect(nowLine(running, { state: 'needs-input' }, now)).toMatchObject({ tone: 'ask', title: 'Waiting for you', detail: 'npm test', ms: 60_000 })
    expect(nowLine(m, { state: 'needs-input' }, now)).toMatchObject({ tone: 'ask', detail: 'Open the Terminal to answer' })
    expect(nowLine(m, { state: 'idle', asking: 'Ship it?' }, now)).toMatchObject({ tone: 'ask', title: 'Asked you something', detail: 'Ship it?' })
  })
  it('tells an idle session from one that ended', () => {
    expect(nowLine(m, { state: 'idle' }, now)).toMatchObject({ tone: 'rest', title: 'Ready for your next message' })
    expect(nowLine(m, { state: 'idle', waitingOn: 'a CI run' }, now).title).toBe('Waiting on a CI run')
    expect(nowLine(m, { state: 'done' }, now)).toMatchObject({ tone: 'done', title: 'Finished', ms: 104_000 })
    expect(nowLine(m, { state: 'suspended' }, now).title).toBe('Not running')
  })
  it('sums the timeline up in words', () => {
    expect(timelineSummary(vizStats(m, now, false))).toBe('12 steps by the main agent and 1 subagent in 2 turns over 1 m 44 s. 1 failed. 1 of 3 to-dos done. The list below has every step.')
  })
})

describe('colours', () => {
  it('every kind is in one family, and a family has one colour', () => {
    expect(FAMILIES.flatMap((f) => f.kinds).sort()).toEqual([...VIZ_KINDS].sort())
    for (const f of FAMILIES) expect(new Set(f.kinds.map((k) => KIND_INFO[k].token)).size, f.id).toBe(1)
  })
  // The fills and tints styles.css and Timeline.tsx draw with: change them together.
  it('meets WCAG AA in dark and light: text 4.5:1, icons and marks 3:1', () => {
    const fails: string[] = []
    const need = (what: string, fg: string, bg: string, min: number) => contrast(fg, bg) < min && fails.push(`${what}: ${contrast(fg, bg).toFixed(2)} < ${min}`)
    for (const t of [DARK, LIGHT]) {
      const k = t.tokens
      const picked = blend(k['accent-soft'], k.bg)
      const ask = blend(k.orange, k.bg, 0.13)
      for (const s of ['bg', 'bg-2'] as Token[]) for (const x of ['text', 'text-2', 'text-3', 'muted', 'red', 'green', 'orange', 'accent'] as Token[]) need(`${t.id} ${x} on ${s}`, k[x], k[s], 4.5)
      for (const x of ['text', 'text-2', 'text-3', 'red', 'green'] as Token[]) need(`${t.id} ${x} on a picked row`, k[x], picked, 4.5)
      for (const x of ['text', 'text-3'] as Token[]) need(`${t.id} ${x} on the needs-you line`, k[x], ask, 4.5)
      need(`${t.id} view tab`, k.text, k['bg-4'], 4.5)
      need(`${t.id} on-accent on orange`, k['on-accent'], k.orange, 4.5)
      for (const token of new Set(VIZ_KINDS.map((x) => KIND_INFO[x].token).concat('red')) as Set<Token>) {
        const fill = blend(k[token], k.bg, 0.2)
        need(`${t.id} text on a ${token} block`, k.text, fill, 4.5)
        need(`${t.id} ${token} icon on its block`, k[token], fill, 3)
      }
      for (const x of Object.values(MARKER_INFO)) need(`${t.id} ${x.name} mark`, k[x.token as Token], k.bg, 3)
    }
    expect(fails).toEqual([])
  })
})

it('lists 5,000 steps quickly', () => {
  const lines = [prompt(0, 'go')]
  for (let i = 0; i < 5000; i++) lines.push(...(i % 3 ? read(1 + i * 2, `s${i}`) : edit(1 + i * 2, `s${i}`, `/work/acme/f${i % 90}.ts`, 1, 1)))
  const big = model(build(lines))
  const t = performance.now()
  storyRows(big, NO_VIZ_FILTER, null, { reveal: ['s4999'] })
  flowList(big, NO_VIZ_FILTER, null, { reveal: ['s4999'] })
  expect(performance.now() - t).toBeLessThan(300)
})

describe('after a rewind', () => {
  const rewound = () => {
    const st = build([prompt(0, 'one'), ...edit(1, 'x1', '/work/acme/a.ts', 1, 0), prompt(10, 'two', 'u2'), ...edit(11, 'x2', '/work/acme/a.ts', 2, 0), use(13, 'x3', 'Bash', { command: 'npm test' })])
    setRewinds(st, [{ id: 'r', at: T0 + 20_000, uuid: 'u10', mode: 'both', files: ['/work/acme/a.ts'] }])
    applyRewinds(st, T0 + 30_000)
    return model(st)
  }
  it('keeps the rows, each prompt with its turn, and finds a prompt by its id', () => {
    const rows = storyRows(rewound(), NO_VIZ_FILTER, null)
    expect(rows.map(short)).toEqual(['# one', 'x1', '# two', 'x2', 'x3'])
    expect(rows.map((r) => (r.type === 'turn' ? r.turn?.rewoundAt !== undefined : null))).toEqual([false, null, true, null, null])
    expect(rowOfStep(rows, 't1')).toBe(2)
  })
  it('leaves the edits it put back out of a file\'s steps, but not in replay before it', () => {
    expect(fileSteps(rewound(), '/work/acme/a.ts', NO_VIZ_FILTER, null).map((s) => s.id)).toEqual(['x1'])
    expect(fileSteps(rewound(), '/work/acme/a.ts', NO_VIZ_FILTER, T0 + 15_000).map((s) => s.id)).toEqual(['x1', 'x2'])
  })
  it('says what the session is on now, not what was rewound', () => {
    expect(nowLine(rewound(), { state: 'idle' }, T0 + 40_000)).toMatchObject({ title: 'Ready for your next message', detail: 'one' })
    expect(nowLine(rewound(), { state: 'working' }, T0 + 40_000).title).toBe('Thinking')
    expect(timelineSummary(vizStats(rewound(), 0, false))).toContain('2 more steps were rewound.')
  })
})
