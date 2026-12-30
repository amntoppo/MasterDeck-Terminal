import { describe, expect, it, vi } from 'vitest'
import { PhoneClient } from './phones'

const client = (answer: (url: string, init: RequestInit) => Response | Promise<Response>, token: string | null = 'tok') => {
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => answer(String(url), init ?? {}))
  return { c: new PhoneClient({ base: 'https://api.test', token: () => token, fetch: f as never }), f }
}

describe('PhoneClient', () => {
  it('lists the phones as this Mac', async () => {
    const { c, f } = client(() => Response.json({ phones: [{ id: 'phone-0001', name: 'Pixel', platform: 'android', createdAt: 1, lastUsedAt: 2, current: false }] }))
    expect(await c.list()).toEqual({ ok: true, phones: [{ id: 'phone-0001', name: 'Pixel', platform: 'android', createdAt: 1, lastUsedAt: 2 }] })
    expect(f.mock.calls[0]![0]).toBe('https://api.test/v1/phones')
    expect((f.mock.calls[0]![1] as RequestInit).headers).toEqual({ authorization: 'Bearer tok' })
  })

  it('signs a phone out, and never asks for an id that is not one', async () => {
    const { c, f } = client(() => Response.json({ ok: true }))
    expect(await c.revoke('phone-0001')).toEqual({ ok: true })
    expect(f.mock.calls[0]![0]).toBe('https://api.test/v1/phones/phone-0001')
    expect((f.mock.calls[0]![1] as RequestInit).method).toBe('DELETE')
    expect(await c.revoke('../devices/self')).toEqual({ ok: false, message: 'That phone is not known.' })
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('says what went wrong in words', async () => {
    expect(await client(() => new Response('', { status: 401 })).c.list()).toEqual({ ok: false, message: 'Sign in to MasterDeck first.' })
    expect(await client(() => new Response('', { status: 404 })).c.list()).toEqual({ ok: false, message: 'Phones are not available on this server yet.' })
    expect(await client(() => new Response('', { status: 404 })).c.revoke('phone-0001')).toEqual({ ok: false, message: 'That phone is already signed out.' })
    expect(await client(() => { throw new Error('down') }).c.list()).toEqual({ ok: false, message: 'Could not reach MasterDeck’s server.' })
    const { c, f } = client(() => Response.json({}), null)
    expect(await c.list()).toEqual({ ok: false, message: 'Sign in to MasterDeck first.' })
    expect(f).not.toHaveBeenCalled()
  })
})
