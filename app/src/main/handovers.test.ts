import { describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HandoverDevice, HandoverIncoming, HandoverOutgoing, HandoverState } from '@shared/remote'
import type { Session } from '@shared/types'
import { Handovers, cleanIncoming, type HandoverDeps } from './handovers'

const SID = '35036662-dad1-4dcf-a80e-d791da55ca72'
const TRANSCRIPT = '{"type":"user","message":{"content":"the code word is PELICAN-42"}}\n{"type":"assistant","requestedModel":"claude-haiku-5-5","message":{"model":"claude-haiku-5-5"}}\n'
const session = (key: string, over: Partial<Session> = {}): Session => ({
  key, sessionId: SID, name: 'fix checkout', kind: 'background', bgId: key, pid: 1, cwd: '/work/web', state: 'idle', rawState: 'idle', startedAt: 1, issue: null, ...over,
})

/** The server, as far as two Macs see it: stores sealed things and says who may have them. */
function server() {
  const keys = new Map<string, HandoverDevice>() // by user
  const rows = new Map<string, { id: string; from: string; to: string; card: string; wraps: { deviceId: string; e: string; w: string }[]; size: number; blob?: Uint8Array; state: HandoverState; expiresAt: number }>()
  let n = 0
  const seenByServer: string[] = []
  const client = (user: string, name: string): HandoverDeps['client'] => ({
    registerKey: async (publicKey) => (keys.set(user, { deviceId: `mac-${user}`, name: `${name}'s Mac`, publicKey }), { ok: true }),
    devices: async (_team, userId) => ({ ok: true, devices: keys.has(userId) ? [keys.get(userId)!] : [] }),
    create: async (input) => {
      const id = `handover${String(++n).padStart(14, '0')}`
      seenByServer.push(JSON.stringify(input))
      rows.set(id, { id, from: user, to: input.to, card: input.card, wraps: input.wraps, size: input.size, state: 'offered', expiresAt: 9e15 })
      return { ok: true, id, expiresAt: 9e15 }
    },
    upload: async (id, blob) => {
      const r = rows.get(id)
      if (!r || r.from !== user || blob.length !== r.size) return { ok: false, message: 'The offer is gone.' }
      r.blob = blob
      seenByServer.push(Buffer.from(blob).toString('latin1'))
      return { ok: true }
    },
    list: async () => {
      const incoming: HandoverIncoming[] = [...rows.values()]
        .filter((r) => r.to === user && r.state === 'offered' && r.blob)
        .map((r) => ({ id: r.id, from: { userId: r.from, name: r.from, email: `${r.from}@acme.test` }, team: { id: 't1', name: 'acme web' }, card: r.card, wrap: r.wraps.find((w) => w.deviceId === `mac-${user}`) ?? null, size: r.size, createdAt: 1, expiresAt: r.expiresAt }))
      const outgoing: HandoverOutgoing[] = [...rows.values()].filter((r) => r.from === user).map((r) => ({ id: r.id, to: { userId: r.to, name: r.to }, state: r.state, size: r.size, createdAt: 1, expiresAt: r.expiresAt, endedAt: null }))
      return { ok: true, incoming, outgoing }
    },
    download: async (id) => {
      const r = rows.get(id)
      return r && r.to === user && r.state === 'offered' && r.blob ? { ok: true, blob: r.blob } : { ok: false, message: 'That hand-over is no longer offered.' }
    },
    accept: async (id) => move(id, user, 'to', 'accepted'),
    decline: async (id) => move(id, user, 'to', 'declined'),
    cancel: async (id) => move(id, user, 'from', 'cancelled'),
  })
  const move = (id: string, user: string, side: 'to' | 'from', state: HandoverState) => {
    const r = rows.get(id)
    if (!r || r[side] !== user || r.state !== 'offered') return { ok: false as const, message: 'That hand-over is no longer offered.', gone: true }
    r.state = state
    delete r.blob
    return { ok: true as const }
  }
  return { client, rows, seenByServer }
}

