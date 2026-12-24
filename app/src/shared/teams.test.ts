import { describe, it, expect } from 'vitest'
import { cleanTickets, emailError, teamNameError, teamOpConfirm, teamRequest } from './teams'

describe('teamRequest', () => {
  it('builds each call', () => {
    expect(teamRequest({ op: 'create', name: '  acme web ' })).toEqual({ method: 'POST', path: '/v1/teams', body: { name: 'acme web' } })
    expect(teamRequest({ op: 'rename', team: 't1', name: 'x' })).toEqual({ method: 'PATCH', path: '/v1/teams/t1', body: { name: 'x' } })
    expect(teamRequest({ op: 'delete', team: 't1' })).toEqual({ method: 'DELETE', path: '/v1/teams/t1' })
    expect(teamRequest({ op: 'invite', team: 't1', email: ' Dana@Acme.test ', role: 'member' })).toEqual({ method: 'POST', path: '/v1/teams/t1/invites', body: { email: 'dana@acme.test', role: 'member' } })
    expect(teamRequest({ op: 'revokeInvite', team: 't1', invite: 'i1' })).toEqual({ method: 'DELETE', path: '/v1/teams/t1/invites/i1' })
    expect(teamRequest({ op: 'share', team: 't1', on: false })).toEqual({ method: 'PATCH', path: '/v1/teams/t1/me', body: { sharePresence: false } })
    expect(teamRequest({ op: 'role', team: 't1', user: 'u1', role: 'admin' })).toEqual({ method: 'PATCH', path: '/v1/teams/t1/members/u1', body: { role: 'admin' } })
    expect(teamRequest({ op: 'remove', team: 't1', user: 'u1' })).toEqual({ method: 'DELETE', path: '/v1/teams/t1/members/u1' })
  })
  it('refuses anything that could bend a path or is not an op', () => {
    for (const bad of [null, 'x', {}, { op: 'delete', team: '../devices/self' }, { op: 'delete', team: 't1/members/u2' }, { op: 'remove', team: 't1', user: 'a?b' }, { op: 'role', team: 't1', user: 'u1', role: 'owner' },
      { op: 'invite', team: 't1', email: 'nope', role: 'member' }, { op: 'create', name: ' ' }, { op: 'create', name: 'x'.repeat(61) }, { op: 'share', team: 't1', on: 'yes' }, { op: 'drop', team: 't1' }])
      expect(teamRequest(bad), JSON.stringify(bad)).toBeNull()
  })
})

describe('inputs', () => {
  it('names and addresses', () => {
    expect(teamNameError('acme web')).toBeNull()
    expect(teamNameError('  ')).toBe('Give the team a name.')
    expect(teamNameError('a\u0007b')).toMatch(/control/)
    expect(emailError('dana@acme.test')).toBeNull()
    expect(emailError('dana@acme')).toBe('Enter an email address.')
  })
  it('asks before what cannot be undone, and says when leaving deletes the team', () => {
    expect(teamOpConfirm({ op: 'share', team: 't1', on: true }, { team: 'acme web' })).toBeNull()
    expect(teamOpConfirm({ op: 'delete', team: 't1' }, { team: 'acme web' })?.button).toBe('Delete team')
    expect(teamOpConfirm({ op: 'remove', team: 't1', user: 'u1' }, { team: 'acme web', self: true })?.button).toBe('Leave team')
    expect(teamOpConfirm({ op: 'remove', team: 't1', user: 'u1' }, { team: 'acme web', self: true, lastMember: true })?.detail).toMatch(/deleted/)
    expect(teamOpConfirm({ op: 'remove', team: 't1', user: 'u2' }, { team: 'acme web', who: 'Sam' })?.title).toBe('Remove Sam from "acme web"?')
  })
  it('a read names clean tickets once each', () => {
    expect(cleanTickets([{ repo: 'Acme/Web', number: 42 }, { repo: 'acme/web', number: 42 }, { repo: 'acme', number: 1 }, { repo: 'acme/web', number: 0 }, { repo: 'acme/api', number: 3 }, null])).toEqual([
      { repo: 'acme/api', number: 3 },
      { repo: 'acme/web', number: 42 },
    ])
    expect(cleanTickets('x')).toEqual([])
    expect(cleanTickets(Array.from({ length: 600 }, (_, n) => ({ repo: 'acme/web', number: n + 1 })))).toHaveLength(500)
  })
})
