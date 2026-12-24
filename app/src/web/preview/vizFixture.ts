// DEV ONLY (?preview): transcripts for the Visualize tab (#189), made up and fed through the real
// parser, so the preview shows what the app would for such a session. Fictional org `acme`.
import type { RewindMode, RewindPreview } from '@shared/rewind'
import { applyRewinds, feedLine, newVizState, nameLane, setRewinds, vizDelta, vizFiles, emptyModel, mergeViz, type VizAnswer, type VizDetail, type VizState } from '@shared/visualize'

const line = (o: object) => JSON.stringify(o)

class Script {
  lines: string[] = []
  private n = 0
  constructor(
    public t: number,
    private root: string,
    /** Ids are unique in a session: each script's start with its own letters. */
    private tag = '',
  ) {}
  private iso() {
    return new Date(this.t).toISOString()
  }
  wait(s: number) {
    this.t += s * 1000
    return this
  }
  private user(content: unknown, extra: object = {}) {
    this.lines.push(line({ parentUuid: 'p', type: 'user', uuid: `u${++this.n}`, timestamp: this.iso(), message: { role: 'user', content }, ...extra }))
    return this
  }
  prompt(text: string) {
    return this.user(text, { origin: { kind: 'human' } })
  }
  deck(text: string) {
    return this.user(text, { origin: { kind: 'plugin', name: 'masterdeck', asUser: true } })
  }
  /** A tool call and, `took` seconds later, its result. */
  call(name: string, input: Record<string, unknown>, took: number, out = 'ok', extra: { error?: boolean; result?: object; outer?: object; tokens?: number } = {}) {
    const id = `${this.tag}tool${++this.n}`
    const usage = { input_tokens: 40, output_tokens: 300 + (this.n % 7) * 90, cache_read_input_tokens: extra.tokens ?? 30_000 + (this.n % 160) * 900, cache_creation_input_tokens: 600 }
    this.lines.push(line({ parentUuid: 'p', type: 'assistant', uuid: `a${this.n}`, timestamp: this.iso(), message: { id: `${this.tag}m${this.n}`, usage, content: [{ type: 'tool_use', id, name, input }] } }))
    this.wait(took)
    this.user([{ type: 'tool_result', tool_use_id: id, content: out, ...(extra.error ? { is_error: true } : {}) }], { toolUseResult: extra.result ?? {}, ...(extra.outer ?? {}) })
    this.wait(0.4)
    return id
  }
  read(path: string, took = 0.3) {
    return this.call('Read', { file_path: `${this.root}/${path}` }, took, `1\t// ${path}\n2\texport …`)
  }
  edit(path: string, add: number, del: number) {
    const lines = [...Array.from({ length: del }, () => '-old'), ...Array.from({ length: add }, () => '+new')]
    return this.call('Edit', { file_path: `${this.root}/${path}`, old_string: 'old', new_string: 'new' }, 0.5, `The file ${path} has been updated.`, { result: { filePath: `${this.root}/${path}`, structuredPatch: [{ lines }] } })
  }
  bash(command: string, took: number, out = '', extra: { error?: boolean; result?: object; outer?: object } = {}) {
    return this.call('Bash', { command }, took, out || '(Bash completed with no output)', extra)
  }
  todos(items: [string, 'pending' | 'in_progress' | 'completed'][]) {
    return this.call('TodoWrite', { todos: items.map(([content, status]) => ({ content, status })) }, 0.1, 'Todos have been modified successfully')
  }
  system(subtype: string, extra: object = {}) {
    this.lines.push(line({ parentUuid: 'p', type: 'system', subtype, uuid: `s${++this.n}`, timestamp: this.iso(), ...extra }))
    return this
  }
  endTurn(cost?: number) {
    this.system('turn_duration')
    if (cost !== undefined) this.lines.push(line({ type: 'cost-state', totalCostUSD: cost }))
    return this
  }
  notify(taskId: string, status: string, summary: string) {
    return this.user(`<task-notification>\n<task-id>${taskId}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`, { origin: { kind: 'task-notification' } })
  }
}

const min = 60

