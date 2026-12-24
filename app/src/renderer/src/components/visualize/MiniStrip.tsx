import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isRewound, KIND_INFO, MAIN, stepShown, TimeScale, vizRange, workStretches, type VizFilter, type VizModel, type VizStep } from '@shared/visualize'
import { onTheme } from '../../theme'
import { readTokens } from './colors'

/**
 * Beside the terminal, the timeline as a thin strip (#198): the main agent on the first line,
 * subagents and background work on the second. The list under it has the same steps; click a block
 * to pick its step.
 */
const LINE = 14
const GAP = 3
const PAD = 5
const FOLD_PX = 6
const TOKENS = ['bg', 'bg-3', 'faint', 'text', 'red', ...new Set(Object.values(KIND_INFO).map((k) => k.token))]

export function MiniStrip({ model, filter, now, live, cursor, selected, summary, onSelect }: { model: VizModel; filter: VizFilter; now: number; live: boolean; cursor: number | null; selected: string | null; summary: string; onSelect: (s: VizStep) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [theme, setTheme] = useState(0)
  useEffect(() => onTheme(() => setTheme((n) => n + 1)), [])
  useLayoutEffect(() => {
    const el = canvas.current?.parentElement
    if (!el) return
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const two = model.lanes.length > 1
  const height = PAD * 2 + LINE + (two ? LINE + GAP : 0)
  const scale = useMemo(() => {
    const st = workStretches(model, vizRange(model, now, live), now, live)
    const work = st.reduce((n, s) => n + s[1] - s[0], 0)
    const gap = Math.min(FOLD_PX, (width * 0.3) / Math.max(1, st.length - 1))
    return new TimeScale(st, work > 0 ? Math.max(0, width - PAD * 2 - (st.length - 1) * gap) / work : 0, gap)
  }, [model, now, live, width])
  const hits = useRef<{ x1: number; x2: number; y: number; step: VizStep }[]>([])

  useEffect(() => {
    const c = canvas.current
    const g = c?.getContext('2d')
    if (!c || !g || width <= 0) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(width * dpr)
    c.height = Math.round(height * dpr)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const tk = readTokens(TOKENS)
    const out: typeof hits.current = []
    const last = new Map<string, number>()
    for (const s of model.steps) {
      if (!stepShown(s, filter)) continue
      const x1 = PAD + scale.x(s.start)
      const gone = isRewound(s, cursor)
      const x2 = Math.max(x1 + 2.5, PAD + scale.x(s.end ?? (live && !gone ? now : s.start)))
      const y = PAD + (s.lane === MAIN ? 0 : LINE + GAP)
      const color = tk[gone ? 'faint' : s.error ? 'red' : KIND_INFO[s.kind].token]
      // Many blocks on one pixel: one of a colour is enough.
      const key = `${y}${color}`
      const picked = s.id === selected
      if (!picked && last.get(key) === Math.floor(x1) && x2 - x1 <= 3) continue
      last.set(key, Math.floor(x1))
      const w = Math.max(2, x2 - x1 - 1)
      const dim = cursor !== null && s.start > cursor ? 0.25 : gone ? 0.5 : 1
      g.fillStyle = color
      g.globalAlpha = (w > 4 ? 0.28 : 0.7) * dim
      g.beginPath()
      g.roundRect(x1, y, w, LINE, Math.min(2.5, w / 2))
      g.fill()
      if (w > 4) {
        g.globalAlpha = 0.6 * dim
        g.strokeStyle = color
        g.stroke()
      }
      if (picked) {
        g.globalAlpha = 1
        g.strokeStyle = tk.text
        g.lineWidth = 2
        g.strokeRect(x1 - 1, y - 1, w + 2, LINE + 2)
        g.lineWidth = 1
      }
      out.push({ x1, x2: x1 + w, y, step: s })
    }
    g.globalAlpha = 1
    if (cursor !== null) {
      g.fillStyle = tk.text
      g.fillRect(PAD + scale.x(cursor), 0, 1, height)
    }
    hits.current = out
  }, [model, filter, now, live, cursor, selected, scale, width, height, theme])

  return (
    <div className="viz-mini">
      <canvas
        ref={canvas}
        style={{ width, height }}
        role="img"
        aria-label={summary}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - r.left
          const y = e.clientY - r.top
          // The nearest block on the line clicked, within a finger's reach.
          let best: VizStep | null = null
          let far = 10
          for (const h of hits.current) {
            if (Math.abs(y - (h.y + LINE / 2)) > LINE / 2 + 3) continue
            const d = x < h.x1 ? h.x1 - x : x > h.x2 ? x - h.x2 : 0
            if (d < far) ((far = d), (best = h.step))
          }
          if (best) onSelect(best)
        }}
      />
    </div>
  )
}
