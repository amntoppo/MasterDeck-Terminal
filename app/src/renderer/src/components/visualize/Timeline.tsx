import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  canRewind,
  formatSize,
  formatSpan,
  isRewound,
  KIND_INFO,
  shortLabel,
  MARKER_INFO,
  stepShown,
  TimeScale,
  VIZ_KINDS,
  vizRange,
  workStretches,
  type Stretch,
  type VizFilter,
  type VizLane,
  type VizMarker,
  type VizModel,
  type VizStep,
  type VizTurn,
} from '@shared/visualize'
import { onTheme } from '../../theme'
import { kindVar, readTokens } from './colors'
import { Icon, ICONS } from './icons'
import { clock, day } from './time'

/**
 * The timeline (#189): one row per lane (main agent, each subagent, background work), a block per
 * tool call coloured by kind, and an Events row of markers. Drawn on a canvas, so thousands of
 * steps stay smooth: it draws only when something changed (data, size, zoom, hover), never in a loop.
 * Idle gaps are folded to a fixed width unless switched off.
 */

const AXIS_H = 28
const EVENTS_H = 22
const ROW_H = 34
/** A block is this tint of its kind's colour, with a stronger edge: calm next to a terminal all day. */
const FILL = 0.2
const EDGE = 0.5
/** A folded gap's width; narrower when many gaps would crowd the work out of a small pane. */
const GAP_MAX = 38
const GAP_MIN = 14
const MIN_W = 3
const TOKENS = ['bg', 'bg-2', 'bg-3', 'line', 'line-2', 'text', 'text-3', 'muted', 'faint', 'accent', 'red', 'on-accent', ...new Set([...Object.values(KIND_INFO).map((k) => k.token), ...Object.values(MARKER_INFO).map((m) => m.token)])]
const paths = {} as Record<VizStep['kind'] | 'cross', Path2D>
const TICKS = [1, 5, 15, 30, 60, 300, 900, 1800, 3600, 3 * 3600, 6 * 3600, 12 * 3600, 86_400].map((s) => s * 1000)

type Hit =
  | { x1: number; x2: number; y1: number; y2: number; step: VizStep }
  | { x1: number; x2: number; y1: number; y2: number; marker: VizMarker }
  | { x1: number; x2: number; y1: number; y2: number; gap: { from: number; to: number } }

export interface TimelineProps {
  model: VizModel
  filter: VizFilter
  now: number
  live: boolean
  /** Replay's moment, or null. */
  cursor: number | null
  selected: string | null
  onSelect: (s: VizStep | null) => void
  /** A prompt's marker was clicked. */
  onPrompt: (t: VizTurn) => void
  /** Rewind to a prompt (absent: not possible here). */
  onRewind?: (t: VizTurn) => void
  onMenu?: (at: { x: number; y: number }, of: { step: VizStep } | { turn: VizTurn }) => void
  /** Keep the newest work in view. */
  follow: boolean
  onFollow: (on: boolean) => void
  /** Fold idle gaps. */
  fold: boolean
  /** The session's folder: taken off the paths in labels. */
  cwd: string
  /** Moments from GitHub (#197), drawn with the transcript's markers. */
  extra: VizMarker[]
  /** The timeline in words, for a screen reader. */
  summary: string
}

