import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { sendWarnings, sizeText, type HandoverIn, type HandoverOut, type HandoverTarget } from '@shared/handoverWire'
import type { AppState, Session } from '@shared/types'
import { deck } from '../deck'
import { can } from '../web'

const days = (ms: number) => {
  const d = Math.ceil(ms / 86_400_000)
  return d <= 1 ? 'today' : `in ${d} days`
}
const useEsc = (onClose: () => void) =>
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

/**
 * Session menu → Hand over… (#215): offer this session's conversation to a teammate. Their MasterDeck
 * starts a session from it once they accept; only then is this one stopped.
 */
export function HandoverDialog({ session: s, state, onClose }: { session: Session; state: AppState; onClose: () => void }) {
  const [targets, setTargets] = useState<HandoverTarget[] | null>(null)
  const [pick, setPick] = useState('')
  const [facts, setFacts] = useState<{ branch: string | null; pushed: boolean | null; dirty: number; bytes: number; ticket: { repo: string; number: number } | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  useEsc(onClose)
  useEffect(() => {
    let live = true
    void deck()
      .handoverTargets()
      .then((r) => {
        if (!live) return
        if (!r.ok) return setError(r.message)
        setTargets(r.targets)
        if (r.targets.length) setPick(`${r.targets[0].teamId} ${r.targets[0].userId}`)
      })
      .catch((e) => live && setError(String(e)))
    void deck()
      .handoverPreview(s.key)
      .then((r) => live && (r.ok ? setFacts(r) : setError(r.message)))
      .catch((e) => live && setError(String(e)))
    return () => {
      live = false
    }
  }, [s.key])
  const waiting = (state.handovers?.outgoing ?? []).find((o) => o.sessionKey === s.key && (o.state === 'offered' || o.state === 'sending'))
  const target = targets?.find((t) => `${t.teamId} ${t.userId}` === pick)

  const send = async () => {
    if (!target) return
    setBusy(true)
    setError(null)
    try {
      const r = await deck().handoverOffer(s.key, { teamId: target.teamId, userId: target.userId, name: target.name })
      if (r.ok) setDone(`Offered to ${target.name}. This session keeps running here until they accept; then it is stopped and its ticket moves to them.`)
      else setError(r.message)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog new-session handover-dialog" role="dialog" aria-label={`Hand over ${s.name}`}>
        <h3>Hand over {s.name}</h3>
        <div className="meta">
          Your teammate’s MasterDeck starts a session from this conversation on their Mac, and the ticket moves to them. Nothing starts there until they accept,
          and this session is stopped only after theirs has started. The conversation is sealed for their Macs: MasterDeck’s server stores it and cannot read it.
        </div>
        {done ? (
          <div className="meta" role="status">
            {done}
          </div>
        ) : waiting ? (
          <div className="meta" role="status">
            Already offered to {waiting.to}. Cancel that in Settings → Team → Hand-overs to offer it to someone else.
          </div>
        ) : (
          <>
            <label htmlFor="handover-to">Hand over to</label>
            {targets === null && !error ? (
              <div className="meta">Reading your teams…</div>
            ) : targets && targets.length === 0 ? (
              <div className="meta">You have no teammates yet. Make a team and invite them in Settings → Team.</div>
            ) : (
              <select id="handover-to" value={pick} onChange={(e) => setPick(e.target.value)}>
                {(targets ?? []).map((t) => (
                  <option key={`${t.teamId} ${t.userId}`} value={`${t.teamId} ${t.userId}`}>
                    {t.name} ({t.team})
                  </option>
                ))}
              </select>
            )}
            {facts && (
              <>
                <label>What travels</label>
                <ul className="handover-facts">
                  <li>The conversation ({sizeText(facts.bytes)} before packing), the session’s name and model</li>
                  <li>{facts.ticket ? `The link to ${facts.ticket.repo}#${facts.ticket.number}` : 'No ticket: this session is not linked to one'}</li>
                  <li>{facts.branch ? `The name of branch ${facts.branch}, not the branch itself` : 'No branch name'}</li>
                </ul>
                <ul className="handover-warn">
                  {sendWarnings(facts).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {error && (
          <div className="error small" role="alert">
            {error}
          </div>
        )}
        <div className="form-buttons">
          <button className="btn" onClick={onClose}>
            {done ? 'Done' : 'Cancel'}
          </button>
          {!done && !waiting && (
            <button className="btn primary" disabled={busy || !target || !facts} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Hand over'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Accept an offered session: pick the folder it starts in. */
export function HandoverAccept({ offer: h, onClose }: { offer: HandoverIn; onClose: (note?: string) => void }) {
  const [folder, setFolder] = useState('')
  const [found, setFound] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // While the session is being started the dialog stays: its answer (or error) must be seen.
  useEsc(() => !busy && onClose())
  useEffect(() => {
    let live = true
    void deck()
      .handoverFolder(h.id)
      .then((r) => {
        if (!live || !r) return
        setFound(r.found)
        if (r.found) setFolder((f) => f || r.cwd)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [h.id])
  const c = h.card
  const accept = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await deck().handoverAccept(h.id, folder)
      if (r.ok) onClose(`${r.message}. It is in your session list.`)
      else setError(r.message)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return createPortal(
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog new-session handover-dialog" role="dialog" aria-label={`Accept ${c?.name ?? 'a session'} from ${h.from}`}>
        <h3>
          Accept {c?.name ?? 'a session'} from {h.from}
        </h3>
        <div className="meta">
          MasterDeck starts a session on this Mac that continues {h.from}’s conversation ({sizeText(h.size)}), in the folder you pick, in the default permission
          mode. Their session is stopped once yours has started.
        </div>
        {c && (
          <ul className="handover-facts">
            {c.ticket && (
              <li>
                Ticket {c.ticket.repo}#{c.ticket.number}: linked to your session and assigned to you
              </li>
            )}
            {c.repo && <li>Repository {c.repo}</li>}
            {c.branch && (
              <li>
                Branch {c.branch}
                {c.pushed === true ? ' (pushed)' : c.pushed === false ? ' (has commits that were not pushed)' : ''}: check it out yourself
              </li>
            )}
            {c.dirty > 0 && (
              <li>
                {c.dirty} uncommitted file{c.dirty === 1 ? '' : 's'} on their Mac did not travel
              </li>
            )}
          </ul>
        )}
        <ul className="handover-warn">
          <li>The conversation was written on someone else’s machine and will act with your rights here. Accept only from a teammate you trust.</li>
        </ul>
        <label htmlFor="handover-folder">Start in</label>
        <div className="handover-folder">
          <input id="handover-folder" className="mono" value={folder} placeholder="Pick a folder" onChange={(e) => setFolder(e.target.value)} />
          <button className="btn" onClick={() => void deck().pickFolder(folder || undefined).then((f) => f && setFolder(f)).catch(() => undefined)}>
            Choose folder…
          </button>
        </div>
        {found === false && c?.repo && <div className="meta">No checkout of {c.repo} was found in your workspace: clone it first, or pick a folder.</div>}
        {error && (
          <div className="error small" role="alert">
            {error}
          </div>
        )}
        <div className="form-buttons">
          <button className="btn" onClick={() => onClose()}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !folder.trim()} onClick={() => void accept()}>
            {busy ? 'Starting…' : 'Accept and start'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

const OUT_STATE: Record<HandoverOut['state'], string> = {
  sending: 'Sending…',
  offered: 'Waiting for them to accept',
  accepted: 'Taken over',
  declined: 'Declined',
  cancelled: 'Cancelled',
  expired: 'Not picked up',
}

/** Settings → Team → Hand-overs: sessions offered to you, and the ones you offered. */
export function HandoversList({ state }: { state: AppState }) {
  const [note, setNote] = useState<string | null>(null)
  const [accepting, setAccepting] = useState<HandoverIn | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const h = state.handovers ?? { incoming: [], outgoing: [] }
  const mac = can('handoverAccept')
  const act = (id: string, f: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(id)
    void f()
      .then((r) => setNote(r.message))
      .catch((e) => setNote(String(e)))
      .finally(() => setBusy(null))
  }
  return (
    <section className="share-section" aria-label="Hand-overs">
      <h4 className="share-title">Hand-overs</h4>
      <p className="set-hint">
        Hand a session over to a teammate from its right-click menu (Hand over…). They get its conversation and its ticket; yours is stopped once theirs has
        started.
      </p>
      {h.incoming.length === 0 && h.outgoing.length === 0 && <p className="set-hint">Nothing is offered.</p>}
      {h.incoming.length > 0 && (
        <>
          <label>Offered to you</label>
          <ul className="share-list">
            {h.incoming.map((x) => (
              <li key={x.id} className="share-row">
                <span className="share-what">
                  <b>{x.card?.name ?? 'A session'}</b>
                  <span>
                    from {x.from} ({x.team})
                  </span>
                  {x.card?.ticket && (
                    <span className="muted">
                      {x.card.ticket.repo}#{x.card.ticket.number}
                    </span>
                  )}
                  <span className="muted">
                    {sizeText(x.size)} · ends {days(x.expiresAt - Date.now())}
                  </span>
                  {!x.card && <span className="muted">This Mac cannot open it (made before this Mac could take hand-overs)</span>}
                </span>
                {mac && x.card && (
                  <button className="btn primary" onClick={() => setAccepting(x)}>
                    Accept…
                  </button>
                )}
                {mac && (
                  <button className="btn" disabled={busy === x.id} onClick={() => act(x.id, () => deck().handoverDecline(x.id))}>
                    Decline
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {h.outgoing.length > 0 && (
        <>
          <label>Offered by you</label>
          <ul className="share-list">
            {h.outgoing.map((x) => (
              <li key={x.id} className="share-row">
                <span className="share-what">
                  <b>{x.name}</b>
                  <span>to {x.to}</span>
                  <span className={x.state === 'accepted' ? 'share-live' : 'muted'}>{OUT_STATE[x.state]}</span>
                  {x.note && <span className="muted">{x.note}</span>}
                  {x.state === 'offered' && <span className="muted">ends {days(x.expiresAt - Date.now())}</span>}
                </span>
                {mac && x.state === 'offered' && (
                  <button className="btn" disabled={busy === x.id} title="Withdraw the offer; your session is untouched" onClick={() => act(x.id, () => deck().handoverCancel(x.id))}>
                    Cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {!mac && (h.incoming.length > 0 || h.outgoing.length > 0) && <p className="set-hint">Accept, decline or cancel in MasterDeck on your Mac.</p>}
      {note && (
        <p className="set-hint" role="status">
          {note}
        </p>
      )}
      {accepting && (
        <HandoverAccept
          offer={accepting}
          onClose={(n) => {
            setAccepting(null)
            if (n) setNote(n)
          }}
        />
      )}
    </section>
  )
}
