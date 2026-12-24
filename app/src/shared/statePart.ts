import type { AppState } from "./types";

/**
 * The state as the Mac's window gets it after its first read: only the top-level parts that
 * changed since the last one sent. A state is megabytes (boards, proposals, past sessions) and is
 * built every few seconds while sessions work, but most builds change a few small parts or
 * nothing; sending and copying all of it each time was the window's steady cost.
 */
export interface StatePart {
  /** The parts that changed, whole. */
  set: Partial<AppState>;
  /** Parts the state no longer has. */
  gone: string[];
}

/** Remembers what was last sent (each part's JSON) and says what changed since. */
export class StateParts {
  private sent = new Map<string, string>();

  /** What changed since the last call, or null when nothing did. */
  next(state: AppState): StatePart | null {
    const set: Record<string, unknown> = {};
    const gone: string[] = [];
    const seen = new Set<string>();
    for (const [k, v] of Object.entries(state)) {
      // JSON leaves an undefined part out, and so does the window's copy of the state.
      if (v === undefined) continue;
      seen.add(k);
      const json = JSON.stringify(v);
      if (this.sent.get(k) === json) continue;
      this.sent.set(k, json);
      set[k] = v;
    }
    for (const k of [...this.sent.keys()])
      if (!seen.has(k)) {
        this.sent.delete(k);
        gone.push(k);
      }
    return Object.keys(set).length || gone.length ? { set: set as Partial<AppState>, gone } : null;
  }
}

/** The state a part makes of the one before it; `base` is not changed. */
export function applyPart(base: AppState, part: StatePart): AppState {
  const next = { ...base, ...part.set } as Record<string, unknown>;
  for (const k of part.gone) delete next[k];
  return next as unknown as AppState;
}
