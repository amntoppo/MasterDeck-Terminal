import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ShareClient } from './shares'
import { ShareStore, type ShareRecord } from './shareStore'

const file = () => join(mkdtempSync(join(tmpdir(), 'md-shares-')), 'shares.json')
const rec = (id: string, over: Partial<ShareRecord> = {}): ShareRecord => ({ id, key: 'k'.repeat(43), sessionKey: 's1', name: 'fix', createdAt: 1, expiresAt: 1000, ...over })

describe('ShareStore', () => {
  it('keeps links across a restart, in a file only this user reads', () => {
    const f = file()
    new ShareStore(f).add('u1', rec('a'))
    expect(new ShareStore(f).open('u1', 10)).toEqual([rec('a')])
    if (process.platform !== 'win32') expect(statSync(f).mode & 0o777).toBe(0o600)
  })
  it('an expired or revoked link opens nothing; a revoked one waits until the server is told', () => {
    const f = file(), s = new ShareStore(f)
    s.add('u1', rec('a'))
    s.add('u1', rec('b', { expiresAt: 50 }))
    expect(s.open('u1', 60).map((r) => r.id)).toEqual(['a'])
    expect(s.get('u1', 'b', 60)).toBeNull()
    s.revoke('a')
    expect(s.open('u1', 60)).toEqual([])
    expect(new ShareStore(f).untold('u1')).toEqual(['a'])
    s.told('a')
    expect(s.untold('u1')).toEqual([])
    expect(s.prune(60)).toEqual(['b'])
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ shares: [] })
  })
  it('another account’s links are dropped when read, and a damaged file is an empty list', () => {
    const f = file(), s = new ShareStore(f)
    s.add('u1', rec('a'))
    expect(s.open('u2', 10)).toEqual([])
    expect(new ShareStore(f).open('u1', 10)).toEqual([])
    writeFileSync(f, '{"shares":[{"id":7},null,"x"]}')
    expect(new ShareStore(f).open('u1', 10)).toEqual([])
    writeFileSync(f, 'not json')
    expect(new ShareStore(f).open('u1', 10)).toEqual([])
  })
})

describe('ShareClient', () => {
  const ID = 'abcdefghijklmnopqrstuv'
  const client = (answer: (url: string, init: RequestInit) => { status: number; body?: unknown }, token: string | null = 'tok') => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      const a = answer(url, init)
      return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status })
    })
    return { c: new ShareClient({ base: 'https://api.test', token: () => token, fetch: fetch as never }), calls }
  }
  it('asks for a link with a lifetime and nothing else, as this Mac', async () => {
    const { c, calls } = client(() => ({ status: 201, body: { id: ID, createdAt: 5, expiresAt: 9 } }))
    expect(await c.create(3600)).toEqual({ ok: true, id: ID, createdAt: 5, expiresAt: 9 })
    expect(calls[0].url).toBe('https://api.test/v1/shares')
    expect(calls[0].init.body).toBe('{"ttl":3600}')
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer tok')
  })
  it('says why a link was not made', async () => {
    expect(await client(() => ({ status: 201, body: { id: 'short' } })).c.create(60)).toMatchObject({ ok: false })
    expect(await client(() => ({ status: 409 })).c.create(60)).toEqual({ ok: false, message: 'You have the most links allowed. Revoke one first.' })
    expect(await client(() => ({ status: 404 })).c.create(60)).toEqual({ ok: false, message: 'Sharing is not available on this server yet.' })
    expect(await client(() => ({ status: 201 }), null).c.create(60)).toEqual({ ok: false, message: 'Sign in to MasterDeck to share a session.' })
    const down = new ShareClient({ base: 'https://api.test', token: () => 't', fetch: (async () => { throw new Error('down') }) as never })
    expect(await down.create(60)).toEqual({ ok: false, message: 'Could not reach MasterDeck’s server.' })
    expect(await down.revoke(ID)).toBe(false)
  })
  it('a revoke counts as done when the server ended it or never had it', async () => {
    expect(await client(() => ({ status: 200, body: { ok: true } })).c.revoke(ID)).toBe(true)
    expect(await client(() => ({ status: 404 })).c.revoke(ID)).toBe(true)
    expect(await client(() => ({ status: 500 })).c.revoke(ID)).toBe(false)
    const { c, calls } = client(() => ({ status: 200 }))
    expect(await c.revoke('../devices/self')).toBe(true) // not an id: nothing is asked
    expect(calls).toEqual([])
    expect(await c.revokeAll()).toBe(true)
    expect(calls[0]).toMatchObject({ url: 'https://api.test/v1/shares', init: { method: 'DELETE' } })
  })
})
