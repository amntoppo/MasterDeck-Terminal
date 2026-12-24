import { useEffect, useRef, useState } from 'react'
import { formatSize, formatSpan, KIND_INFO, type VizDetail, type VizLane, type VizStep } from '@shared/visualize'
import type { Session } from '@shared/types'
import { deck } from '../../deck'
import { sessionTabs } from '../../sessionTabsStore'
import { kindVar } from './colors'

const stamp = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

/**
 * One step in full (#189): what was called with what, what came back, and on request the
 * conversation around it. Read from the transcript when opened, not kept.
 */
export function StepPanel({ step, lane, session, live, now, onRewind, onClose }: { step: VizStep; lane: VizLane | undefined; session: Session; live: boolean; now: number; /** Rewind to the prompt it came from; absent: not possible. */ onRewind?: () => void; onClose: () => void }) {
  const [detail, setDetail] = useState<VizDetail | null>(null)
  const [around, setAround] = useState(false)
  const focus = useRef<HTMLDivElement>(null)
  // Its result arriving (the step's end) reads it again.
  useEffect(() => {
    let alive = true
    setDetail(null)
    void deck()
      .vizDetail(session.key, step.id, around)
      .then((d) => alive && setDetail(d))
      .catch((e: unknown) => alive && setDetail({ ok: false, message: String(e) }))
    return () => {
      alive = false
    }
  }, [session.key, step.id, step.end, around])
  useEffect(() => {
    if (around && detail?.ok && detail.around) focus.current?.scrollIntoView({ block: 'center' })
  }, [around, detail])
  useEffect(() => setAround(false), [step.id])

  const took = step.end !== null ? formatSpan(step.end - step.start) : live ? `running for ${formatSpan(Math.max(0, now - step.start))}` : 'no result recorded'
  const root = session.cwd.replace(/\/+$/, '')
  return (
    <aside className="viz-panel" aria-label={`${step.tool} details`}>
      <header>
        <i className="viz-dot" style={{ background: kindVar(step.kind) }} />
        <b>{step.tool}</b>
        <span className="viz-row-meta">{KIND_INFO[step.kind].name}</span>
        <button className="viz-panel-x" onClick={onClose} aria-label="Close details" title="Close (Esc)">
          ×
        </button>
      </header>
      <div className="viz-panel-body">
        <dl className="viz-facts">
          <dt>Started</dt>
          <dd>{stamp(step.start)}</dd>
          <dt>Took</dt>
          <dd>{took}</dd>
          {step.bytes !== undefined && (
            <>
              <dt>Result</dt>
              <dd>{formatSize(step.bytes)}</dd>
            </>
          )}
          {lane && (
            <>
              <dt>By</dt>
              <dd>
                {lane.name}
                {lane.detail ? `: ${lane.detail}` : ''}
              </dd>
            </>
          )}
        </dl>
        {step.rewoundAt !== undefined && <div className="viz-hint">Rewound: this step is no longer in the conversation.</div>}
        {onRewind && (
          <button className="btn viz-around-btn" onClick={onRewind} title="Claude Code goes back to prompts only: to before the one this step came from">
            ↺ Rewind to before its prompt…
          </button>
        )}
        {step.error && (
          <div className="viz-panel-err">
            <b>{step.denied ? 'Refused' : 'Failed'}</b> {step.error}
          </div>
        )}
        {step.files && step.files.length > 0 && (
          <div className="viz-panel-files">
            {step.files.map((f) => {
              const rel = root && f.path.startsWith(`${root}/`) ? f.path.slice(root.length + 1) : null
              return (
                <button key={f.path} className="chip btnlike path" disabled={!rel} title={rel ? `Open ${rel}` : f.path} onClick={() => rel && sessionTabs.open(session.key, { kind: 'file', path: rel })}>
                  <span className="mono">{f.path.slice(f.path.lastIndexOf('/') + 1)}</span>
                  {f.op === 'edit' && (
                    <span className="viz-lines">
                      <b className="add">+{f.add ?? 0}</b> <b className="del">−{f.del ?? 0}</b>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
        {!detail ? (
          <div className="ftab-note">Reading the transcript…</div>
        ) : !detail.ok ? (
          <div className="ftab-note">{detail.message}</div>
        ) : (
          <>
            <div className="eyebrow">Input</div>
            <pre className="viz-pre">{detail.input}</pre>
            <div className="eyebrow">Output</div>
            {detail.output === null ? <div className="viz-hint">{live ? 'No result yet.' : 'No result was recorded.'}</div> : <pre className="viz-pre">{detail.output || '(empty)'}</pre>}
            {detail.cut && <div className="viz-hint">Cut to the first 30,000 characters.</div>}
            {!around ? (
              <button className="btn viz-around-btn" onClick={() => setAround(true)} title="The messages before and after this step in the session's transcript">
                Show in the conversation
              </button>
            ) : detail.around ? (
              <>
                <div className="eyebrow">In the conversation</div>
                <div className="viz-around">
                  {detail.around.map((m) => (
                    <div key={m.uuid} ref={m.uuid === detail.focus ? focus : undefined} className={`viz-msg ${m.role}${m.uuid === detail.focus ? ' focus' : ''}`}>
                      <span className="viz-msg-role">{m.role === 'user' ? 'You' : m.role === 'assistant' ? 'Claude' : m.role === 'tool' ? 'Tool call' : 'Result'}</span>
                      <div className="viz-msg-text">{m.text}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="viz-hint">The conversation around this step could not be read.</div>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