function mac(srv: ReturnType<typeof server>, user: string, over: Partial<HandoverDeps> = {}) {
  const home = mkdtempSync(join(tmpdir(), `md-ho-${user}-`))
  const projects = join(home, 'projects')
  const transcript = join(home, 'orig.jsonl')
  writeFileSync(transcript, TRANSCRIPT)
  const calls: string[] = []
  const notes: string[] = []
  let sessions: Session[] = [session('aaaa1111', { cwd: home })]
  const h = new Handovers({
    file: join(home, 'handovers.json'),
    keyFile: join(home, 'handover-key.json'),
    client: srv.client(user, user),
    account: () => ({ userId: user }),
    sessions: () => sessions,
    transcriptOf: () => transcript,
    ticketOf: () => ({ repo: 'acme/web', number: 42 }),
    git: async (_cwd, args) => (args[0] === 'rev-parse' ? 'a'.repeat(40) + '\n' : args[0] === 'symbolic-ref' ? '42-fix\n' : args[0] === 'remote' ? 'git@github.com:acme/web.git\n' : args[0] === 'branch' ? '  origin/42-fix\n' : ' M a.ts\n?? b.ts\n'),
    projectsDir: projects,
    trusted: async () => true,
    start: async (o) => {
      calls.push(`start ${o.cwd} ${o.sessionId} ${o.name} ${o.model}`)
      // The conversation must be where Claude Code looks for it when the session starts.
      calls.push(`file ${existsSync(join(projects, o.cwd.replace(/[^A-Za-z0-9]/g, '-'), `${o.sessionId}.jsonl`))}`)
      calls.push(`prompt ${o.prompt.slice(0, 12)}`)
      return { ok: true, bgId: 'bbbb2222' }
    },
    stop: async (bg) => (calls.push(`stop ${bg}`), { ok: true, message: 'stopped' }),
    unlink: (sid) => void calls.push(`unlink ${sid}`),
    link: async (t, sid, cwd) => (calls.push(`link ${t.repo}#${t.number} ${sid} ${cwd}`), { ok: true, message: '' }),
    assignMe: async (t) => (calls.push(`assign ${t.repo}#${t.number}`), { ok: true, message: '' }),
    notify: (title) => void notes.push(title),
    onChange: () => undefined,
    ...over,
  })
  return { h, home, projects, calls, notes, setSessions: (s: Session[]) => (sessions = s) }
}
const TARGET = { teamId: 't1', userId: 'sam', name: 'Sam' }

