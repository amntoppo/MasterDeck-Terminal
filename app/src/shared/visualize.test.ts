import { describe, expect, it } from 'vitest'
import {
  applyRewinds,
  canRewind,
  checkpointAt,
  checkpointOf,
  emptyModel,
  feedLine,
  filesAt,
  flowPath,
  flowRows,
  flowTree,
  formatSpan,
  inputSummary,
  kindOf,
  mergeViz,
  nameLane,
  newVizState,
  NO_VIZ_FILTER,
  replayStops,
  rewindUndoes,
  setRewinds,
  stepAt,
  TimeScale,
  todosAt,
  tokenSeries,
  toolName,
  vizDelta,
  vizFiles,
  vizRange,
  vizStats,
  wanted,
  workStretches,
  type VizModel,
  type VizState,
} from './visualize'

const T0 = Date.parse('2026-10-01T10:00:00.000Z')
const at = (s: number) => new Date(T0 + s * 1000).toISOString()
const line = (o: object) => JSON.stringify(o)

const user = (s: number, content: unknown, extra: object = {}) => line({ parentUuid: 'p', type: 'user', uuid: `u${s}`, timestamp: at(s), message: { role: 'user', content }, ...extra })
const prompt = (s: number, text: string, extra: object = {}) => user(s, text, { origin: { kind: 'human' }, promptSource: 'typed', ...extra })
const use = (s: number, id: string, name: string, input: object, msg = `msg${s}`, usage?: object) =>
  line({ parentUuid: 'p', type: 'assistant', uuid: `a${s}-${id}`, timestamp: at(s), message: { id: msg, role: 'assistant', content: [{ type: 'tool_use', id, name, input }], ...(usage ? { usage } : {}) } })
const result = (s: number, id: string, content: unknown, extra: object = {}, isError = false) =>
  user(s, [{ type: 'tool_result', tool_use_id: id, content, ...(isError ? { is_error: true } : {}) }], extra)
const system = (s: number, subtype: string, extra: object = {}) => line({ parentUuid: 'p', type: 'system', subtype, uuid: `s${s}`, timestamp: at(s), ...extra })

function build(lines: string[], lane = 'main', state: VizState = newVizState()): VizState {
  for (const l of lines) feedLine(state, lane, l)
  return state
}
const model = (state: VizState): VizModel => mergeViz(emptyModel(), vizDelta(state, 'e1', 0, 100_000))

/** A session in /work/acme: a prompt, a read, an edit, a failing command, a to-do list, a commit and a push. */
const SESSION = [
  prompt(0, 'Fix the redirect'),
  use(2, 'r1', 'Read', { file_path: '/work/acme/src/redirect.ts' }, 'm1', { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 }),
  // The same message again, as Claude Code streams it: counted once.
  use(2, 'r1', 'Read', { file_path: '/work/acme/src/redirect.ts' }, 'm1', { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 }),
  result(3, 'r1', 'export function …', { toolUseResult: { type: 'text', file: { filePath: '/work/acme/src/redirect.ts' } } }),
  use(4, 'd1', 'TodoWrite', { todos: [{ content: 'Fix the bug', status: 'in_progress' }, { content: 'Add a test', status: 'pending' }] }),
  result(4, 'd1', 'ok'),
  use(5, 'e1', 'Edit', { file_path: '/work/acme/src/redirect.ts', old_string: 'a', new_string: 'b' }),
  result(6, 'e1', 'The file was updated', { toolUseResult: { filePath: '/work/acme/src/redirect.ts', structuredPatch: [{ lines: [' ctx', '-old', '+new', '+more'] }] } }),
  use(7, 'b1', 'Bash', { command: 'npm test' }),
  result(19, 'b1', 'Exit code 1\n2 failed', { toolUseResult: 'Error: Exit code 1' }, true),
  use(20, 'd2', 'TodoWrite', { todos: [{ content: 'Fix the bug', status: 'completed' }, { content: 'Add a test', status: 'in_progress' }] }),
  result(20, 'd2', 'ok'),
  use(21, 'w1', 'Write', { file_path: '/work/acme/src/redirect.test.ts', content: 'a\nb\nc\n' }),
  result(22, 'w1', 'File created', { toolUseResult: { type: 'create', filePath: '/work/acme/src/redirect.test.ts', content: 'a\nb\nc\n', structuredPatch: [] } }),
  use(23, 'b2', 'Bash', { command: 'git commit -m "Fix the redirect" && git push' }),
  result(25, 'b2', 'pushed', { toolUseResult: { stdout: 'pushed', gitOperation: { push: { branch: 'fix-redirect' } }, bashEditDiff: { files: [{ filePath: '/work/acme/CHANGELOG.md', hunks: [{ lines: ['+one'] }] }] } } }),
  system(26, 'turn_duration', { durationMs: 26_000 }),
  line({ type: 'cost-state', totalCostUSD: 0.42 }),
]