/** A ticket session: plan, explore with a subagent, edit, a failing test run, a dev server, a compaction, a PR, a review comment. */
function ticketSession(root: string, end: number): VizState {
  const state = newVizState()
  const s = new Script(end - 26 * 3600_000, root)
  const todo = (a: 'pending' | 'in_progress' | 'completed', b: typeof a, c: typeof a, d: typeof a) =>
    s.todos([
      ['Find where the return path is lost', a],
      ['Keep ?next= through sign-in', b],
      ['Cover it with a test', c],
      ['Open the PR', d],
    ])
  s.prompt('The login redirect drops the query string after sign-in (#112). Find out why and fix it.')
  s.wait(3)
  s.bash('gh issue view 112 --repo acme/web --comments', 2.2, 'title: Login redirect loses the return path')
  todo('in_progress', 'pending', 'pending', 'pending')
  const agent = s.call('Agent', { subagent_type: 'Explore', description: 'Find every caller of returnPath', prompt: 'Search the repo…' }, 0.2, 'Async agent launched successfully.', { result: { isAsync: true, status: 'async_launched', agentId: 'a1f0' } })
  const agentStart = s.t
  s.read('src/auth/redirect.ts')
  s.call('Grep', { pattern: 'searchParams\\.get\\(.next.\\)', path: `${root}/src` }, 0.6, 'src/auth/redirect.ts:3')
  s.read('src/auth/session.ts')
  s.read('src/pages/login.tsx', 0.4)
  s.call('WebFetch', { url: 'https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams', prompt: 'How are + and %20 decoded?' }, 6.5, 'A + is decoded as a space…')
  s.wait(38)
  s.lines.push(line({ parentUuid: 'p', type: 'user', uuid: 'hb1', timestamp: new Date(s.t).toISOString(), origin: { kind: 'peer', handback: true, name: 'Explore', handbackToolUseId: agent }, message: { role: 'user', content: 'Another Claude session sent a message: [Subagent hand-back] three callers…' } }))
  s.wait(2)
  todo('completed', 'in_progress', 'pending', 'pending')
  s.edit('src/auth/redirect.ts', 6, 2)
  s.edit('src/pages/login.tsx', 3, 1)
  const dev = s.bash('npm run dev', 0.4, 'Command running in background with ID: bdev1', { result: { backgroundTaskId: 'bdev1' } })
  void dev
  s.bash('npm test -- --run src/auth', 41, 'FAIL src/auth/redirect.test.ts > keeps the return path\nTests  2 failed | 140 passed', { error: true })
  s.read('src/auth/redirect.test.ts')
  s.edit('src/auth/redirect.ts', 2, 2)
  todo('completed', 'completed', 'in_progress', 'pending')
  s.call('Write', { file_path: `${root}/src/auth/redirect.query.test.ts`, content: 'import…' }, 0.5, 'File created successfully', { result: { type: 'create', filePath: `${root}/src/auth/redirect.query.test.ts`, content: Array.from({ length: 34 }, (_, i) => `line ${i}`).join('\n'), structuredPatch: [] } })
  s.bash('npm test -- --run src/auth', 38, 'Tests  143 passed')
  s.bash('rm -rf node_modules/.cache dist', 0.2, 'Permission for this action was denied by a rule.', { error: true, outer: { permissionDecision: { decision: 'reject', source: 'config', reasonType: 'classifier' } } })
  s.call('AskUserQuestion', { questions: [{ question: 'Should a relative ?next= without a leading slash be refused or fixed up?' }] }, 9 * min, 'User answered: refuse it')
  s.edit('src/auth/redirect.ts', 3, 1)
  s.endTurn(1.84)

  // The next morning: a review comment from MasterDeck's PR watch, after a compaction.
  s.wait(15 * 3600)
  s.system('compact_boundary', { compactMetadata: { trigger: 'auto', preTokens: 182_400, postTokens: 31_200 } })
  s.wait(4)
  s.prompt('Looks right. Commit it and open the PR.')
  s.wait(2)
  todo('completed', 'completed', 'completed', 'in_progress')
  s.bash('git add -A && git commit -m "Keep the return path through sign-in"', 1.4, '[112-login-redirect 4c1d9e2] Keep the return path through sign-in', { result: { bashEditDiff: { files: [{ filePath: `${root}/CHANGELOG.md`, hunks: [{ lines: ['+- Sign-in keeps the page you came from'] }] }] } } })
  s.bash('git push -u origin 112-login-redirect', 3.1, 'branch set up to track origin/112-login-redirect', { result: { gitOperation: { push: { branch: '112-login-redirect' } } } })
  s.call('mcp__github__create_pull_request', { title: 'Keep the return path through sign-in', base: 'main' }, 2.4, 'https://github.com/acme/web/pull/140', { result: { gitOperation: { pr: { number: 140, url: 'https://github.com/acme/web/pull/140', action: 'created' } } } })
  todo('completed', 'completed', 'completed', 'completed')
  s.endTurn(2.31)
  s.wait(42 * min)
  s.notify('bdev1', 'killed', 'Background command "npm run dev" was stopped')
  s.wait(1)
  s.endTurn()
  s.wait(7 * 3600)
  s.deck('[MasterDeck PR watch] acme/web#140: riley commented on src/auth/redirect.ts: "Should this also cover the magic-link callback?"')
  s.wait(3)
  s.read('src/auth/magicLink.ts')
  s.lines.push(line({ parentUuid: 'p', type: 'system', subtype: 'api_error', uuid: 'retry1', timestamp: new Date(s.t).toISOString(), retryAttempt: 1, retryInMs: 2000 }))
  s.wait(3)
  s.edit('src/auth/magicLink.ts', 5, 1)
  s.bash('npm test -- --run src/auth', 36, 'Tests  144 passed')
  s.bash('git commit -am "Cover the magic-link callback" && git push', 3.8, 'pushed', { result: { gitOperation: { push: { branch: '112-login-redirect' } } } })
  s.call('mcp__github__add_issue_comment', { body: 'Covered in 9be01aa.' }, 1.6, 'ok')
  s.endTurn(2.77)
  for (const l of s.lines) feedLine(state, 'main', l)

  const sub = new Script(agentStart, root, 'sub')
  for (const [tool, input, took] of [
    ['Grep', { pattern: 'returnPath\\(' }, 0.8],
    ['Read', { file_path: `${root}/src/auth/session.ts` }, 0.3],
    ['Glob', { pattern: 'src/**/*callback*.ts' }, 0.5],
    ['Read', { file_path: `${root}/src/auth/magicLink.ts` }, 0.3],
    ['Grep', { pattern: 'redirect\\(' }, 1.2],
    ['Read', { file_path: `${root}/src/pages/login.tsx` }, 0.4],
  ] as const) {
    sub.wait(3)
    sub.call(tool, input, took, 'ok', { tokens: 9000 })
  }
  for (const l of sub.lines) feedLine(state, 'agent:a1f0', l)
  nameLane(state, 'agent:a1f0', 'Explore', 'Find every caller of returnPath')
  return state
}

