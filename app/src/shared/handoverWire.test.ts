import { describe, expect, it } from 'vitest'
import { cleanCard, cleanPayload, handoverFirstMessage, handoverName, sendWarnings, transcriptLines } from './handoverWire'
import { CLONE_NAME } from './clone'
import { emptyLinks, withLink, withoutLink } from './ticketLinks'

const SID = '35036662-dad1-4dcf-a80e-d791da55ca72'
const T = '{"type":"user","message":{"content":"hi"}}\n{"type":"assistant"}\n'
const card = { v: 1, name: 'fix checkout', ticket: { repo: 'Acme/Web', number: 42 }, repo: 'acme/web', branch: '42-fix', pushed: true, dirty: 3 }

describe('what a hand-over carries', () => {
  it('keeps a good card and drops every field that is not what it should be', () => {
    expect(cleanCard(card)).toEqual({ ...card, ticket: { repo: 'acme/web', number: 42 } })
    expect(cleanCard({ ...card, v: 2 })).toBeNull()
    expect(cleanCard({ ...card, name: '\u0007\u001b' })).toBeNull()
    expect(cleanCard(null)).toBeNull()
    expect(cleanCard('x')).toBeNull()
    const odd = cleanCard({ v: 1, name: ' a\u001b[31mb\n ', ticket: { repo: '../etc', number: 1 }, repo: 'not a repo', branch: '--upload-pack=x', pushed: 'yes', dirty: -4, extra: 'x', cwd: '/Users/x' })
    expect(odd).toEqual({ v: 1, name: 'a[31mb', ticket: null, repo: null, branch: null, pushed: null, dirty: 0 })
    expect(cleanCard({ ...card, branch: 'a/../b' })!.branch).toBeNull()
    expect(cleanCard({ ...card, name: 'x'.repeat(500) })!.name).toHaveLength(100)
  })

  it('a payload needs a session id and a transcript of JSON lines', () => {
    const p = { ...card, sessionId: SID.toUpperCase(), model: 'claude-haiku-5-5', head: 'a'.repeat(40), transcript: T, permissionMode: 'bypassPermissions', cwd: '/x' }
    const c = cleanPayload(p)!
    expect(c.sessionId).toBe(SID)
    expect(c.model).toBe('claude-haiku-5-5')
    expect(c.transcript).toBe(T)
    // Nothing but the known fields comes through: never a permission mode, never a folder.
    expect(Object.keys(c).sort()).toEqual(['branch', 'dirty', 'head', 'model', 'name', 'pushed', 'repo', 'sessionId', 'ticket', 'transcript', 'v'])
    expect(cleanPayload({ ...p, sessionId: '../../x' })).toBeNull()
    expect(cleanPayload({ ...p, transcript: 'rm -rf /\n' })).toBeNull()
    expect(cleanPayload({ ...p, transcript: '[1,2]\n' })).toBeNull()
    expect(cleanPayload({ ...p, transcript: '' })).toBeNull()
    expect(cleanPayload({ ...p, transcript: T + '{"broken":\n' })).toBeNull()
    expect(cleanPayload({ ...p, model: '--dangerously-skip-permissions', head: 'x; rm' })).toMatchObject({ model: null, head: null })
  })

  it('counts transcript lines and allows blank ones', () => {
    expect(transcriptLines(T)).toBe(2)
    expect(transcriptLines('{"a":1}\n\n{"b":2}')).toBe(2)
    expect(transcriptLines('\n\n')).toBeNull()
    expect(transcriptLines('"text"\n')).toBeNull()
  })

  it('names the new session with something Claude Code takes, past the names in use', () => {
    expect(handoverName('fix checkout', [])).toBe('fix checkout')
    expect(handoverName('fix checkout', ['fix checkout'])).toBe('fix checkout (2)')
    expect(handoverName('fix checkout', ['fix checkout', 'fix checkout (2)'])).toBe('fix checkout (3)')
    for (const n of ['-n --settings /x', '$(rm)', '', '   ', 'émoji 🎉 name', 'x'.repeat(300)]) expect(handoverName(n, [])).toMatch(CLONE_NAME)
    expect(handoverName('$(rm)', [])).not.toContain('$')
  })

  it('the first message is MasterDeck’s own words around checked values', () => {
    const m = handoverFirstMessage({ from: 'Dana\u001b[0m', folder: '/work/web', branch: '42-fix', pushed: false, dirty: 1 })
    expect(m.startsWith('[MasterDeck] ')).toBe(true)
    expect(m).toContain('Dana[0m')
    expect(m).not.toContain('\u001b')
    expect(m).toContain('/work/web')
    expect(m).toContain('42-fix (not pushed')
    expect(m).toContain('1 uncommitted file did not travel')
    expect(handoverFirstMessage({ from: '', folder: '/w', branch: null, pushed: null, dirty: 0 })).toContain('a teammate')
  })

  it('warns about what does not travel', () => {
    expect(sendWarnings({ branch: 'b', pushed: true, dirty: 0 })).toHaveLength(1)
    const w = sendWarnings({ branch: 'b', pushed: false, dirty: 2 })
    expect(w).toHaveLength(3)
    expect(w[1]).toContain('2 uncommitted files do not travel')
    expect(w[2]).toContain('Branch b')
  })
})

describe('a ticket link that moved away', () => {
  it('is dropped with its branch entry, unless another session is on that branch', () => {
    const at = new Date(0)
    let f = withLink(emptyLinks(), 's1', { repo: null, number: 42 }, 't', 'acme/web@42-fix', at)
    f = withLink(f, 's2', { repo: 'acme/api', number: 7 }, 't', 'acme/api@7-x', at)
    const g = withoutLink(f, 's1')
    expect(Object.keys(g.sessions)).toEqual(['s2'])
    expect(g.branches).toEqual({ 'acme/api@7-x': 'acme/api#7' })
    expect(withoutLink(g, 'nope')).toBe(g)
    const shared = withLink(f, 's3', { repo: null, number: 42 }, 't', 'acme/web@42-fix', at)
    expect(withoutLink(shared, 's1').branches['acme/web@42-fix']).toBe(42)
  })
})
