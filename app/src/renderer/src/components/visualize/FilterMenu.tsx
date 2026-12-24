import { useEffect, useRef, useState } from 'react'
import { KIND_INFO, NO_VIZ_FILTER, type VizFilter, type VizKind, type VizLane, type VizStats } from '@shared/visualize'
import { FAMILIES } from '@shared/vizView'
import { Icon } from './icons'

/** What the views show: kinds of step by colour family, one agent, only failures; and how the timeline is drawn. */
export function FilterMenu({ filter, onFilter, stats, used, lanes, compact, fold, onFold }: { filter: VizFilter; onFilter: (f: VizFilter) => void; stats: VizStats; /** The kinds on screen: rewound steps are drawn but not counted. */ used: ReadonlySet<VizKind>; lanes: VizLane[]; compact: boolean; /** Idle time folded (null: this view has no time axis). */ fold: boolean | null; onFold: (on: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // This menu first; the details panel behind it stays.
      e.stopImmediatePropagation()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', esc, true)
    }
  }, [open])
  const off = (kinds: readonly string[]) => kinds.every((k) => (filter.hidden as string[]).includes(k))
  const families = FAMILIES.map((f) => ({ ...f, count: f.kinds.reduce((n, k) => n + stats.byKind[k], 0), off: off(f.kinds) }))
  const on = families.filter((f) => f.off).length + (filter.lane !== null ? 1 : 0) + (filter.errorsOnly ? 1 : 0)
  return (
    <div className="viz-menu-box" ref={box}>
      <button ref={button} className={`viz-ib${compact ? '' : ' wide'}${on ? ' on' : ''}`} aria-expanded={open} aria-label={on ? `Filter, ${on} on` : 'Filter'} title="Choose which steps show" onClick={() => setOpen(!open)}>
        <Icon name="filter" />
        {!compact && <span>Filter</span>}
        {on > 0 && <b>{on}</b>}
      </button>
      {open && (
        <div className="viz-menu viz-in" role="group" aria-label="Filter">
          {families
            .filter((f) => f.off || f.kinds.some((k) => used.has(k)))
            .map((f) => (
              <label key={f.id}>
                <input type="checkbox" checked={!f.off} onChange={() => onFilter({ ...filter, hidden: f.off ? filter.hidden.filter((k) => !f.kinds.includes(k)) : [...filter.hidden, ...f.kinds] })} />
                <span className="viz-kind-icon" style={{ color: `var(--${KIND_INFO[f.icon].token})` }}>
                  <Icon name={f.icon} />
                </span>
                {f.name}
                <span className="viz-menu-n">{f.count}</span>
              </label>
            ))}
          <label className="line">
            <input type="checkbox" checked={filter.errorsOnly} onChange={(e) => onFilter({ ...filter, errorsOnly: e.target.checked })} />
            Only failed steps
            <span className="viz-menu-n">{stats.errors + stats.denied}</span>
          </label>
          {lanes.length > 1 && (
            <select aria-label="Agent" value={filter.lane ?? ''} onChange={(e) => onFilter({ ...filter, lane: e.target.value || null })}>
              <option value="">All agents</option>
              {lanes.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                  {l.detail ? `: ${l.detail.slice(0, 40)}` : ''}
                </option>
              ))}
            </select>
          )}
          {fold !== null && (
            <label className="line" title="Squeeze stretches where nothing happened into a narrow column">
              <input type="checkbox" checked={fold} onChange={(e) => onFold(e.target.checked)} />
              Fold idle time
            </label>
          )}
          {on > 0 && (
            <button className="btn" onClick={() => onFilter(NO_VIZ_FILTER)}>
              Clear the filter
            </button>
          )}
        </div>
      )}
    </div>
  )
}
