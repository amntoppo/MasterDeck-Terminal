import { useCallback, useEffect, useRef, useState } from 'react'
import { sessionTicket } from '@shared/derive'
import { choosePr, sessionPrUrls } from '@shared/githubBar'
import type { PrDetail } from '@shared/prDetail'
import type { AppState, Session } from '@shared/types'
import { deck } from './deck'

/**
 * The data of Visualize's GitHub bar (#197): the session's PR, read while the tab is on screen (at
 * once, when the PR's live state or its watch says something changed, and every minute) and never
 * otherwise. The last answers are kept, so coming back to the tab shows one at once.
 */

const EVERY_MS = 60_000
const KEPT = 12

interface Read {
  detail: PrDetail | null
  /** The last good read. */
  at: number | null
  error: string | null
}
const NONE: Read = { detail: null, at: null, error: null }
/** By PR URL. `seen`: what the state said of the PR at that read. */
const cache = new Map<string, Read & { seen: string }>()
/** The PR picked in the bar, by session key. */
const picks = new Map<string, string>()

function keep(url: string, r: Read & { seen: string }): void {
  cache.delete(url)
  cache.set(url, r)
  while (cache.size > KEPT) cache.delete(cache.keys().next().value!)
}

const pageVisible = () => document.visibilityState === 'visible'

export interface GithubBarData extends Read {
  /** The session's PRs, newest first. */
  urls: string[]
  url: string | null
  pick: (url: string) => void
  refresh: () => void
}

export function useGithubBar(session: Session, state: AppState, on: boolean): GithubBarData {
  const [, redraw] = useState(0)
  const urls = sessionPrUrls(session, state, sessionTicket(session))
  const url = choosePr(urls, (u) => state.prLive[u]?.state, picks.get(session.key) ?? null)
  const watch = url ? state.watches.find((w) => w.id === `pr:${url}`) : undefined
  const changed = url ? JSON.stringify([state.prLive[url] ?? null, watch?.events ?? 0]) : ''
  /** PRs being read, and what was asked for meanwhile: read once more after. */
  const busy = useRef(new Map<string, string | null>())

  const read = useCallback(async (u: string, seen: string) => {
    if (busy.current.has(u)) {
      busy.current.set(u, seen)
      return
    }
    busy.current.set(u, null)
    const r = await Promise.resolve(deck().prDetail(u, true)).catch((e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }))
    const again = busy.current.get(u) ?? null
    busy.current.delete(u)
    const had = cache.get(u) ?? NONE
    // A failed read keeps the last answer and its time.
    keep(u, r.ok ? { detail: r.detail, at: Date.now(), error: null, seen } : { detail: had.detail, at: had.at, error: r.message, seen })
    redraw((n) => n + 1)
    if (again !== null) void read(u, again)
  }, [])

  useEffect(() => {
    if (!on || !url) return
    let asked = cache.get(url)?.at ?? 0
    const look = () => {
      if (!pageVisible()) return
      if (cache.get(url)?.seen === changed && Date.now() - asked < EVERY_MS - 2000) return
      asked = Date.now()
      void read(url, changed)
    }
    look()
    const t = setInterval(look, EVERY_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', look)
    }
  }, [on, url, changed, read])

  const { detail, at, error } = (url && cache.get(url)) || NONE
  return {
    urls,
    url,
    detail,
    at,
    error,
    pick: (u) => {
      picks.set(session.key, u)
      redraw((n) => n + 1)
    },
    refresh: () => url && void read(url, changed),
  }
}
