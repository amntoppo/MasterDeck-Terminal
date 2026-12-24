import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Session } from '@shared/types'
import { deck } from '../../deck'

/** Where a dialog of the Visualize tab is drawn: `.viz` is a size container, which would hold a fixed one inside it. */
export const dialogHost = () => document.querySelector('.app') ?? document.body

/** A message for the session, read and edited before it goes (#197). Sent as any message typed in MasterDeck. */
export function AskDialog({ session, text: first, sentAt, onClose }: { session: Session; text: string; sentAt: number | null; onClose: () => void }) {
  const [text, setText] = useState(first)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])
  const send = async () => {
    if (busy || !text.trim()) return
    setBusy(true)
    setError(null)
    const r = await Promise.resolve(deck().sendText(session.key, text)).catch((e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }))
    setBusy(false)
    if (r.ok) setDone(r.message)
    else setError(r.message)
  }
  return createPortal(
    <div className="backdrop" style={{ zIndex: 55 }} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={`Message to ${session.name}`} style={{ borderTopColor: 'var(--accent)' }}>
        <h3>Message to {session.name}</h3>
        <div className="meta">
          {sentAt ? `The PR watch already sent the session review threads at ${new Date(sentAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. ` : ''}
          Change anything you like before it goes.
        </div>
        <textarea autoFocus aria-label="Message" value={text} readOnly={busy || done !== null} onChange={(e) => setText(e.target.value)} />
        <div className="foot">
          <span className="grow" role="status">
            {error ? <span className="error">{error}</span> : done}
          </span>
          {done !== null ? (
            <button className="btn primary" onClick={onClose}>
              Close
            </button>
          ) : (
            <>
              <button className="btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button className="btn primary" onClick={() => void send()} disabled={busy || !text.trim()}>
                {busy ? 'Sending…' : 'Send'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    dialogHost(),
  )
}
