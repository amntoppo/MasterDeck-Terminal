// DEV ONLY: `npm run dev:web`, then open /?preview (the app on a stub deck), /?preview=noboard (an account with no
// GitHub board), /?preview=empty (nothing to show: every Dashboard card's empty state) or /?preview=gate (the sign-in card).
// main.tsx imports this only under import.meta.env.DEV, so `npm run build:web` leaves it out.
import type { Root } from 'react-dom/client'
import { addToBatch, applyLine, batchPrompt, batchTabView, cancelBatch, type BatchTab } from '@shared/reviewBatch'
import type { PrDetail } from '@shared/prDetail'
import { DECK_ACCESS } from '@shared/remoteDeck'
import type { DeckApi } from '@shared/ipc'
import type { AppState } from '@shared/types'
import { matches, noteMeta, sortNotes, ticketNoteId, type Note, type NoteChange, type NoteInput } from '@shared/notes'
import { applyBtwEvent, type BtwEntry, type BtwEvent } from '@shared/btw'
import { parseDiff } from '@shared/diff'
import { applyGroupOp, emptyGroups } from '@shared/sessionGroups'
import { applySharedOp, sharedLogHeader, sharedLogName, type SharedPrOp } from '@shared/sharedPr'
import { App } from '@renderer/App'
import { Card } from '../Gate'
import { layoutFlow, newLoop, type Flow } from '@shared/flow'
import { BUILTIN_WORKFLOWS } from '@shared/builtinWorkflows'
import { parsePrInput } from '@shared/watchPr'
import { emptyState, fakeScreen, fixtureCosts, fixtureState, SESSIONS } from './fixture'
import { fixtureActivity, fixtureJanitor, fixtureProcsAll } from './dashboardFixture'
import { previewVizDetail, previewVizRead, previewRewind, previewRewindFiles } from './vizFixture'
import type { RewindMode } from '@shared/rewind'
import { localZone, normalizeSchedule, schedView, type Schedule, type SchedRun } from '@shared/sched'

type Fn = (...a: never[]) => unknown

/** The preview session's folder for its file and diff tabs. */
const PREVIEW_FILES: Record<string, string> = {
  'README.md': '# acme web\n\nThe **web** app of acme.\n\n- Sign in with a magic link\n- Keep the return path\n\n```ts\nredirect("/home?tab=2")\n```\n',
  'src/auth/redirect.ts': "export function returnPath(url: URL): string {\n  // Keep the query string: the page needs it after sign-in.\n  const path = url.searchParams.get('next') ?? '/'\n  return path.startsWith('/') ? path : '/'\n}\n",
  'src/auth/redirect.test.ts': "import { expect, it } from 'vitest'\nimport { returnPath } from './redirect'\n\nit('keeps the query string', () => {\n  expect(returnPath(new URL('https://x/?next=/a?b=1'))).toBe('/a?b=1')\n})\n",
  'src/index.ts': "export * from './auth/redirect'\n",
  'public/logo.png': '',
}
const PREVIEW_DIFFS: Record<string, string> = {
  'README.md': '@@ -1,5 +1,7 @@\n # acme web\n \n-The web app.\n+The **web** app of acme.\n+\n+- Sign in with a magic link\n+- Keep the return path\n',
  'src/auth/redirect.ts':
    "@@ -1,4 +1,6 @@\n export function returnPath(url: URL): string {\n-  const path = url.pathname\n-  return path\n+  // Keep the query string: the page needs it after sign-in.\n+  const path = url.searchParams.get('next') ?? '/'\n+  return path.startsWith('/') ? path : '/'\n+  // (a very long line to show how the split view wraps text that does not fit in its half of the pane at all)\n }\n",
  'src/auth/redirect.test.ts': `@@ -0,0 +1,6 @@\n${PREVIEW_FILES['src/auth/redirect.test.ts'].replace(/\n$/, '').split('\n').map((l) => `+${l}`).join('\n')}\n`,
  'docs/old-auth.md': '@@ -1,2 +0,0 @@\n-# Old auth\n-Gone.\n',
}

/** A workflow with a Loop frame, as Build with Claude drafts it (no positions): the editor lays it out. */
const loopFlow = (): Flow =>
  layoutFlow({
    nodes: [
      { id: 't-push', x: 0, y: 0, kind: 'trigger', trigger: 'command-after', pattern: 'npm (run )?build' },
      {
        ...newLoop('n-tests1', 0, 0),
        name: 'Fix the tests',
        members: ['n-run', 'n-fix'],
        check: { command: 'npm test', output: '', outputMode: 'match', timeoutMin: 5 },
      } as Flow['nodes'][number],
      { id: 'n-run', x: 0, y: 0, kind: 'instruction', text: 'Run the tests and read what failed.' },
      { id: 'n-fix', x: 0, y: 0, kind: 'instruction', text: 'Fix the cause, not the test.' },
      { id: 'n-done', x: 0, y: 0, kind: 'instruction', text: 'Open the PR.' },
      { id: 'n-help', x: 0, y: 0, kind: 'instruction', text: 'Say on the PR what still fails.' },
    ],
    edges: [
      { id: 'e-1', from: 't-push', to: 'n-tests1', kind: 'then' },
      { id: 'e-2', from: 'n-run', to: 'n-fix', kind: 'then' },
      { id: 'e-3', from: 'n-tests1', to: 'n-done', kind: 'met' },
      { id: 'e-4', from: 'n-tests1', to: 'n-help', kind: 'limit' },
    ],
  })

