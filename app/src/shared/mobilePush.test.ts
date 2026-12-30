import { describe, expect, it } from 'vitest'
import { cleanPhones, isPhoneId, mobileNote, type MobileNoteIn } from './mobilePush'
import { DesktopMsg } from './remote'

const perm = { title: 'Bash command', lines: ['npm test'], reason: null, question: 'Do you want to proceed?', options: ['Yes', "Yes, and don't ask again", 'No'], selected: 0 }
const item = (kind: string, detail: object = { type: 'none' }) => ({ id: 'i1', kind, detail }) as never
const base: MobileNoteIn = { id: 'n1', type: 'session-input', title: 'api-42 asks to run a command', body: 'Bash: npm test', sessionKey: 'k1' }

describe('mobileNote', () => {
  it('is a message the server takes', () => {
    const m = mobileNote({ ...base, item: item('menu'), permission: perm as never, badge: 3, url: 'https://github.com/acme/web/pull/7' })!
    expect(DesktopMsg.safeParse(m).success).toBe(true)
    expect(m).toMatchObject({ t: 'notify', id: 'n1', type: 'session-input', itemId: 'i1', sessionKey: 'k1', badge: 3, url: 'https://github.com/acme/web/pull/7' })
    // Allow is the first option, Deny the last, and the question is what inbox.act compares.
    expect(m.permission).toEqual({ question: 'permission:Bash command\nnpm test\nDo you want to proceed?', allow: 0, deny: 2 })
  })

  it('stays on the Mac: meetings, updates, and API items (the server tells of those)', () => {
    expect(mobileNote({ ...base, type: 'meeting' })).toBeNull()
    expect(mobileNote({ ...base, type: 'update' })).toBeNull()
    expect(mobileNote({ ...base, type: 'needs-you', item: item('meeting') })).toBeNull()
    expect(mobileNote({ ...base, type: 'needs-you', item: item('external') })).toBeNull()
    expect(mobileNote({ ...base, type: 'needs-you', item: item('notice', { type: 'notice', notify: 'meeting' }) })).toBeNull()
    expect(mobileNote({ ...base, title: ' \n ' })).toBeNull()
  })

  it('cuts what is too long and drops what the wire refuses', () => {
    const m = mobileNote({ ...base, title: `a\u001b[1m${'x'.repeat(400)}`, body: 'y'.repeat(5000), url: 'http://insecure.test', badge: 5000 })!
    expect(DesktopMsg.safeParse(m).success).toBe(true)
    expect(m.title).toHaveLength(200)
    expect(m.title.startsWith('a [1m')).toBe(true)
    expect(m.body).toHaveLength(1000)
    expect(m.url).toBeUndefined()
    expect(m.badge).toBe(999)
  })

  it('no buttons without an item, for a question too long to carry, or with one option', () => {
    expect(mobileNote({ ...base, permission: perm as never })!.permission).toBeUndefined()
    expect(mobileNote({ ...base, item: item('menu'), permission: { ...perm, lines: ['z'.repeat(2000)] } as never })!.permission).toBeUndefined()
    expect(mobileNote({ ...base, item: item('menu'), permission: { ...perm, options: ['OK'] } as never })!.permission).toBeUndefined()
    // The note itself still goes.
    expect(mobileNote({ ...base, item: item('menu'), permission: { ...perm, options: ['OK'] } as never })).not.toBeNull()
    // A menu read off the screen whose choices are not Yes … No gets no buttons: which is Allow would be a guess.
    expect(mobileNote({ ...base, item: item('menu'), permission: { ...perm, options: ['Keep going', 'Start over', 'Stop'] } as never })!.permission).toBeUndefined()
    expect(mobileNote({ ...base, item: item('menu'), permission: { ...perm, options: ['No', 'Yes'] } as never })!.permission).toBeUndefined()
    expect(mobileNote({ ...base, item: item('menu'), permission: { ...perm, options: ['Yes', 'Yes, and don’t ask again', 'No, and tell Claude what to do differently'] } as never })!.permission).toMatchObject({ allow: 0, deny: 2 })
    // An id the server would refuse goes without, and so do the buttons: the note itself still goes.
    const long = mobileNote({ ...base, item: { id: 'x'.repeat(101), kind: 'menu', detail: { type: 'none' } } as never, permission: perm as never })!
    expect(long.itemId).toBeUndefined()
    expect(long.permission).toBeUndefined()
  })
})

describe('cleanPhones', () => {
  it('keeps well-formed rows only', () => {
    expect(cleanPhones([{ id: 'a1b2c3d4-0000', name: 'Pixel\n9', platform: 'android', createdAt: 5, lastUsedAt: null }, { id: '../x', name: 'bad' }, null, { id: 'abcdefgh', platform: 'watch' }])).toEqual([
      { id: 'a1b2c3d4-0000', name: 'Pixel 9', platform: 'android', createdAt: 5, lastUsedAt: null },
      { id: 'abcdefgh', name: 'Phone', platform: 'other', createdAt: null, lastUsedAt: null },
    ])
    expect(cleanPhones('nope')).toEqual([])
    expect(isPhoneId('a/b')).toBe(false)
  })
})
