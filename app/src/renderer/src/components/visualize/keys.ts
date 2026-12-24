import type { KeyboardEvent } from 'react'

/** How far a key moves in a list (undefined: it does not). */
export const stepOf = (e: KeyboardEvent): number | undefined => (e.metaKey || e.ctrlKey || e.altKey ? undefined : { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key])

/** ↑ ↓ Home End between the rows of a list; Enter and Space press the row (a button) by themselves. */
export function moveInList(e: KeyboardEvent<HTMLElement>, row: string): void {
  const step = stepOf(e)
  const from = (e.target as HTMLElement).closest<HTMLElement>(row)
  if (step === undefined || !from) return
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>(row)]
  const i = all.indexOf(from) + step
  all[Math.max(0, Math.min(all.length - 1, i))]?.focus()
  e.preventDefault()
}
