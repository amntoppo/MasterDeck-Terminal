import { describe, expect, it } from 'vitest'
import { randomShareKey, shareMacHandshake, shareViewerHandshake } from './e2e'
import { cleanDetails, parseShareLink, shareDetails, shareEnds, shareLink, shareTtl, watching } from './shareWire'
import type { Session } from './types'

const ID = 'abcdefghijklmnopqrstuv'
const s = (over: Partial<Session> = {}): Session => ({ key: 'k1', sessionId: 'sid', name: 'fix login', kind: 'background', bgId: 'k1', pid: 1, cwd: '/Users/someone/work/acme/api', state: 'working', rawState: 'working', startedAt: 1, issue: 12, issueRepo: null, account: 'octo', ...over })

describe('share links', () => {
  it('the key is in the fragment and round-trips', () => {
    const key = randomShareKey()
    const link = shareLink('https://app.masterdeck.dev/', ID, key)
    expect(link).toBe(`https://app.masterdeck.dev/share/${ID}#${key}`)
    const u = new URL(link)
    expect(u.search).toBe('')
    expect(parseShareLink(u.pathname, u.hash)).toEqual({ id: ID, key })
  })
  it('tells a share page with a damaged link from a page that is not one', () => {
    expect(parseShareLink('/', '')).toBeNull()
    expect(parseShareLink('/shared', '#x')).toBeNull()
    expect(parseShareLink('/share', '')).toBe('bad')
    expect(parseShareLink(`/share/${ID}`, '')).toBe('bad')
    expect(parseShareLink(`/share/${ID}`, '#short')).toBe('bad')
    expect(parseShareLink('/share/not-an-id', `#${randomShareKey()}`)).toBe('bad')
    expect(parseShareLink('/share/../x', `#${randomShareKey()}`)).toBeNull()
  })
  it('lifetimes: the three offered, anything else the default', () => {
    expect([3600, 86_400, 604_800].map(shareTtl)).toEqual([3600, 86_400, 604_800])
    expect([0, 60, 9e9, '3600', null].map(shareTtl)).toEqual([86_400, 86_400, 86_400, 86_400, 86_400])
  })
  it('words for the owner', () => {
    expect([watching(0), watching(1), watching(3)]).toEqual(['Nobody watching', '1 watching', '3 watching'])
    expect([shareEnds(0, 1), shareEnds(30 * 60_000, 0), shareEnds(23 * 3_600_000, 0), shareEnds(7 * 86_400_000, 0)]).toEqual(['ended', 'ends in 30 min', 'ends in 23 h', 'ends in 7 days'])
  })
})

describe('what a viewer is told', () => {
  const state = {
    issues: [{ number: 12, repo: null, title: 'Login fails\u0007 on Safari', url: 'x', status: null, currentSprint: true, assignedToMe: true }],
    prs: [{ url: 'https://github.com/acme/api/pull/40', title: 'Fix the login' }],
    sessionPrs: { k1: ['https://github.com/acme/api/pull/40', 'https://example.com/acme/api/pull/41', 'not a url'] },
  } as never
  it('name, state, ticket and PRs, and nothing else of the session', () => {
    const d = shareDetails(s(), state, 'acme/api')
    expect(d).toEqual({
      name: 'fix login', state: 'working',
      ticket: { repo: 'acme/api', number: 12, title: 'Login fails on Safari', url: 'https://github.com/acme/api/issues/12' },
      prs: [{ url: 'https://github.com/acme/api/pull/40', repo: 'acme/api', number: 40, title: 'Fix the login' }],
    })
    const json = JSON.stringify(d)
    for (const priv of ['/Users/someone', 'octo', 'sid', 'k1']) expect(json).not.toContain(priv)
  })
  it('no ticket, no ticket line', () => {
    expect(shareDetails(s({ issue: null }), state, 'acme/api').ticket).toBeUndefined()
  })
  it('the viewer page draws only what passes its own check', () => {
    expect(cleanDetails(null)).toEqual({ name: 'Session', state: '', prs: [] })
    expect(cleanDetails({ name: 'x'.repeat(500), state: 'idle', ticket: { repo: 'a/b', number: 1, url: 'javascript:1' }, prs: [{ url: 'https://github.com/a/b/pull/2', title: 7 }, { url: 'https://github.com.evil.dev/a/b/pull/2' }], extra: 'no' })).toEqual({
      name: 'x'.repeat(120), state: 'idle', ticket: { repo: 'a/b', number: 1, url: 'https://github.com/a/b/issues/1' }, prs: [{ url: 'https://github.com/a/b/pull/2', repo: 'a/b', number: 2 }],
    })
  })
})

describe('the share handshake', () => {
  it('both ends with the link’s key get a channel that carries messages both ways', async () => {
    const key = randomShareKey()
    const v = await shareViewerHandshake(key, ID)
    const m = await shareMacHandshake(key, ID, v.hs1)
    const { hs3, channel } = await v.finish(m.hs2)
    const mac = await m.confirm(hs3)
    expect(await channel.open(await mac.seal({ k: 'data', d: 'hi' }))).toEqual({ k: 'data', d: 'hi' })
    expect(await mac.open(await channel.seal({ k: 'resync' }))).toEqual({ k: 'resync' })
  })
  it('another key, or the same key for another link, completes nothing', async () => {
    const key = randomShareKey()
    const v = await shareViewerHandshake(randomShareKey(), ID)
    await expect(v.finish((await shareMacHandshake(key, ID, v.hs1)).hs2)).rejects.toThrow()
    const v2 = await shareViewerHandshake(key, 'zzzzzzzzzzzzzzzzzzzzzz')
    await expect(v2.finish((await shareMacHandshake(key, ID, v2.hs1)).hs2)).rejects.toThrow()
  })
  it('the Mac does not open a channel for a viewer whose tag is wrong', async () => {
    const key = randomShareKey()
    const v = await shareViewerHandshake(key, ID)
    const m = await shareMacHandshake(key, ID, v.hs1)
    await expect(m.confirm({ k: 'hs3', tag: 'AAAA' })).rejects.toThrow()
    await expect(shareMacHandshake(key, ID, { k: 'hs1', e: 'nope', n: 'x' })).rejects.toThrow()
  })
  it('two connections of one link never share keys', async () => {
    const key = randomShareKey()
    const a = await shareViewerHandshake(key, ID), b = await shareViewerHandshake(key, ID)
    const ma = await shareMacHandshake(key, ID, a.hs1), mb = await shareMacHandshake(key, ID, b.hs1)
    const ca = (await a.finish(ma.hs2)).channel
    const macB = await mb.confirm((await b.finish(mb.hs2)).hs3)
    await expect(ca.open(await macB.seal({ k: 'data', d: 'x' }))).rejects.toThrow()
  })
})
