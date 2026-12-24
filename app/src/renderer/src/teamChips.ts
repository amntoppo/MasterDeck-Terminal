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
  const key = useMemo(() => tickets.map((t) => `${t.repo}#${t.number}`).sort().join(' '), [tickets])
  const ref = useRef(tickets)
  ref.current = tickets
  const kept = useRef<{ at: number; chips: TeamChips } | null>(null)
  const [chips, setChips] = useState<TeamChips>(NONE)
  usePull(
    on && tickets.length > 0,
    key,
    async () => {
      const r = await deck().teamPresence(ref.current)
      if (r.ok) kept.current = { at: Date.now(), chips: chipsByTicket(r.entries) }
      const next = freshChips(kept.current, Date.now()) ?? NONE
      // The same answer keeps its object: no card draws again for nothing.
      setChips((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next))
    },
    PRESENCE_PULL_MS,
  )
  return on ? chips : NONE
}
