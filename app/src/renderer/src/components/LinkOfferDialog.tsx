import { useEffect, useState } from 'react'
import { resumeName, type LinkOffer } from '@shared/deepLink'
import { formatAgo } from '@shared/format'
import type { ResumeTarget } from '@shared/resumeOpen'
import { deck } from '../deck'

interface Props {
  offer: LinkOffer
  /** A Resume succeeded (the dialog closes): open the session's terminal. */
  onResumed: (t: ResumeTarget) => void
  /** New session…: the New Claude session dialog, in this folder when known. */
  onNew: (cwd: string | null) => void
  onClose: () => void
}

/**
 * A masterdeck:// link to a session MasterDeck does not list: resume its conversation when it is
 * still on this computer, or start a new session (in its folder when known). Never another session.
 */
export function LinkOfferDialog({ offer, onResumed, onNew, onClose }: Props) {
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ended = offer.ended

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const resume = async () => {
    if (!ended) return
    setBusy(true)
    setMsg('Resuming…')
    const at = Date.now()
    const r = await deck().resumeSession(ended.sessionId, resumeName(ended), ended.cwd)
    setBusy(false)
    if (!r.ok) return setMsg(r.message)
    onClose()
    onResumed({ key: r.key ?? null, sessionId: ended.sessionId, name: r.message, at })
  }

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog link-offer" role="dialog" aria-label="Session not running" style={{ borderTopColor: 'var(--accent)' }}>
        <h3>This session is not running</h3>
        {ended ? (
          <>
            <p>
              The link is for <b>{ended.title || offer.id}</b>, which has ended. Its conversation is still on this computer: resume it to
              carry on where it stopped, or start a new session.
            </p>
            <p className="meta mono">
              {ended.cwd.replace(deck().home, '~')} · last active {formatAgo(Date.now() - ended.lastActivity)} ago
            </p>
          </>
        ) : (
          <p>
            No session on this computer matches <span className="mono">{offer.id}</span>: it may have been removed, or run on another
            computer. You can start a new session instead.
          </p>
        )}
        {msg && <p className="meta">{msg}</p>}
        <div className="foot">
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className={`btn ${ended ? '' : 'primary'}`}
            disabled={busy}
            onClick={() => {
              onClose()
              onNew(ended?.cwd ?? null)
            }}
          >
            New session…
          </button>
          {ended && (
            <button className="btn primary" disabled={busy} autoFocus onClick={() => void resume()}>
              Resume
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
