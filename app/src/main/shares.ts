import { SHARE_ID_RE } from '@shared/remote'

export interface ShareClientOpts {
  /** The backend's address. */
  base: string
  /** This Mac's device token, or null when signed out. */
  token: () => string | null
  fetch?: typeof fetch
}
export type ShareMade = { ok: true; id: string; createdAt: number; expiresAt: number } | { ok: false; message: string }

const TIMEOUT_MS = 15_000

/** The server's side of a share link (#214), as this Mac's account: make one, end one, end all. It never sends a link's key. */
export class ShareClient {
  constructor(private o: ShareClientOpts) {}

  private async call(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown } | null> {
    const token = this.o.token()
    if (!token) return null
    try {
      const r = await (this.o.fetch ?? fetch)(this.o.base + path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      return { status: r.status, data: await r.json().catch(() => null) }
    } catch {
      return { status: 0, data: null }
    }
  }

  async create(ttl: number): Promise<ShareMade> {
    const r = await this.call('POST', '/v1/shares', { ttl })
    if (!r) return { ok: false, message: 'Sign in to MasterDeck to share a session.' }
    const d = r.data as { id?: unknown; createdAt?: unknown; expiresAt?: unknown; error?: unknown } | null
    if (r.status === 201 || r.status === 200) {
      if (typeof d?.id === 'string' && SHARE_ID_RE.test(d.id) && Number.isFinite(d.createdAt) && Number.isFinite(d.expiresAt))
        return { ok: true, id: d.id, createdAt: d.createdAt as number, expiresAt: d.expiresAt as number }
      return { ok: false, message: 'The server sent an answer MasterDeck does not understand.' }
    }
    if (r.status === 0) return { ok: false, message: 'Could not reach MasterDeck’s server.' }
    if (r.status === 404) return { ok: false, message: 'Sharing is not available on this server yet.' }
    if (r.status === 401) return { ok: false, message: 'Sign in to MasterDeck to share a session.' }
    if (r.status === 409) return { ok: false, message: 'You have the most links allowed. Revoke one first.' }
    if (r.status === 429) return { ok: false, message: 'Too many links made today. Try again tomorrow.' }
    return { ok: false, message: `The server answered ${r.status}.` }
  }

  /** True when the server no longer has the link open (ended now, or it did not have it). */
  async revoke(id: string): Promise<boolean> {
    if (!SHARE_ID_RE.test(id)) return true
    const r = await this.call('DELETE', `/v1/shares/${id}`)
    return !!r && (r.status === 200 || r.status === 404)
  }

  async revokeAll(): Promise<boolean> {
    const r = await this.call('DELETE', '/v1/shares')
    return !!r && r.status === 200
  }
}
