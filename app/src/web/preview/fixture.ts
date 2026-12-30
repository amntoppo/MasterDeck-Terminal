// DEV ONLY (npm run dev:web, ?preview): a made-up AppState for looking at the web app without a Mac.
// Fictional org `acme`; nothing here comes from a real machine.
import { DEFAULT_CONFIG, parseConfig } from '@shared/appConfig'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { dayOf, type CostBook } from '@shared/costs'
import type { InboxEntry } from '@shared/inbox'
import type { BurnPoint } from '@shared/sprintSummary'
import { hourOf } from '@shared/timeline'
import type { TokensByDay } from '@shared/tokens'
import type { AppState, Proposal, Session, TranscriptTail } from '@shared/types'

const now = Date.now()
const min = 60_000

const session = (n: number, name: string, state: Session['state'], issue: number | null, extra: Partial<Session> = {}): Session => ({
  key: `bg-${n}`,
  sessionId: `00000000-0000-4000-8000-00000000000${n}`,
  name,
  kind: 'background',
  bgId: `bg-${n}`,
  pid: 4000 + n,
  cwd: `/Users/dev/acme/${issue ? `web-${issue}` : 'api'}`,
  state,
  rawState: state,
  startedAt: now - n * 37 * min,
  issue,
  ...extra,
})

export const SESSIONS: Session[] = [
  session(1, 'login-redirect', 'needs-input', 112),
  session(2, 'billing-export', 'working', 118, { busyWith: 'npm test' }),
  session(3, 'flaky-ci', 'idle', 121, { asking: 'Should I also bump the Node version in CI?' }),
  session(4, 'docs-refresh', 'working', null),
  session(5, 'search-index', 'suspended', 97),
  session(9, 'master-agent', 'idle', null, { cwd: '/Users/dev/acme' }),
  // The Dashboard's Now card: one idle with a background command, one waiting on something.
  session(6, 'api-preview', 'idle', 31, { busyWith: 'npm run dev', cwd: '/Users/dev/acme/api' }),
  session(7, 'release-notes', 'idle', null, { waitingOn: 'a CI run', cwd: '/Users/dev/acme/web' }),
]

/** Accounts of the sessions (two, so Usage's per-account table shows with ?preview=accounts). */
const ACCOUNT_OF: Record<string, string> = { 'bg-1': 'acme-dev', 'bg-2': 'acme-dev', 'bg-3': 'acme-ops', 'bg-4': 'acme-dev', 'bg-5': 'acme-ops', 'bg-6': 'acme-ops', 'bg-7': 'acme-dev' }

const tail = (s: Session, lastTool: string | null, agoMin: number): TranscriptTail => ({
  model: 'claude-opus', contextTokens: 64_000, lastTool, lastToolAt: lastTool ? now - agoMin * min : null, lastActivityAt: now - agoMin * min, cwd: s.cwd, gitBranch: s.issue ? `fix/${s.issue}` : 'main', permissionMode: 'default',
})

const entry = (id: string, kind: InboxEntry['item']['kind'], s: Session, title: string, body: string, actions: InboxEntry['item']['actions']): InboxEntry => ({
  item: { id, kind, priority: 100, sessionKey: s.key, ticket: s.issue ? { repo: null, number: s.issue } : null, title, body, actions, detail: { type: 'session' } },
  state: 'open',
  firstSeen: now - 4 * min,
  lastSeen: now - min,
})

const card = (number: number, title: string, status: string, extra: Record<string, unknown> = {}) => ({
  number,
  repo: 'acme/web',
  project: 'acme/1',
  title,
  url: `https://github.com/acme/web/issues/${number}`,
  status,
  prs: [],
  assignees: ['dev'],
  labels: [],
  milestone: null,
  type: null,
  ...extra,
})