describe('kinds and labels', () => {
  it('sorts tools into kinds', () => {
    expect(['Read', 'Grep', 'Edit', 'Write', 'Bash', 'WebFetch', 'mcp__github__create_issue', 'Agent', 'Task', 'AskUserQuestion', 'TodoWrite', 'Skill'].map(kindOf)).toEqual([
      'read', 'read', 'edit', 'edit', 'bash', 'web', 'mcp', 'agent', 'agent', 'ask', 'plan', 'other',
    ])
  })
  it('names an MCP tool as people say it', () => {
    expect(toolName('mcp__github__create_issue')).toBe('create_issue (github)')
    expect(toolName('Bash')).toBe('Bash')
  })
  it('sums an input up in one line', () => {
    expect(inputSummary('Bash', { command: 'npm test\n  --run', description: 'Run the tests' })).toBe('npm test --run')
    expect(inputSummary('Grep', { pattern: 'foo', path: 'src' })).toBe('foo in src')
    expect(inputSummary('Agent', { subagent_type: 'Explore', description: 'Find the callers', prompt: 'long' })).toBe('Explore: Find the callers')
    expect(inputSummary('mcp__x__y', { id: 3, name: 'acme' })).toBe('acme')
    expect(inputSummary('Bash', { command: 'x'.repeat(500) }).length).toBe(160)
  })
  it('skips request records before parsing', () => {
    expect(wanted('{"type":"api-request-blob","se')).toBe(false)
    expect(wanted('{"parentUuid":null,"isSidech')).toBe(true)
    expect(wanted('{"type":"cost-state","total')).toBe(true)
  })
})

describe('feedLine', () => {
  const state = build(SESSION)
  const m = model(state)

  it('makes a step per tool call, with its result', () => {
    expect(m.steps.map((s) => [s.id, s.kind, s.tool, s.start - T0, (s.end ?? 0) - T0])).toEqual([
      ['r1', 'read', 'Read', 2000, 3000],
      ['d1', 'plan', 'TodoWrite', 4000, 4000],
      ['e1', 'edit', 'Edit', 5000, 6000],
      ['b1', 'bash', 'Bash', 7000, 19000],
      ['d2', 'plan', 'TodoWrite', 20000, 20000],
      ['w1', 'edit', 'Write', 21000, 22000],
      ['b2', 'bash', 'Bash', 23000, 25000],
    ])
    expect(m.steps.every((s) => s.lane === 'main' && s.turn === 0)).toBe(true)
  })
  it('keeps a failed call\'s error', () => {
    const b1 = m.steps.find((s) => s.id === 'b1')!
    expect(b1.error).toBe('Exit code 1 2 failed')
    expect(b1.bytes).toBe('Exit code 1\n2 failed'.length)
  })
  it('counts an edit\'s lines, a new file\'s and what a command changed', () => {
    expect(m.steps.find((s) => s.id === 'e1')!.files).toEqual([{ path: '/work/acme/src/redirect.ts', op: 'edit', add: 2, del: 1 }])
    expect(m.steps.find((s) => s.id === 'w1')!.files).toEqual([{ path: '/work/acme/src/redirect.test.ts', op: 'edit', add: 3, del: 0 }])
    expect(m.steps.find((s) => s.id === 'b2')!.files).toEqual([{ path: '/work/acme/CHANGELOG.md', op: 'edit', add: 1, del: 0 }])
  })
  it('marks the prompt, the commit and the push', () => {
    expect(m.markers.map((k) => [k.type, k.text])).toEqual([
      ['user', 'Fix the redirect'],
      ['commit', 'Commit'],
      ['push', 'Pushed fix-redirect'],
    ])
  })
  it('closes the turn at turn_duration', () => {
    expect(m.turns).toHaveLength(1)
    expect(m.turns[0]).toMatchObject({ n: 0, from: 'user', prompt: 'Fix the redirect', start: T0, end: T0 + 26_000 })
  })
  it('counts a message\'s usage once and stamps the cost with the last time seen', () => {
    expect(m.usage).toHaveLength(1)
    expect(m.usage[0]).toMatchObject({ tokens: 1170, context: 1150, lane: 'main' })
    expect(m.costs.map((c) => [c.usd, c.at - T0])).toEqual([[0.42, 26_000]])
  })
  it('follows the to-do list', () => {
    expect(todosAt(m, T0 + 10_000)).toEqual([{ text: 'Fix the bug', status: 'in_progress' }, { text: 'Add a test', status: 'pending' }])
    expect(todosAt(m, null)).toEqual([{ text: 'Fix the bug', status: 'completed' }, { text: 'Add a test', status: 'in_progress' }])
    expect(todosAt(m, T0 + 1000)).toEqual([])
  })
  it('ignores lines that are not conversation, and broken ones', () => {
    const s = build(['', 'not json', line({ type: 'api-request', timestamp: at(1) }), line({ type: 'attachment', timestamp: at(1), attachment: {} }), line({ type: 'user', message: { content: 'no time' } })])
    expect(s.rev).toBe(0)
  })
})

