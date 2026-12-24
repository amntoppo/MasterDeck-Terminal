import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { formatSpan, KIND_INFO, shortLabel, type VizStep } from '@shared/visualize'
import { rowOfStep, stepLines, type ListRow } from '@shared/vizView'
import { kindVar } from './colors'
import { Icon } from './icons'
import { TodoMark } from './Figures'
import { stepOf } from './keys'
import { clock, day } from './time'

/**
 * The list under the Timeline and the whole of the Flow (#198): one row per step, fold, to-do or
 * message. Only the rows on screen are in the page (a session can have thousands). Beside the
 * terminal the picked step's details open in place, under its row.
 */

const ROW = 30
const TURN = 42
const OVER = 10

export interface StepListProps {
  rows: ListRow[]
  label: string
  cwd: string
  live: boolean
  compact: boolean
  selected: string | null
  /** The step whose details are open: the picked one, else the current. */
  shown: string | null
  /** The step the session (or replay) is on: kept in view while `follow`. */
  current: string | null
  follow: boolean
  onFollow: (on: boolean) => void
  onSelect: (s: VizStep) => void
  onToggle: (id: string, open: boolean) => void
  /** The picked step's details, shown under its row (null: they show beside the list). */
  inline: ReactNode
  empty: string
}

export function StepList({ rows, label, cwd, live, compact, selected, shown, current, follow, onFollow, onSelect, onToggle, inline, empty }: StepListProps) {
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 600 })
  const [inlineH, setInlineH] = useState(0)
  const inlineAt = inline && selected ? rows.findIndex((r) => r.type === 'step' && r.id === selected) : -1

  // Each row's top; the details in place take their own height after their row.
  const { tops, height } = useMemo(() => {
    const tops = new Array<number>(rows.length)
    let y = 4
    rows.forEach((r, i) => {
      tops[i] = y
      y += (r.type === 'turn' ? TURN : ROW) + (i === inlineAt ? inlineH : 0)
    })
    return { tops, height: y + 8 }
  }, [rows, inlineAt, inlineH])
  const layout = useRef({ tops, rows })
  layout.current = { tops, rows }

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** Scrolls this list makes itself say nothing about what the user wants to look at. */
  const own = useRef(0)
  const show = (i: number, center: boolean) => {
    const el = box.current
    if (!el || i < 0) return
    const y = layout.current.tops[i]
    if (y >= el.scrollTop && y + ROW <= el.scrollTop + el.clientHeight) return
    own.current = performance.now()
    el.scrollTop = center ? y - el.clientHeight / 2 : y < el.scrollTop ? y - 8 : y + ROW + 8 - el.clientHeight
  }
  // Following: the current step stays in view, as rows come and as the list's box changes.
  const currentAt = useMemo(() => (current ? rowOfStep(rows, current) : -1), [rows, current])
  useLayoutEffect(() => {
    if (follow) show(currentAt, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, currentAt, height, view.height])
  // Picked elsewhere (the timeline, a file): bring its row into view, once.
  const picked = useRef(selected)
  useLayoutEffect(() => {
    if (picked.current === selected) return
    picked.current = selected
    if (selected) show(rowOfStep(rows, selected), true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, rows])

  const inlineBox = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = inlineBox.current
    if (!el) return
    const measure = () => setInlineH(el.offsetHeight)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [inlineAt, selected])

  const fresh = useFresh(rows)
  // One stop for Tab: the row last focused, else the picked or current one, else the first on screen.
  const [focused, setFocused] = useState<string | null>(null)
  const first = Math.max(0, lastAtOrAbove(tops, view.top) - OVER)
  const last = Math.min(rows.length, lastAtOrAbove(tops, view.top + view.height) + 1 + OVER)
  const stops = rows.slice(first, last).filter((r) => r.type !== 'turn')
  const stop = [focused, selected, current].find((id) => stops.some((r) => r.id === id)) ?? stops.find((r) => tops[rows.indexOf(r)] >= view.top)?.id ?? stops[0]?.id

  // The keys move through every row, also those not in the page yet: scroll there, then focus it.
  const wanted = useRef<string | null>(null)
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const step = stepOf(e)
    const id = (e.target as HTMLElement).dataset.row
    if (step === undefined || !id) return
    e.preventDefault()
    const all = rows.flatMap((r, i) => (r.type === 'turn' ? [] : [i]))
    const at = all.findIndex((i) => rows[i].id === id)
    const to = all[Math.max(0, Math.min(all.length - 1, at + step))]
    wanted.current = rows[to].id
    setFocused(rows[to].id)
    show(to, false)
    // This scroll is the user's: following stops when it leaves the current step.
    own.current = 0
  }
  useLayoutEffect(() => {
    const id = wanted.current
    const el = id && [...(box.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])].find((x) => x.dataset.row === id)
    if (!el) return
    wanted.current = null
    el.focus({ preventScroll: true })
  })

  if (!rows.length) return <div className="viz-void short">{empty}</div>
  return (
    <div
      className="viz-list"
      ref={box}
      role="group"
      aria-label={label}
      onKeyDown={move}
      onFocus={(e) => setFocused((e.target as HTMLElement).dataset.row ?? null)}
      onScroll={(e) => {
        const el = e.currentTarget
        setView({ top: el.scrollTop, height: el.clientHeight })
        if (performance.now() - own.current < 120 || currentAt < 0) return
        const y = tops[currentAt]
        onFollow(y + ROW > el.scrollTop && y < el.scrollTop + el.clientHeight)
      }}
    >
      <div className="viz-list-in" style={{ height }}>
        {rows.slice(first, last).map((r, k) => {
          const i = first + k
          const style = { top: tops[i], height: r.type === 'turn' ? TURN : ROW }
          return <Row key={r.id} row={r} style={style} cwd={cwd} live={live} compact={compact} selected={shown} current={current} tab={r.id === stop} fresh={fresh.has(r.id)} expandable={!!inline || compact} onSelect={onSelect} onToggle={onToggle} />
        })}
        {inlineAt >= 0 && (
          <div className="viz-inline viz-in" ref={inlineBox} style={{ top: tops[inlineAt] + ROW }}>
            {inline}
          </div>
        )}
      </div>
    </div>
  )
}

