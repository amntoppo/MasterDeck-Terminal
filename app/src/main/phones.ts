import { cleanPhones, isPhoneId, type PhoneAnswer, type PhoneRow } from '@shared/mobilePush'

export interface PhoneClientOpts {
  base: string
  /** This Mac's device token, or null when signed out. */
  token: () => string | null
  fetch?: typeof fetch
}

const SIGNED_OUT = 'Sign in to MasterDeck first.'

/** Settings → Account → Phones (#223): the account's phones, and signing one out, as this Mac (its device token). */
export class PhoneClient {
  constructor(private o: PhoneClientOpts) {}

  private async call(method: string, path: string): Promise<PhoneAnswer<{ data: unknown }>> {
    const token = this.o.token()
    if (!token) return { ok: false, message: SIGNED_OUT }
    try {
      const r = await (this.o.fetch ?? fetch)(this.o.base + path, { method, headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
      const data: unknown = await r.json().catch(() => null)
      if (r.ok) return { ok: true, data }
      if (r.status === 401) return { ok: false, message: SIGNED_OUT }
      // An older server knows no phones.
      if (r.status === 404 && method === 'GET') return { ok: false, message: 'Phones are not available on this server yet.' }
      if (r.status === 404) return { ok: false, message: 'That phone is already signed out.' }
      return { ok: false, message: `The server answered ${r.status}.` }
    } catch {
      return { ok: false, message: 'Could not reach MasterDeck’s server.' }
    }
  }

  async list(): Promise<PhoneAnswer<{ phones: PhoneRow[] }>> {
    const r = await this.call('GET', '/v1/phones')
    return r.ok ? { ok: true, phones: cleanPhones((r.data as { phones?: unknown } | null)?.phones) } : r
  }

  /** Signs the phone out: its token stops working and it gets no more notifications. */
  async revoke(id: unknown): Promise<PhoneAnswer> {
    if (!isPhoneId(id)) return { ok: false, message: 'That phone is not known.' }
    const r = await this.call('DELETE', `/v1/phones/${id}`)
    return r.ok ? { ok: true } : r
  }
}
