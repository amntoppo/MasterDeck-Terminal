import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { parseDiff } from '@shared/diff'
import { REWIND_LABEL, REWIND_MODES, rewindBlocked, type RewindDiff, type RewindFile, type RewindMode, type RewindPreview } from '@shared/rewind'
import type { Session } from '@shared/types'
import { rewindUndoes, type VizModel, type VizTurn } from '@shared/visualize'
import { deck } from '../../deck'
import { UnifiedHunk } from '../DiffTab'

/**
 * Rewind to before a prompt (#200): what to restore, what that changes and what it does not undo,
 * then Claude Code's own /rewind does it in the session's terminal. A working session is
 * interrupted, or waited for while this stays open.
 */

const ABOUT: Record<RewindMode, string> = {
  both: 'The conversation and the files go back to before this prompt.',
  conversation: 'The conversation goes back; the files stay as they are now.',
  code: 'The files go back; the conversation stays.',
}
const CHANGE: Record<RewindFile['change'], string> = { changed: '', deleted: 'deleted: it did not exist then', recreated: 'brought back' }
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

export function RewindDialog({ session, model, turn, snapped, onDone, onClose }: { session: Session; model: VizModel; turn: VizTurn & { uuid: string }; snapped: boolean; onDone: (message: string) => void; onClose: () => void }) {
  const [preview, setPreview] = useState<RewindPreview | null>(null)
  const [mode, setMode] = useState<RewindMode>('both')
  const [error, setError] = useState<string | null>(null)
  const [going, setGoing] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const working = session.state === 'working'
  const blocked = rewindBlocked(session)
  const undoes = rewindUndoes(model, turn)
  const files = preview?.ok ? preview.files : []
  const noCode = !!preview && files.length === 0

  // Read again when the session's state changes: a turn that ended may have changed files.
  useEffect(() => {
    let alive = true
    void deck()
      .rewindPreview(session.key, turn.uuid)
      .catch((e: unknown): RewindPreview => ({ ok: false, message: e instanceof Error ? e.message : 'The files could not be read.' }))
      .then((p) => alive && setPreview(p))
    return () => {
      alive = false
    }
  }, [session.key, session.state, turn.uuid])
  // Nothing to put back: only the conversation can go.
  const pick: RewindMode = noCode ? 'conversation' : mode

  const close = useCallback(() => {
    if (!going) onClose()
  }, [going, onClose])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Not also the side panel under it.
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [close])

  const go = async (interrupt: boolean) => {
    if (going) return
    setGoing(true)
    setWaiting(false)
    setError(null)
    const r = await deck()
      .rewind(session.key, turn.uuid, pick, interrupt)
      .catch((e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : 'The rewind could not be asked for.' }))
    setGoing(false)
    if (r.ok) onDone(r.message)
    else setError(r.message)
  }
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    if (!waiting || working) return
    if (blocked) {
      setWaiting(false)
      return
    }
    void goRef.current(false)
  }, [waiting, working, blocked])

  const kept = [undoes.kept.commits && n(undoes.kept.commits, 'commit'), undoes.kept.pushes && n(undoes.kept.pushes, 'push', 'pushes'), undoes.kept.prs && n(undoes.kept.prs, 'pull request')].filter(Boolean)
  const ready = !!preview && !blocked && !going
  return createPortal(
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog rewind-dialog" role="dialog" aria-modal="true" aria-label="Rewind to here">
        <h3>Rewind to before this prompt</h3>
        <blockquote>{turn.prompt}</blockquote>
        <div className="meta">
          Sent {new Date(turn.start).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          {snapped && '. Claude Code goes back to prompts only: this is the one that led there'}.
        </div>

        <fieldset disabled={going}>
          <legend>Restore</legend>
          {REWIND_MODES.map((m) => {
            const off = noCode && m !== 'conversation'
            return (
              <label key={m} className={`rewind-mode${pick === m ? ' on' : ''}${off ? ' off' : ''}`}>
                <input type="radio" name="rewind-mode" checked={pick === m} disabled={off} onChange={() => setMode(m)} />
                <span>
                  <b>{REWIND_LABEL[m]}</b>
                  <small>{ABOUT[m]}</small>
                </span>
              </label>
            )
          })}
        </fieldset>

        <h4>What changes</h4>
        <p className={pick === 'code' ? 'off' : undefined}>
          {pick === 'code' ? 'The conversation stays as it is.' : `${n(undoes.turns, 'turn')} and ${n(undoes.steps, 'tool call')} leave the conversation.`}
        </p>
        {!preview ? (
          <p className="off">Comparing the files…</p>
        ) : !preview.ok ? (
          <p className="error">{preview.message}</p>
        ) : files.length === 0 ? (
          <p className="off">{preview.checkpoint ? 'No file differs from how it was then.' : 'Claude Code kept no file checkpoint for this prompt, so files cannot be restored.'}</p>
        ) : (
          <>
            <p className={pick === 'conversation' ? 'off' : undefined}>{pick === 'conversation' ? `${n(files.length, 'file')} changed since; they stay as they are:` : `${n(files.length, 'file')} restored:`}</p>
            <ul className={`rewind-files${pick === 'conversation' ? ' off' : ''}`}>
              {files.map((f) => (
                <FileRow key={f.path} f={f} session={session} uuid={turn.uuid} />
              ))}
            </ul>
          </>
        )}

        <ul className="rewind-warn">
          {pick !== 'conversation' && <li>Files go back whole: changes you or anyone else made to them since are lost too.</li>}
          {pick !== 'conversation' && (
            <li className={preview?.ok && preview.untracked ? 'hot' : undefined}>
              {preview?.ok && preview.untracked
                ? 'Some files changed since in ways Claude Code did not track (Bash commands such as rm or git, other editors). Those changes are not undone.'
                : 'What Claude Code did not track (Bash commands such as rm or git, other editors) is not undone.'}
            </li>
          )}
          <li className={kept.length ? 'hot' : undefined}>{kept.length ? `${kept.join(', ').replace(/, ([^,]*)$/, ' and $1')} made since then ${undoes.kept.commits + undoes.kept.pushes + undoes.kept.prs === 1 ? 'is' : 'are'} not undone.` : 'Commits and pushes are never undone.'}</li>
        </ul>

        {blocked && <p className="error">{blocked}</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="foot">
          <span className="grow" role="status">
            {going ? 'Rewinding in its terminal…' : waiting ? 'Waiting for the session to finish its turn. Keep this open.' : working && !blocked ? 'The session is working.' : ''}
          </span>
          <button className="btn" onClick={close} disabled={going}>
            Cancel
          </button>
          {working && !blocked ? (
            <>
              <button className="btn" onClick={() => setWaiting(!waiting)} disabled={!ready}>
                {waiting ? 'Stop waiting' : 'Rewind when idle'}
              </button>
              <button className="btn primary" onClick={() => void go(true)} disabled={!ready} title="Stop its turn (Esc), then rewind">
                Interrupt and rewind
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={() => void go(false)} disabled={!ready}>
              Rewind
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** A file it restores; a click shows exactly what that does to it. */
function FileRow({ f, session, uuid }: { f: RewindFile; session: Session; uuid: string }) {
  const [open, setOpen] = useState(false)
  const [diff, setDiff] = useState<RewindDiff | null>(null)
  useEffect(() => {
    if (!open || diff) return
    let alive = true
    void deck()
      .rewindDiff(session.key, uuid, f.path)
      .catch((): RewindDiff => ({ ok: false, message: 'The diff could not be read.' }))
      .then((d) => alive && setDiff(d))
    return () => {
      alive = false
    }
  }, [open, diff, session.key, uuid, f.path])
  // Other content than the diff on screen: read it again.
  useEffect(() => setDiff(null), [f.add, f.del, f.change])
  const parsed = diff?.ok ? parseDiff(diff.patch) : null
  return (
    <li>
      <button className="rewind-file" aria-expanded={open} onClick={() => setOpen(!open)} title={`${f.path}\n${open ? 'Hide' : 'Show'} what the rewind changes`}>
        <span aria-hidden>{open ? '▾' : '▸'}</span>
        <span className="mono">{f.rel ?? f.path}</span>
        {f.missing ? <small className="error">its saved copy is gone</small> : CHANGE[f.change] && <small>{CHANGE[f.change]}</small>}
        {!f.binary && !f.missing && (
          <span className="viz-lines">
            <b className="add">+{f.add}</b> <b className="del">−{f.del}</b>
          </span>
        )}
      </button>
      {open && (
        <div className="rewind-diff">
          {!diff ? (
            <p className="off">Reading…</p>
          ) : !diff.ok ? (
            <p className="off">{diff.message}</p>
          ) : parsed!.binary ? (
            <p className="off">A binary file: its changes are not shown.</p>
          ) : parsed!.hunks.length === 0 ? (
            <p className="off">No line differs (an empty file, or its permissions).</p>
          ) : (
            <table className="code diff">
              <tbody>
                {parsed!.hunks.map((h, i) => (
                  <UnifiedHunk key={i} hunk={h} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </li>
  )
}