describe('prompts, messages and marks', () => {
  it('tells your prompts from MasterDeck\'s, reports and harness text', () => {
    const m = model(
      build([
        prompt(0, 'Do the thing'),
        system(5, 'turn_duration'),
        user(60, '[MasterDeck PR watch] acme/web#12: a new review comment', { origin: { kind: 'plugin', name: 'masterdeck', asUser: true } }),
        prompt(120, '[MasterDeck] typed into the terminal'),
        user(130, '<local-command-stdout>ok</local-command-stdout>'),
        user(131, '<system-reminder>be brief</system-reminder>'),
        user(140, '<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args>keep the plan</command-args>'),
        user(150, 'summary of before', { isCompactSummary: true }),
        user(160, 'meta', { isMeta: true }),
      ]),
    )
    expect(m.markers.map((k) => [k.type, k.text])).toEqual([
      ['user', 'Do the thing'],
      ['deck', '[MasterDeck PR watch] acme/web#12: a new review comment'],
      ['deck', '[MasterDeck] typed into the terminal'],
      ['user', '/compact keep the plan'],
    ])
    expect(m.turns.map((t) => t.from)).toEqual(['user', 'deck', 'deck', 'user'])
  })
  it('ends a turn that got no turn_duration at its last line', () => {
    const m = model(build([prompt(0, 'one'), use(3, 'x', 'Bash', { command: 'ls' }), result(8, 'x', 'ok'), prompt(500, 'two')]))
    expect(m.turns.map((t) => [t.start - T0, t.end === null ? null : t.end - T0])).toEqual([
      [0, 8000],
      [500_000, null],
    ])
  })
  it('marks errors, retries, compactions and refusals', () => {
    const m = model(
      build([
        prompt(0, 'go'),
        line({ parentUuid: 'p', type: 'assistant', uuid: 'e', timestamp: at(1), isApiErrorMessage: true, message: { id: 'x', model: '<synthetic>', content: [{ type: 'text', text: 'API Error: 529 overloaded' }] } }),
        system(2, 'api_error', { retryAttempt: 2, retryInMs: 4000 }),
        system(3, 'compact_boundary', { compactMetadata: { trigger: 'auto', preTokens: 344_428, postTokens: 42_888 } }),
        use(4, 'p1', 'Bash', { command: 'rm -rf build' }),
        result(5, 'p1', 'Permission for this action was denied', { permissionDecision: { decision: 'reject', source: 'config', reasonType: 'classifier' } }, true),
        use(6, 'p2', 'Bash', { command: 'gh pr merge' }),
        result(7, 'p2', 'blocked by hook', { permissionDecision: { decision: 'reject', source: 'hook' } }, true),
        use(8, 'p3', 'AskUserQuestion', { questions: [{ question: 'Which one?' }] }),
        result(9, 'p3', '[Tool call interrupted]', { toolDenialKind: 'interrupted' }, true),
      ]),
    )
    expect(m.markers.slice(1).map((k) => [k.type, k.text])).toEqual([
      ['error', 'API Error: 529 overloaded'],
      ['retry', 'The API call failed; retry 2 in 4 s'],
      ['compact', 'Conversation compacted (automatic): 344k → 43k tokens'],
      ['permission', 'Bash was refused by a permission rule: rm -rf build'],
      ['permission', 'Bash was refused by a hook: gh pr merge'],
    ])
    expect(m.steps.map((s) => [s.id, !!s.denied, !!s.error])).toEqual([
      ['p1', true, true],
      ['p2', true, true],
      ['p3', false, true],
    ])
    const st = vizStats(m, T0 + 10_000, false)
    expect([st.errors, st.retries, st.denied, st.compactions]).toEqual([2, 1, 2, 1])
  })
})