const teamPr = (number: number, title: string, author: string, extra: Record<string, unknown> = {}) => ({
  url: `https://github.com/acme/web/pull/${number}`,
  repo: 'acme/web',
  number,
  title,
  state: 'open' as const,
  draft: false,
  author,
  createdAt: new Date(now - number * 3 * 3600_000).toISOString(),
  updatedAt: new Date(now - number * 600_000).toISOString(),
  closedAt: null,
  mergedAt: null,
  headRef: `feat/${number}`,
  baseRef: 'main',
  additions: 120 + number,
  deletions: 14,
  files: 6,
  reviewDecision: null,
  labels: [],
  requested: [],
  reviews: [],
  unresolvedThreads: 0,
  ci: 'success' as const,
  issues: [],
  ...extra,
})

const stats = (cost: number, ctx: number) => ({
  costUsd: cost,
  contextPct: ctx,
  model: 'claude-opus',
  permissionMode: 'default',
  currentDir: null,
  linesAdded: 42,
  linesRemoved: 7,
  source: 'statusline' as const,
  updatedAt: now - min,
})

/** An issue of an account with no board, already in the column MasterDeck worked out. */
const loose = (number: number, title: string, status: string, extra: Record<string, unknown> = {}) =>
  card(number, title, status, { project: null, derived: true as const, state: status === 'Done' ? ('CLOSED' as const) : ('OPEN' as const), closedAt: status === 'Done' ? new Date(now - 2 * 86400_000).toISOString() : null, ...extra })

/** `noBoard` (?preview=noboard): the same account with repositories but no GitHub board. */
/**
 * Ten days of cost history for the Costs view: each session works some daytime hours (none three
 * days ago, so a custom range there is empty), its cost kept per hour as recordCosts keeps it.
 */
export function fixtureCosts(): { book: CostBook; tokens: Record<string, TokensByDay> } {
  const book: CostBook = {}
  const tokens: Record<string, TokensByDay> = {}
  const day0 = new Date(now)
  day0.setHours(0, 0, 0, 0)
  for (const s of SESSIONS.filter((x) => x.name !== 'master-agent')) {
    const n = Number(s.sessionId.slice(-1))
    let cost = 0
    const days: Record<string, number> = {}
    const toks: TokensByDay = {}
    for (let d = 9; d >= 0; d--) {
      if (d === 3) continue
      for (let h = 8; h <= 20; h++) {
        const t = day0.getTime() - d * 86_400_000 + h * 3_600_000
        if (t > now || (h * 7 + d * 3 + n * 5) % 4 === 0) continue
        const spent = ((h * 13 + d * 7 + n * 11) % 9) * 0.07 + 0.05
        cost += spent
        days[hourOf(t)] = Math.round(cost * 100) / 100
        const k = Math.round(spent * 400_000)
        toks[hourOf(t)] = { input: Math.round(k * 0.01), output: Math.round(k * 0.04), cacheWrite: Math.round(k * 0.1), cacheRead: Math.round(k * 0.85) }
      }
    }
    book[s.sessionId] = { name: s.name, key: s.key, issue: s.issue, days, ...(ACCOUNT_OF[s.key] ? { account: ACCOUNT_OF[s.key] } : {}) }
    tokens[s.sessionId] = toks
  }
  return { book, tokens }
}

/** Sprint 14's burndown: one point a day since it started, a few done each day (none on day 3). */
function fixtureBurn(startDay: number): BurnPoint[] {
  const out: BurnPoint[] = []
  let done = 0
  for (let d = startDay; d >= 0; d--) {
    if (d !== 3) done += [1, 2, 0, 1][d % 4]
    out.push({ date: dayOf(now - d * 86_400_000), total: d > 2 ? 14 : 16, done })
  }
  return out
}

const proposal: Proposal = { id: 7, kind: 'ASSIGN', issue: 127, repo: 'acme/web', status: 'pending', summary: 'Start a session on #127 Rate-limit the public API: it is in Todo, unassigned, and blocks the 1.4 release.', message: '', note: null, target: {} }