/** A long session: `n` steps over a few hours, with three subagents, for looking at how it scrolls and zooms. */
function longSession(root: string, end: number, n: number): VizState {
  const state = newVizState()
  const s = new Script(end - 5 * 3600_000, root)
  const subs = [new Script(s.t + 60_000, root, 'a'), new Script(s.t + 40 * 60_000, root, 'b'), new Script(s.t + 95 * 60_000, root, 'c')]
  let turn = 0
  for (let i = 0; i < n; i++) {
    if (i % 140 === 0) {
      if (i) s.endTurn(0.9 * ++turn).wait(i % 420 === 0 ? 14 * min : 40)
      s.prompt(`Step ${turn + 1} of the migration: move the next ${140} call sites to the new client.`)
    }
    const f = `src/mod${i % 60}/file${i % 220}.ts`
    const r = i % 9
    if (r < 4) s.read(f, 0.2)
    else if (r < 6) s.edit(f, 1 + (i % 12), i % 5)
    else if (r === 6) s.call('Grep', { pattern: `oldClient\\.call${i % 30}` }, 0.4, 'matches')
    else if (r === 7) s.bash('npx tsc --noEmit -p .', 2 + (i % 4), i % 63 === 7 ? 'error TS2345' : '', { error: i % 63 === 7 })
    else s.bash(`npx vitest run src/mod${i % 60}`, 1.5, 'passed')
  }
  s.endTurn(0.9 * ++turn)
  for (const l of s.lines) feedLine(state, 'main', l)
  subs.forEach((sub, k) => {
    for (let i = 0; i < 180; i++) i % 3 ? sub.read(`src/mod${(i + k * 7) % 60}/file${i}.ts`, 0.6) : sub.call('Grep', { pattern: `usage${i}` }, 1.1, 'ok')
    for (const l of sub.lines) feedLine(state, `agent:sub${k}`, l)
    nameLane(state, `agent:sub${k}`, k === 1 ? 'reviewer' : 'Explore', ['Map the old client’s call sites', 'Review the first batch', 'Check the generated types'][k])
  })
  return state
}

