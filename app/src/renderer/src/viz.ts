import { useCallback, useEffect, useState } from 'react'
import { emptyModel, mergeViz, type VizAnswer, type VizModel } from '@shared/visualize'
import { deck } from './deck'
import { usePull } from './usePull'

/**
 * Visualize's data (#189): the session's model, pulled from main while the tab is on screen (every
 * few seconds and when the session's state changes: usePull) and never otherwise. Each pull asks
 * only for what changed since the last; the model is kept per session so coming back to the tab
 * shows it at once.
 */

/** Models kept while the window lives: the last few sessions looked at. */
const KEPT = 4
const cache = new Map<string, VizModel>()
/** One answer may be cut to fit the bridge: ask again, this many times at most per pull. */
const MAX_ASKS = 60

function keep(key: string, m: VizModel): void {
  cache.delete(key)
  cache.set(key, m)
  while (cache.size > KEPT) cache.delete(cache.keys().next().value!)
}

export interface VizData {
  model: VizModel
  /** The first answer has come. */
  loaded: boolean
  error: string | null
  /** When the model was last brought up to date: "now" for a running session, without a timer of its own. */
  asOf: number
  /** Ask again now (after an error). */
  retry: () => Promise<void>
}

export function useViz(key: string, on: boolean, trigger: unknown): VizData {
  const [data, setData] = useState<Omit<VizData, 'retry'>>(() => ({ model: cache.get(key) ?? emptyModel(), loaded: cache.has(key), error: null, asOf: Date.now() }))
  useEffect(() => {
    setData({ model: cache.get(key) ?? emptyModel(), loaded: cache.has(key), error: null, asOf: Date.now() })
  }, [key])
  const pull = useCallback(async () => {
    let m = cache.get(key) ?? emptyModel()
    let error: string | null = null
    for (let i = 0; i < MAX_ASKS; i++) {
      // A rejected ask (the bridge dropped it, the window is closing) is shown, not waited on for ever.
      const d = await deck().vizRead(key, m.cursor, m.epoch).catch((e: unknown): VizAnswer => ({ ok: false, message: e instanceof Error ? e.message : 'The session could not be read.' }))
      if (!d.ok) {
        error = d.message
        break
      }
      const changed = d.epoch !== m.epoch || d.cursor !== m.cursor
      if (changed) m = mergeViz(m, d)
      if (!d.more) break
    }
    if (!error) keep(key, m)
    // The same model object when nothing changed: the views' memos hold.
    setData((prev) => ({ model: error ? prev.model : m, loaded: prev.loaded || !error, error, asOf: Date.now() }))
  }, [key])
  usePull(on, trigger, pull)
  return { ...data, retry: pull }
}
