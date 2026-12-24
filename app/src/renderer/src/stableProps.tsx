import { createElement, memo, useRef, type ComponentType } from 'react'
import { sameData } from '@shared/shareState'

type Props = Record<string, unknown>

/** Every prop that is not a function holds the same data in both. */
export function sameDataProps(a: Props, b: Props): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) {
    if (!(k in b)) return false
    const x = a[k]
    const y = b[k]
    if (typeof x === 'function' && typeof y === 'function') continue
    if (!sameData(x, y)) return false
  }
  return true
}

/**
 * A component that draws again only when its data changed (`same`, by default every prop that is
 * not a function compared as data). Its handlers are passed as functions that never change and
 * call the newest one, so a parent that makes new closures at every render (a list with many rows)
 * costs the rows nothing, and no row ever calls an old closure. Only for handlers called from
 * events and effects: a function the component calls while drawing would not make it draw again.
 */
export function steady<P extends object>(Comp: ComponentType<P>, same: (a: P, b: P) => boolean = sameDataProps as never): ComponentType<P> {
  const Inner = memo(Comp, same)
  function Steady(props: P) {
    const latest = useRef(props)
    latest.current = props
    const proxies = useRef(new Map<string, (...args: unknown[]) => unknown>())
    const out: Props = {}
    for (const [k, v] of Object.entries(props)) {
      if (typeof v !== 'function') {
        out[k] = v
        continue
      }
      let p = proxies.current.get(k)
      if (!p) {
        p = (...args) => ((latest.current as Props)[k] as ((...a: unknown[]) => unknown) | undefined)?.(...args)
        proxies.current.set(k, p)
      }
      out[k] = p
    }
    return createElement(Inner, out as P)
  }
  Steady.displayName = `steady(${Comp.displayName || Comp.name || 'Component'})`
  return Steady
}