describe('subagents and background work', () => {
  const state = build([
    prompt(0, 'Review it'),
    use(1, 'ag1', 'Agent', { subagent_type: 'Explore', description: 'Find callers', prompt: '…' }),
    result(60, 'ag1', 'done', { toolUseResult: { agentId: 'abc', totalDurationMs: 59_000 } }),
    use(61, 'ag2', 'Agent', { subagent_type: 'reviewer', description: 'Review the diff', prompt: '…' }),
    result(62, 'ag2', 'Async agent launched', { toolUseResult: { isAsync: true, status: 'async_launched', agentId: 'def' } }),
    use(63, 'bg1', 'Bash', { command: 'npm run dev', run_in_background: true }),
    result(64, 'bg1', 'Command running in background with ID: b7', { toolUseResult: { backgroundTaskId: 'b7' } }),
    use(65, 'bg2', 'Bash', { command: 'sleep 900', run_in_background: true }),
    result(66, 'bg2', 'Command running in background with ID: b8', { toolUseResult: { backgroundTaskId: 'b8' } }),
    use(70, 'st', 'TaskStop', { task_id: 'b8' }),
    result(71, 'st', 'stopped'),
    system(72, 'turn_duration'),
    user(200, '<task-notification>\n<task-id>b7</task-id>\n<status>failed</status>\n<summary>Background command "npm run dev" failed</summary>\n</task-notification>', { origin: { kind: 'task-notification' } }),
    user(300, 'Another Claude session sent a message', { origin: { kind: 'peer', handback: true, name: 'reviewer', handbackToolUseId: 'ag2' } }),
  ])
  // Each subagent's own transcript, in its lane.
  build([user(2, 'Find callers', { isSidechain: true, agentId: 'abc' }), use(3, 'sr', 'Grep', { pattern: 'returnPath' }), result(4, 'sr', 'a.ts'), use(5, 'sn', 'Agent', { subagent_type: 'Explore', description: 'Nested' }), result(9, 'sn', 'ok', { toolUseResult: { agentId: 'nested' } })], 'agent:abc', state)
  build([use(6, 'nr', 'Read', { file_path: '/work/acme/x.ts' }), result(7, 'nr', 'x')], 'agent:nested', state)
  build([use(63, 'dr', 'Read', { file_path: '/work/acme/y.ts' }), result(64, 'dr', 'y')], 'agent:def', state)
  nameLane(state, 'agent:abc', 'Explore', 'Find callers')
  const m = model(state)

  it('gives each subagent a lane, named, and background work its own', () => {
    expect(m.lanes.map((l) => [l.id, l.kind, l.name])).toEqual([
      ['main', 'main', 'Main agent'],
      ['agent:abc', 'agent', 'Explore'],
      ['agent:nested', 'agent', 'Subagent'],
      ['agent:def', 'agent', 'Subagent'],
      ['bg', 'bg', 'Background'],
    ])
    expect(m.lanes.find((l) => l.id === 'agent:abc')!.detail).toBe('Find callers')
  })
  it('links an Agent call to its lane; an async one ends at its launch', () => {
    const ag1 = m.steps.find((s) => s.id === 'ag1')!
    const ag2 = m.steps.find((s) => s.id === 'ag2')!
    expect([ag1.agent, ag1.end! - T0]).toEqual(['agent:abc', 60_000])
    expect([ag2.agent, ag2.end! - T0]).toEqual(['agent:def', 62_000])
  })
  it('runs a background command until its notification or its stop', () => {
    const b7 = m.steps.find((s) => s.id === 'bg:b7')!
    const b8 = m.steps.find((s) => s.id === 'bg:b8')!
    expect([b7.lane, b7.label, b7.start - T0, b7.end! - T0, b7.error]).toEqual(['bg', 'npm run dev', 64_000, 200_000, 'Failed'])
    expect([b8.end! - T0, b8.error]).toEqual([70_000, undefined])
    expect(m.steps.find((s) => s.id === 'bg1')!.bg).toBe('bg:b7')
  })
  it('keeps subagent prompts out of the turns', () => {
    expect(m.turns.map((t) => t.from)).toEqual(['user', 'notice', 'notice'])
    expect(m.markers.filter((k) => k.type === 'notice').map((k) => k.text)).toEqual(['Background command "npm run dev" failed', 'Subagent reviewer reported back'])
  })
  it('nests a subagent\'s calls under its Agent call in the flow', () => {
    const tree = flowTree(m)
    expect(tree.map((t) => [t.tag, t.label, t.count])).toEqual([
      ['You', 'Review it', 9],
      ['Reported back', 'Background command "npm run dev" failed', 0],
      ['Reported back', 'Subagent reviewer reported back', 0],
    ])
    const ag1 = tree[0].children[0]
    expect(ag1.children.map((c) => c.id)).toEqual(['sr', 'sn'])
    expect(ag1.children[1].children.map((c) => c.id)).toEqual(['nr'])
    expect(flowPath(tree, 'nr')).toEqual(['t0', 'ag1', 'sn', 'nr'])
    expect(flowPath(tree, 'nope')).toEqual([])
  })
  it('shows one subagent alone under a lane filter', () => {
    const tree = flowTree(m, { ...NO_VIZ_FILTER, lane: 'agent:abc' })
    expect(tree.map((t) => [t.tag, t.children.map((c) => c.id)])).toEqual([['Explore', ['sr', 'sn']]])
  })
  it('counts subagents but not background blocks as steps', () => {
    const st = vizStats(m, T0 + 400_000, false)
    expect(st.subagents).toBe(3)
    expect(st.steps).toBe(m.steps.filter((s) => s.lane !== 'bg').length)
    expect(st.byKind.agent).toBe(3)
  })
})

describe('TaskCreate and TaskUpdate', () => {
  it('builds the list from created tasks and their updates', () => {
    const m = model(
      build([
        prompt(0, 'plan'),
        use(1, 'c1', 'TaskCreate', { subject: 'Write the parser' }),
        result(1, 'c1', 'Task #1 created', { toolUseResult: { task: { id: '1', subject: 'Write the parser' } } }),
        use(2, 'c2', 'TaskCreate', { subject: 'Write the view' }),
        result(2, 'c2', 'Task #2 created', { toolUseResult: { task: { id: '2', subject: 'Write the view' } } }),
        use(3, 'u1', 'TaskUpdate', { taskId: '1', status: 'in_progress' }),
        result(3, 'u1', 'ok'),
        use(4, 'x', 'Bash', { command: 'vitest' }),
        result(5, 'x', 'ok'),
        use(6, 'u2', 'TaskUpdate', { taskId: '1', status: 'completed' }),
        use(7, 'u3', 'TaskUpdate', { taskId: '2', status: 'deleted' }),
      ]),
    )
    expect(todosAt(m, T0 + 3500)).toEqual([{ text: 'Write the parser', status: 'in_progress' }, { text: 'Write the view', status: 'pending' }])
    expect(todosAt(m, null)).toEqual([{ text: 'Write the parser', status: 'completed' }])
    // The command ran while "Write the parser" was in progress: the flow puts it under that item.
    const turn = flowTree(m)[0]
    const todo = turn.children.find((c) => c.type === 'todo')!
    expect([todo.label, todo.children.map((c) => c.id)]).toEqual(['Write the parser', ['x']])
  })
})

