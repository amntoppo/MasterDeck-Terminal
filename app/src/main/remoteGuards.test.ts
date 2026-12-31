import { afterAll, describe, it, expect } from 'vitest'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { remoteSettings, knownDirsOnly, chosenFolder, claudeFolder, inboxActCall, MacPanes, sessionFileCall, updateHandlers, worktreeFolder } from './remoteGuards'
it('remote save keeps current remoteEnabled and theme and passes other keys', () => {
  expect(remoteSettings({ remoteEnabled: false, font: 14 }, { remoteEnabled: true, theme: 'dark' })).toEqual({ remoteEnabled: true, font: 14, theme: 'dark' })
  expect(remoteSettings({ font: 14 }, { remoteEnabled: true, font: 12, theme: 'light' })).toEqual({ remoteEnabled: true, font: 14, theme: 'light' })
  // A browser picks its own theme; saving settings from it never changes the Mac's.
  expect(remoteSettings({ theme: 'light' }, { remoteEnabled: true, theme: 'system' })).toEqual({ remoteEnabled: true, theme: 'system' })
  // Open on is the Mac's; a browser keeps its own (md.startView).
  expect(remoteSettings({ startView: 'dashboard' }, { remoteEnabled: true, theme: 'dark', startView: 'last' })).toMatchObject({ startView: 'last' })
  // Always allow worktree is a standing permission on the Mac: a browser can neither give nor take it.
  for (const on of [true, false])
    expect(remoteSettings({ alwaysAllowWorktree: !on }, { remoteEnabled: true, theme: 'dark', alwaysAllowWorktree: on })).toMatchObject({ alwaysAllowWorktree: on })
  // The rail's order is shared: a browser's desktop layout may change it (#170).
  expect(remoteSettings({ railOrder: ['settings'] }, { remoteEnabled: true, theme: 'dark', railOrder: [] })).toMatchObject({ railOrder: ['settings'] })
  // Nor how the Mac updates.
  expect(remoteSettings({ autoDownloadUpdates: false, updateChannel: 'beta' }, { remoteEnabled: true, theme: 'dark', autoDownloadUpdates: true, updateChannel: 'stable' })).toEqual({
    remoteEnabled: true,
    theme: 'dark',
    autoDownloadUpdates: true,
    updateChannel: 'stable',
  })
})
it('non-object payload keeps every current setting', () => {
  for (const bad of [null, 'x', 3, [1]]) expect(remoteSettings(bad, { remoteEnabled: true, font: 12 })).toEqual({ remoteEnabled: true, font: 12 })
})
it('keeps only known dirs, normalising trailing slashes', () => {
  expect(knownDirsOnly(['/etc', '/w/repo/', '/w/other'], ['/w/repo', '/w/other'])).toEqual([resolve('/w/repo'), resolve('/w/other')])
})
it('a chosen folder from the Mac\'s own window must be a folder that is there', () => {
  expect(chosenFolder(false, tmpdir())).toEqual({ ok: true, cwd: tmpdir() })
  for (const none of [undefined, null, '']) for (const remote of [false, true]) expect(chosenFolder(remote, none)).toEqual({ ok: true })
  expect(chosenFolder(false, 'relative/x')).toEqual({ ok: false, message: 'not a folder on this Mac: relative/x' })
  expect(chosenFolder(false, `${tmpdir()}/no-such-folder-here`)).toMatchObject({ ok: false })
  expect(chosenFolder(false, __filename)).toMatchObject({ ok: false })
  expect(chosenFolder(false, 3)).toEqual({ ok: false, message: 'not a folder on this Mac' })
})
describe('a chosen folder from a browser', () => {
  // ws/repo and ws/other are workspace repositories; ws/out is a link to a folder outside the workspace.
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'md-chosen-')))
  const ws = join(top, 'ws')
  const repo = join(ws, 'repo')
  const outside = join(top, 'outside')
  for (const d of [repo, join(ws, 'other'), outside]) mkdirSync(d, { recursive: true })
  symlinkSync(outside, join(ws, 'out'))
  symlinkSync(repo, join(top, 'repo-link'))
  const known = [repo, join(ws, 'other')]
  afterAll(() => rmSync(top, { recursive: true, force: true }))

  it('is allowed when it is one of the workspace repositories', () => {
    expect(chosenFolder(true, repo, known)).toEqual({ ok: true, cwd: repo })
    expect(chosenFolder(true, `${repo}/`, known)).toEqual({ ok: true, cwd: repo })
    // Another spelling of the same folder: the repository as MasterDeck found it.
    expect(chosenFolder(true, join(top, 'repo-link'), known)).toEqual({ ok: true, cwd: repo })
  })
  it('is refused when it is anything else', () => {
    const no = { ok: false, message: expect.stringContaining('only in one of the workspace\'s repositories') }
    for (const bad of [ws, outside, tmpdir(), join(ws, 'missing'), 'relative/x', 'repo', `${ws}/repo/..`])
      expect(chosenFolder(true, bad, known)).toEqual(no)
    expect(chosenFolder(true, repo)).toEqual(no)
    expect(chosenFolder(true, 3, known)).toEqual({ ok: false, message: 'not a folder on this Mac' })
  })
  it('is refused when a link leads out of the workspace', () => {
    expect(chosenFolder(true, join(ws, 'out'), known)).toMatchObject({ ok: false })
    // Even listed by name: the link's target is not a known repository.
    expect(chosenFolder(true, join(ws, 'out'), [...known, outside + '-not'])).toMatchObject({ ok: false })
  })
})
it('claude is opened only from the Mac\'s own window, in a folder that is there', () => {
  expect(claudeFolder(false, tmpdir())).toEqual({ ok: true, cwd: tmpdir() })
  expect(claudeFolder(true, tmpdir())).toEqual({ ok: false, message: 'Do this on your Mac: open Claude in that folder once and accept its prompt.' })
  expect(claudeFolder(false, join(tmpdir(), 'no-such-folder-here'))).toMatchObject({ ok: false })
  expect(claudeFolder(false, 'relative/x')).toEqual({ ok: false, message: 'not a folder on this Mac: relative/x' })
  expect(claudeFolder(false, __filename)).toMatchObject({ ok: false })
  for (const bad of [undefined, null, '', 3, '~']) expect(claudeFolder(false, bad)).toMatchObject({ ok: false })
})
it('an inbox action from the web app takes the path it always did; only opening Claude on the Mac is refused', () => {
  // The paired web app is the user's own window elsewhere: reply, approve and the rest are passed
  // on exactly as from the Mac's window (no remote mark: text and master relay as before).
  for (const remote of [false, true]) {
    expect(inboxActCall(remote, 'i1', 'reply', { text: '/compact' })).toEqual({ ok: true, id: 'i1', type: 'reply', payload: { text: '/compact' } })
    expect(inboxActCall(remote, 'i1', 'approve', null)).toEqual({ ok: true, id: 'i1', type: 'approve', payload: {} })
    for (const type of ['option', 'menu', 'continue', 'compact', 'reject', 'send', 'login', 'dismiss', 'snooze', 'loop-more', 'loop-continue', 'loop-stop'])
      expect(inboxActCall(remote, 'i1', type, { a: 1 })).toEqual({ ok: true, id: 'i1', type, payload: { a: 1 } })
    expect(inboxActCall(remote, 'i1', 'reply', 'nope')).toEqual({ ok: true, id: 'i1', type: 'reply', payload: {} })
  }
  // Open Claude there… opens a tab on the Mac: never for a browser, whatever the item says.
  expect(inboxActCall(true, 'i1', 'trust', {})).toEqual({ ok: false, message: 'Do this on your Mac: open Claude in that folder once and accept its prompt.' })
  expect(inboxActCall(false, 'i1', 'trust', {})).toEqual({ ok: true, id: 'i1', type: 'trust', payload: {} })
  // A meeting's Match again and Try again: the Mac's window only.
  for (const type of ['rematch', 'retry']) {
    expect(inboxActCall(true, 'i1', type, {})).toEqual({ ok: false, message: 'Do this in MasterDeck on the Mac.' })
    expect(inboxActCall(false, 'i1', type, {})).toEqual({ ok: true, id: 'i1', type, payload: {} })
  }
  // A meeting item's Open (the Meetings page) too; Open on any other item stays the web's.
  const mid = 'meeting:added:m-1:5'
  expect(inboxActCall(true, mid, 'open', {})).toEqual({ ok: false, message: 'Do this in MasterDeck on the Mac.' })
  expect(inboxActCall(false, mid, 'open', {})).toEqual({ ok: true, id: mid, type: 'open', payload: {} })
  expect(inboxActCall(true, 'pr:1', 'open', {})).toEqual({ ok: true, id: 'pr:1', type: 'open', payload: {} })
  for (const [id, type] of [[1, 'approve'], ['i1', null], [undefined, undefined]])
    expect(inboxActCall(false, id, type, {})).toEqual({ ok: false, message: 'bad inbox action' })
})

