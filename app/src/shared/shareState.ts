/**
 * Every state that reaches a window is a fresh copy, so nothing in it is the object it was a push
 * ago and every view draws again, whatever changed. `share(prev, next)` gives back `next` built
 * from `prev`'s objects wherever the two hold the same data: an unchanged session is the same
 * object as before, an unchanged list the same list, and an unchanged state `prev` itself (which
 * React does not draw at all). Views then compare by reference and skip what did not change.
 *
 * Only plain JSON data (what a state is): objects, arrays, strings, numbers, booleans, null.
 * `prev` is never changed; what is new in `next` is used as it came.
 */
export function share<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev
  if (typeof prev !== 'object' || typeof next !== 'object' || prev === null || next === null) return next
  const pa = Array.isArray(prev)
  if (pa !== Array.isArray(next)) return next
  if (pa) {
    const p = prev as unknown as unknown[]
    const n = next as unknown as unknown[]
    let same = p.length === n.length
    // Lists are matched by place: a row that moved is a new row to its view either way.
    for (let i = 0; i < n.length; i++) {
      const v = i < p.length ? share(p[i], n[i]) : n[i]
      if (v !== p[i]) same = false
      n[i] = v
    }
    return same ? prev : next
  }
  const p = prev as Record<string, unknown>
  const n = next as Record<string, unknown>
  let same = true
  let count = 0
  for (const k in n) {
    count++
    const had = Object.prototype.hasOwnProperty.call(p, k)
    const v = had ? share(p[k], n[k]) : n[k]
    if (!had || v !== p[k]) same = false
    n[k] = v
  }
  if (same) for (const k in p) if (count-- <= 0) break
  return same && count === 0 ? prev : next
}

/** Two values hold the same data (as JSON would see them: an undefined property is an absent one). */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const y = b as unknown[]
    return a.length === y.length && a.every((v, i) => sameData(v, y[i]))
  }
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  for (const k of Object.keys(x)) if (!sameData(x[k], y[k])) return false
  for (const k of Object.keys(y)) if (!(k in x) && y[k] !== undefined) return false
  return true
}