describe('vizDelta and mergeViz', () => {
  it('sends only what changed, and a changed step replaces its old self', () => {
    const state = build([prompt(0, 'go'), use(1, 'a', 'Bash', { command: 'sleep 5' })])
    let m = mergeViz(emptyModel(), vizDelta(state, 'e1', 0, 100))
    expect(m.steps[0].end).toBeNull()
    const none = vizDelta(state, 'e1', m.cursor, 100)
    expect([none.steps.length, none.markers.length, none.more, none.cursor]).toEqual([0, 0, false, m.cursor])
    build([result(6, 'a', 'ok'), use(7, 'b', 'Read', { file_path: '/x' })], 'main', state)
    const d = vizDelta(state, 'e1', m.cursor, 100)
    expect(d.steps.map((s) => s.id)).toEqual(['a', 'b'])
    expect(d.markers).toHaveLength(0)
    m = mergeViz(m, d)
    expect(m.steps.map((s) => [s.id, s.end === null])).toEqual([['a', false], ['b', true]])
  })
  it('pages a long answer and loses nothing', () => {
    const lines = [prompt(0, 'go')]
    for (let i = 0; i < 50; i++) lines.push(use(1 + i, `s${i}`, 'Read', { file_path: `/f${i}` }), result(1 + i, `s${i}`, 'ok'))
    const state = build(lines)
    let m = emptyModel()
    let asks = 0
    for (;;) {
      const d = vizDelta(state, 'e1', m.cursor, 20)
      m = mergeViz(m, d)
      asks++
      if (!d.more) break
    }
    expect(asks).toBeGreaterThan(2)
    expect(m.steps).toHaveLength(50)
    expect(m.steps.every((s) => s.end !== null)).toBe(true)
    expect(m.cursor).toBe(state.rev)
  })
  it('starts over on a new epoch', () => {
    const m = mergeViz(emptyModel(), vizDelta(build(SESSION), 'e1', 0, 1000))
    const fresh = mergeViz(m, vizDelta(build([prompt(0, 'other')]), 'e2', 0, 1000))
    expect([fresh.epoch, fresh.steps.length, fresh.turns.length]).toEqual(['e2', 0, 1])
  })
})

describe('stats, files and replay', () => {
  const m = model(build([...SESSION, prompt(626, 'Thanks'), system(630, 'turn_duration')]))

  it('splits working from waiting', () => {
    const st = vizStats(m, T0 + 9_999_999, false)
    expect([st.activeMs, st.waitingMs, st.turns, st.steps]).toEqual([30_000, 600_000, 2, 7])
    expect([st.byKind.read, st.byKind.edit, st.byKind.bash, st.byKind.plan]).toEqual([1, 2, 2, 2])
    expect([st.errors, st.tokens, st.context, st.cost, st.commits]).toEqual([1, 1170, 1150, 0.42, 1])
    expect(st.todo).toEqual({ done: 1, doing: 1, pending: 0 })
  })
  it('counts an open turn up to now while the session runs', () => {
    const open = model(build([prompt(0, 'go'), use(1, 'a', 'Bash', { command: 'x' })]))
    expect(vizStats(open, T0 + 50_000, true).activeMs).toBe(50_000)
    expect(vizStats(open, T0 + 50_000, false).activeMs).toBe(1000)
    expect(vizRange(open, T0 + 50_000, true)).toEqual({ start: T0, end: T0 + 50_000 })
  })
  it('gives the figures as they were at a moment', () => {
    const st = vizStats(m, T0 + 9_999_999, false, T0 + 6500)
    expect([st.steps, st.errors, st.turns, st.cost]).toEqual([3, 0, 1, null])
    expect(st.todo).toEqual({ done: 0, doing: 1, pending: 1 })
  })
  it('maps the files by folder, most edited first', () => {
    const g = vizFiles(m, '/work/acme')
    expect(g.map((x) => [x.folder, x.files.map((f) => [f.name, f.rel, f.reads, f.edits, f.add, f.del])])).toEqual([
      ['src', [['redirect.ts', 'src/redirect.ts', 1, 1, 2, 1], ['redirect.test.ts', 'src/redirect.test.ts', 0, 1, 3, 0]]],
      ['.', [['CHANGELOG.md', 'CHANGELOG.md', 0, 1, 1, 0]]],
    ])
    // Outside the session's folder: listed by its full path, not openable.
    expect(vizFiles(m, '/elsewhere')[0].files[0].rel).toBeNull()
    expect(vizFiles(m, '/work/acme', NO_VIZ_FILTER, T0 + 4000).flatMap((x) => x.files.map((f) => [f.name, f.reads, f.edits]))).toEqual([['redirect.ts', 1, 0]])
  })
  it('steps through the session', () => {
    const stops = replayStops(m)
    expect(stops[0]).toBe(T0)
    expect(stops).toEqual([...stops].sort((a, b) => a - b))
    expect(new Set(stops).size).toBe(stops.length)
    expect(stepAt(m, T0 + 6500)!.id).toBe('e1')
    expect(stepAt(m, null)!.id).toBe('b2')
    expect(stepAt(m, T0 + 1)).toBeNull()
  })
  it('sums tokens over time', () => {
    const s = tokenSeries(m, vizRange(m, 0, false), 10)
    expect(s[0]).toBe(1170)
    expect(s[9]).toBe(1170)
  })
  it('filters the flow by kind and by errors', () => {
    expect(flowTree(m, { ...NO_VIZ_FILTER, errorsOnly: true }).map((t) => t.children.flatMap((c) => (c.type === 'todo' ? c.children : [c])).map((c) => c.id))).toEqual([['b1']])
    const rows = flowRows(flowTree(m), new Set(['t0']))
    expect(rows[0].open).toBe(true)
    expect(rows.filter((r) => r.depth === 1).length).toBeGreaterThan(0)
    expect(flowRows(flowTree(m), new Set()).map((r) => r.node.id)).toEqual(['t0', 't1'])
  })
})

