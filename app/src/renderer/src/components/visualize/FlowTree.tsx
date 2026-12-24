import { useEffect, useMemo, useRef, useState } from 'react'
import { canRewind, flowPath, flowRows, flowTree, formatSpan, isRewound, shortLabel, type FlowNode, type VizFilter, type VizModel, type VizStep, type VizTurn } from '@shared/visualize'
import { kindVar } from './colors'

/**
 * The flow (#189): the session's work as a tree. Each prompt, under it the to-do item being worked
 * on and the tool calls, and under a subagent's call that subagent's own calls. The path to the
 * current step is open and marked. Only the rows on screen are in the page.
 */

const ROW = 28
const OVER = 12

export function FlowTree({
  model,
  filter,
  current,
  selected,
  onSelect,
  live,
  cwd,
  upTo,
  onRewind,
  onMenu,
}: {
  model: VizModel
  filter: VizFilter
  /** The step the session is on (replay's, or its newest): the path to it is marked. */
  current: string | null
  selected: string | null
  onSelect: (s: VizStep) => void
  live: boolean
  /** The session's folder: taken off the paths in labels. */
  cwd: string
  /** Replay's moment, or null: what was rewound by then is greyed. */
  upTo: number | null
  /** Rewind to a prompt (absent: not possible here). */
  onRewind?: (t: VizTurn) => void
  onMenu?: (at: { x: number; y: number }, of: { step: VizStep } | { turn: VizTurn }) => void
}) {
  const tree = useMemo(() => flowTree(model, filter), [model, filter])
  const path = useMemo(() => (current ? flowPath(tree, current) : []), [tree, current])
  const onPath = useMemo(() => new Set(path), [path])
  const [open, setOpen] = useState<Set<string>>(() => new Set(path))
  // The current step moved: its path opens (what the user opened or closed elsewhere stays).
  const pathKey = path.join('/')
  useEffect(() => {
    if (path.length) setOpen((o) => (path.every((id) => o.has(id)) ? o : new Set([...o, ...path])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathKey])
  const rows = useMemo(() => flowRows(tree, open), [tree, open])

  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 600 })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Bring the current step into view when it changes.
  useEffect(() => {
    const el = box.current
    const i = current ? rows.findIndex((r) => r.node.id === current) : -1
    if (!el || i < 0) return
    const y = i * ROW
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - ROW) el.scrollTop = Math.max(0, y - el.clientHeight / 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, pathKey])

  const toggle = (n: FlowNode) =>
    setOpen((o) => {
      const next = new Set(o)
      if (next.has(n.id)) next.delete(n.id)
      else next.add(n.id)
      return next
    })
  const all = () => {
    const ids = new Set<string>()
    const walk = (nodes: FlowNode[]) => nodes.forEach((n) => (n.children.length && ids.add(n.id), walk(n.children)))
    walk(tree)
    setOpen(ids)
  }

  const first = Math.max(0, Math.floor(view.top / ROW) - OVER)
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + OVER)

  if (!tree.length) return <div className="ftab-note">Nothing to show{filter.errorsOnly || filter.hidden.length || filter.lane ? ' with these filters' : ' yet'}.</div>
  return (
    <div className="viz-flow">
      <div className="viz-flow-tools">
        <button className="btn" onClick={all}>
          Expand all
        </button>
        <button className="btn" onClick={() => setOpen(new Set())}>
          Collapse all
        </button>
        <span className="viz-hint">Prompt → to-do → tool calls → a subagent’s own calls. The marked path leads to the {live ? 'current' : 'last'} step.</span>
      </div>
      <div className="viz-flow-scroll" ref={box} onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })} role="tree" aria-label="The session's work">
        <div style={{ height: rows.length * ROW, position: 'relative' }}>
          {rows.slice(first, last).map((r, k) => {
            const n = r.node
            const i = first + k
            const has = n.children.length > 0
            const gone = isRewound(n.step ?? n.turn ?? {}, upTo)
            const took = n.end !== null ? formatSpan(n.end - n.start) : n.type === 'step' ? (live && !gone ? 'running' : 'no result') : ''
            return (
              <div
                key={n.id}
                role="treeitem"
                aria-level={r.depth + 1}
                aria-expanded={has ? r.open : undefined}
                aria-selected={n.id === selected}
                className={`viz-row ${n.type}${onPath.has(n.id) ? ' path' : ''}${n.id === selected ? ' sel' : ''}${n.id === current ? ' cur' : ''}${n.errors ? ' bad' : ''}${gone ? ' rewound' : ''}`}
                style={{ top: i * ROW, height: ROW, paddingLeft: 8 + r.depth * 18 }}
                tabIndex={0}
                onClick={() => (n.step ? onSelect(n.step) : toggle(n))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    if (n.step) onSelect(n.step)
                    else toggle(n)
                  } else if (e.key === 'ArrowRight' && has && !r.open) toggle(n)
                  else if (e.key === 'ArrowLeft' && has && r.open) toggle(n)
                  else if (e.key === 'ArrowDown') ((e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(), e.preventDefault())
                  else if (e.key === 'ArrowUp') ((e.currentTarget.previousElementSibling as HTMLElement | null)?.focus(), e.preventDefault())
                }}
                onContextMenu={(e) => {
                  const of = n.step ? { step: n.step } : n.turn ? { turn: n.turn } : null
                  if (!onMenu || !of) return
                  e.preventDefault()
                  // The keyboard's menu key has no pointer: at the row.
                  const r = e.currentTarget.getBoundingClientRect()
                  onMenu(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: r.left + 40, y: r.bottom }, of)
                }}
                title={n.step?.error ?? n.label}
              >
                <button
                  className="viz-twist"
                  tabIndex={-1}
                  aria-hidden={!has}
                  style={{ visibility: has ? 'visible' : 'hidden' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggle(n)
                  }}
                >
                  {r.open ? '▾' : '▸'}
                </button>
                {n.type === 'step' ? <i className="viz-dot" style={{ background: kindVar(n.kind!) }} /> : <span className="viz-row-icon">{n.type === 'turn' ? '❯' : '☐'}</span>}
                <span className="viz-row-tag">{n.tag}</span>
                <span className={`viz-row-label${n.type === 'step' ? ' mono' : ''}`}>{n.type === 'step' ? shortLabel(n.label, cwd) : n.label}</span>
                {gone && n.type === 'turn' && <span className="viz-row-meta">rewound</span>}
                {n.turn && onRewind && canRewind(n.turn) && (
                  <button
                    className="btn viz-row-rewind"
                    title="Go back to before this prompt"
                    onClick={(e) => {
                      e.stopPropagation()
                      onRewind(n.turn!)
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    ↺ Rewind to here
                  </button>
                )}
                {n.step?.agent && <span className="viz-row-meta">subagent</span>}
                {n.type !== 'step' && n.count > 0 && <span className="viz-row-meta">{n.count} {n.count === 1 ? 'step' : 'steps'}</span>}
                {n.errors > 0 && <span className="viz-row-err">{n.type === 'step' && !has ? (n.step?.denied ? 'refused' : 'failed') : `${n.errors} failed`}</span>}
                {took && <span className="viz-row-meta took">{took}</span>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