const states = new Map<string, VizState>()

/** `vizRead` for the preview: the first session is a ticket, the fourth is long (5,000 steps), the rest are small and growing. */
export function previewVizRead(key: string, cwd: string, since: number, epoch: string, live: boolean): VizAnswer {
  let st = states.get(key)
  if (!st) {
    const end = Date.now() - (live ? 20_000 : 3 * 3600_000)
    st = key === 'bg-4' ? longSession(cwd, end, 5000) : ticketSession(cwd, end)
    states.set(key, st)
  } else if (live && key !== 'bg-4') {
    // A running session: a new step with every look, so the timeline moves.
    const s = new Script(Date.now() - 2500, cwd)
    s.read(`src/auth/part${st.rev % 9}.ts`, 1.5)
    for (const l of s.lines.map((x) => x.replace(/tool(\d+)/g, `live${st!.rev}-$1`).replace(/"m(\d+)"/g, `"lm${st!.rev}-$1"`))) feedLine(st, 'main', l)
  }
  // Small pages, as a web tab gets them: the paging is exercised.
  return vizDelta(st, `preview-${key}`, epoch === `preview-${key}` ? since : 0, 1500)
}

/** Rewind (#200) in the preview: the files edited since the prompt, and a rewind that only marks the timeline. */
export function previewRewindFiles(key: string, cwd: string, uuid: string): RewindPreview {
  const st = states.get(key)
  const t = st?.turns.find((x) => x.uuid === uuid)
  if (!st || !t) return { ok: false, message: 'The session can no longer go back to this prompt.' }
  const m = mergeViz(emptyModel(), vizDelta(st, 'p', 0, 1e6))
  const files = vizFiles({ ...m, steps: m.steps.filter((s) => s.start >= t.start) }, cwd)
    .flatMap((g) => g.files)
    .filter((f) => f.edits > 0)
    .map((f) => ({ path: f.path, rel: f.rel, change: f.name.includes('query.test') ? ('deleted' as const) : ('changed' as const), add: f.del, del: f.add }))
  return { ok: true, files, checkpoint: true, untracked: m.steps.some((s) => s.start >= t.start && s.kind === 'bash') }
}
export function previewRewind(key: string, cwd: string, uuid: string, mode: RewindMode): void {
  const st = states.get(key)
  const p = previewRewindFiles(key, cwd, uuid)
  if (!st) return
  setRewinds(st, [{ id: `p${st.rev}`, at: Date.now(), uuid, mode, files: p.ok && mode !== 'conversation' ? p.files.map((f) => f.path) : [] }])
  applyRewinds(st, Date.now())
}

export function previewVizDetail(key: string, id: string, around: boolean): VizDetail {
  const step = states.get(key)?.steps.get(id)
  if (!step) return { ok: false, message: 'That step is no longer loaded. Open Visualize again.' }
  if (id.startsWith('bg:')) return { ok: false, message: 'This step has no call of its own: it is what a command left running.' }
  const out: VizDetail = {
    ok: true,
    tool: step.tool,
    input: JSON.stringify(step.kind === 'bash' ? { command: step.label, description: 'What it runs' } : { file_path: step.label }, null, 2),
    output: step.end === null ? null : (step.error ?? 'FAIL src/auth/redirect.test.ts\n  ✕ keeps the return path (12 ms)\n\nTests  2 failed | 140 passed\n'),
    cut: false,
  }
  if (around) {
    out.around = [
      { uuid: 'x1', role: 'assistant', text: 'The redirect reads only the pathname. I will read the test next.', at: step.start - 4000 },
      { uuid: 'x2', role: 'tool', text: `${step.tool} ${step.label}`, at: step.start },
      { uuid: 'x3', role: 'result', text: out.output ?? '', at: step.end ?? step.start },
      { uuid: 'x4', role: 'assistant', text: 'Two cases fail: the query string is dropped when the path has a trailing slash.', at: (step.end ?? step.start) + 3000 },
    ]
    out.focus = 'x3'
  }
  return out
}