describe('TimeScale', () => {
  it('folds idle gaps to a fixed width and maps both ways', () => {
    const m = model(build([...SESSION, prompt(3626, 'Later'), use(3627, 'z', 'Bash', { command: 'ls' }), result(3630, 'z', 'ok'), system(3631, 'turn_duration')]))
    const range = vizRange(m, 0, false)
    const stretches = workStretches(m, range, 0, false)
    expect(stretches.map(([a, b]) => [a - T0, b - T0])).toEqual([
      [0, 26_000],
      [3_626_000, 3_631_000],
    ])
    const sc = new TimeScale(stretches, 0.01, 40)
    expect(sc.width).toBeCloseTo(31_000 * 0.01 + 40)
    expect(sc.x(T0)).toBe(0)
    expect(sc.x(T0 + 26_000)).toBeCloseTo(260)
    // The middle of the hour of waiting is the middle of the 40 px gap.
    expect(sc.x(T0 + (26_000 + 3_626_000) / 2)).toBeCloseTo(280)
    expect(sc.x(T0 + 3_626_000)).toBeCloseTo(300)
    for (const t of [T0 + 5000, T0 + 26_000, T0 + 1_800_000, T0 + 3_628_000]) expect(sc.t(sc.x(t))).toBeCloseTo(t, 0)
    expect(sc.gaps()).toHaveLength(1)
    // Unfolded: one stretch, a plain scale.
    const flat = new TimeScale([[range.start, range.end]], 0.01, 40)
    expect(flat.x(T0 + 1_000_000)).toBeCloseTo(10_000)
    expect(flat.gaps()).toEqual([])
  })
  it('cuts a page by size too, and still sends one item that is over it', () => {
    const state = build([prompt(0, 'go'), ...Array.from({ length: 40 }, (_, i) => use(1 + i, `t${i}`, 'Read', { file_path: `/work/acme/src/file-${i}.ts` }))])
    const all = vizDelta(state, 'e', 0, 1000)
    const small = vizDelta(state, 'e', 0, 1000, 2000)
    expect(small.more).toBe(true)
    expect(JSON.stringify(small).length).toBeLessThan(2600)
    expect(small.steps.length + small.markers.length + small.turns.length + small.lanes.length).toBeGreaterThan(0)
    // Asking on from each page's cursor gives everything, once.
    let m = emptyModel()
    for (let i = 0; i < 200; i++) {
      const d = vizDelta(state, 'e', m.cursor, 1000, 2000)
      m = mergeViz(m, d)
      if (!d.more) break
    }
    expect(m.steps.length).toBe(all.steps.length)
    expect(vizDelta(state, 'e', 0, 1000, 1).steps.length + vizDelta(state, 'e', 0, 1000, 1).lanes.length + vizDelta(state, 'e', 0, 1000, 1).markers.length + vizDelta(state, 'e', 0, 1000, 1).turns.length).toBe(1)
  })

  it('sends an open turn again when it grows', () => {
    const state = build([prompt(0, 'go'), use(1, 'a', 'Read', { file_path: '/work/acme/a.ts' })])
    const first = vizDelta(state, 'e', 0, 1000)
    build([result(9, 'a', 'ok')], 'main', state)
    const next = vizDelta(state, 'e', first.cursor, 1000)
    expect(next.turns.map((t) => t.last - T0)).toEqual([9000])
  })

  it('folds the hours a background command ran and a question waited', () => {
    const m = model(
      build([
        prompt(0, 'go'),
        use(1, 'bg1', 'Bash', { command: 'npm run dev', run_in_background: true }),
        result(2, 'bg1', 'Command running in background with ID: b7', { toolUseResult: { backgroundTaskId: 'b7' } }),
        use(3, 'q', 'AskUserQuestion', { questions: [{ question: 'Which one?' }] }),
        result(7203, 'q', 'the first'),
        use(7204, 'x', 'Bash', { command: 'ls' }),
        result(7205, 'x', 'ok'),
        system(7206, 'turn_duration'),
      ]),
    )
    expect(workStretches(m, vizRange(m, 0, false), 0, false).map(([a, b]) => [a - T0, b - T0])).toEqual([
      [0, 3000],
      [7_203_000, 7_206_000],
    ])
  })
  it('runs the last stretch to now while the session is live', () => {
    const m = model(build([prompt(0, 'go'), use(1, 'a', 'Bash', { command: 'x' })]))
    const s = workStretches(m, vizRange(m, T0 + 30_000, true), T0 + 30_000, true)
    expect(s.map(([a, b]) => [a - T0, b - T0])).toEqual([[0, 30_000]])
  })
})