describe('Handovers', () => {
  it('end to end: offered, accepted in a picked folder, ticket moved, and only then the original stopped', async () => {
    const srv = server()
    const dana = mac(srv, 'dana'), sam = mac(srv, 'sam')
    await sam.h.sync() // Sam's Mac registers its key
    const folder = mkdtempSync(join(tmpdir(), 'md-ho-folder-'))

    expect(await dana.h.preview('aaaa1111')).toMatchObject({ ok: true, branch: '42-fix', pushed: true, dirty: 2, ticket: { repo: 'acme/web', number: 42 } })
    const offered = await dana.h.offer('aaaa1111', TARGET)
    expect(offered.ok).toBe(true)
    expect(dana.h.views().outgoing).toMatchObject([{ to: 'Sam', name: 'fix checkout', state: 'offered', sessionKey: 'aaaa1111' }])
    // The server was given nothing it can read: not the conversation, not the session's name, not the ticket.
    const seen = srv.seenByServer.join('\n')
    for (const secret of ['PELICAN', 'fix checkout', 'acme/web', '42-fix', SID]) expect(seen).not.toContain(secret)
    // Nothing happened to the original, and nothing started at Sam's.
    expect(dana.calls).toEqual([])

    await sam.h.sync()
    expect(sam.notes).toEqual(['dana wants to hand a session over to you'])
    const inc = sam.h.views().incoming
    expect(inc).toMatchObject([{ from: 'dana', team: 'acme web', card: { name: 'fix checkout', ticket: { repo: 'acme/web', number: 42 }, branch: '42-fix', pushed: true, dirty: 2 } }])
    expect(sam.calls).toEqual([])
    await sam.h.sync()
    expect(sam.notes).toHaveLength(1) // told once

    const r = await sam.h.accept(inc[0].id, folder)
    expect(r).toEqual({ ok: true, name: 'fix checkout (2)' }) // Sam has a session of that name already
    expect(sam.calls).toEqual([`start ${folder} ${SID} fix checkout (2) claude-haiku-5-5`, 'file true', 'prompt [MasterDeck]'])
    const imported = join(sam.projects, folder.replace(/[^A-Za-z0-9]/g, '-'), `${SID}.jsonl`)
    expect(readFileSync(imported, 'utf8')).toBe(TRANSCRIPT)
    expect(statSync(imported).mode & 0o077).toBe(0)
    expect(srv.rows.get(inc[0].id)).toMatchObject({ state: 'accepted' })
    expect(srv.rows.get(inc[0].id)!.blob).toBeUndefined()
    expect(sam.h.views().incoming).toEqual([])

    // The new session is listed under its own id: the ticket is linked and assigned, the imported file goes.
    sam.h.onSessions([session('bbbb2222', { sessionId: SID })]) // still the imported id: not yet
    expect(existsSync(imported)).toBe(true)
    const NEW = '11111111-2222-3333-4444-555555555555'
    sam.h.onSessions([session('bbbb2222', { sessionId: NEW, cwd: folder })])
    await new Promise((res) => setTimeout(res, 5))
    expect(sam.calls.slice(3)).toEqual([`link acme/web#42 ${NEW} ${folder}`, 'assign acme/web#42'])
    expect(existsSync(imported)).toBe(false)

    // Dana's Mac hears of it: now the original is stopped and its link dropped, once.
    await dana.h.sync()
    expect(dana.calls).toEqual(['stop aaaa1111', `unlink ${SID}`])
    expect(dana.notes).toEqual(['Sam took over fix checkout'])
    expect(dana.h.views().outgoing[0]).toMatchObject({ state: 'accepted', note: 'The session here was stopped.' })
    await dana.h.sync()
    expect(dana.calls).toHaveLength(2)
    // Neither Mac's file holds a key or the conversation.
    for (const m of [dana, sam]) expect(readFileSync(join(m.home, 'handovers.json'), 'utf8')).not.toMatch(/PELICAN|privateKey/)
    expect(statSync(join(sam.home, 'handover-key.json')).mode & 0o077).toBe(0)
  })

  it('declined, cancelled or never picked up: the original is never touched', async () => {
    const srv = server()
    const dana = mac(srv, 'dana'), sam = mac(srv, 'sam')
    await sam.h.sync()
    await dana.h.offer('aaaa1111', TARGET)
    expect(await dana.h.offer('aaaa1111', TARGET)).toMatchObject({ ok: false }) // one offer per session
    await sam.h.sync()
    expect(await sam.h.decline(sam.h.views().incoming[0].id)).toEqual({ ok: true })
    await dana.h.sync()
    expect(dana.notes).toEqual(['Sam declined the hand-over'])

    const second = await dana.h.offer('aaaa1111', TARGET)
    if (!second.ok) throw new Error(second.message)
    await sam.h.sync()
    expect(await dana.h.cancel(second.id)).toEqual({ ok: true })
    // Sam still has it on screen: accepting now fails and starts nothing.
    expect(await sam.h.accept(second.id, tmpdir())).toMatchObject({ ok: false })
    await sam.h.sync()
    expect(sam.h.views().incoming).toEqual([])

    const third = await dana.h.offer('aaaa1111', TARGET)
    if (!third.ok) throw new Error(third.message)
    srv.rows.get(third.id)!.state = 'expired'
    await dana.h.sync()
    expect(dana.notes.at(-1)).toBe('A hand-over was not picked up')
    expect(dana.calls).toEqual([])
    expect(sam.calls).toEqual([])
  })

  it('refuses what cannot be handed over', async () => {
    const srv = server()
    const dana = mac(srv, 'dana')
    expect(await dana.h.offer('nope', TARGET)).toMatchObject({ ok: false, message: 'That session is not in the list.' })
    expect(await dana.h.offer('aaaa1111', { teamId: 't1', userId: 'dana' })).toMatchObject({ ok: false, message: 'That is you.' })
    expect(await dana.h.offer('aaaa1111', { teamId: '../x', userId: 'sam' })).toMatchObject({ ok: false })
    // Sam has no Mac that can take one.
    expect((await dana.h.offer('aaaa1111', TARGET) as { message: string }).message).toContain('has no Mac that can take a hand-over yet')
    dana.setSessions([session('aaaa1111', { state: 'needs-input' })])
    expect(await dana.h.offer('aaaa1111', TARGET)).toMatchObject({ ok: false })
    expect(mac(srv, 'x', { account: () => null }).h.views()).toEqual({ incoming: [], outgoing: [] })
    expect(srv.rows.size).toBe(0)
  })

  it('accept: a start that fails leaves no file and the offer open; a bad folder, an untrusted one and a second copy are refused', async () => {
    const srv = server()
    const dana = mac(srv, 'dana')
    let fail = true
    const sam = mac(srv, 'sam', { start: async () => (fail ? { ok: false, message: 'Workspace not trusted' } : { ok: true, bgId: null }), trusted: async (f) => !f.includes('untrusted') })
    await sam.h.sync()
    await dana.h.offer('aaaa1111', TARGET)
    await sam.h.sync()
    const id = sam.h.views().incoming[0].id
    const folder = mkdtempSync(join(tmpdir(), 'md-ho-f-'))
    expect(await sam.h.accept(id, 'relative/path')).toMatchObject({ ok: false, message: 'Pick a folder.' })
    expect(await sam.h.accept(id, join(folder, 'missing'))).toMatchObject({ ok: false, message: 'That folder does not exist.' })
    const untrusted = join(folder, 'untrusted')
    mkdirSync(untrusted)
    expect((await sam.h.accept(id, untrusted) as { message: string }).message).toContain('does not trust that folder')
    expect(await sam.h.accept(id, folder)).toEqual({ ok: false, message: 'Workspace not trusted' })
    const dir = join(sam.projects, folder.replace(/[^A-Za-z0-9]/g, '-'))
    expect(readdirSync(dir)).toEqual([])
    expect(srv.rows.get(id)!.state).toBe('offered')
    // The same conversation already in that folder: never written over.
    writeFileSync(join(dir, `${SID}.jsonl`), 'mine')
    expect((await sam.h.accept(id, folder) as { message: string }).message).toContain('already in this folder')
    expect(readFileSync(join(dir, `${SID}.jsonl`), 'utf8')).toBe('mine')
    fail = false
    const other = mkdtempSync(join(tmpdir(), 'md-ho-g-'))
    expect(await sam.h.accept(id, other)).toMatchObject({ ok: true })
    await dana.h.sync()
    expect(dana.calls).toEqual(['stop aaaa1111', `unlink ${SID}`])
  })

  it('a package that is not what it says is refused and nothing is written', async () => {
    const srv = server()
    const dana = mac(srv, 'dana'), sam = mac(srv, 'sam')
    await sam.h.sync()
    await dana.h.offer('aaaa1111', TARGET)
    await sam.h.sync()
    const id = sam.h.views().incoming[0].id
    const blob = srv.rows.get(id)!.blob!
    blob[blob.length - 5] ^= 1
    expect((await sam.h.accept(id, tmpdir()) as { message: string }).message).toContain('could not be opened')
    expect(sam.calls).toEqual([])
    expect(existsSync(sam.projects)).toBe(false)
  })

  it('an offer made before this Mac had a key is listed as one it cannot open', async () => {
    const srv = server()
    const dana = mac(srv, 'dana'), sam = mac(srv, 'sam')
    await sam.h.sync()
    await dana.h.offer('aaaa1111', TARGET)
    for (const r of srv.rows.values()) r.wraps = []
    await sam.h.sync()
    const inc = sam.h.views().incoming
    expect(inc).toMatchObject([{ card: null }])
    expect((await sam.h.accept(inc[0].id, tmpdir()) as { message: string }).message).toContain('cannot open it')
  })

  it('what the server sends about an offer is taken field by field', () => {
    expect(cleanIncoming(null)).toBeNull()
    expect(cleanIncoming({ id: 'x', card: 'a' })).toBeNull()
    const c = cleanIncoming({ id: 'a'.repeat(22), card: 'abc', from: { name: 'Da\u001bna', email: 5 }, team: null, wrap: { e: 'bad', w: 'x' }, size: 'big', createdAt: NaN, extra: 1 })
    expect(c).toEqual({ id: 'a'.repeat(22), from: { userId: '', name: 'Dana', email: '' }, team: { id: '', name: 'Team' }, card: 'abc', wrap: null, size: 0, createdAt: 0, expiresAt: 0 })
  })
})
