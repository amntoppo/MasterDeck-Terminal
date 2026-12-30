import { useMemo, useRef, useState } from 'react'
import { PRESENCE_PULL_MS, chipsByTicket, freshChips, type TeamChip } from '@shared/teamPresence'
import type { TicketRef } from '@shared/teams'
import { deck } from './deck'
import { usePull } from './usePull'

export type TeamChips = Record<string, TeamChip[]>
const NONE: TeamChips = {}

/**
 * Teammates on the Board's tickets (#143), asked from main once a minute while the Board is on
 * screen and at once when the set of tickets changes. Never in AppState: it is other people's
 * data, and it would grow the state every view carries. A failed read keeps the last answer for
 * five minutes, then shows nothing rather than something old.
 */
export function useTeamChips(on: boolean, tickets: TicketRef[]): TeamChips {
  return useTeamPresence(on, tickets).chips
}

/** 'loading' until the first answer; 'failed' when the last read failed and nothing fresh is left to show. */
export type TeamRead = 'loading' | 'ok' | 'failed'

/** The same read, with how it went: a view that says "nobody" must know the answer from no answer. */
export function useTeamPresence(on: boolean, tickets: TicketRef[]): { chips: TeamChips; read: TeamRead } {
  const key = useMemo(() => tickets.map((t) => `${t.repo}#${t.number}`).sort().join(' '), [tickets])
  const ref = useRef(tickets)
  ref.current = tickets
  const kept = useRef<{ at: number; chips: TeamChips } | null>(null)
  const [chips, setChips] = useState<TeamChips>(NONE)
  const [read, setRead] = useState<TeamRead>('loading')
  usePull(
    on && tickets.length > 0,
    key,
    async () => {
      const r = await deck().teamPresence(ref.current)
      if (r.ok) kept.current = { at: Date.now(), chips: chipsByTicket(r.entries) }
      const fresh = freshChips(kept.current, Date.now())
      const next = fresh ?? NONE
      setRead(r.ok ? 'ok' : fresh ? 'ok' : 'failed')
      // The same answer keeps its object: no card draws again for nothing.
      setChips((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next))
    },
    PRESENCE_PULL_MS,
  )
  return on ? { chips, read: tickets.length ? read : 'ok' } : { chips: NONE, read: 'ok' }
}