describe('formatSpan', () => {
  it('reads as people say it', () => {
    expect([450, 4200, 42_000, 185_000, 8_040_000, 273_600_000].map(formatSpan)).toEqual(['450 ms', '4.2 s', '42 s', '3m 05s', '2h 14m', '3d 4h'])
  })
})

describe('a long transcript', () => {
  it('parses 5,000 steps and answers a delta quickly', () => {
    const lines = [prompt(0, 'go')]
    for (let i = 0; i < 5000; i++) lines.push(use(1 + i * 2, `s${i}`, i % 3 ? 'Read' : 'Bash', { file_path: `/work/acme/f${i % 200}.ts`, command: 'npm test' }), result(2 + i * 2, `s${i}`, 'ok'))
    const t = performance.now()
    const state = build(lines)
    const m = model(state)
    vizStats(m, T0, false)
    vizFiles(m, '/work/acme')
    flowTree(m)
    expect(m.steps).toHaveLength(5000)
    expect(vizDelta(state, 'e1', m.cursor, 100).steps).toHaveLength(0)
    expect(performance.now() - t).toBeLessThan(3000)
  })
})

describe('rewind (#200)', () => {
  const EDIT = (s: number, id: string, path: string) => [
    use(s, id, 'Edit', { file_path: path }, `m-${id}`, { input_tokens: s * 100, output_tokens: 1 }),
    result(s + 1, id, 'ok', { toolUseResult: { filePath: path, structuredPatch: [{ lines: ['-a', '+b'] }] } }),
  ]
  /** Three prompts, an edit in each, a commit in the last. */
  const LINES = [
    prompt(0, 'one', { parentUuid: null }),
    ...EDIT(1, 'e1', '/work/acme/a.ts'),
    prompt(10, 'two', { parentUuid: 'u2' }),
    ...EDIT(11, 'e2', '/work/acme/a.ts'),
    user(15, 'Background work', { origin: { kind: 'task-notification' }, parentUuid: 'u12' }),
    prompt(20, 'three', { parentUuid: 'u12' }),
    ...EDIT(21, 'e3', '/work/acme/b.ts'),
    use(23, 'c1', 'Bash', { command: 'git commit -m x' }),
    result(24, 'c1', 'ok'),
  ]
  const rec = (mode: 'both' | 'conversation' | 'code', uuid = 'u10', files = ['/work/acme/a.ts', '/work/acme/b.ts']) => ({ id: `${mode}-${uuid}`, at: T0 + 30_000, uuid, mode, files: mode === 'conversation' ? [] : files })
  const withRecord = (r: ReturnType<typeof rec>) => {
    const st = build(LINES)
    setRewinds(st, [r])
    applyRewinds(st, T0 + 40_000)
    return st
  }
  const marks = (m: VizModel) => m.markers.filter((k) => k.type === 'rewind').map((k) => k.text)

  it('maps a moment and a step to the prompt Claude Code can go back to', () => {
    const m = model(build(LINES))
    expect(m.turns.filter(canRewind).map((t) => t.uuid)).toEqual(['u0', 'u10', 'u20'])
    // Background work reporting back is no checkpoint: its steps go back to the prompt before it.
    expect(checkpointAt(m, T0 + 16_000)?.uuid).toBe('u10')
    expect(checkpointAt(m, T0 - 1)).toBeNull()
    expect(checkpointOf(m, m.steps.find((s) => s.id === 'e3')!)?.uuid).toBe('u20')
  })

  it('says what a rewind takes out and what stays done', () => {
    const m = model(build(LINES))
    expect(rewindUndoes(m, m.turns.find((t) => t.uuid === 'u10')!)).toEqual({ turns: 2, steps: 3, kept: { commits: 1, pushes: 0, prs: 0 } })
  })

  it('greys what came after, for code and conversation, and leaves the commit', () => {
    const m = model(withRecord(rec('both')))
    expect(m.steps.filter((s) => s.rewoundAt).map((s) => s.id)).toEqual(['e2', 'e3', 'c1'])
    expect(m.turns.filter((t) => t.rewoundAt).map((t) => t.prompt)).toEqual(['two', m.turns[2].prompt, 'three'])
    expect(m.markers.find((k) => k.type === 'commit')?.rewoundAt).toBeUndefined()
    expect(marks(m)).toEqual(['Code and conversation restored to before “two”'])
    expect(m.turns.filter(canRewind).map((t) => t.uuid)).toEqual(['u0'])
    expect(checkpointOf(m, m.steps.find((s) => s.id === 'e3')!)).toBeNull()
    const s = vizStats(m, 0, false)
    expect([s.turns, s.steps, s.rewound, s.commits, s.context]).toEqual([1, 1, 3, 1, 100])
    // Only the first edit is still in the files.
    expect(vizFiles(m, '/work/acme').flatMap((g) => g.files).map((f) => [f.name, f.edits])).toEqual([['a.ts', 1]])
    expect(stepAt(m, null)?.id).toBe('e1')
  })

  it('conversation only: the edits stay in Files', () => {
    const m = model(withRecord(rec('conversation')))
    expect(vizStats(m, 0, false).rewound).toBe(3)
    expect(vizFiles(m, '/work/acme').flatMap((g) => g.files).map((f) => [f.name, f.edits]).sort()).toEqual([['a.ts', 2], ['b.ts', 1]])
  })

  it('code only: the conversation stays, the restored files lose their edits', () => {
    const m = model(withRecord(rec('code', 'u10', ['/work/acme/a.ts'])))
    expect(vizStats(m, 0, false).rewound).toBe(0)
    expect(m.turns.filter(canRewind)).toHaveLength(3)
    expect(vizFiles(m, '/work/acme').flatMap((g) => g.files).map((f) => [f.name, f.edits]).sort()).toEqual([['a.ts', 1], ['b.ts', 1]])
    expect(marks(m)).toEqual(['Code restored to before “two”'])
  })

  it('in replay, nothing is rewound before the rewind', () => {
    const m = model(withRecord(rec('both')))
    expect(vizStats(m, 0, false, T0 + 25_000).rewound).toBe(0)
    expect(vizFiles(m, '/work/acme', NO_VIZ_FILTER, T0 + 25_000).flatMap((g) => g.files)).toHaveLength(2)
  })

  it('sees a rewind made in the terminal from the next prompt, which goes on from an older turn', () => {
    const m = model(build([...LINES, prompt(50, 'two again', { parentUuid: 'u2' })]))
    expect(marks(m)).toEqual(['Rewound in the terminal to before “two”'])
    expect(m.turns.filter((t) => !t.rewoundAt).map((t) => t.prompt)).toEqual(['one', 'two again'])
    // Back to the very start.
    expect(model(build([...LINES, prompt(50, 'afresh', { parentUuid: null })])).turns.filter((t) => !t.rewoundAt).map((t) => t.prompt)).toEqual(['afresh'])
    // An unknown parent says nothing.
    expect(marks(model(build([...LINES, prompt(50, 'x', { parentUuid: 'nope' })])))).toEqual([])
  })

  it('marks a rewind made here once: not again when the next prompt shows it', () => {
    const st = withRecord(rec('both'))
    setRewinds(st, [rec('both')])
    for (const l of [prompt(50, 'two again', { parentUuid: 'u2' }), ...EDIT(51, 'e9', '/work/acme/a.ts')]) feedLine(st, 'main', l)
    applyRewinds(st, T0 + 60_000)
    const m = model(st)
    expect(marks(m)).toHaveLength(1)
    expect(m.steps.find((s) => s.id === 'e9')?.rewoundAt).toBeUndefined()
    // Read from the start again (a restart), it comes out the same.
    const again = newVizState()
    setRewinds(again, [rec('both')])
    build([...LINES, prompt(50, 'two again', { parentUuid: 'u2' }), ...EDIT(51, 'e9', '/work/acme/a.ts')], 'main', again)
    const m2 = model(again)
    expect(marks(m2)).toEqual(marks(m))
    expect(m2.steps.filter((s) => s.rewoundAt).map((s) => s.id)).toEqual(['e2', 'e3', 'c1'])
  })

  it('a prompt taken back before Claude answered is greyed without an event', () => {
    const m = model(build([...LINES, prompt(30, 'oops', { parentUuid: 'u24' }), prompt(33, 'better', { parentUuid: 'u24' })]))
    expect(m.turns.find((t) => t.prompt === 'oops')?.rewoundAt).toBeDefined()
    expect(marks(m)).toEqual([])
  })

  it('knows which saved copy each file had at a prompt', () => {
    const bk = (name: string | null) => ({ backupFileName: name, version: 1, realParentDir: '/work/acme' })
    const snap = (id: string, files: object, extra: object = {}) => ({ type: 'file-history-snapshot', messageId: id, snapshot: { messageId: id, trackedFileBackups: files, ...extra } })
    const s2 = snap('u10', { 'a.ts': bk('a@v2') }, { hasUntrackedChanges: true })
    const st = build([
      ...[snap('u0', {}), { type: 'file-history-delta', snapshotMessageId: 'u0', trackingPath: 'a.ts', backup: bk('a@v1') }, s2, { type: 'file-history-delta', snapshotMessageId: 'u10', trackingPath: 'b.ts', backup: bk(null) }, snap('u20', { 'a.ts': bk('a@v3'), 'b.ts': bk('b@v2') })].map(line),
      ...LINES,
    ])
    const names = (uuid: string, l: unknown) => Object.fromEntries([...filesAt(st, uuid, l)].map(([k, b]) => [k, b.name]))
    expect(names('u0', snap('u0', {}))).toEqual({ 'a.ts': 'a@v1', 'b.ts': null })
    expect(names('u10', s2)).toEqual({ 'a.ts': 'a@v2', 'b.ts': null })
    expect(st.untracked.has('u10')).toBe(true)
  })
})
