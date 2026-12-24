import { setConfig } from '@shared/appConfig'
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import type { DeckApi } from '@shared/ipc'
import type { AppState } from '@shared/types'
import { share } from '@shared/shareState'
import { applyPart } from '@shared/statePart'

declare global {
  interface Window {
    deck: DeckApi
  }
}

export const deck = (): DeckApi => window.deck

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null)
  useEffect(() => {
    let alive = true
    void deck()
      .getState()
      .then((s) => {
        if (alive && s) {
          setConfig(s.config)
          setState((cur) => cur ?? s)
        }
      })
    const whole = (s: AppState) => {
      setConfig(s.config)
      // Unchanged parts stay the objects they were, and an unchanged state draws nothing (`share`).
      setState((cur) => (cur ? share(cur, s) : s))
    }
    // The Mac's window gets only the parts that changed, on top of the state it read first; a
    // part that comes before that read (or after one that found no state yet) asks for it again.
    let asking = false
    const partOf = deck().onStatePart
    const off = partOf
      ? partOf((part) => {
          if (part.set.config) setConfig(part.set.config)
          setState((cur) => {
            if (cur) return share(cur, applyPart(cur, part))
            if (!asking) {
              asking = true
              void deck()
                .getState()
                .then((s) => {
                  asking = false
                  if (alive && s) setState((c) => c ?? s)
                })
            }
            return cur
          })
        })
      : deck().onState(whole)
    return () => {
      alive = false
      off()
    }
  }, [])
  return state
}

/**
 * Whether the part of the window a component sits in is shown. The Details panel stays mounted
 * while closed (its drafts live in it), so it says so here; everything else is shown by default.
 */
export const ShownContext = createContext(true)

const onPageVisible = (cb: () => void) => {
  document.addEventListener('visibilitychange', cb)
  return () => document.removeEventListener('visibilitychange', cb)
}
const pageVisible = () => document.visibilityState !== 'hidden'

/**
 * Whether anyone can see this component: its part of the window is shown (`ShownContext`) and the
 * window itself is (not hidden or minimised; a browser tab in front). Timers and polls that only
 * keep the screen fresh stop while it is false, and run at once when it turns true.
 */
export function useLooking(): boolean {
  const shown = useContext(ShownContext)
  const visible = useSyncExternalStore(onPageVisible, pageVisible, () => true)
  return shown && visible
}

/** Re-render every `ms` so "3m ago" labels move; not while nobody can see them (`useLooking`). */
export function useNow(ms = 5000): number {
  const [now, setNow] = useState(Date.now())
  const looking = useLooking()
  useEffect(() => {
    if (!looking) return
    // Back on screen after a pause: the labels move now, not a tick later (the same value re-renders nothing).
    setNow((n) => (Date.now() - n >= ms ? Date.now() : n))
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms, looking])
  return now
}

export function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage unavailable; nothing to persist
  }
}

export const KIND_COLOR: Record<string, string> = {
  ASSIGN: 'var(--purple)',
  START: 'var(--purple)',
  REVIEW: 'var(--accent)',
  CI: 'var(--red)',
  STALE: 'var(--amber)',
  ORPHAN: 'var(--grey)',
  MEETING: 'var(--teal)',
  CHAT: 'var(--text-3)',
}
