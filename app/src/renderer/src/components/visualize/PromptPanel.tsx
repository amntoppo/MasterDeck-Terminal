import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canRewind, formatSpan, MARKER_INFO, rewindUndoes, type VizModel, type VizTurn } from '@shared/visualize'
import { Icon } from './icons'
import { clock, day } from './time'

/** A prompt's details (#200): its text, what followed it, and Rewind to here. Beside the list, or in place under its row. */
export function PromptPanel({ model, turn, inline, onRewind, onClose }: { model: VizModel; turn: VizTurn; inline: boolean; onRewind?: () => void; onClose: () => void }) {
  const own = model.steps.filter((s) => s.lane === 'main' && s.turn === turn.n).length
  const after = rewindUndoes(model, turn)
  const Box = inline ? 'div' : 'aside'
  return (
    <Box className={inline ? 'viz-panel in-list' : 'viz-panel'} role={inline ? 'region' : undefined} aria-label="Prompt details">
      <div className="viz-panel-body viz-in" key={turn.id}>
        {!inline && (
          <header className="viz-panel-head">
            <span className="viz-kind-icon" style={{ color: turn.from === 'user' ? 'var(--accent)' : 'var(--muted)' }}>
              <Icon name={turn.from === 'user' ? 'message' : 'other'} />
            </span>
            <b>{MARKER_INFO[turn.from].name}</b>
            <button className="viz-ib" onClick={onClose} aria-label="Close details" title="Close (Esc)">
              <Icon name="close" />
            </button>
          </header>
        )}
        <dl className="viz-facts">
          <dt>Sent</dt>
          <dd>
            {day(turn.start)}, {clock(turn.start, true)}
          </dd>
          {turn.end !== null && (
            <>
              <dt>Turn</dt>
              <dd>
                {formatSpan(turn.end - turn.start)}, {own} {own === 1 ? 'step' : 'steps'}
              </dd>
            </>
          )}
        </dl>
        <div className="viz-msg">
          <div className="viz-msg-text">{turn.prompt}</div>
        </div>
        {turn.rewoundAt !== undefined ? (
          <div className="viz-hint">Rewound: this prompt is no longer in the conversation.</div>
        ) : (
          onRewind &&
          canRewind(turn) && (
            <>
              <div className="viz-acts">
                <button className="btn" onClick={onRewind}>
                  Rewind to here…
                </button>
              </div>
              <div className="viz-hint">
                Back to before this prompt: {after.turns} {after.turns === 1 ? 'turn' : 'turns'} and {after.steps} {after.steps === 1 ? 'step' : 'steps'} from here on.
              </div>
            </>
          )
        )}
      </div>
    </Box>
  )
}

/** The right-click menu of a prompt or a step. */
export function RewindMenu({ x, y, step, onRewind, onOpen, onClose }: { x: number; y: number; /** Not a prompt itself: a step or a report. */ step: boolean; onRewind: (() => void) | null; onOpen: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) })
    ref.current?.querySelector('button')?.focus()
  }, [x, y])
  useEffect(() => {
    const off = (e: Event) => !ref.current?.contains(e.target as Node) && onClose()
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('mousedown', off)
    window.addEventListener('keydown', esc, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('mousedown', off)
      window.removeEventListener('keydown', esc, true)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])
  const run = (f: () => void) => () => {
    onClose()
    f()
  }
  return createPortal(
    <div className="menu session-menu" ref={ref} style={pos} role="menu" aria-label={step ? 'Step actions' : 'Prompt actions'}>
      {onRewind ? (
        <button role="menuitem" onClick={run(onRewind)} title={step ? 'Claude Code goes back to prompts only' : undefined}>
          {step ? 'Rewind to the prompt before this…' : 'Rewind to here…'}
        </button>
      ) : (
        <button role="menuitem" disabled>
          Nothing to rewind to here
        </button>
      )}
      <button role="menuitem" onClick={run(onOpen)}>
        Show details
      </button>
    </div>,
    document.body,
  )
}