export function fixtureState(noBoard = false): AppState {
  const master = SESSIONS.find((s) => s.name === 'master-agent')!
  // The board of the account, as `master config show` would give it (project 1).
  const boards = parseConfig({ config: { owner: 'acme', issueRepo: 'web', project: 1 } }).projects
  const state: AppState = {
    sessions: SESSIONS,
    issues: [
      { number: 112, repo: null, project: 'acme/1', title: 'Login redirects to a blank page', url: 'https://github.com/acme/web/issues/112', status: 'In Progress', currentSprint: true, assignedToMe: true },
      { number: 118, repo: null, project: 'acme/1', title: 'Export invoices as CSV', url: 'https://github.com/acme/web/issues/118', status: 'In Progress', currentSprint: true, assignedToMe: true },
      { number: 125, repo: null, project: 'acme/1', title: 'Dark mode for settings', url: 'https://github.com/acme/web/issues/125', status: 'Todo', currentSprint: true, assignedToMe: true },
    ],
    prs: [
      { url: 'https://github.com/acme/web/pull/131', repo: 'web', number: 131, title: 'Fix login redirect loop', unresolvedThreads: 2, ci: 'success', headRef: 'fix/112', refsIssue: 112, authorIsMe: true },
      { url: 'https://github.com/acme/web/pull/133', repo: 'web', number: 133, title: 'Pin Node 22 in CI', unresolvedThreads: 0, ci: 'failure', headRef: 'ci/121', refsIssue: 121, reviewRequested: true },
    ],
    proposals: [],
    master: { kind: 'attached', session: master },
    inbox: {
      open: [
        entry('i1', 'input', SESSIONS[0], 'login-redirect is waiting on a permission', 'Allow Bash(npm run e2e -- --grep login)?', [
          { type: 'reply', label: 'Reply' },
          { type: 'open', label: 'Open', primary: true },
        ]),
        entry('i2', 'question', SESSIONS[2], 'flaky-ci asks', 'Should I also bump the Node version in CI?', [
          { type: 'reply', label: 'Reply', primary: true },
        ]),
        // A review thread the session replied to and left open for the user (#177).
        (() => {
          const e = entry('i4', 'review', SESSIONS[0], `${SESSIONS[0].name} · web#131`, '1 review thread waits on you: the session replied and left it open. src/auth/redirect.ts:42 (octo-reviewer).', [{ type: 'open', label: 'Open' }])
          return { ...e, item: { ...e.item, priority: 50, detail: { type: 'threads' as const, url: 'https://github.com/acme/web/pull/131#discussion_r3', count: 1 } } }
        })(),
        entry('i3', 'ci', SESSIONS[0], 'CI is failing on web#131', 'e2e (login) failed on the last push of fix/112.', [
          { type: 'open', label: 'Open', primary: true },
          { type: 'dismiss', label: 'Dismiss' },
        ]),
        {
          item: { id: 'proposal:7', kind: 'proposal', priority: 60, sessionKey: null, ticket: { repo: 'acme/web', number: 127 }, title: 'ASSIGN #127 Rate-limit the public API', body: proposal.summary, actions: [{ type: 'approve', label: 'Approve', primary: true }, { type: 'reject', label: 'Reject' }], detail: { type: 'proposal', proposal } },
          state: 'open',
          firstSeen: now - 40 * min,
          lastSeen: now - 2 * min,
        },
      ],
      snoozed: [],
      history: [],
    },
    stats: { [SESSIONS[0].sessionId]: stats(3.42, 61), [SESSIONS[1].sessionId]: stats(1.08, 24) },
    // What each session last did (the Now card's lines).
    tails: {
      [SESSIONS[0].sessionId]: tail(SESSIONS[0], 'Bash', 4),
      [SESSIONS[1].sessionId]: tail(SESSIONS[1], 'Bash', 0.5),
      [SESSIONS[3].sessionId]: tail(SESSIONS[3], 'Edit', 1),
      [SESSIONS[6].sessionId]: tail(SESSIONS[6], 'Bash', 12),
      [SESSIONS[7].sessionId]: tail(SESSIONS[7], 'Read', 25),
    },
    git: {},
    // Session details → GitHub: the first session's PR, live, with changes asked for.
    prLive: {
      'https://github.com/acme/web/pull/119': { number: 119, title: 'Retry flaky uploads', url: 'https://github.com/acme/web/pull/119', state: 'MERGED', reviewDecision: 'APPROVED', ci: 'success', reviewCheck: null, buildCi: 'success', isDraft: false, headRef: 'fix/119', createdAt: now - 30 * 3600_000, mergedAt: now - 5 * 3600_000, lastCommentAt: null },
      'https://github.com/acme/web/pull/131': { number: 131, title: 'Fix login redirect loop', url: 'https://github.com/acme/web/pull/131', state: 'OPEN', reviewDecision: 'CHANGES_REQUESTED', ci: 'failure', reviewCheck: 'success', buildCi: 'failure', isDraft: false, headRef: 'fix/112', createdAt: now - 3 * 3600_000, mergedAt: null, lastCommentAt: now - 20 * min },
    },
    hookInfo: {},
    sessionWorktrees: {},
    peers: { [SESSIONS[0].key]: [SESSIONS[1].key], [SESSIONS[1].key]: [SESSIONS[0].key] },
    // A PR watch message waiting for the second session's prompt to be empty (#123).
    held: [
      { id: 'h1', sessionKey: SESSIONS[1].key, from: 'PR watch', at: now - 2 * min, reason: 'draft', preview: '[MasterDeck PR watch] acme/web#131 has 2 new review comments: address them, push, and reply on each thread.' },
    ],
    // Tools → Mods: the MasterDeck mod runs in the first session and reported these.
    modLive: {
      [SESSIONS[0].key]: {
        version: '0.6.0',
        claude: '2.1.296',
        mods: [
          { name: 'masterdeck-ticket', provenance: 'masterdeck-ticket@masterdeck', version: '0.6.0', tier: 'user', loaded: true },
          { name: 'masterdeck-alerts', provenance: 'masterdeck-alerts@masterdeck', version: '0.6.0', tier: 'user', loaded: true },
          { name: 'masterdeck-note', provenance: 'masterdeck-note@masterdeck', version: '0.6.0', tier: 'user', loaded: true },
          { name: 'masterdeck-loop', provenance: 'masterdeck-loop@masterdeck', version: '0.6.0', tier: 'user', loaded: true },
          { name: 'masterdeck-board', provenance: 'masterdeck-board@masterdeck', version: '0.6.0', tier: 'user', loaded: true },
          { name: 'token-weather', provenance: 'token-weather@claude-code-playground-mods', version: '0.1.0', tier: 'user', loaded: true },
          { name: 'blast-radius', provenance: 'blast-radius@claude-code-playground-mods', version: '0.2.0', tier: 'user', loaded: false },
          { name: 'my-turn-timer', provenance: 'my-turn-timer@inline', version: null, tier: 'user', loaded: true },
          { name: 'cc-plugin-diff', provenance: 'cc-plugin-diff@builtin', version: null, tier: 'builtin', loaded: true },
        ],
      },
    },
    modOff: { [SESSIONS[0].key]: ['blast-radius', 'masterdeck-alerts'] },
    // Teams (#143): signed in and in two teams, so Settings → Team and the Board's chips show.
    account: { kind: 'signedIn', email: 'you@acme.test', provider: 'github', deviceId: 'preview-mac' },
    teams: [
      { id: 'team-web', name: 'acme web', role: 'admin', sharePresence: true },
      { id: 'team-ops', name: 'acme ops', role: 'member', sharePresence: false },
    ],
    teamHidden: [],
    // Read-only share links (#214): two open links, one being watched.
    shares: [
      { id: 'previewshare0000000001', sessionKey: SESSIONS[0].key, name: SESSIONS[0].name, createdAt: Date.now() - 20 * 60_000, expiresAt: Date.now() + 23 * 3_600_000, viewers: 2 },
      { id: 'previewshare0000000002', sessionKey: SESSIONS[1].key, name: SESSIONS[1].name, createdAt: Date.now() - 3 * 3_600_000, expiresAt: Date.now() + 40 * 60_000, viewers: 0 },
    ],
    // Hand-overs (#215): one offered to you, one you offered.
    handovers: {
      incoming: [
        {
          id: 'previewhandover0000001', from: 'Dana', fromEmail: 'dana@acme.test', team: 'acme web', size: 2_400_000, createdAt: Date.now() - 3_600_000, expiresAt: Date.now() + 6 * 86_400_000,
          card: { v: 1, name: 'fix checkout totals', ticket: { repo: 'acme/web', number: 42 }, repo: 'acme/web', branch: '42-checkout-totals', pushed: true, dirty: 2 },
        },
      ],
      outgoing: [{ id: 'previewhandover0000002', to: 'Sam', sessionKey: SESSIONS[1].key, name: SESSIONS[1].name, state: 'offered', createdAt: Date.now() - 600_000, expiresAt: Date.now() + 7 * 86_400_000 }],
    },
    sessionGroups: {
      groups: [
        { id: 'g00000001', name: 'Web' },
        { id: 'g00000002', name: 'Billing' },
      ],
      of: { [SESSIONS[0].key]: 'g00000001', [SESSIONS[1].key]: 'g00000001', [SESSIONS[2].key]: 'g00000002' },
    },
    modCatalog: [
      { name: 'blast-radius', provenance: 'blast-radius@claude-code-playground-mods', version: '0.2.0', tier: 'user' },
      { name: 'cc-plugin-diff', provenance: 'cc-plugin-diff@builtin', version: null, tier: 'builtin' },
      { name: 'my-turn-timer', provenance: 'my-turn-timer@inline', version: null, tier: 'user' },
      { name: 'replay-theater', provenance: 'replay-theater@claude-code-playground-mods', version: '0.1.0', tier: 'user' },
      { name: 'token-weather', provenance: 'token-weather@claude-code-playground-mods', version: '0.1.0', tier: 'user' },
    ],
    sessionPrs: {
      [SESSIONS[0].sessionId]: ['https://github.com/acme/web/pull/131'],
      // Visualize's GitHub bar: a merged and a draft one (its picker), and one GitHub does not answer for.
      [SESSIONS[2].sessionId]: ['https://github.com/acme/web/pull/119', 'https://github.com/acme/web/pull/125'],
      [SESSIONS[7].sessionId]: ['https://github.com/acme/web/pull/404'],
    },
    // Shared PRs: the first session leads web#131, the second builds on it (and has not been told yet).
    sharedPrs: [
      {
        url: 'https://github.com/acme/web/pull/131', owner: 'acme', repo: 'web', number: 131,
        main: SESSIONS[0].key, contributors: [SESSIONS[1].key], createdAt: now - 2 * 3600_000,
        untold: [SESSIONS[1].key], log: '/Users/dev/.claude/masterdeck/shared-prs/acme__web__131.md',
      },
      // And builds on an API PR the third session leads: one session on two shared PRs in two repositories.
      {
        url: 'https://github.com/acme/api/pull/48', owner: 'acme', repo: 'api', number: 48,
        main: SESSIONS[2].key, contributors: [SESSIONS[0].key], createdAt: now - 3600_000,
        untold: [], log: '/Users/dev/.claude/masterdeck/shared-prs/acme__api__48.md',
      },
    ],
    // A monitor of the first session's own, and MasterDeck's PR watch on its PR (listed under the PR).
    watches: [
      { id: 'w-deploy', sessionId: SESSIONS[0].sessionId, description: 'Staging deploy status', command: 'while sleep 30; do curl -s https://staging.acme.example/health; done', startedAt: now - 95 * min, events: 7, lastEventAt: now - 3 * min, queued: 1 },
      { id: 'pr:https://github.com/acme/web/pull/131', sessionId: SESSIONS[0].sessionId, description: 'PR watch · web#131', command: 'https://github.com/acme/web/pull/131', startedAt: now - 3 * 3600_000, events: 4, lastEventAt: now - 20 * min, queued: 0,
        // The review threads it sent the session and what became of them (#177).
        threads: [
          { id: 'PRRT_a1', path: 'src/auth/redirect.ts', line: 18, url: 'https://github.com/acme/web/pull/131#discussion_r1', by: 'octo-reviewer', text: 'This loops when the cookie is missing.', at: now - 40 * min, outcome: 'resolved' },
          { id: 'PRRT_b2', path: 'src/auth/redirect.ts', line: 31, url: 'https://github.com/acme/web/pull/131#discussion_r2', by: 'octo-reviewer', text: 'Nit: rename to nextUrl?', at: now - 40 * min, outcome: 'resolved' },
          { id: 'PRRT_c3', path: 'src/auth/redirect.ts', line: 42, url: 'https://github.com/acme/web/pull/131#discussion_r3', by: 'octo-reviewer', text: 'Should a signed-out user land on /home or /login?', at: now - 40 * min, outcome: 'open' },
          { id: 'PRRT_d4', path: 'e2e/login.spec.ts', line: 7, url: 'https://github.com/acme/web/pull/131#discussion_r4', by: 'octo-reviewer', text: 'Add a test for the expired session.', at: now - 20 * min, outcome: 'pending', reminded: true },
        ],
      },
      // The Dashboard's Needs attention: a PR watch whose reads fail.
      { id: 'pr:https://github.com/acme/web/pull/129', sessionId: '', description: 'PR watch · web#129', command: 'https://github.com/acme/web/pull/129', startedAt: now - 50 * min, events: 2, lastEventAt: now - 30 * min, queued: 0, error: 'gh: HTTP 502 Bad Gateway (api.github.com)', errorAt: now - 14 * min },
    ],
    // The eye and Watched PRs (#182): the first session's own PR, and one the user watches for the Mine tab.
    prWatches: [
      {
        url: 'https://github.com/acme/web/pull/131', repo: 'acme/web', number: 131, title: 'Fix login redirect loop', manual: false, tabId: null, tabName: null, account: null,
        target: { session: { key: SESSIONS[0].key, name: SESSIONS[0].name } }, lastEvent: { at: now - 20 * min, text: 'sam: please add a test' }, startedAt: now - 3 * 3600_000, error: null,
      },
      {
        url: 'https://github.com/acme/web/pull/129', repo: 'acme/web', number: 129, title: 'Invoice CSV: streaming writer', manual: true, tabId: 'prs-mine', tabName: 'Mine', account: null,
        target: { review: 'prs-mine' }, lastEvent: { at: now - 6 * min, text: 'ready to merge' }, startedAt: now - 50 * min, error: 'gh: HTTP 502 Bad Gateway (api.github.com)',
      },
    ],
    schedules: {},
    schedRuns: { 'bg-4': { scheduleId: 'p2', name: 'Nightly docs' } },
    loops: {},
    sources: { agents: 'ok', github: 'ok' },
    errors: [],
    lastSnapshotAt: new Date(now - 2 * min).toISOString(),
    statuslineInstalled: true,
    missingBinaries: [],
    masterWorkspace: '/Users/dev/acme',
    board: {
      takenAt: new Date(now - 3 * min).toISOString(),
      sprint: 'Sprint 14',
      columns: ['Todo', 'In Progress', 'In Review', 'Done'],
      cards: [
        card(125, 'Dark mode for settings', 'Todo'),
        card(127, 'Rate-limit the public API', 'Todo', { assignees: [] }),
        card(112, 'Login redirects to a blank page', 'In Progress', {
          prs: [{ url: 'https://github.com/acme/web/pull/131', repo: 'web', number: 131, state: 'OPEN', ci: 'success', unresolved: 2 }],
        }),
        card(118, 'Export invoices as CSV', 'In Progress'),
        card(121, 'CI is flaky on Node 20', 'In Review', {
          prs: [{ url: 'https://github.com/acme/web/pull/133', repo: 'web', number: 133, state: 'OPEN', ci: 'failure', unresolved: 0 }],
        }),
        card(104, 'Onboarding checklist', 'Done'),
      ],
    },
    boardError: null,
    boardLoading: false,
    // The repository view (pick api or web in the Board's Repos filter): every issue of the
    // repository, on the board or not, in MasterDeck's columns.
    repoView: {
      cards: [
        loose(125, 'Dark mode for settings', 'Todo', { onBoards: [{ key: 'acme/1', status: 'Todo' }] }),
        loose(140, 'Docs: describe the export format', 'Todo', { assignees: [] }),
        loose(118, 'Export invoices as CSV', 'In Dev', { onBoards: [{ key: 'acme/1', status: 'In Progress' }] }),
        loose(104, 'Onboarding checklist', 'Done'),
        loose(31, 'Paginate the invoices endpoint', 'Todo', { repo: 'acme/api', assignees: [] }),
        loose(28, 'Rate-limit the public API', 'PR Raised', {
          repo: 'acme/api',
          prs: [{ url: 'https://github.com/acme/api/pull/40', repo: 'api', number: 40, state: 'OPEN', ci: 'pending', unresolved: 0 }],
        }),
      ],
      repos: [
        { repo: 'acme/web', account: null, ok: true, total: 4, shown: 4, takenAt: now - 3 * min },
        { repo: 'acme/api', account: null, ok: true, total: 412, shown: 300, takenAt: now - 3 * min },
      ],
    },
    githubRefreshedAt: now - 3 * min,
    githubRefreshing: false,
    sprints: [{ id: 's14', title: 'Sprint 14', startDate: new Date(now - 4 * 86400_000).toISOString().slice(0, 10), duration: 14, completed: false }],
    selectedSprint: 's14',
    users: ['dev', 'sam', 'riley'],
    me: 'dev',
    settings: DEFAULT_SETTINGS,
    allStats: {},
    costBook: fixtureCosts().book,
    lastActivity: {},
    boardHistory: { 'Sprint 14': fixtureBurn(4) },
    ghCache: null,
    // Mine in every stage (in review, changes asked, draft, ready to merge, CI failing, merged this
    // week), a review asked of me, and other people's.
    teamPrs: [
      teamPr(131, 'Fix login redirect loop', 'dev', { unresolvedThreads: 2, reviewDecision: 'REVIEW_REQUIRED', requested: ['sam'] }),
      teamPr(133, 'Pin Node 22 in CI', 'riley', { ci: 'failure', requested: ['dev'] }),
      teamPr(129, 'Invoice CSV: streaming writer', 'sam', { reviewDecision: 'APPROVED', reviews: [{ login: 'dev', state: 'APPROVED' }] }),
      teamPr(135, 'Settings: dark mode tokens', 'dev', { draft: true, ci: 'pending' }),
      teamPr(136, 'Keep the session cookie across restarts', 'dev', { reviewDecision: 'CHANGES_REQUESTED', unresolvedThreads: 1, reviews: [{ login: 'sam', state: 'CHANGES_REQUESTED' }] }),
      teamPr(137, 'Invoice CSV: header row', 'dev', { reviewDecision: 'APPROVED', reviews: [{ login: 'riley', state: 'APPROVED' }] }),
      teamPr(138, 'Bump vite to 5.4', 'dev', { ci: 'failure', reviewDecision: 'REVIEW_REQUIRED', requested: ['riley'] }),
      teamPr(130, 'Onboarding checklist', 'dev', { state: 'merged', mergedAt: new Date(now - 2 * 86_400_000).toISOString(), closedAt: new Date(now - 2 * 86_400_000).toISOString(), reviewDecision: 'APPROVED' }),
      teamPr(139, 'Search: debounce the input', 'riley', { reviewDecision: 'REVIEW_REQUIRED', requested: ['sam'] }),
    ],
    teamPrsAt: now - 5 * min,
    teamPrsLoading: false,
    teamPrsError: null,
    config: {
      ...DEFAULT_CONFIG,
      configured: true,
      path: '/Users/dev/.claude/master/config.json',
      owner: 'acme',
      issueRepo: 'web',
      project: 1,
      workspace: '/Users/dev/acme',
      repos: ['acme/web', 'acme/api'],
      projects: boards,
    },
    skills: [],
    hooks: { queue: true, foreignQueue: false, reviewGate: true, masterGuard: true },
    stoppedByRestart: [],
    restoring: false,
    tokens: {},
    // A stopped session on #125: its card's Resume opens search-index's terminal (#133).
    pastSessions: {
      'acme/web#125': [{ sessionId: SESSIONS[4].sessionId, issue: 125, name: 'search-index', cwd: SESSIONS[4].cwd, lastActivity: now - 90 * min }],
    },
    asks: {},
    menus: {},
    prStage: {},
    manualStatus: {},
  }
  if (!noBoard) return state
  return {
    ...state,
    issues: state.issues.map((i) => ({ ...i, project: null })),
    config: { ...state.config, project: 0, projects: [] },
    sprints: [],
    selectedSprint: '@current',
    board: {
      takenAt: new Date(now - 3 * min).toISOString(),
      sprint: null,
      columns: state.config.columns,
      projects: [],
      cards: [
        loose(125, 'Dark mode for settings', 'Todo'),
        loose(127, 'Rate-limit the public API', 'Todo', { assignees: [] }),
        loose(118, 'Export invoices as CSV', 'In Dev'),
        loose(112, 'Login redirects to a blank page', 'PR Raised', {
          prs: [{ url: 'https://github.com/acme/web/pull/131', repo: 'web', number: 131, state: 'OPEN', ci: 'success', unresolved: 2 }],
        }),
        loose(104, 'Onboarding checklist', 'Done'),
      ],
      derived: [{ account: null, repos: ['acme/web', 'acme/api', 'acme/old-site'], total: 412, shown: 300, skipped: [], missing: ['acme/api', 'acme/old-site'], notes: ['acme/api not read: RATE_LIMITED'] }],
    },
  }
}

