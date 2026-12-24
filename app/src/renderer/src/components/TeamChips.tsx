import { STATE_LABEL, chipLine, initials, type TeamChip } from '@shared/teamPresence'

const SHOWN = 3

/** A Board card's teammates (#143): who has a session on this ticket, and whether it works, waits or idles. */
export function TeamChips({ chips, now }: { chips: TeamChip[]; now: number }) {
  if (!chips.length) return null
  const lines = chips.map((c) => chipLine(c, now))
  return (
    <div className="bcard-team" title={lines.join('\n')} aria-label={`Teammates on this ticket: ${lines.join('; ')}`}>
      {chips.slice(0, SHOWN).map((c) => (
        <span key={c.userId} className={`team-chip ${c.state}`}>
          <span className="team-chip-dot" aria-hidden="true" />
          {initials(c.name)}
        </span>
      ))}
      {chips.length > SHOWN && <span className="team-chip more">+{chips.length - SHOWN}</span>}
      <span className="team-chip-text">{chips.length === 1 ? `${chips[0].name} · ${STATE_LABEL[chips[0].state]}` : `${chips.length} teammates`}</span>
    </div>
  )
}