/** The last index whose top is at or above `y`. */
function lastAtOrAbove(tops: number[], y: number): number {
  let lo = 0
  let hi = tops.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tops[mid] <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

const startOf = (r: ListRow): number => (r.type === 'step' ? r.step.start : 0)

/** Rows of steps that came since the list was first drawn: they fade in, once. Scrolling to an old one does not. */
function useFresh(rows: ListRow[]): Set<string> {
  const newest = useRef(-1)
  const fresh = useRef(new Set<string>())
  return useMemo(() => {
    const top = rows.reduce((t, r) => Math.max(t, startOf(r)), 0)
    if (newest.current >= 0 && top > newest.current) fresh.current = new Set(rows.filter((r) => startOf(r) > newest.current).map((r) => r.id))
    if (top > newest.current) newest.current = top
    return fresh.current
  }, [rows])
}

function Row({ row: r, style, cwd, live, compact, selected, current, tab, fresh, expandable, onSelect, onToggle }: { row: ListRow; style: CSSProperties; cwd: string; live: boolean; compact: boolean; selected: string | null; current: string | null; tab: boolean; fresh: boolean; expandable: boolean; onSelect: (s: VizStep) => void; onToggle: (id: string, open: boolean) => void }) {
  const common = { 'data-row': r.id, tabIndex: tab ? 0 : -1, style }
  if (r.type === 'turn')
    return (
      <div className={`viz-row turn ${r.from}`} style={style} role="heading" aria-level={3} title={r.label}>
        <Icon name={r.from === 'user' ? 'message' : r.from === 'start' ? 'right' : 'other'} />
        <span className="viz-row-main">
          {r.from === 'deck' && <span className="viz-dim">MasterDeck: </span>}
          {r.from === 'notice' && <span className="viz-dim">Reported back: </span>}
          {r.label || '(no text)'}
        </span>
        <span className="viz-row-end">
          {r.steps} {r.steps === 1 ? 'step' : 'steps'}
          {r.ms !== null && ` · ${formatSpan(r.ms)}`}
        </span>
      </div>
    )
  if (r.type === 'todo')
    return (
      <button className={`viz-row todo ${r.status}`} {...common} title={r.label} aria-expanded={r.steps.length ? r.open : undefined} aria-disabled={!r.steps.length} onClick={() => r.steps.length && onToggle(r.id, !r.open)}>
        <TodoMark status={r.status} />
        <span className="viz-row-main">{r.label}</span>
        {!r.open && r.steps.length > 0 && <Chips steps={r.steps} max={compact ? 8 : 24} />}
        <span className="viz-row-end">
          {r.errors > 0 && <span className="bad">{r.errors} failed</span>}
          {r.steps.length ? formatSpan(r.ms) : r.status === 'pending' ? 'Not started' : ''}
        </span>
      </button>
    )
  const indent = { '--depth': r.depth } as CSSProperties
  if (r.type === 'fold') {
    const what = r.of === 'look' ? `Looked at ${r.steps.length} places` : `Its ${r.steps.length} ${r.steps.length === 1 ? 'step' : 'steps'}`
    return (
      <button className="viz-row fold" {...common} style={{ ...style, ...indent }} aria-expanded={r.open} onClick={() => onToggle(r.id, !r.open)}>
        <Time at={r.steps[0].start} />
        <span className="viz-kind-icon" style={{ color: kindVar(r.of === 'look' ? 'read' : 'agent') }}>
          <Icon name={r.open ? 'down' : 'right'} />
        </span>
        <span className="viz-row-main">
          {what} {!r.open && <span className="viz-dim">{r.steps.slice(0, 6).map((s) => (/^[\w./~-]+$/.test(s.label) ? s.label.slice(s.label.lastIndexOf('/') + 1) : shortLabel(s.label, cwd)) || s.tool).join(', ')}</span>}
        </span>
        <span className="viz-row-end">
          {r.errors > 0 && <span className="bad">{r.errors} failed</span>}
          {formatSpan(r.ms)}
        </span>
      </button>
    )
  }
  const s = r.step
  const on = s.id === selected
  const running = s.end === null && live
  const lines = stepLines(s)
  const took = s.end !== null ? formatSpan(s.end - s.start) : running ? '' : 'No result'
  const label = shortLabel(s.label, cwd)
  return (
    <button
      className={`viz-row step${on ? ' on' : ''}${s.id === current ? ' cur' : ''}${fresh ? ' viz-in' : ''}`}
      {...common}
      style={{ ...style, ...indent }}
      aria-expanded={expandable ? on : undefined}
      aria-pressed={expandable ? undefined : on}
      title={`${s.tool} ${label}${s.error ? `\n${s.error}` : ''}`}
      onClick={() => onSelect(s)}
    >
      <Time at={s.start} />
      <span className="viz-kind-icon" style={{ color: s.error ? 'var(--red)' : kindVar(s.kind) }} title={KIND_INFO[s.kind].name}>
        <Icon name={s.kind} />
      </span>
      <span className="viz-row-main">
        {s.tool} <span className="mono viz-dim2">{label}</span>
      </span>
      <span className="viz-row-end">
        {s.error ? <span className="bad">{s.denied ? 'Refused' : 'Failed'}</span> : running ? <span className={`viz-running${s.kind === 'ask' ? ' warn' : ''}`}>{s.kind === 'ask' ? 'Waiting' : 'Running'}</span> : lines ? <Lines {...lines} /> : null}
        {took && !(compact && (s.error || lines)) && <span className="viz-took">{took}</span>}
      </span>
    </button>
  )
}

const Time = ({ at }: { at: number }) => (
  <span className="viz-row-time" title={`${day(at)}, ${clock(at, true)}`}>
    {clock(at)}
  </span>
)

export const Lines = ({ add, del }: { add: number; del: number }) => (
  <span className="viz-lines">
    <span className="add">+{add}</span> <span className="del">−{del}</span>
  </span>
)

/** A folded to-do's steps as coloured marks. */
function Chips({ steps, max }: { steps: VizStep[]; max: number }) {
  return (
    <span className="viz-chips" aria-hidden="true">
      {steps.slice(0, max).map((s) => (
        <i key={s.id} style={{ '--c': s.error ? 'var(--red)' : kindVar(s.kind) } as CSSProperties} />
      ))}
      {steps.length > max && <small>+{steps.length - max}</small>}
    </span>
  )
}
