import { KIND_INFO, MARKER_INFO, type MarkerType, type VizKind } from '@shared/visualize'

/** A kind's or a marker's colour as CSS: always a theme token, never a literal. */
export const kindVar = (k: VizKind): string => `var(--${KIND_INFO[k].token})`
export const markerVar = (t: MarkerType): string => `var(--${MARKER_INFO[t].token})`

/** Theme tokens as the canvas needs them: read from <html> when drawing (a theme switch redraws). */
export function readTokens(names: readonly string[]): Record<string, string> {
  const css = getComputedStyle(document.documentElement)
  const out: Record<string, string> = {}
  for (const n of names) out[n] = css.getPropertyValue(`--${n}`).trim()
  return out
}