/** Teams in the preview: two teams, their members and invites, and teammates on three of the Board's tickets. */
function previewTeams(get: () => AppState, put: (s: AppState) => void) {
  type M = { userId: string; name: string; email: string; role: 'admin' | 'member'; joinedAt: number }
  const day = 86_400_000
  const now = Date.now()
  const members: Record<string, M[]> = {
    'team-web': [
      { userId: 'u-you', name: 'You', email: 'you@acme.test', role: 'admin', joinedAt: now - 30 * day },
      { userId: 'u-dana', name: 'Dana Cruz', email: 'dana@acme.test', role: 'admin', joinedAt: now - 20 * day },
      { userId: 'u-sam', name: 'Sam Okafor', email: 'sam@acme.test', role: 'member', joinedAt: now - 3 * day },
    ],
    'team-ops': [
      { userId: 'u-lee', name: 'Lee Park', email: 'lee@acme.test', role: 'admin', joinedAt: now - 60 * day },
      { userId: 'u-you', name: 'You', email: 'you@acme.test', role: 'member', joinedAt: now - 2 * day },
    ],
  }
  const invites: Record<string, { id: string; email: string; role: 'admin' | 'member'; createdAt: number; expiresAt: number }[]> = {
    'team-web': [{ id: 'inv-1', email: 'riley@acme.test', role: 'member', createdAt: now - day, expiresAt: now + 6 * day }],
  }
  const teams = () => get().teams ?? []
  const setTeams = (t: NonNullable<AppState['teams']>) => put({ ...get(), teams: t })
  const fail = (message: string) => ({ ok: false as const, message })
  return {
    teamsList: async () => ({ ok: true as const, teams: teams().map((t) => ({ ...t, members: members[t.id]?.length ?? 1 })) }),
    teamGet: async (id: string) => {
      const t = teams().find((x) => x.id === id)
      if (!t) return fail('Not found.')
      return { ok: true as const, team: { id, name: t.name, role: t.role, members: members[id] ?? [], ...(t.role === 'admin' ? { invites: invites[id] ?? [] } : {}) } }
    },
    teamAct: async (op: import('@shared/teams').TeamOp) => {
      if (op.op === 'create') {
        const id = `team-${teams().length + 1}-${Math.random().toString(36).slice(2, 6)}`
        members[id] = [{ userId: 'u-you', name: 'You', email: 'you@acme.test', role: 'admin', joinedAt: Date.now() }]
        setTeams([...teams(), { id, name: op.name, role: 'admin', sharePresence: true }])
        return { ok: true as const, id }
      }
      const list = members[op.team] ?? []
      if (op.op === 'rename') setTeams(teams().map((t) => (t.id === op.team ? { ...t, name: op.name } : t)))
      else if (op.op === 'share') setTeams(teams().map((t) => (t.id === op.team ? { ...t, sharePresence: op.on } : t)))
      else if (op.op === 'delete') setTeams(teams().filter((t) => t.id !== op.team))
      else if (op.op === 'invite') {
        if (list.some((m) => m.email === op.email)) return fail('They are already in this team.')
        invites[op.team] = [...(invites[op.team] ?? []).filter((i) => i.email !== op.email), { id: `inv-${Date.now()}`, email: op.email, role: op.role, createdAt: Date.now(), expiresAt: Date.now() + 7 * day }]
      } else if (op.op === 'revokeInvite') invites[op.team] = (invites[op.team] ?? []).filter((i) => i.id !== op.invite)
      else if (op.op === 'role') {
        if (op.role === 'member' && list.filter((m) => m.role === 'admin').length === 1 && list.find((m) => m.userId === op.user)?.role === 'admin') return fail('A team needs an admin: make someone else an admin first.')
        members[op.team] = list.map((m) => (m.userId === op.user ? { ...m, role: op.role } : m))
        if (op.user === 'u-you') setTeams(teams().map((t) => (t.id === op.team ? { ...t, role: op.role } : t)))
      } else if (op.op === 'remove') {
        const who = list.find((m) => m.userId === op.user)
        if (who?.role === 'admin' && list.length > 1 && list.filter((m) => m.role === 'admin').length === 1) return fail('A team needs an admin: make someone else an admin first.')
        members[op.team] = list.filter((m) => m.userId !== op.user)
        if (op.user === 'u-you') setTeams(teams().filter((t) => t.id !== op.team))
      }
      return { ok: true as const }
    },
    teamPresence: async (tickets: import('@shared/teams').TicketRef[]) => {
      const min = 60_000
      const t = Math.floor(Date.now() / min) * min
      const all: import('@shared/remote').TeamPresence[] = [
        { teamId: 'team-web', team: 'acme web', userId: 'u-dana', name: 'Dana Cruz', login: 'dana-acme', repo: 'acme/web', number: 127, state: 'working', at: t - 2 * min },
        { teamId: 'team-web', team: 'acme web', userId: 'u-sam', name: 'Sam Okafor', login: 'sam-acme', repo: 'acme/web', number: 118, state: 'waiting', at: t - 14 * min },
        { teamId: 'team-web', team: 'acme web', userId: 'u-dana', name: 'Dana Cruz', login: 'dana-acme', repo: 'acme/web', number: 121, state: 'idle', at: t - 3 * 60 * min },
        { teamId: 'team-web', team: 'acme web', userId: 'u-sam', name: 'Sam Okafor', login: 'sam-acme', repo: 'acme/web', number: 121, state: 'working', at: t - min },
        { teamId: 'team-ops', team: 'acme ops', userId: 'u-lee', name: 'Lee Park', login: null, repo: 'acme/web', number: 121, state: 'working', at: t },
        { teamId: 'team-ops', team: 'acme ops', userId: 'u-kim', name: 'Kim Novak', login: 'kim-acme', repo: 'acme/web', number: 121, state: 'idle', at: t - 40 * min },
      ]
      const asked = new Set(tickets.map((x) => `${x.repo}#${x.number}`))
      return { ok: true as const, entries: teams().length ? all.filter((e) => asked.has(`${e.repo}#${e.number}`) && teams().some((x) => x.id === e.teamId)) : [] }
    },
    teamHide: async (key: string, hidden: boolean) => {
      const set = new Set(get().teamHidden ?? [])
      if (hidden) set.add(key)
      else set.delete(key)
      put({ ...get(), teamHidden: [...set].sort() })
      return { ok: true, message: hidden ? 'Hidden from your teams.' : 'Your teams can see this session’s ticket again.' }
    },
    // Read-only share links (#214): ending one works from the web; making one is the Mac's.
    shareRevoke: async (id: string) => {
      const shares = (get().shares ?? []).filter((x) => x.id !== id)
      put({ ...get(), shares: shares.length ? shares : undefined })
      return { ok: true, message: 'The link no longer works.' }
    },
    shareRevokeAll: async () => {
      const n = get().shares?.length ?? 0
      put({ ...get(), shares: undefined })
      return { ok: true, message: n ? `${n} links no longer work.` : 'No links are open.' }
    },
  }
}

