import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamHidden } from './teamHidden'

const file = () => join(mkdtempSync(join(tmpdir(), 'md-team-hidden-')), 'team-hidden.json')

describe('TeamHidden', () => {
  it('hides and shows a session, kept on disk', () => {
    const f = file()
    const h = new TeamHidden(f)
    expect(h.all()).toEqual([])
    expect(h.hide('aaaaaaaa', true)).toBe(true)
    expect(h.hide('bbbbbbbb', true)).toBe(true)
    expect(new TeamHidden(f).all()).toEqual(['aaaaaaaa', 'bbbbbbbb'])
    expect(h.hide('aaaaaaaa', false)).toBe(true)
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual(['bbbbbbbb'])
    expect(existsSync(f + '.tmp')).toBe(false)
  })
  it('refuses a key that is not a session key, and reads a broken file as nothing hidden', () => {
    const f = file()
    writeFileSync(f, '{"not":"a list"')
    const h = new TeamHidden(f)
    expect(h.all()).toEqual([])
    expect(h.hide('../../x', true)).toBe(false)
    expect(h.all()).toEqual([])
  })
  it('a choice that could not be saved is not in effect', () => {
    // A file where the folder should be: the write fails.
    const blocker = file()
    writeFileSync(blocker, '')
    const bad = new TeamHidden(join(blocker, 'team-hidden.json'))
    expect(bad.hide('aaaaaaaa', true)).toBe(false)
    expect(bad.set().has('aaaaaaaa')).toBe(false)
  })
  it('a copy of a hidden session is hidden too; a copy of a shown one is not', () => {
    const h = new TeamHidden(file())
    h.hide('aaaaaaaa', true)
    h.carry('aaaaaaaa', 'cccccccc')
    h.carry('bbbbbbbb', 'dddddddd')
    expect(h.all()).toEqual(['aaaaaaaa', 'cccccccc'])
  })
  it('forgets sessions that are no longer listed', () => {
    const f = file()
    const h = new TeamHidden(f)
    h.hide('aaaaaaaa', true)
    h.hide('bbbbbbbb', true)
    // Just hidden (a copy no poll has listed yet): kept.
    h.prune(new Set(['bbbbbbbb']))
    expect(h.all()).toEqual(['aaaaaaaa', 'bbbbbbbb'])
    // From an earlier run and no longer listed: forgotten.
    const later = new TeamHidden(f)
    later.prune(new Set(['bbbbbbbb']))
    expect(new TeamHidden(f).all()).toEqual(['bbbbbbbb'])
  })
})
