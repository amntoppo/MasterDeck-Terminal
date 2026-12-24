/**
 * How long a typed key takes to bring output back, on the web terminal (#192): the time from a key
 * to the next output of its terminal. Read it at an idle prompt: output a program was already
 * printing counts as the key's answer too.
 */
export interface LatencyStats {
  /** Samples counted (the latest `keep`). */
  n: number
  /** Milliseconds. */
  p50: number
  p95: number
  max: number
}

export interface Latency {
  /** A key was typed (the first one waiting for output is the one timed). */
  key(now: number): void
  /** Output arrived. */
  output(now: number): void
  stats(): LatencyStats | null
  reset(): void
}

export function createLatency(keep = 500, timeoutMs = 2000): Latency {
  let samples: number[] = []
  let keyAt: number | null = null
  return {
    key(now) {
      // A key with no output for timeoutMs had none coming (a shortcut, say): the next key starts over.
      if (keyAt === null || now - keyAt > timeoutMs) keyAt = now
    },
    output(now) {
      if (keyAt === null) return
      const ms = now - keyAt
      keyAt = null
      if (ms < 0 || ms > timeoutMs) return
      samples.push(ms)
      if (samples.length > keep) samples.shift()
    },
    stats() {
      if (!samples.length) return null
      const s = [...samples].sort((a, b) => a - b)
      const at = (q: number) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))])
      return { n: s.length, p50: at(0.5), p95: at(0.95), max: Math.round(s[s.length - 1]) }
    },
    reset() {
      samples = []
      keyAt = null
    },
  }
}

/** Whether this tab's frames go straight to the Mac now (a direct connection) or through the relay; set by the web's Gate. */
export const lineState = { direct: false }

/** The web app's one meter, over every terminal of the tab (`mdLatency()` in the browser's console). */
export const termLatency = createLatency()

/** The part of a chunk of output ending at `seq` that comes after `have` (both count characters): '' when all of it is known. */
export function afterSeq(d: string, seq: number, have: number): string {
  return seq <= have ? '' : d.slice(Math.max(0, have - (seq - d.length)))
}