/** `window.deck` with fixture answers: same blocked/local split as the real RemoteDeck, nothing leaves the page. */
function previewDeck(noBoard: boolean, twoAccounts = false, empty = false): DeckApi {
  let state: AppState = fixtureState(noBoard)
  // `?preview=accounts`: two connected accounts, so the account pickers show.
  if (twoAccounts) {
    const acct = (login: string, primary: boolean) => ({ login, name: login, email: `${login}@example.com`, ...(primary ? { primary: true as const } : {}), owner: 'acme', ownerType: 'organization' as const, issueRepo: 'web', repos: ['acme/web'], projects: [] })
    state.config = { ...state.config, accounts: [acct('acme-dev', true), acct('acme-ops', false)] }
    state.ghAccounts = [
      { login: 'acme-dev', primary: true, healthy: true },
      { login: 'acme-ops', primary: false, healthy: true },
    ]
  }
  // The first session is in round 3 of its loop, so its workflow's frame shows where it is.
  state.loops = {
    [SESSIONS[0].sessionId]: [
      { id: 'n-tests1', name: 'Fix the tests', state: 'open', iteration: 3, max: 10, startedAt: Date.now() - 12 * 60_000, minutes: 0, reason: null, endedAt: null, lastCheck: { ran: true, passed: false, said: false, tail: '2 failed', at: Date.now() - 60_000 } },
    ],
    // The second one stopped at its limit ten minutes ago: the ↻ ! badge, the reason in Details.
    [SESSIONS[1].sessionId]: [
      { id: 'n-lint', name: 'Clean the lint', state: 'limit', iteration: 10, max: 10, startedAt: Date.now() - 50 * 60_000, minutes: 0, reason: 'stopped after 10 iterations; the last check failed', endedAt: Date.now() - 10 * 60_000, lastCheck: { ran: true, passed: false, said: true, tail: '1 problem', at: Date.now() - 10 * 60_000 } },
    ],
  }
  // History: three rounds of the open loop, with long output and PROGRESS lines, and the progress file the hook keeps.
  const said = ['the redirect drops the query string <b>tags stay text</b>', 'fixed the encoder; two cases left', 'the cookie path is wrong']
  const round = (n: number, passed: boolean, said_: boolean, tail: string) => ({ n, at: Date.now() - (4 - n) * 4 * 60_000, ms: 38_000 + n * 1500, passed, said: said_, exit: passed ? 0 : 1, tail, hash: `h${n}`, progress: said[n - 1] })
  const failing = (k: number) => Array.from({ length: k }, (_, i) => `FAIL src/auth/redirect.test.ts > keeps the return path on a very long line that wraps at phone width (case ${i + 1})`).join('\n')
  const loopHistory = {
    ok: true,
    name: 'Fix the tests',
    history: [round(1, false, false, failing(6)), round(2, false, true, failing(2)), round(3, false, false, `${failing(2)}\n\nTests  2 failed | 140 passed`)],
    progress: said.map((t, i) => `- round ${i + 1}: ${t}`).join('\n') + '\n',
  }
  // Pull requests → Review with Claude → Automate Review (#157) on for Mine: two PRs it follows, one ready.
  const ar0 = Date.now()
  state.autoReview = {
    tabs: { 'prs-mine': { review: true, merge: false, lastCheck: ar0 - 60_000, error: null, pane: null } },
    prs: [
      { url: 'https://github.com/acme/web/pull/140', repo: 'acme/web', number: 140, title: 'Cache the avatar URLs', author: 'riley', tabId: 'prs-mine', status: 'reviewing', at: ar0 - 2 * 60_000, reviewUrl: null, comments: 0, note: null },
      { url: 'https://github.com/acme/api/pull/77', repo: 'acme/api', number: 77, title: 'Rate limit the export endpoint', author: 'sam', tabId: 'prs-mine', status: 'ready', at: ar0 - 25 * 60_000, reviewUrl: 'https://github.com/acme/api/pull/77#pullrequestreview-9', comments: 3, note: null },
      { url: 'https://github.com/acme/web/pull/129', repo: 'acme/web', number: 129, title: 'Drop the old billing page', author: 'alice', tabId: 'prs-mine', status: 'commented', at: ar0 - 3 * 3600_000, reviewUrl: 'https://github.com/acme/web/pull/129#pullrequestreview-4', comments: 5, note: 'it is not approved' },
    ],
  }
  state.watches = [
    ...state.watches,
    { id: 'review:prs-mine', sessionId: '', description: 'Automate Review · Mine', command: 'is:pr is:open review-requested:@me archived:false sort:updated-desc org:acme', startedAt: ar0 - 5 * 3600_000, events: 9, lastEventAt: ar0 - 2 * 60_000, queued: 0 },
  ]
  if (empty) state = emptyState(state)
  const stateCbs = new Set<(s: AppState) => void>()
  let batchTabs: Record<string, BatchTab> | undefined
  let batchSeq = 0
  const pty = new Map<string, Set<(d: string, seq: number) => void>>()
  let seq = 1
  const echo = (id: string, d: string) => {
    // Show what was sent: printable text as is, control bytes as ^X / ESC[..
    const shown = d.replace(/\x1b/g, '⎋').replace(/[\x00-\x1f]/g, (c) => (c === '\r' ? '\r\n' : `^${String.fromCharCode(c.charCodeAt(0) + 64)}`))
    seq += shown.length // as the Mac counts: characters so far
    for (const cb of pty.get(id) ?? []) cb(shown, seq)
  }
  // Notes in memory: what the Mac's store does, in the shapes of DeckApi, so the panel can be looked at.
  const notes = new Map<string, Note>()
  const noteCbs = new Set<(c: NoteChange) => void>()
  // The first session's Details → Notes: its ticket's note, a note about the session, and one from a meeting (newer than
  // anything this browser has seen, so the tab has its dot); and one note of the user's own.
  {
    const s = SESSIONS[0]
    // On the hour: the same times after a reload, so the dot stays off once the tab was opened.
    const at = Math.floor(Date.now() / 3_600_000) * 3_600_000
    const seed = (n: Note) => notes.set(n.id, n)
    seed({ id: ticketNoteId('acme/web', s.issue ?? 112)!, title: '', body: 'Waiting on **alice** for the redirect rules.', ticket: { repo: 'acme/web', number: s.issue ?? 112 }, created: at - 3 * 86_400_000, updated: at - 2 * 3_600_000 })
    seed({ id: `n-${'1'.repeat(32)}`, title: 'Try the cookie fix', body: 'Before the PR:\n\n- [ ] clear the cache\n- [x] sign in twice', ticket: null, link: { session: { key: s.key, name: s.name } }, created: at - 86_400_000, updated: at - 5 * 3_600_000 })
    seed({
      id: `n-${'2'.repeat(32)}`,
      title: 'Standup: login redirect',
      body: '**From:** Standup · this morning\nThe redirect loses the return path on Safari.\n\n**Action items**\n- keep `?next=` on the way back\n\n> **Others** 10:04 — the redirect drops the query on Safari\n> **You** 10:05 — I will look at it today',
      ticket: null,
      link: { session: { key: s.key, name: s.name }, ticket: { repo: 'acme/web', number: s.issue ?? 112 } },
      meeting: { id: `m-${'a'.repeat(32)}`, title: 'Standup', at: at - 3 * 3_600_000 },
      created: at - 2 * 3_600_000 + 1,
      updated: at - 2 * 3_600_000 + 1,
    })
    seed({ id: `n-${'3'.repeat(32)}`, title: 'Tomorrow', body: 'Ask for a review of the billing export.', ticket: null, created: at - 4 * 86_400_000, updated: at - 4 * 86_400_000 })
  }
  const noteSave = (i: NoteInput) => {
    const id = i.id ?? (i.ticket ? ticketNoteId(i.ticket.repo ?? 'acme/web', i.ticket.number) : null) ?? `n-${Math.random().toString(16).slice(2).padEnd(32, '0')}`
    const old = notes.get(id)
    if (old && i.base !== old.updated && !i.force) return { ok: false as const, conflict: true as const, note: old }
    if (i.ticket && !i.title && !i.body.trim()) {
      notes.delete(id)
      for (const cb of noteCbs) cb({ id, deleted: true })
      return { ok: true as const, deleted: true as const, id }
    }
    const now = Date.now()
    const note: Note = { id, title: i.title, body: i.body, ticket: i.ticket ? { repo: i.ticket.repo ?? 'acme/web', number: i.ticket.number } : null, created: old?.created ?? now, updated: Math.max(now, (old?.updated ?? 0) + 1) }
    // As the store: a new note takes the editor's link (its ticket named in full), a stored one keeps its own, and
    // `meeting` is never the editor's.
    const link = old ? old.link : i.link ? { ...i.link, ticket: i.link.ticket ? { repo: i.link.ticket.repo ?? 'acme/web', number: i.link.ticket.number } : undefined } : null
    if (link) note.link = link
    if (old?.meeting) note.meeting = old.meeting
    notes.set(id, note)
    const meta = noteMeta(note)
    for (const cb of noteCbs) cb({ id, meta })
    return { ok: true as const, meta }
  }
  // Side questions in memory: a few earlier ones per session, and an answer that streams in.
  const btw = new Map<string, BtwEntry[]>()
  const btwCbs = new Set<(e: BtwEvent) => void>()
  const btwPut = (key: string, entry: BtwEntry) => {
    btw.set(key, applyBtwEvent(btwList(key), { key, entry }))
    for (const cb of btwCbs) cb({ key, entry })
  }
  const btwList = (key: string): BtwEntry[] => {
    if (!btw.has(key)) {
      const t = Date.now()
      btw.set(key, [
        { id: 'p1', question: 'Which files did you change for the sign-in fix so far?', answer: 'Three so far:\n\n- `src/auth/session.ts`: the cookie now keeps `SameSite=Lax`\n- `src/auth/session.test.ts`: two new tests for the restart case\n- `docs/auth.md`: the note on cookies\n\nNothing is committed yet.', at: t - 3 * 3600_000, doneAt: t - 3 * 3600_000 + 4000, source: 'panel', status: 'done', costUsd: 0.0412, model: 'claude-opus-5-5' },
        { id: 't-1', question: 'is the migration safe to run twice?', answer: 'Yes: `ALTER TABLE … ADD COLUMN IF NOT EXISTS` makes the second run a no-op.', at: t - 47 * 60_000, doneAt: t - 47 * 60_000 + 3000, source: 'terminal', status: 'done', captured: true, partial: true },
        { id: 't-2', question: 'what did the last test run say?', answer: '', at: t - 12 * 60_000, doneAt: t - 12 * 60_000, source: 'terminal', status: 'done', captured: false },
        { id: 'p2', question: 'Why did you pick a cookie over local storage?', answer: '', at: t - 5 * 60_000, doneAt: t - 5 * 60_000 + 9000, source: 'panel', status: 'error', error: 'No conversation found with session ID: 3f2a…' },
      ])
    }
    return btw.get(key) ?? []
  }
  const btwTimers = new Map<string, ReturnType<typeof setInterval>>()
  const btwAsk = (key: string, question: string) => {
    if (btwList(key).some((e) => e.status === 'asking')) return { ok: false, message: 'A side question is still being answered. Stop it or wait.' }
    const id = `p-${Date.now()}`
    const words = `Short answer: **yes**. The session is still on step 2 of 4 (the tests).\n\n\`\`\`ts\nexpect(cookie.sameSite).toBe('lax')\n\`\`\`\n\nYou asked: "${question.slice(0, 80)}".`.split(/(?<= )/)
    let e: BtwEntry = { id, question, answer: '', at: Date.now(), doneAt: null, source: 'panel', status: 'asking', model: 'claude-opus-5-5' }
    btwPut(key, e)
    let i = 0
    const timer = setInterval(() => {
      if (i < words.length) {
        e = { ...e, answer: e.answer + words[i++] }
        btwPut(key, e)
        return
      }
      clearInterval(timer)
      btwTimers.delete(id)
      btwPut(key, { ...e, status: 'done', doneAt: Date.now(), costUsd: 0.0187 })
    }, 1200 / words.length + 60)
    btwTimers.set(id, timer)
    return { ok: true, id }
  }
  const ok = { ok: true, message: 'preview: nothing was sent' }
  // The folders the Mac found: the workspace and its repositories (a long path to see the phone width).
  const repos = ['/Users/dev/acme', '/Users/dev/acme/web', '/Users/dev/acme/api', '/Users/dev/acme/clients/mobile-app-with-a-long-folder-name'].map((path) => ({ name: path.split('/').pop() ?? path, path }))
  const calls: Record<string, Fn> = {
    // A copy: the preview changes its own state in place, and the view must see that as a change.
    getState: () => ({ ...state }),
    // As the Mac answers a resume: the background id it runs under (here search-index's).
    resumeSession: (_id: never, name: never) => ({ ok: true, message: name, key: 'bg-5' }),
    getSettings: () => state.settings,
    setSettings: (s: never) => s,
    // A review pane draws Claude Code's input box, so the automation widget can line up with it.
    ptyOpen: (id: never) =>
      String(id).startsWith('pr-review:')
        ? { ok: true, replay: reviewScreen(), seq: 1, exited: false }
        : { ok: true, replay: fakeScreen(String(id).replace(/^.*:/, '')), seq: 1, exited: false },
    // Review selected (#176): the shared rules on the preview's list; each PR is reviewed, then
    // posted (one in three skipped as unchanged), a second apart, as a session's log would say.
    reviewBatchAdd: (req: { tabId: string; urls: string[] }) => {
      const tabs = (batchTabs ??= {})
      const r = addToBatch(tabs[req.tabId], req.urls, state.teamPrs, Date.now(), () => `p${++batchSeq}`)
      tabs[req.tabId] = r.tab
      const push = () => {
        state.reviewBatch = Object.fromEntries(Object.entries(tabs).map(([k, t]) => [k, batchTabView(t, Date.now())]))
        for (const cb of stateCbs) cb({ ...state })
      }
      r.added.forEach((i, k) => {
        setTimeout(() => (applyLine(tabs[req.tabId], { id: i.id, url: i.url, status: 'reviewing' }, Date.now()), push()), 800 + k * 400)
        setTimeout(
          () => (
            applyLine(
              tabs[req.tabId],
              k % 3 === 2
                ? { id: i.id, url: i.url, status: 'skipped', note: 'no changes since the last review' }
                : { id: i.id, url: i.url, status: 'posted', review: `${i.url}#pullrequestreview-${k + 1}`, comments: k + 1 },
              Date.now(),
            ),
            push()
          ),
          4000 + k * 1500,
        )
      })
      push()
      return { ok: r.added.length > 0, message: `Queued ${r.added.length} PRs`, ...(r.added.length ? { prompt: batchPrompt(r.added) } : {}) }
    },
    reviewBatchCancel: (tabId: string) => {
      const t = batchTabs?.[tabId]
      const n = t ? cancelBatch(t, Date.now()) : 0
      if (t) state.reviewBatch = { ...state.reviewBatch, [tabId]: batchTabView(t, Date.now()) }
      for (const cb of stateCbs) cb({ ...state })
      return { ok: true, message: `Cancelled ${n} PRs` }
    },
    reviewBatchRetry: () => ({ ok: false, message: 'not in the preview' }),
    autoReviewSet: (tabId: string, sw: { review: boolean; merge: boolean }) => {
      const tabs = { ...(state.autoReview?.tabs ?? {}) }
      if (sw.review) tabs[tabId] = { review: true, merge: sw.merge, lastCheck: Date.now(), error: null, pane: null }
      else delete tabs[tabId]
      state.autoReview = { tabs, prs: state.autoReview?.prs ?? [] }
      for (const cb of stateCbs) cb({ ...state })
      return ok
    },
    // The eye and Watched PRs (#182), in memory: a link or number of acme/web, refused when unknown or watched.
    prWatchSet: (req: { pr: string; on: boolean; tabId: string; tabName: string }) => {
      const p = parsePrInput(req.pr, 'acme/web')
      if ('error' in p) return { ok: false, message: p.error }
      const rows = state.prWatches ?? []
      if (!req.on) state.prWatches = rows.filter((r) => r.url !== p.url)
      else if (rows.some((r) => r.url === p.url)) return { ok: true, reused: true, message: 'Already watched' }
      else {
        const pr = state.teamPrs.find((x) => x.url === p.url)
        if (!pr) return { ok: false, message: `No PR #${p.ref.number} in ${p.ref.owner}/${p.ref.repo}` }
        state.prWatches = [...rows, { url: p.url, repo: pr.repo, number: pr.number, title: pr.title, manual: true, tabId: req.tabId, tabName: req.tabName, account: null, target: { review: req.tabId }, lastEvent: { at: Date.now(), text: 'watch started from MasterDeck' }, startedAt: Date.now(), error: null }]
      }
      for (const cb of stateCbs) cb({ ...state })
      return ok
    },
    queueList: () => [],
    templates: () => [],
    ticketMemory: () => [],
    searchHistory: () => [],
    janitor: () => (empty ? [] : fixtureJanitor()),
    // The Dashboard's Timeline: two days of events, every type, cut to the range asked.
    activityList: (since: number, until: number) => (empty ? [] : fixtureActivity().filter((e) => e.at >= since && e.at <= until)),
    procsAll: () => (empty ? { at: Date.now(), sessions: {}, strays: [] } : fixtureProcsAll()),
    standupCommits: () => [],
    tokensByDay: () => (empty ? {} : fixtureCosts().tokens),
    // Details → Session → Processes (#115): a dev server and an API with ports, and a test run that just failed.
    procsList: () => {
      const t = Date.now()
      const proc = (pid: number, command: string, cwd: string, upMin: number, ports: number[], extra: object = {}) => ({
        pid, command, kind: 'background' as const, cwd, startedAt: t - upMin * 60_000, state: 'running' as const, exitCode: null, endedAt: null,
        ports: ports.map((port) => ({ host: '127.0.0.1', port })), cpu: 0.4, memKb: 84_000, children: [{ pid: pid + 2, command: 'node node_modules/.bin/vite' }], hasOutput: true, ...extra,
      })
      return {
        ok: true, supported: true, running: true,
        procs: [
          proc(4312, 'npm run dev', '/Users/dev/acme/web', 42, [5173]),
          proc(4388, 'uv run main.py', '/Users/dev/acme/api', 18, [8000], { children: [] }),
          proc(4501, 'npm test -- --run', '/Users/dev/acme/web', 1, [], { state: 'exited', exitCode: 1, endedAt: t - 20_000, cpu: 0, memKb: 0, children: [], hasOutput: false }),
        ],
      }
    },
    procsOutput: () => ({ ok: true, text: '  VITE v5.4.2  ready in 312 ms\n\n  ➜  Local:   http://localhost:5173/\n10:41:02 [vite] hmr update /src/App.tsx' }),
    workspaceRepos: () => repos,
    // The api repository is acme-ops's, so a folder change can move the account.
    accountFor: (cwd: string) => (twoAccounts ? (cwd.endsWith('/api') ? 'acme-ops' : 'acme-dev') : null),
    // Any folder under the fixture's home exists; anything else (a remembered folder) is gone.
    folderExists: (p: string) => p.startsWith('/Users/dev/acme'),
    summaryGet: () => ({ summary: null, stale: false }),
    workflowStatus: () => null,
    workflowLoopHistory: () => loopHistory,
    // Stop loop: the loop ends here as the Mac would end it, so the line and the badge change.
    workflowLoopStop: (sid: string, id: string) => {
      const v = state.loops[sid]?.find((x) => x.id === id && x.state === 'open')
      if (!v) return { ok: false, message: 'the loop is not running' }
      Object.assign(v, { state: 'stopped', reason: 'stopped by you', endedAt: Date.now() })
      state.loops = { ...state.loops, [sid]: [...state.loops[sid]] }
      for (const cb of stateCbs) cb({ ...state })
      return { ok: true, message: 'loop stopped' }
    },
    sessionWorkflowGet: () => ({ flow: loopFlow(), from: 'Fix the tests', at: Date.now() }),
    workflowDraftGet: () => null,
    // One built-in (edited, with a newer version shipped) and one deleted, so the chip, the note,
    // Restore original and Restore built-ins (1) show.
    workflowGet: () => {
      const b = BUILTIN_WORKFLOWS[0]
      return {
        hooks: [],
        skills: [],
        flow: loopFlow(),
        templates: [
          { id: 'default', name: 'Default', flow: loopFlow() },
          { id: b.id, name: b.name, flow: b.flow, builtin: { id: b.id, edited: true, renamed: false, updated: true, description: b.description, whenToUse: b.whenToUse } },
        ],
        triggers: [],
        monitors: [],
        builtinsRemoved: [BUILTIN_WORKFLOWS[4].id],
      }
    },
    workflowBuiltinRestore: () => ({ ok: true, message: 'restored (preview: nothing written)' }),
    defaultModel: () => null,
    ticketRepoMeta: () => ({ labels: [], milestones: [], assignees: [] }),
    issueBody: () => ({ ok: true, body: '## Steps\n\n1. Sign in from a fresh browser.\n2. Open **Settings**.\n\nThe page is blank; expected the settings form.' }),
    // Two on the board (their columns show), one closed, one open off the board.
    issueSubIssues: () => ({
      ok: true,
      subIssues: [
        {
          repo: null, number: 118, title: 'Export invoices as CSV', url: 'https://github.com/acme/web/issues/118', state: 'open', bodyCut: false,
          body: '## What\n\nA **CSV** button on the invoices page.\n\n- [x] Columns agreed\n- [ ] Export the visible rows\n- [ ] Dates as `YYYY-MM-DD`\n\n```ts\nexportCsv(rows, { header: true })\n```\n\nSee [the spec](https://github.com/acme/web/issues/90).',
          assignees: ['alice'], labels: [{ name: 'feature', color: 'a2eeef' }, { name: 'billing', color: 'd4c5f9' }],
        },
        {
          repo: null, number: 125, title: 'Dark mode for settings', url: 'https://github.com/acme/web/issues/125', state: 'open', bodyCut: true,
          body: Array.from({ length: 30 }, (_, i) => `${i + 1}. Check the ${['toggle', 'form', 'banner'][i % 3]} in dark mode and note what still uses a fixed colour.`).join('\n'),
          assignees: ['alice', 'bob-work'], labels: [{ name: 'ui', color: '0e8a16' }],
        },
        { repo: null, number: 101, title: 'Keep the session cookie across restarts', url: 'https://github.com/acme/web/issues/101', state: 'closed', body: '', bodyCut: false, assignees: [], labels: [{ name: 'bug', color: 'd73a4a' }] },
        { repo: null, number: 102, title: 'Show the sign-in error under the form', url: 'https://github.com/acme/web/issues/102', state: 'open', body: 'The error shows in a toast today and is gone before it can be read.', bodyCut: false, assignees: ['bob-work'], labels: [] },
      ],
    }),
    assignableUsers: () => ({ ok: true, users: ['alice', 'bob-work'] }),
    // Session details → GitHub: a monitor's lines and the PR watch's finds, newest first.
    watchEvents: (id: string) =>
      id.startsWith('pr:')
        ? [
            { at: Date.now() - 20 * 60_000, kind: 'review', by: 'sam', text: 'The redirect should keep the hash too; see the comment on redirect.ts.' },
            { at: Date.now() - 45 * 60_000, kind: 'thread', by: 'sam', text: 'Why not use URL() here instead of splitting by hand?' },
            { at: Date.now() - 46 * 60_000, kind: 'thread', by: 'riley', text: 'This test needs a case for an empty next param.' },
            { at: Date.now() - 170 * 60_000, kind: 'note', text: '[MasterDeck PR watch] web#131: already has 0 unresolved review threads and 1 PR comment from before the watch started.' },
          ]
        : Array.from({ length: 7 }, (_, i) => ({ at: Date.now() - (3 + i * 12) * 60_000, text: i === 0 ? '{"status":"degraded","failing":["auth-callback"],"version":"2026.10.12-3"}' : '{"status":"ok","version":"2026.10.12-2"}' })),
    prDetail: (url: string) => {
      const detail: PrDetail = {
        checks: [
          { name: 'e2e (login)', state: 'failure', url: 'https://github.com/acme/web/actions/runs/1' },
          { name: 'lint', state: 'pending', url: null },
          { name: 'build', state: 'success', url: 'https://github.com/acme/web/actions/runs/2' },
          { name: 'unit', state: 'success', url: 'https://github.com/acme/web/actions/runs/3' },
          { name: 'claude-review', state: 'success', url: 'https://github.com/acme/web/actions/runs/4' },
        ],
        reviews: [
          { author: 'sam', state: 'CHANGES_REQUESTED', at: Date.now() - 20 * 60_000, url: 'https://github.com/acme/web/pull/131#pullrequestreview-1' },
          { author: 'claude', state: 'COMMENTED', at: Date.now() - 2 * 3600_000, url: 'https://github.com/acme/web/pull/131#pullrequestreview-2' },
        ],
        threads: [
          { path: 'src/auth/redirect.ts', author: 'sam', text: 'Why not use URL() here instead of splitting by hand?', url: 'https://github.com/acme/web/pull/131#discussion_r1' },
          { path: 'src/auth/redirect.test.ts', author: 'riley', text: 'This test needs a case for an empty next param.', url: 'https://github.com/acme/web/pull/131#discussion_r2' },
        ],
        outdated: [],
        // Visualize's GitHub bar (#197): everything a PR can wait for.
        pr: { number: 131, title: 'Fix login redirect loop', state: 'OPEN', draft: false, author: 'alice', base: 'main', head: 'fix/112', mergeable: 'CONFLICTING', mergeState: 'DIRTY', decision: 'CHANGES_REQUESTED', createdAt: Date.now() - 40 * 60_000, updatedAt: Date.now() - 6 * 60_000, mergedAt: null, mergedBy: null, closedAt: null, additions: 214, deletions: 37, files: 8, commits: 5, behind: 4, requested: ['riley'] },
        comments: [{ author: 'riley', at: Date.now() - 2.5 * 3600_000, text: 'Deployed to staging for a look.', url: 'https://github.com/acme/web/pull/131#issuecomment-1' }],
      }
      const quiet = { ...detail, reviews: [], threads: [], comments: [] }
      if (url.endsWith('/404')) return { ok: false, message: 'could not read web#404' }
      if (url.endsWith('/125')) return { ok: true, detail: { ...quiet, checks: detail.checks.slice(1), pr: { ...detail.pr!, number: 125, title: 'Quarantine the flaky tests', draft: true, mergeable: 'MERGEABLE', behind: 0, requested: [] } } }
      if (url.endsWith('/119')) return { ok: true, detail: { ...quiet, checks: detail.checks.slice(2), pr: { ...detail.pr!, number: 119, title: 'Retry flaky uploads', state: 'MERGED', mergedAt: Date.now() - 5 * 3600_000, closedAt: Date.now() - 5 * 3600_000, mergedBy: 'sam' } } }
      return { ok: true, detail }
    },
    // Clone…: the clone shows up a moment later, with its "Cloned from" line.
    cloneSession: (req: { key: string; name: string }) => {
      const from = state.sessions.find((s) => s.key === req.key)
      if (!from) return { ok: false, message: 'that session is not listed' }
      const bg = Math.random().toString(16).slice(2, 10).padEnd(8, '0')
      setTimeout(() => {
        state.sessions = [
          ...state.sessions,
          { ...from, key: bg, bgId: bg, sessionId: `${bg}-0000-4000-8000-000000000000`, name: req.name, state: 'working', rawState: 'working', startedAt: Date.now(), issue: null, issueRepo: null, clonedFrom: { key: from.key, name: from.name } },
        ]
        for (const cb of stateCbs) cb({ ...state })
      }, 1200)
      return { ok: true, message: req.name }
    },
    // Teams (#143): a made-up server in the page.
    ...previewTeams(() => state, (next) => {
      state = next
      for (const cb of stateCbs) cb({ ...state })
    }),
    // Tools → Mods: switch in the fixture, as the Mac would after its next state.
    modSet: (key: string, mod: string, on: boolean) => {
      const off = new Set(state.modOff?.[key] ?? [])
      if (on) off.delete(mod)
      else off.add(mod)
      state.modOff = { ...state.modOff, [key]: [...off].sort() }
      for (const cb of stateCbs) cb({ ...state })
      return ok
    },
    // The session list's tabs: the Mac's own rules, applied to the fixture.
    // Details → GitHub → Shared PR: the same rules as the Mac, in memory; a message is "told" at once.
    sharedPrAct: (op: SharedPrOp) => {
      const views = state.sharedPrs ?? []
      const file = { version: 1 as const, prs: views.map(({ untold: _u, log: _l, ...p }) => p), outbox: views.flatMap((p) => p.untold.map((key) => ({ key, url: p.url, kind: 'role' as const }))) }
      const r = applySharedOp(file, op, new Set(state.sessions.filter((x) => x.state !== 'done').map((x) => x.key)), Date.now())
      if (!r.ok) return r
      state.sharedPrs = r.file.prs.map((p) => ({ ...p, untold: [], log: `/Users/dev/.claude/masterdeck/shared-prs/${sharedLogName(p)}` }))
      for (const cb of stateCbs) cb({ ...state })
      return { ok: true, message: r.message }
    },
    sharedPrLog: (url: string) => {
      const p = (state.sharedPrs ?? []).find((x) => x.url === url)
      if (!p) return { ok: false, message: 'Not a shared PR.' }
      const text = `${sharedLogHeader(p)}- 2026-12-14 10:12 billing-export: 3f2a1c9 adds the CSV export tests\n- 2026-12-14 11:40 billing-export: 8b77d02 fixes the rounding the tests found\n`
      return { ok: true, text, path: p.log, cut: false }
    },
    sessionGroupsAct: (op: unknown) => {
      const r = applyGroupOp(state.sessionGroups ?? emptyGroups(), op)
      if (!r.ok) return r
      state.sessionGroups = r.groups
      for (const cb of stateCbs) cb({ ...state })
      return { ok: true, message: 'saved', ...(r.id ? { id: r.id } : {}) }
    },
    // The Start dialog: a draft with no checkout found, so its folder line shows at phone width. A
    // chosen folder must be one of `repos`, as the Mac's guard (`chosenFolder`) answers a browser.
    draftAssign: (t: { number: number; repo: string | null }, title?: string, url?: string, cwd?: string) =>
      cwd && !repos.some((r) => r.path === cwd)
        ? { ok: false, message: `From the web app a session starts only in one of the workspace's repositories: ${cwd} is not one.` }
        : {
            ok: true,
            draft: { issue: t.number, repo: t.repo, name: `${t.number}-preview`, cwd: cwd ?? '/Users/dev/acme', prompt: `You own #${t.number} (${title ?? ''}). ${url ?? ''}`, summary: '', title: title ?? '', url: url ?? '', proposalId: null, workspace: '/Users/dev/acme', found: cwd ? cwd.endsWith('/web') : false, checkoutOf: t.repo ?? 'acme/web' },
          },
  }
  // Schedules: two, one with a running run (bg-4) and a history.
  const H = 3_600_000
  const t0 = Date.now()
  const sched = (o: Partial<Schedule>): Schedule => ({
    id: 'p1', name: 'Morning triage', enabled: true, prompt: 'Triage the issues opened since yesterday: label them and ask for what is missing.', workflow: null,
    cwd: '/Users/dev/acme/web', account: null, model: null, mode: 'plan', when: { kind: 'weekdays', time: '09:00' }, tz: localZone(),
    skipIfRunning: true, maxCostUsd: 2, notify: { finish: true, failure: true }, missed: 'once', createdAt: t0 - 30 * 24 * H, updatedAt: t0, lastSlot: t0 - H, ...o,
  })
  let schedules: Schedule[] = [
    sched({}),
    sched({ id: 'p2', name: 'Nightly docs', prompt: '', workflow: 'md-ci-doctor', cwd: '/Users/dev/acme/api', when: { kind: 'daily', time: '02:00' }, maxCostUsd: null }),
    sched({ id: 'p3', name: 'Weekly security audit', enabled: false, prompt: 'Run npm audit and gh api dependabot alerts; open one issue per real finding.', when: { kind: 'cron', expr: '0 7 * * 1' } }),
  ]
  const run = (o: Partial<SchedRun>): SchedRun => ({
    id: String(Math.random()), scheduleId: 'p1', scheduleName: 'Morning triage', slot: null, trigger: 'schedule', status: 'done', startedAt: t0 - 24 * H, endedAt: t0 - 23.6 * H,
    sessionName: 'morning-triage-1016-0900', bgId: null, sessionId: null, seenWorking: true, seen: true, costUsd: 0.62, ...o,
  })
  let schedRuns: SchedRun[] = [
    run({}),
    run({ startedAt: t0 - 48 * H, endedAt: t0 - 47.9 * H, status: 'stopped', costUsd: 2.04, reason: 'over its cost limit ($2.00); the session was stopped', sessionName: 'morning-triage-1015-0900' }),
    run({ startedAt: t0 - 72 * H, endedAt: t0 - 72 * H, status: 'skipped', trigger: 'missed', costUsd: 0, reason: 'a run was missed while the Mac slept or MasterDeck was closed', sessionName: '' }),
    run({ scheduleId: 'p2', scheduleName: 'Nightly docs', status: 'running', startedAt: t0 - 0.5 * H, endedAt: null, sessionName: 'docs-refresh', bgId: 'bg-4', costUsd: 0.31 }),
    run({ scheduleId: 'p2', scheduleName: 'Nightly docs', status: 'failed', startedAt: t0 - 24.5 * H, endedAt: t0 - 24.5 * H, reason: 'Workspace not trusted', sessionName: 'nightly-docs-1016-0200', costUsd: 0 }),
    // A failed run in the last day, for the Dashboard's Needs attention.
    run({ status: 'failed', startedAt: t0 - 5 * H, endedAt: t0 - 4.9 * H, trigger: 'manual', reason: 'claude exited with code 1 before its first turn', sessionName: 'morning-triage-now', costUsd: 0.04 }),
  ]
  if (empty) {
    schedules = []
    schedRuns = []
  }
  const schedCbs = new Set<() => void>()
  const schedChanged = () => schedCbs.forEach((cb) => cb())
  const local: Record<string, unknown> = {
    schedList: async () => ({ schedules: schedules.map((s) => schedView(s, schedRuns, Date.now())), runs: [...schedRuns].sort((a, b) => b.startedAt - a.startedAt), tz: localZone() }),
    schedSave: async (input: { id?: string }) => {
      const prev = schedules.find((s) => s.id === input.id) ?? null
      const r = normalizeSchedule(input, prev, Date.now(), () => true, () => `p${schedules.length + 1}`)
      if (!r.ok) return r
      schedules = prev ? schedules.map((s) => (s.id === prev.id ? r.schedule : s)) : [...schedules, r.schedule]
      schedChanged()
      return { ok: true, id: r.schedule.id }
    },
    schedDelete: async (id: string) => {
      schedules = schedules.filter((s) => s.id !== id)
      schedRuns = schedRuns.filter((r) => r.scheduleId !== id)
      schedChanged()
      return { ok: true, message: 'deleted' }
    },
    schedEnable: async (id: string, on: boolean) => {
      schedules = schedules.map((s) => (s.id === id ? { ...s, enabled: on, lastSlot: on ? Date.now() : s.lastSlot } : s))
      schedChanged()
      return { ok: true, message: on ? 'on' : 'paused' }
    },
    schedRunNow: async (id: string) => {
      const s = schedules.find((x) => x.id === id)
      if (!s) return { ok: false, message: 'that schedule is gone' }
      schedRuns = [...schedRuns, run({ scheduleId: s.id, scheduleName: s.name, trigger: 'manual', status: 'running', startedAt: Date.now(), endedAt: null, sessionName: `${s.name.toLowerCase().replace(/\W+/g, '-')}-now`, costUsd: 0 })]
      schedChanged()
      return { ok: true, message: 'started' }
    },
    onSchedChanged: (cb: () => void) => (schedCbs.add(cb), () => schedCbs.delete(cb)),
    // The preview's log never changes.
    onActivityChanged: () => () => {},
    notesList: async () => sortNotes([...notes.values()].map(noteMeta)),
    notesGet: async (id: string) => notes.get(id) ?? null,
    notesSearch: async (q: string) => [...notes.values()].filter((n) => matches(n, q)).map((n) => n.id),
    notesSave: async (i: NoteInput) => noteSave(i),
    notesDelete: async (id: string, base?: number) => {
      const old = notes.get(id)
      if (typeof base === 'number' && old && old.updated !== base) return { ok: false, message: 'Changed elsewhere.', conflict: true as const }
      const had = notes.delete(id)
      if (had) for (const cb of noteCbs) cb({ id, deleted: true })
      return { ok: true }
    },
    onNotesChanged: (cb: (c: NoteChange) => void) => (noteCbs.add(cb), () => noteCbs.delete(cb)),
    btwList: async (key: string) => btwList(key),
    btwAsk: async (key: string, q: string) => btwAsk(key, q),
    btwStop: async (key: string, id: string) => {
      const t = btwTimers.get(id)
      const e = btwList(key).find((x) => x.id === id)
      if (!t || !e) return false
      clearInterval(t)
      btwTimers.delete(id)
      btwPut(key, { ...btwList(key).find((x) => x.id === id)!, status: 'stopped', doneAt: Date.now() })
      return true
    },
    btwRemove: async (key: string, id: string) => {
      btw.set(key, btwList(key).filter((e) => e.id !== id))
      for (const cb of btwCbs) cb({ key, removed: id })
      return true
    },
    onBtwEvent: (cb: (e: BtwEvent) => void) => (btwCbs.add(cb), () => btwCbs.delete(cb)),
    // A session's folder: a few files, two changed, one new (session tabs, Details → Diff / Files).
    // Visualize (#189): made-up transcripts through the real parser; a running session gains a step per look.
    vizRead: async (key: string, since: number, epoch: string) => {
      const ses = state.sessions.find((x) => x.key === key)
      if (!ses) return { ok: false, message: 'That session is not listed.' }
      return previewVizRead(key, ses.cwd, since, epoch, ses.state === 'working')
    },
    vizDetail: async (key: string, id: string, around?: boolean) => previewVizDetail(key, id, around === true),
    // Rewind (#200): marks the fixture's timeline after a moment; a working session must be interrupted.
    rewindPreview: async (key: string, uuid: string) => previewRewindFiles(key, state.sessions.find((x) => x.key === key)?.cwd ?? '', uuid),
    rewindDiff: async () => ({ ok: true, patch: 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,4 +1,3 @@\n export function returnPath(url: URL) {\n-  const next = url.searchParams.get("next")\n-  return next ? next : "/"\n+  return url.pathname\n }\n' }),
    rewind: async (key: string, uuid: string, mode: RewindMode, interrupt: boolean) => {
      const ses = state.sessions.find((x) => x.key === key)
      if (ses?.state === 'working' && !interrupt) return { ok: false, busy: true, message: 'The session is working. Interrupt it, or wait until it is idle.' }
      await new Promise((r) => setTimeout(r, 900))
      previewRewind(key, ses?.cwd ?? '', uuid, mode)
      return { ok: true, message: mode === 'code' ? 'Code restored.' : mode === 'both' ? 'Code and conversation restored.' : 'Conversation restored.' }
    },
    filesList: async () => ({ ok: true, paths: Object.keys(PREVIEW_FILES).sort(), truncated: false }),
    filesRead: async (_key: string, path: string) => {
      const text = PREVIEW_FILES[path]
      if (text === undefined) return { ok: true, path, text: null, refused: 'missing', bytes: 0, mtimeMs: 0 }
      if (path.endsWith('.png')) return { ok: true, path, text: null, refused: 'binary', bytes: 2048, mtimeMs: Date.now() }
      return { ok: true, path, text, refused: null, bytes: text.length, mtimeMs: Date.now() }
    },
    diffList: async (_key: string, base: string) => ({
      ok: true,
      files: [
        { path: 'README.md', status: 'modified', add: 3, del: 1, binary: false },
        { path: 'src/auth/redirect.ts', status: 'modified', add: 4, del: 2, binary: false },
        { path: 'src/auth/redirect.test.ts', status: 'added', add: 9, del: 0, binary: false, untracked: true },
        ...(base === 'branch' ? [{ path: 'docs/old-auth.md', status: 'deleted', add: 0, del: 12, binary: false }] : []),
      ],
    }),
    diffFile: async (_key: string, path: string) => ({ ok: true, path, diff: parseDiff(PREVIEW_DIFFS[path] ?? '') }),
    platform: 'web',
    home: '/Users/dev',
    openExternal: () => {},
    openLink: () => {},
    copy: () => {},
    setFocus: () => {},
    setVisible: () => {},
    setBoardOpen: () => {},
    ptyWrite: (id: string, d: string) => echo(id, d),
    ptyResize: () => {},
    ptyClose: () => {},
    setSprint: () => {},
    onState: (cb: (s: AppState) => void) => (stateCbs.add(cb), () => stateCbs.delete(cb)),
    onPtyData: (id: string, cb: (d: string, seq: number) => void) => {
      const set = pty.get(id) ?? new Set()
      pty.set(id, set.add(cb))
      return () => set.delete(cb)
    },
  }
  return new Proxy({} as DeckApi, {
    get(_t, name) {
      if (typeof name !== 'string' || !Object.hasOwn(DECK_ACCESS, name)) return undefined
      if (name in local) return local[name]
      const a = DECK_ACCESS[name as keyof DeckApi]
      // The window's own: a browser has no such member (`remoteDeck`), and the state comes by `onState`.
      if (name === 'onStatePart') return undefined
      if (/^on[A-Z]/.test(name)) return () => () => {}
      if (a.kind === 'blocked') return () => Promise.reject(new Error('Not available on the web yet'))
      return async (...args: never[]) => (calls[name] ? calls[name](...args) : ok)
    },
  })
}

export function mountPreview(root: Root, which: string): void {
  if (which === 'gate') {
    root.render(
      <Card title="MasterDeck">
        <p>Control MasterDeck on your Mac from this browser.</p>
        <button className="btn primary">Sign in</button>
      </Card>,
    )
    return
  }
  window.deck = previewDeck(which === 'noboard', which === 'accounts', which === 'empty')
  root.render(
    <>
      <App />
      <button className="web-signout">Sign out</button>
    </>,
  )
}

/** A review session's screen: a short answer, then Claude Code's input box between two rules. */
function reviewScreen(): string {
  const rule = '\x1b[2m' + '─'.repeat(56) + '\x1b[0m'
  return [
    '✻ Welcome to Claude Code',
    '',
    '> [MasterDeck auto-review] Review acme/web#140 "Cache the avatar URLs" by riley',
    '',
    '● Posted a comment review on acme/web#140: 2 inline comments.',
    '  https://github.com/acme/web/pull/140#pullrequestreview-11',
    '',
    rule,
    '> ',
    rule,
    '  \x1b[2m? for shortcuts\x1b[0m',
  ].join('\r\n')
}
