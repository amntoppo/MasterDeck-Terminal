import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { SHARE_TTL_DEFAULT_S } from '@shared/remote'
import { SHARE_TTLS, shareEnds, watching, type ShareView } from '@shared/shareWire'
import type { AppState, Session } from '@shared/types'
import { deck } from '../deck'
import { can } from '../web'

const copy = (text: string) => navigator.clipboard.writeText(text).then(() => true, () => false)

/** One open link: who watches, when it ends, Copy (the Mac's window only) and Revoke. */
export function ShareRow({ share, showName, onNote }: { share: ShareView; showName?: boolean; onNote: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <li className="share-row">
      <span className="share-what">
        {showName && <b>{share.name}</b>}
        <span className={share.viewers > 0 ? 'share-live' : 'muted'}>{watching(share.viewers)}</span>
        <span className="muted">{shareEnds(share.expiresAt, Date.now())}</span>
      </span>
      {can('shareLink') && (
        <button
          className="btn"
          onClick={() =>
            void deck()
              .shareLink(share.id)
              .then(async (link) => onNote(link && (await copy(link)) ? 'Link copied.' : 'Could not copy the link.'))
          }
        >
          Copy link
        </button>
      )}
      <button
        className="btn"
        disabled={busy}
        title="The link stops working at once, and everyone watching is disconnected"
        onClick={() => {
          setBusy(true)
          void deck()
            .shareRevoke(share.id)
            .then((r) => onNote(r.message))
            .finally(() => setBusy(false))
        }}
      >
        Revoke
      </button>
    </li>
  )
}

/**
 * Session menu → Share read-only… (#214): a link that shows this session's terminal and a few
 * details, live, to whoever holds it. They can look and nothing else; it ends by itself.
 */
export function ShareDialog({ session: s, state, onClose }: { session: Session; state: AppState; onClose: () => void }) {
  const [ttl, setTtl] = useState(SHARE_TTL_DEFAULT_S)
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const mine = (state.shares ?? []).filter((x) => x.sessionKey === s.key)
  const online = state.remote?.conn === 'connected'

  const create = async () => {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const r = await deck().shareCreate(s.key, ttl)
      if (!r.ok) return setError(r.message)
      setLink(r.link)
      setNote((await copy(r.link)) ? 'Link copied.' : null)
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog new-session share-dialog" role="dialog" aria-label={`Share ${s.name} read-only`}>
        <h3>Share {s.name} read-only</h3>
        <div className="meta">
          Anyone with the link sees this session’s terminal live, with its name, state, ticket and pull requests. They cannot type, answer or change anything. The
          link’s key stays out of MasterDeck’s server, which relays what it cannot read.
        </div>
        {!online && (
          <div className="error small" role="status">
            {can('shareCreate') ? 'Remote is off or not connected: a link needs it to reach this Mac.' : ''}
          </div>
        )}
        {can('shareCreate') ? (
          <>
            <label htmlFor="share-ttl">The link works for</label>
            <select id="share-ttl" value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>
              {SHARE_TTLS.map((t) => (
                <option key={t.s} value={t.s}>
                  {t.label}
                </option>
              ))}
            </select>
            {link && (
              <>
                <label htmlFor="share-link">Link</label>
                <input id="share-link" className="mono" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                <div className="meta">Send it only to people who may see this terminal: whoever opens it can watch until it ends or you revoke it.</div>
              </>
            )}
          </>
        ) : (
          <div className="meta">Make a link in MasterDeck on your Mac. Open links can be revoked here.</div>
        )}
        {error && (
          <div className="error small" role="alert">
            {error}
          </div>
        )}
        {note && (
          <div className="meta" role="status">
            {note}
          </div>
        )}
        {mine.length > 0 && (
          <>
            <label>Open links for this session</label>
            <ul className="share-list">
              {mine.map((x) => (
                <ShareRow key={x.id} share={x} onNote={setNote} />
              ))}
            </ul>
          </>
        )}
        <div className="form-buttons">
          <button className="btn" onClick={onClose}>
            {link ? 'Done' : 'Cancel'}
          </button>
          {can('shareCreate') && (
            <button className="btn primary" disabled={busy || !online} onClick={() => void create()}>
              {link ? 'Create another link' : 'Create link'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Settings → Team → Shared sessions: every open link of this Mac. */
export function SharesList({ state }: { state: AppState }) {
  const [note, setNote] = useState<string | null>(null)
  const shares = state.shares ?? []
  return (
    <section className="share-section" aria-label="Shared sessions">
      <h4 className="share-title">Shared sessions</h4>
      <p className="set-hint">
        Read-only links to a session’s terminal, made from a session’s right-click menu (Share read-only…). Whoever holds a link can watch until it ends or you
        revoke it.
      </p>
      {shares.length === 0 ? (
        <p className="set-hint">No links are open.</p>
      ) : (
        <>
          <ul className="share-list">
            {shares.map((x) => (
              <ShareRow key={x.id} share={x} showName onNote={setNote} />
            ))}
          </ul>
          {shares.length > 1 && (
            <button className="btn" onClick={() => void deck().shareRevokeAll().then((r) => setNote(r.message))}>
              Revoke all
            </button>
          )}
        </>
      )}
      {note && (
        <p className="set-hint" role="status">
          {note}
        </p>
      )}
    </section>
  )
}