describe('MacPanes (spec §4 size rule)', () => {
  it("a browser's size applies only while the Mac's window does not show the pane", () => {
    const m = new MacPanes()
    expect(m.remoteSize('p', 80, 24)).toEqual([80, 24])
    m.local('p', 120) // the window shows it
    expect(m.remoteSize('p', 80, 24)).toBeNull()
    expect(m.remoteSize('other', 80, 24)).toEqual([80, 24])
    m.local('p', 0) // hidden on the Mac
    expect(m.remoteSize('p', 80, 24)).toEqual([80, 24])
    m.local('p', 100)
    m.closed('p')
    expect(m.remoteSize('p', 80, 24)).toEqual([80, 24])
  })
  it('a size of 0 never resizes', () => {
    expect(new MacPanes().remoteSize('p', 0, 0)).toBeNull()
  })
  it('a pane the window shows takes the size of the browser typed in, and the window gets it back (#192)', () => {
    const m = new MacPanes()
    m.local('p', 180, 50)
    expect(m.typed('p', true)).toBeNull() // no browser size known yet
    expect(m.remoteSize('p', 45, 30)).toBeNull() // looking is not typing
    expect(m.typed('p', true)).toEqual([45, 30])
    expect(m.typed('p', true)).toBeNull() // it has it already
    expect(m.remoteSize('p', 60, 20)).toEqual([60, 20]) // the phone turned: it holds the size
    expect(m.typed('p', false)).toEqual([180, 50]) // a key on the Mac
    expect(m.typed('p', false)).toBeNull()
    expect(m.remoteSize('p', 60, 20)).toBeNull()
    // The browser types again, then the window resizes or shows the pane: the window's again.
    expect(m.typed('p', true)).toEqual([60, 20])
    m.local('p', 170, 48)
    expect(m.remoteSize('p', 60, 20)).toBeNull()
    // The browser types, then its view goes.
    expect(m.typed('p', true)).toEqual([60, 20])
    expect(m.remoteGone('p')).toEqual([170, 48])
    expect(m.typed('p', true)).toBeNull() // no view, no size to take
    expect(m.remoteGone('p')).toBeNull()
  })
  it('typing changes nothing for a pane the window does not show', () => {
    const m = new MacPanes()
    expect(m.remoteSize('p', 45, 30)).toEqual([45, 30])
    expect(m.typed('p', true)).toBeNull()
    expect(m.typed('p', false)).toBeNull()
    expect(m.remoteGone('p')).toBeNull()
  })
})