export function Timeline({ model, filter, now, live, cursor, selected, onSelect, onPrompt, onRewind, onMenu, follow, onFollow, fold, cwd, extra, summary }: TimelineProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  /** null: fit the whole session to the width. */
  const [zoom, setZoom] = useState<number | null>(null)
  const [scrollX, setScrollX] = useState(0)
  const [theme, setTheme] = useState(0)
  const [tip, setTip] = useState<{ hit: Hit; x: number; y: number } | null>(null)
  const hits = useRef<Hit[]>([])
  const hover = useRef<string | null>(null)
  useEffect(() => onTheme(() => setTheme((n) => n + 1)), [])
  // The pane changed width (the side panel opened): what was under the pointer moved.
  useEffect(() => {
    hover.current = null
    setTip(null)
  }, [width])

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => setWidth(Math.max(0, Math.floor(el.clientWidth)))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const lanes: VizLane[] = useMemo(() => (filter.lane === null ? model.lanes : model.lanes.filter((l) => l.id === filter.lane)), [model.lanes, filter.lane])
  const range = useMemo(() => vizRange(model, now, live), [model, now, live])
  const stretches: Stretch[] = useMemo(
    () => (fold ? workStretches(model, range, now, live) : range.end > range.start ? [[range.start, range.end]] : []),
    [model, range, now, live, fold],
  )
  const gapPx = useMemo(() => {
    const gaps = Math.max(0, stretches.length - 1)
    return gaps ? Math.max(GAP_MIN, Math.min(GAP_MAX, Math.floor((width * 0.3) / gaps))) : GAP_MAX
  }, [stretches.length, width])
  const workMs = useMemo(() => stretches.reduce((n, s) => n + (s[1] - s[0]), 0), [stretches])
  /** The scale at which the whole session fits the width. */
  const fit = workMs > 0 ? Math.max(1e-7, (width - 24 - Math.max(0, stretches.length - 1) * gapPx) / workMs) : 1
  const scale = useMemo(() => new TimeScale(stretches, zoom ?? fit, gapPx), [stretches, zoom, fit, gapPx])
  const maxScroll = Math.max(0, scale.width + 24 - width)
  // Following: the newest work stays at the right edge.
  const left = follow && cursor === null ? maxScroll : Math.min(scrollX, maxScroll)
  const height = AXIS_H + EVENTS_H + lanes.length * ROW_H + 6

  const draw = useRef(() => {})
  draw.current = () => {
    const c = canvas.current
    if (!c || width <= 0) return
    const dpr = window.devicePixelRatio || 1
    if (c.width !== Math.round(width * dpr) || c.height !== Math.round(height * dpr)) {
      c.width = Math.round(width * dpr)
      c.height = Math.round(height * dpr)
    }
    const g = c.getContext('2d')
    if (!g) return
    if (!paths.read) for (const k of [...VIZ_KINDS, 'cross'] as const) paths[k] = new Path2D(ICONS[k])
    const tk = readTokens(TOKENS)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, width, height)
    g.fillStyle = tk.bg
    g.fillRect(0, 0, width, height)
    const X = (t: number) => scale.x(t) - left + 8
    const out: Hit[] = []
    const font = getComputedStyle(c).fontFamily
    g.textBaseline = 'middle'

    const rowY = (i: number) => AXIS_H + EVENTS_H + i * ROW_H
    g.lineWidth = 1
    // The main agent's turns, as a band behind its blocks: where it worked, as against where it waited.
    const mainRow = lanes.findIndex((l) => l.kind === 'main')
    if (mainRow >= 0) {
      g.fillStyle = tk['bg-2']
      model.turns.forEach((t, i) => {
        const next = model.turns[i + 1]
        const end = t.end ?? (next ? next.start : live ? now : t.last)
        const x1 = X(t.start)
        const x2 = X(end)
        if (x2 < 0 || x1 > width) return
        g.beginPath()
        g.roundRect(x1, rowY(mainRow) + 1, Math.max(1, x2 - x1), ROW_H - 2, 6)
        g.fill()
      })
    }

    // Folded gaps, between dashed lines.
    for (const gap of scale.gaps()) {
      const x = gap.x - left + 8
      if (x + gapPx < 0 || x > width) continue
      g.strokeStyle = tk['line-2']
      g.setLineDash([3, 3])
      g.beginPath()
      g.moveTo(Math.round(x) + 0.5, AXIS_H)
      g.lineTo(Math.round(x) + 0.5, height)
      g.moveTo(Math.round(x + gapPx) + 0.5, AXIS_H)
      g.lineTo(Math.round(x + gapPx) + 0.5, height)
      g.stroke()
      g.setLineDash([])
      out.push({ x1: x, x2: x + gapPx, y1: 0, y2: height, gap })
    }

    // The axis: clock ticks inside each stretch of work, a date where the day changes.
    const perPx = scale.pxPerMs > 0 ? 1 / scale.pxPerMs : Infinity
    const step = TICKS.find((s) => s >= perPx * 84) ?? TICKS[TICKS.length - 1]
    g.font = `12px ${font}`
    g.textAlign = 'left'
    let lastLabel = -Infinity
    let lastDay = ''
    // Where labels are: first the mark for now, or for replay's moment (kept inside the canvas, as vline does).
    const at = cursor !== null ? Math.min(width - 30, Math.max(30, X(cursor))) : live ? Math.min(width - 16, X(now)) : null
    const half = cursor !== null ? 32 : 18
    const labels: [number, number][] = at === null ? [] : [[at - half, at + half]]
    const free = (a: number, b: number) => !labels.some(([x1, x2]) => b > x1 && a < x2)
    scale.stretches.forEach(([a, b], si) => {
      if (X(b) < 0 || X(a) > width) return
      // A label may run over the folded gap beside it, never into the next stretch.
      const room = si === scale.stretches.length - 1 ? width : X(b) + gapPx
      const tz = new Date(a).getTimezoneOffset() * 60_000
      const first = Math.ceil((a - tz) / step) * step + tz
      const ticks: number[] = first > b || X(first) - X(a) > 90 ? [a] : []
      for (let t = first; t <= b && ticks.length < 4000; t += step) ticks.push(t)
      for (const t of ticks) {
        const x = X(t)
        if (x < -80 || x > width) continue
        g.strokeStyle = tk['line-2']
        g.beginPath()
        g.moveTo(Math.round(x) + 0.5, AXIS_H - 5)
        g.lineTo(Math.round(x) + 0.5, AXIS_H)
        g.stroke()
        if (x < lastLabel + 16) continue
        const d = day(t)
        const label = `${d !== lastDay ? `${d} ` : ''}${clock(t, step < 60_000)}`
        const w = g.measureText(label).width
        if (x + 4 + w > room || !free(x, x + 4 + w)) continue
        lastDay = d
        g.fillStyle = tk.muted
        g.fillText(label, x + 4, AXIS_H / 2)
        lastLabel = x + 4 + w
        labels.push([x, lastLabel])
      }
    })
    g.font = `11px ${font}`
    g.fillStyle = tk.muted
    g.textAlign = 'center'
    if (gapPx >= 28)
      for (const gap of scale.gaps()) {
        const x = gap.x - left + 8 + gapPx / 2
        if (x > 0 && x < width && free(x - 14, x + 14)) g.fillText('idle', x, AXIS_H / 2)
      }
    g.textAlign = 'left'

    // Blocks.
    const rows = new Map(lanes.map((l, i) => [l.id, i]))
    const lastPx = new Map<string, number>()
    g.font = `12px ${font}`
    for (const s of model.steps) {
      const row = rows.get(s.lane)
      if (row === undefined || !stepShown(s, filter)) continue
      const x1 = X(s.start)
      if (x1 > width) break
      // Out of the conversation: greyed, still there to look at.
      const gone = isRewound(s, cursor)
      const running = s.end === null && live && !gone
      const x2 = Math.max(x1 + MIN_W, X(s.end ?? (running ? now : s.start)))
      if (x2 < 0) continue
      const later = cursor !== null && s.start > cursor
      const plain = !s.error && s.id !== selected && s.id !== hover.current
      // Zoomed out, many blocks share a pixel: one of a kind is enough.
      const px = `${s.lane}:${s.kind}:${gone}`
      if (plain && x2 - x1 <= MIN_W && lastPx.get(px) === Math.floor(x1)) continue
      lastPx.set(px, Math.floor(x1))
      const y = rowY(row) + 5
      const h = ROW_H - 10
      const w = Math.max(MIN_W, x2 - x1 - 1)
      const color = tk[gone ? 'faint' : s.error ? 'red' : KIND_INFO[s.kind].token]
      const dim = later ? 0.25 : gone ? 0.6 : 1
      const box = new Path2D()
      box.roundRect(x1 + 0.5, y + 0.5, Math.max(1, w - 1), h - 1, Math.min(4, w / 2))
      g.fillStyle = color
      // Too narrow for an edge and a tint: solid enough to be seen.
      g.globalAlpha = (w <= 5 ? 0.75 : FILL) * dim
      g.fill(box)
      if (w > 5) {
        g.globalAlpha = EDGE * dim
        g.strokeStyle = color
        if (running) g.setLineDash([3, 3])
        g.stroke(box)
        g.setLineDash([])
      }
      g.globalAlpha = dim
      const inX = Math.max(x1, 0) + 5
      const room = x1 + w - inX
      if (room > 18) {
        g.save()
        g.clip(box)
        g.translate(inX, y + h / 2 - 6)
        g.scale(0.75, 0.75)
        g.lineWidth = 1.8
        g.lineCap = 'round'
        g.lineJoin = 'round'
        g.strokeStyle = color
        g.stroke(paths[s.error ? 'cross' : s.kind])
        g.restore()
      }
      if (room > 60) {
        g.save()
        g.beginPath()
        g.rect(x1, y, w - 5, h)
        g.clip()
        g.fillStyle = gone ? tk.muted : tk.text
        const label = shortLabel(s.label, cwd)
        g.fillText(s.kind === 'agent' || s.kind === 'mcp' || !label ? `${s.tool} ${label}` : label, inX + 17, y + h / 2 + 0.5)
        g.restore()
      }
      if (s.id === selected || s.id === hover.current) {
        const ring = new Path2D()
        ring.roundRect(x1 - 1, y - 1, w + 2, h + 2, 5)
        g.strokeStyle = tk.text
        g.globalAlpha = s.id === selected ? 1 : 0.6
        g.lineWidth = s.id === selected ? 2 : 1
        g.stroke(ring)
        g.lineWidth = 1
      }
      g.globalAlpha = 1
      out.push({ x1, x2: Math.max(x2, x1 + 5), y1: rowY(row), y2: rowY(row) + ROW_H, step: s })
    }

    // Markers, in the Events row.
    g.font = `12px ${font}`
    g.textAlign = 'center'
    const my = AXIS_H + EVENTS_H / 2 + 0.5
    for (const k of extra.length ? [...model.markers, ...extra] : model.markers) {
      if (filter.lane !== null && k.lane !== filter.lane) continue
      if (filter.errorsOnly && k.type !== 'error' && k.type !== 'retry' && k.type !== 'permission' && k.type !== 'checks-bad') continue
      const x = X(k.at)
      if (x < -8 || x > width + 8) continue
      g.globalAlpha = cursor !== null && k.at > cursor ? 0.25 : isRewound(k, cursor) ? 0.4 : 1
      g.fillStyle = tk[MARKER_INFO[k.type].token]
      g.fillText(MARKER_INFO[k.type].glyph, x, my)
      out.push({ x1: x - 7, x2: x + 7, y1: AXIS_H, y2: AXIS_H + EVENTS_H, marker: k })
    }
    g.globalAlpha = 1
    g.textAlign = 'left'

    // Now, and replay's moment.
    const vline = (t: number, color: string, label: string) => {
      const x = Math.round(X(t)) + 0.5
      if (x < 0 || x > width) return
      g.strokeStyle = color
      g.beginPath()
      g.moveTo(x, 4)
      g.lineTo(x, height)
      g.stroke()
      g.font = `600 11px ${font}`
      const w = g.measureText(label).width + 8
      const lx = Math.min(width - w, Math.max(0, x - w / 2))
      g.fillStyle = color
      g.fillRect(lx, 2, w, 13)
      g.fillStyle = tk['on-accent']
      g.fillText(label, lx + 4, 9)
    }
    if (live && cursor === null) vline(now, tk.accent, 'Now')
    if (cursor !== null) vline(cursor, tk.text, clock(cursor, true))
    hits.current = out
  }
  useEffect(() => draw.current(), [model, filter, now, live, cursor, selected, width, height, scale, left, theme, extra])

  const hitAt = (e: { clientX: number; clientY: number }): { hit: Hit | null; x: number; y: number } => {
    const r = canvas.current!.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    let gap: Hit | null = null
    for (let i = hits.current.length - 1; i >= 0; i--) {
      const h = hits.current[i]
      if (x < h.x1 || x > h.x2 || y < h.y1 || y > h.y2) continue
      if ('gap' in h) gap ??= h
      else return { hit: h, x, y }
    }
    return { hit: gap, x, y }
  }
  const turnOf = (h: Hit | null): VizTurn | null => (h && 'marker' in h && h.marker.turn !== undefined ? (model.turns.find((t) => t.n === h.marker.turn) ?? null) : null)
  const idOf = (h: Hit | null) => (h && 'step' in h ? h.step.id : h && 'marker' in h ? h.marker.id : h ? `gap${h.x1}` : null)

  /** Zoom by `factor`, keeping the moment under pixel `px` where it is. */
  const zoomAt = (factor: number, px: number) => {
    const t = scale.t(left + px - 8)
    const next = Math.min(2, Math.max(fit, scale.pxPerMs * factor))
    if (next <= fit * 1.0001) {
      setZoom(null)
      setScrollX(0)
      return
    }
    onFollow(false)
    setZoom(next)
    setScrollX(Math.max(0, new TimeScale(stretches, next, gapPx).x(t) - px + 8))
  }
  const pan = (dx: number) => {
    if (maxScroll <= 0) return
    onFollow(false)
    setScrollX(Math.max(0, Math.min(maxScroll, left + dx)))
  }
  const fns = useRef({ zoomAt, pan })
  fns.current = { zoomAt, pan }

  // Wheel: sideways pans, pinch or ⌘/Ctrl + wheel zooms; a plain vertical wheel scrolls the lanes.
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        fns.current.zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - c.getBoundingClientRect().left)
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault()
        fns.current.pan(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX)
      }
    }
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  }, [])

  // Replay moved to a moment that is off screen: bring it into view.
  useEffect(() => {
    if (cursor === null || width <= 0) return
    const x = scale.x(cursor) - left + 8
    if (x < 20 || x > width - 20) setScrollX(Math.max(0, Math.min(maxScroll, scale.x(cursor) - width / 2)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor])

  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)

  return (
    <div className="viz-tl">
      <div className="viz-tl-scroll">
        <div className="viz-tl-gutter" style={{ height }}>
          <div className="viz-tl-tools" style={{ height: AXIS_H }}>
            <button className="btn" onClick={() => zoomAt(1 / 1.6, width / 2)} title="Zoom out (−)" aria-label="Zoom out">
              −
            </button>
            <button className="btn" onClick={() => zoomAt(1.6, width / 2)} title="Zoom in (+). Pinch or ⌘ + scroll zooms at the pointer" aria-label="Zoom in">
              +
            </button>
            <button className="btn" onClick={() => (setZoom(null), setScrollX(0))} disabled={zoom === null} title="Show the whole session (0)">
              Fit
            </button>
          </div>
          <div className="viz-tl-lane events" style={{ height: EVENTS_H }}>
            Events
          </div>
          {lanes.map((l) => (
            <div key={l.id} className={`viz-tl-lane ${l.kind}`} style={{ height: ROW_H }} title={l.detail ? `${l.name}: ${l.detail}` : l.name}>
              <b>{l.name}</b>
              {l.detail && <span>{l.detail}</span>}
            </div>
          ))}
        </div>
        <div className="viz-tl-canvas" ref={wrap}>
          <canvas
            ref={canvas}
            style={{ width, height }}
            tabIndex={0}
            role="img"
            aria-label={`Timeline. ${summary}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              drag.current = { x: e.clientX, left, moved: false }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (d) {
                if (!d.moved && Math.abs(e.clientX - d.x) < 4) return
                d.moved = true
                if (maxScroll > 0) {
                  onFollow(false)
                  setScrollX(Math.max(0, Math.min(maxScroll, d.left - (e.clientX - d.x))))
                }
                if (tip) setTip(null)
                return
              }
              const { hit, x, y } = hitAt(e)
              const id = idOf(hit)
              if (id === idOf(tip?.hit ?? null)) return
              hover.current = hit && 'step' in hit ? hit.step.id : null
              setTip(hit ? { hit, x, y: hit.y2 === height ? y : hit.y2 } : null)
              requestAnimationFrame(() => draw.current())
            }}
            onPointerUp={(e) => {
              const d = drag.current
              drag.current = null
              if (d?.moved) return
              const { hit } = hitAt(e)
              const turn = turnOf(hit)
              if (turn) onPrompt(turn)
              else onSelect(hit && 'step' in hit ? hit.step : null)
            }}
            onContextMenu={(e) => {
              if (!onMenu) return
              const { hit } = hitAt(e)
              const turn = turnOf(hit)
              const of = turn && turn.from !== 'notice' ? { turn } : hit && 'step' in hit ? { step: hit.step } : null
              if (!of) return
              e.preventDefault()
              setTip(null)
              onMenu({ x: e.clientX, y: e.clientY }, of)
            }}
            onPointerLeave={(e) => {
              if (drag.current) return
              // Into the tip, which holds Rewind to here.
              if (e.relatedTarget instanceof Element && e.relatedTarget.closest('.viz-tip')) return
              hover.current = null
              setTip(null)
              requestAnimationFrame(() => draw.current())
            }}
            onDoubleClick={(e) => zoomAt(2, e.clientX - e.currentTarget.getBoundingClientRect().left)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') pan(-120)
              else if (e.key === 'ArrowRight') pan(120)
              else if (e.key === '+' || e.key === '=') zoomAt(1.6, width / 2)
              else if (e.key === '-') zoomAt(1 / 1.6, width / 2)
              else if (e.key === '0') (setZoom(null), setScrollX(0))
              else return
              e.preventDefault()
            }}
          />
          {tip && <Tip tip={tip} width={width} now={now} live={live} lanes={model.lanes} cwd={cwd} turn={turnOf(tip.hit)} upTo={cursor} onRewind={onRewind} onLeave={() => setTip(null)} />}
        </div>
      </div>
    </div>
  )
}

function Tip({ tip, width, now, live, lanes, cwd, turn, upTo, onRewind, onLeave }: { tip: { hit: Hit; x: number; y: number }; width: number; now: number; live: boolean; lanes: VizLane[]; cwd: string; turn: VizTurn | null; /** Replay's moment. */ upTo: number | null; onRewind?: (t: VizTurn) => void; onLeave: () => void }) {
  const h = tip.hit
  const style = { left: Math.max(4, Math.min(tip.x + 10, width - 330)), top: tip.y + 6 }
  if ('gap' in h)
    return (
      <div className="viz-tip" style={style}>
        <b>Nothing happened for {formatSpan(h.gap.to - h.gap.from)}</b>
        <div className="viz-tip-sub">
          {day(h.gap.from)} {clock(h.gap.from, false)} → {day(h.gap.to)} {clock(h.gap.to, false)}. Folded: “Fold idle time” in the filter shows it to scale.
        </div>
      </div>
    )
  if ('marker' in h) {
    const can = !!onRewind && canRewind(turn)
    // Right under the marker, no gap: the pointer can move into it to press the button.
    return (
      <div className={`viz-tip${can ? ' act' : ''}`} style={can ? { left: Math.max(4, Math.min(tip.x - 24, width - 330)), top: tip.y - 2 } : style} onPointerLeave={can ? onLeave : undefined}>
        <b style={{ color: `var(--${MARKER_INFO[h.marker.type].token})` }}>
          {MARKER_INFO[h.marker.type].glyph} {MARKER_INFO[h.marker.type].name}
        </b>
        <span className="viz-tip-at">{clock(h.marker.at, true)}</span>
        <div className="viz-tip-text">{h.marker.text}</div>
        {isRewound(h.marker, upTo) && <div className="viz-tip-sub">Rewound: no longer in the conversation</div>}
        {can && (
          <button
            className="btn"
            onClick={() => {
              onLeave()
              onRewind(turn)
            }}
          >
            Rewind to here…
          </button>
        )}
      </div>
    )
  }
  const s = h.step
  const gone = isRewound(s, upTo)
  const lane = lanes.find((l) => l.id === s.lane)
  const took = s.end !== null ? formatSpan(s.end - s.start) : live && !gone ? `running for ${formatSpan(Math.max(0, now - s.start))}` : 'no result'
  return (
    <div className="viz-tip" style={style}>
      <b>
        <span className="viz-kind-icon" style={{ color: s.error ? 'var(--red)' : kindVar(s.kind) }}>
          <Icon name={s.kind} />
        </span>
        {s.tool}
      </b>
      <span className="viz-tip-at">
        {clock(s.start, true)} · {took}
        {s.bytes !== undefined && ` · ${formatSize(s.bytes)}`}
      </span>
      {s.label && <div className="viz-tip-text mono">{shortLabel(s.label, cwd)}</div>}
      {s.error && <div className="viz-tip-err">{s.denied ? 'Refused: ' : 'Error: '}{s.error}</div>}
      <div className="viz-tip-sub">
        {gone && 'Rewound · '}
        {KIND_INFO[s.kind].name}
        {lane && lane.kind !== 'main' && ` · ${lane.name}`} · click for the full input and output
      </div>
    </div>
  )
}