/**
 * `?preview=empty`: nothing waiting, nothing working, no PRs, no board and no costs, so every
 * Dashboard card shows its empty state.
 */
export function emptyState(s: AppState): AppState {
  return {
    ...s,
    sessions: s.sessions.filter((x) => x.name === 'master-agent'),
    inbox: { open: [], snoozed: [], history: [] },
    proposals: [],
    prs: [],
    issues: [],
    teamPrs: [],
    prWatches: [],
    watches: [],
    held: [],
    tails: {},
    stats: {},
    loops: {},
    autoReview: undefined,
    schedRuns: {},
    board: null,
    repoView: undefined,
    sprints: [],
    boardHistory: {},
    costBook: {},
    pastSessions: {},
  }
}

/** What a Claude Code session's screen looks like, roughly (ANSI). */
export function fakeScreen(name: string): string {
  const dim = (s: string) => `\x1b[2m${s}\x1b[0m`
  const b = (s: string) => `\x1b[1m${s}\x1b[0m`
  return [
    `${b('✻ Welcome to Claude Code')}  ${dim(name)}`,
    '',
    `> fix the login redirect and add a test`,
    '',
    `● I'll look at the redirect handler first.`,
    `  ${dim('⎿  Read src/auth/redirect.ts (84 lines)')}`,
    `● The callback drops the ${b('next')} query param when the session cookie is new.`,
    `  ${dim('⎿  Edited src/auth/redirect.ts (+6 -2)')}`,
    '',
    `\x1b[33m Bash(npm run e2e -- --grep login)\x1b[0m`,
    `  Do you want to proceed?`,
    `  \x1b[36m❯ 1. Yes\x1b[0m`,
    `    2. Yes, and don't ask again for npm run e2e`,
    `    3. No, and tell Claude what to do differently ${dim('(esc)')}`,
    '',
  ].join('\r\n')
}
