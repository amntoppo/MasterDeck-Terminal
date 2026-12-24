import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canRewind, formatSpan, MARKER_INFO, rewindUndoes, type VizModel, type VizTurn } from '@shared/visualize'

/** A prompt in the side panel (#200): its text, what followed it, and Rewind to here. */
export function PromptPanel({ model, turn, onRewind, onClose }: { model: VizModel; turn: VizTurn; onRewind?: () => void; onClose: () => void }) {
  const own = model.steps.filter((s) => s.lane === 'main' && s.turn === turn.n).length
  const after = rewindUndoes(model, turn)
  const info = MARKER_INFO[turn.from]
  return (
    <aside className="viz-panel" aria-label="Prompt details">
      <header>
        <span style={{ color: `var(--${info.token})` }}>{info.glyph}</span>
        <b>{info.name}</b>
        <button className="viz-panel-x" onClick={onClose} aria-label="Close details" title="Close (Esc)">
          ×
        </button>
      </header>
      <div className="viz-panel-body">
        <dl className="viz-facts">
          <dt>Sent</dt>
          <dd>{new Date(turn.start).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</dd>
          {turn.end !== null && (
            <>
              <dt>Turn</dt>
              <dd>
                {formatSpan(turn.end - turn.start)}, {own} {own === 1 ? 'tool call' : 'tool calls'}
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
              <button className="btn viz-around-btn" onClick={onRewind}>
                ↺ Rewind to here…
              </button>
              <div className="viz-hint">
                Back to before this prompt: {after.turns} {after.turns === 1 ? 'turn' : 'turns'} and {after.steps} {after.steps === 1 ? 'tool call' : 'tool calls'} from here on.
              </div>
            </>
          )
        )}
      </div>
    </aside>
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
          {step ? '↺ Rewind to the prompt before this…' : '↺ Rewind to here…'}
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