it("a worktree is made only from the Mac's own window, in a folder that is there", () => {
  expect(worktreeFolder(false, tmpdir())).toEqual({ ok: true, cwd: tmpdir() })
  expect(worktreeFolder(true, tmpdir())).toMatchObject({ ok: false })
  expect(worktreeFolder(false, join(tmpdir(), 'no-such-folder-here'))).toMatchObject({ ok: false })
  expect(worktreeFolder(false, undefined)).toMatchObject({ ok: false })
})

describe('sessionFileCall', () => {
  const sessions = [
    { key: 'k1', cwd: '/w/repo' },
    { key: 'k2', cwd: '' },
  ]
  it('takes the folder from the session, never from the caller', () => {
    expect(sessionFileCall(sessions, 'k1')).toEqual({ ok: true, root: '/w/repo' })
    expect(sessionFileCall(sessions, 'k1', { path: './src/a.ts' })).toEqual({ ok: true, root: '/w/repo', path: 'src/a.ts' })
    expect(sessionFileCall(sessions, 'k1', { path: 'a', base: 'branch' })).toEqual({ ok: true, root: '/w/repo', path: 'a', base: 'branch' })
    expect(sessionFileCall(sessions, 'k1', { base: 'uncommitted' })).toEqual({ ok: true, root: '/w/repo', base: 'uncommitted' })
  })
  it('refuses unknown sessions, sessions with no folder, bad paths and bad bases', () => {
    expect(sessionFileCall(sessions, 'nope').ok).toBe(false)
    expect(sessionFileCall(sessions, 3).ok).toBe(false)
    expect(sessionFileCall(sessions, 'k2').ok).toBe(false)
    expect(sessionFileCall(sessions, 'k1', { path: '../etc/passwd' }).ok).toBe(false)
    expect(sessionFileCall(sessions, 'k1', { path: '/etc/passwd' }).ok).toBe(false)
    expect(sessionFileCall(sessions, 'k1', { path: 7 }).ok).toBe(false)
    expect(sessionFileCall(sessions, 'k1', { base: 'HEAD~3' }).ok).toBe(false)
  })
})

describe('updateHandlers (update:*: the Mac window only)', () => {
  function fake() {
    const ran: string[] = []
    const u = {
      state: () => (ran.push('state'), { phase: 'idle' }),
      check: async () => (ran.push('check'), { phase: 'checking' }),
      download: async () => (ran.push('download'), { phase: 'downloading' }),
      remindLater: () => (ran.push('later'), { phase: 'ready' }),
    }
    const h = updateHandlers(
      () => u as never,
      async () => (ran.push('restart'), { ok: true }),
    )
    return { h, ran }
  }

  it('a browser is refused and nothing runs', async () => {
    const { h, ran } = fake()
    expect(await h.state(true)).toBeNull()
    expect(await h.check(true)).toBeNull()
    expect(await h.download(true)).toBeNull()
    expect(await h.later(true)).toBeNull()
    expect(await h.restart(true)).toEqual({ ok: false, message: "Updates are the Mac's own" })
    expect(ran).toEqual([])
  })

  it("the Mac's window reaches the updater", async () => {
    const { h, ran } = fake()
    await h.state(false)
    await h.check(false)
    await h.download(false)
    await h.later(false)
    expect(await h.restart(false)).toEqual({ ok: true })
    expect(ran).toEqual(['state', 'check', 'download', 'later', 'restart'])
  })

  it('no updater (not made yet): null, never a throw', async () => {
    const h = updateHandlers(() => null, async () => ({ ok: false }))
    expect(await h.state(false)).toBeNull()
    expect(await h.check(false)).toBeNull()
  })
})
