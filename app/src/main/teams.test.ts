import { describe, it, expect, vi } from 'vitest'
import { PRESENCE_CACHE_MS } from '@shared/teamPresence'
import { TeamClient, cleanPresence } from './teams'

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function client(reply: (url: string, init: RequestInit) => Response | Promise<Response>, token: string | null = 'tok') {
  const calls: { url: string; init: RequestInit }[] = []
  let now = 1_000_000
  const c = new TeamClient({
    base: 'https://api.acme.test',
    token: () => token,
    now: () => now,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return reply(url, init)
    }) as unknown as typeof fetch,
  })
  return { c, calls, tick: (ms: number) => (now += ms) }
}

describe('TeamClient', () => {
  it('signed out: asks nothing', async () => {
    const { c, calls } = client(() => answer(200, {}), null)
    expect(await c.list()).toEqual({ ok: false, message: 'Sign in to MasterDeck to use teams.' })
    expect(await c.presence([{ repo: 'acme/web', number: 1 }])).toMatchObject({ ok: false })
    expect(calls).toEqual([])
  })
  it('sends the device token and only fixed calls', async () => {
    const { c, calls } = client((url) => (url.endsWith('/v1/teams') ? answer(200, { teams: [{ id: 't1', name: 'acme web', role: 'admin', sharePresence: true, members: 2 }] }) : answer(200, { ok: true })))
    expect(await c.list()).toEqual({ ok: true, teams: [{ id: 't1', name: 'acme web', role: 'admin', sharePresence: true, members: 2 }] })
    expect(calls[0].url).toBe('https://api.acme.test/v1/teams')
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer tok')
    expect(await c.act({ op: 'share', team: 't1', on: false })).toEqual({ ok: true })
    expect(calls[1]).toMatchObject({ url: 'https://api.acme.test/v1/teams/t1/me', init: { method: 'PATCH', body: '{"sharePresence":false}' } })
    expect(await c.act({ op: 'delete', team: '../devices/self' })).toMatchObject({ ok: false })
    expect(await c.get('../x')).toMatchObject({ ok: false })
    expect(calls).toHaveLength(2)
  })
  it('turns the server\'s refusals into a sentence, and an older server into "not available"', async () => {
    const a = client(() => answer(409, { error: 'a team needs an admin: make someone else an admin first' }))
    expect(await a.c.act({ op: 'role', team: 't1', user: 'u1', role: 'member' })).toEqual({ ok: false, message: 'A team needs an admin: make someone else an admin first.' })
    const b = client(() => answer(404, { error: 'not found' }))
    expect(await b.c.list()).toEqual({ ok: false, message: 'Teams are not available on this server yet.' })
    const d = client(() => {
      throw new Error('offline')
    })
    expect(await d.c.list()).toEqual({ ok: false, message: 'Could not reach MasterDeck’s server.' })
    const e = client(() => new Response('<html>', { status: 502 }))
    expect(await e.c.list()).toEqual({ ok: false, message: 'The server answered 502.' })
  })
  it('a presence read is cleaned, kept for a while and shared while in flight', async () => {
    const entry = { teamId: 't1', team: 'acme web', userId: 'u1', name: 'Dana\u0007 Cruz', login: 'dana-acme', repo: 'Acme/Web', number: 42, state: 'working', at: 60_000, sessionName: 'never shown' }
    const reply = vi.fn(() => answer(200, { entries: [entry, { repo: 'acme/web', number: 1, state: 'thinking' }] }))
    const { c, calls, tick } = client(reply)
    const tickets = [{ repo: 'acme/web', number: 42 }, { repo: 'Acme/Web', number: 42 }]
    const [one, two] = await Promise.all([c.presence(tickets), c.presence(tickets)])
    expect(one).toEqual({ ok: true, entries: [{ teamId: 't1', team: 'acme web', userId: 'u1', name: 'Dana Cruz', login: 'dana-acme', repo: 'acme/web', number: 42, state: 'working', at: 60_000 }] })
    expect(two).toEqual(one)
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ tickets: [{ repo: 'acme/web', number: 42 }] })
    tick(PRESENCE_CACHE_MS - 1)
    await c.presence(tickets)
    expect(calls).toHaveLength(1)
    tick(1)
    await c.presence(tickets)
    expect(calls).toHaveLength(2)
    // A change to a team, or another account: the kept answer goes.
    await c.act({ op: 'share', team: 't1', on: true })
    await c.presence(tickets)
    expect(calls).toHaveLength(4)
    c.forget()
    await c.presence(tickets)
    expect(calls).toHaveLength(5)
    expect(await c.presence([])).toEqual({ ok: true, entries: [] })
    expect(calls).toHaveLength(5)
  })
  it('a read that started before forget() is not shown or kept', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const { c, calls } = client(async () => {
      await gate
      return answer(200, { entries: [{ teamId: 't1', team: 'a', userId: 'u1', name: 'Dana', login: null, repo: 'acme/web', number: 42, state: 'idle', at: 0 }] })
    })
    const early = c.presence([{ repo: 'acme/web', number: 42 }])
    c.forget() // signed out
    release()
    expect(await early).toMatchObject({ ok: false }) // the Board keeps what it shows and asks again
    await c.presence([{ repo: 'acme/web', number: 42 }])
    expect(calls).toHaveLength(2)
  })
  it('a list or a team the window could not draw is cleaned', async () => {
    const { c } = client((url) =>
      url.endsWith('/v1/teams')
        ? answer(200, { teams: [{ id: 't1' }, { id: '../x', name: 'bad' }, null] })
        : answer(200, { id: 't1', name: 'acme web', role: 'admin', members: [{ userId: 'u1' }, { name: 'no id' }], invites: [{ id: 'i1', email: 'x@acme.test' }] }),
    )
    expect(await c.list()).toEqual({ ok: true, teams: [{ id: 't1', name: 'Team', role: 'member', sharePresence: false, members: 1 }] })
    expect(await c.get('t1')).toEqual({
      ok: true,
      team: { id: 't1', name: 'acme web', role: 'admin', members: [{ userId: 'u1', name: '', email: '', role: 'member', joinedAt: 0 }], invites: [{ id: 'i1', email: 'x@acme.test', role: 'member', createdAt: 0, expiresAt: 0 }] },
    })
  })
  it('cleanPresence keeps the known fields only', () => {
    expect(cleanPresence('x')).toEqual([])
    expect(Object.keys(cleanPresence([{ repo: 'acme/web', number: 1, state: 'idle', cwd: '/secret' }])[0]).sort()).toEqual(['at', 'login', 'name', 'number', 'repo', 'state', 'team', 'teamId', 'userId'])
  })
})
