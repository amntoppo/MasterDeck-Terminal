import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Sources } from './sources'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'md-settings-src-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

const make = () => {
  const p = (n: string) => join(dir, n)
  const paths = { libDir: dir, bundledTee: p('tee'), installedTee: p('tee2'), home: dir, statsDir: p('stats'), claudeSettings: p('claude.json'), projectsDir: p('projects'), ledger: p('ledger'), masterWorkspace: p('ws'), python: 'python3', babysitState: p('bs'), ticketLinks: p('links.json'), bundledSkills: p('skills'), skillsDir: p('skills2'), config: p('config.json') }
  return new Sources(paths as never, (async () => ({ code: 1, stdout: '', stderr: 'no' })) as never, {} as never, () => {})
}
const onDisk = () => JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).alwaysAllowWorktree

it('a save that cannot be written changes nothing: the settings never say Off while the file (and the hook) says On', () => {
  const src = make()
  expect(src.setSettings({ ...src.getSettings(), alwaysAllowWorktree: true }).alwaysAllowWorktree).toBe(true)
  expect(onDisk()).toBe(true)
  // Writes fail on every platform (and as root): the temp file's name is taken by a folder.
  mkdirSync(join(dir, 'settings.json.tmp'))
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const told = vi.fn()
  src.onSettings = told
  expect(src.setSettings({ ...src.getSettings(), alwaysAllowWorktree: false }).alwaysAllowWorktree).toBe(true)
  expect(src.getSettings().alwaysAllowWorktree).toBe(true)
  expect(onDisk()).toBe(true)
  expect(told).not.toHaveBeenCalled()
  expect(log).toHaveBeenCalled()
  rmSync(join(dir, 'settings.json.tmp'), { recursive: true })
  expect(src.setSettings({ ...src.getSettings(), alwaysAllowWorktree: false }).alwaysAllowWorktree).toBe(false)
  expect(onDisk()).toBe(false)
})
