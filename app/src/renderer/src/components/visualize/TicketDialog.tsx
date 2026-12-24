import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { findTickets, knownTickets, typedTicket } from '@shared/githubBar'
import { sameTicket, ticketKey, ticketLabel, type Ticket } from '@shared/ticket'
import type { AppState, Session } from '@shared/types'
import { deck } from '../../deck'
import { dialogHost } from './AskDialog'

/** Link a ticket to this session (#197): LinkDialog the other way round, with the same link behind it. */
export function TicketDialog({ session, state, onClose }: { session: Session; state: AppState; onClose: () => void }) {
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<Ticket | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const all = useMemo(() => knownTickets(state), [state.board, state.repoView, state.issues])
  const hits = findTickets(text, all)
  // A number or URL typed in full counts too, when no list has it (another sprint's ticket).
  const ticket = picked ?? typedTicket(text)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])
  const link = async () => {
    if (!ticket || busy) return
    setBusy(true)
    setError(null)
    const cwd = state.stats[session.sessionId]?.currentDir ?? session.cwd
    const r = await Promise.resolve(deck().linkSession({ repo: ticket.repo, number: ticket.number }, session.sessionId, cwd)).catch((e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }))
    setBusy(false)
    if (r.ok) onClose()
    else setError(r.message)
  }
  return createPortal(
    <div className="backdrop" style={{ zIndex: 55 }} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={`Link a ticket to ${session.name}`} style={{ borderTopColor: 'var(--accent)' }}>
        <h3>Link a ticket to {session.name}</h3>
        <div className="meta">MasterDeck records the link and, as a step of the session's workflow (Default: on), moves the ticket to In Dev if it is earlier on the board.</div>
        <label htmlFor="viz-ticket">Number, title or GitHub link</label>
        <input
          id="viz-ticket"
          autoFocus
          value={text}
          placeholder="e.g. #112, web#112 or login redirect"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value)
            setPicked(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && void link()}
        />
        {hits.length > 0 && (
          <div className="suggest">
            {hits.map((t) => (
              <button key={ticketKey(t.repo, t.number)} type="button" className={`row viz-gh-pick${ticket && sameTicket(ticket, t) ? ' active' : ''}`} aria-pressed={!!ticket && sameTicket(ticket, t)} onClick={() => setPicked(t)}>
                <span className="num">{ticketLabel(t.repo, t.number)}</span>
                <span className="label">{t.title}</span>
                <span className="sub">{t.status ?? ''}</span>
              </button>
            ))}
          </div>
        )}
        <div className="foot">
          <span className="grow">{error && <span className="error">{error}</span>}</span>
          <button className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => void link()} disabled={busy || !ticket}>
            {busy ? 'Linking…' : ticket ? `Link ${ticketLabel(ticket.repo, ticket.number)}` : 'Link'}
          </button>
        </div>
      </div>
    </div>,
    dialogHost(),
  )
}
