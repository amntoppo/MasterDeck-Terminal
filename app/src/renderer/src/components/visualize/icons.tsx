import type { VizKind } from '@shared/visualize'

/** The tab's icons on a 16 px grid, as strokes: one per tool kind and a few for controls. The canvas draws the same paths. */
const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`

export type IconName = VizKind | 'check' | 'cross' | 'message' | 'filter' | 'play' | 'pause' | 'back' | 'forward' | 'down' | 'right' | 'file' | 'dot' | 'close' | 'rewind' | 'list' | 'timeline' | 'flow'

export const ICONS: Record<IconName, string> = {
  read: `${circle(7, 7, 4.5)}M10.5 10.5L14 14`,
  edit: 'M3 13l.8-3.2L11 2.6l2.4 2.4-7.2 7.2z',
  bash: 'M3 4l4 4-4 4M8.5 12.5H13',
  web: `${circle(8, 8, 6)}M2 8h12M8 2c4 4 4 8 0 12M8 2c-4 4-4 8 0 12`,
  mcp: 'M6 2v3M10 2v3M4 5h8v3a4 4 0 0 1-8 0zM8 12v2.5',
  agent: `${circle(8, 5, 2.7)}M3 14c.5-3.3 2.3-5 5-5s4.5 1.7 5 5`,
  ask: 'M8 2.5v7M8 12.9v.2',
  plan: 'M2.5 4l1.2 1.2L6 3M2.5 11l1.2 1.2L6 10M8.5 4.5H14M8.5 11.5H14',
  other: `${circle(3.5, 8, 0.7)}${circle(8, 8, 0.7)}${circle(12.5, 8, 0.7)}`,
  check: 'M3 8.5l3.2 3.2L13 4.5',
  cross: 'M4 4l8 8M12 4l-8 8',
  message: 'M2.5 3h11v8H7l-3 2.5V11H2.5z',
  filter: 'M2.5 4h11M4.5 8h7M6.5 12h3',
  play: 'M5 3.5v9l7-4.5z',
  pause: 'M5.5 3.5v9M10.5 3.5v9',
  back: 'M10.5 3.5L6 8l4.5 4.5',
  forward: 'M5.5 3.5L10 8l-4.5 4.5',
  down: 'M4 6l4 4 4-4',
  right: 'M6 4l4 4-4 4',
  file: 'M4 2h5l3 3v9H4zM9 2v3h3',
  dot: circle(8, 8, 2.2),
  rewind: 'M3 2.8v4h4M3.4 6.8a5.3 5.3 0 1 1-.5 3.4',
  close: 'M4 4l8 8M12 4l-8 8',
  list: 'M5.5 4H14M5.5 8H14M5.5 12H14M2.5 4h.1M2.5 8h.1M2.5 12h.1',
  timeline: 'M2 13.5h12M3 4h5M5 7.5h6M8 11h5',
  flow: `${circle(4, 4, 1.8)}${circle(4, 12, 1.8)}${circle(12, 8, 1.8)}M5.8 4h1.7a2 2 0 0 1 2 2v.2M5.8 12h1.7a2 2 0 0 0 2-2v-.2M9.5 8h.7`,
}

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={`viz-i${className ? ` ${className}` : ''}`} viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}
