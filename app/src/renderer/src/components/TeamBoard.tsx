import { useMemo } from 'react'
import { STATE_LABEL, ago, initials } from '@shared/teamPresence'
import { TEAM_GROUPS, myTickets, teamBoard, teamTickets, teammatesShown, type KnownTicket, type TeamCard, type TeamGroup } from '@shared/teamBoard'
import { fullRepo } from '@shared/ticket'
import type { AppState, Session } from '@shared/types'
import { deck } from '../deck'
import { useTeamPresence } from '../teamChips'
import { useStable } from '../useStable'

/**
 * The Board's Team view (#143): the user's teams' work in one place, a column per person or per
 * state. Built from the tickets this Mac already knows (every board and repository view), the
 * user's own linked sessions, and teammates' presence for those tickets, asked once a minute
 * while the view shows. Read only: nothing here moves a card.
 */
export function TeamBoard({ state, now, group, onGroup, onOpenSession }: { state: AppState; now: number; group: TeamGroup; onGroup: (g: TeamGroup) => void; onOpenSession: (s: Session) => void }) {
  // Not through useStable: this is every card of every board, and the state keeps its parts' references.
  const known = useMemo<KnownTicket[]>(
    () => [...(state.board?.cards ?? []), ...(state.repoView?.cards ?? [])].map((c) => ({ repo: fullRepo(c.repo), number: c.number, title: c.title, url: c.url, status: c.status })),
    [state.board, state.repoView],
  )
  const mine = useStable(
    useMemo(
      () =>
        myTickets(state.sessions, {
          primaryRepo: fullRepo(null),
          lastActivity: state.lastActivity,
          needsYou: new Set(state.inbox.open.flatMap((i) => (i.item.sessionKey ? [i.item.sessionKey] : []))),
        }),
      [state.sessions, state.lastActivity, state.inbox],
    ),
  )
  const asked = useStable(useMemo(() => teamTickets(known, mine), [known, mine]))
  const { chips, read } = useTeamPresence(true, asked.tickets)
  const cols = useMemo(() => teamBoard({ known, chips, mine, me: 'You', group }), [known, chips, mine, group])
  const mates = teammatesShown(cols)
  const open = (c: TeamCard) => {
    const key = c.people.find((p) => p.sessionKey)?.sessionKey
    const s = key ? state.sessions.find((x) => x.key === key) : undefined
    if (s) onOpenSession(s)
    else if (c.ticket.url) void deck().openExternal(c.ticket.url)
  }
  return (
    <>
      <div className="team-board-bar">
        <div className="seg" role="group" aria-label="Group the team's work">
          {TEAM_GROUPS.map((g) => (
            <button key={g.id} className={group === g.id ? 'on' : ''} aria-pressed={group === g.id} onClick={() => onGroup(g.id)}>
              {g.label}
            </button>
          ))}
        </div>
        <span className="muted">
          {read === 'loading'
            ? 'Reading your teams…'
            : read === 'failed'
              ? 'Your teammates could not be read just now (offline, or signed out). It is tried again each minute.'
              : mates === 0
                ? 'No teammate has a session on a ticket of your boards right now.'
                : `${mates} teammate${mates === 1 ? '' : 's'} on your boards’ tickets. Tickets that are on none of your boards are not shown.`}
          {read === 'ok' && asked.cut > 0 ? ` ${asked.cut} more tickets were not asked about (finished ones last).` : ''}
        </span>
      </div>
      {cols.every((c) => !c.cards.length) && read === 'loading' ? (
        <div className="welcome">
          <div>Reading your teams…</div>
        </div>
      ) : cols.every((c) => !c.cards.length) ? (
        <div className="welcome">
          <h2>Nobody is on a ticket yet</h2>
          <div>A session linked to a ticket shows here, yours and your teammates’. Teammates show when they share with the team (Settings → Team) and the ticket is on one of your boards.</div>
        </div>
      ) : (
        <div className="board-cols team-board">
          {cols.map((col) => (
            <div key={col.id} className={`board-col ${col.you ? 'you' : ''}`}>
              <div className="board-col-head">
                {group === 'person' ? <span className="team-chip">{initials(col.title)}</span> : <span className={`team-chip ${col.id}`}><span className="team-chip-dot" aria-hidden="true" /></span>}
                <b>{col.title}</b>
                <span className="count">{col.cards.length}</span>
              </div>
              {group === 'person' && !col.you && (col.login || col.teams?.length) ? <div className="team-col-sub muted">{[col.login, col.teams?.join(', ')].filter(Boolean).join(' · ')}</div> : null}
              <div className="board-col-body">
                {col.cards.map((c) => {
                  const mineHere = c.people.some((p) => p.sessionKey)
                  return (
                    <div
                      key={c.key}
                      className={`bcard ${mineHere ? 'mine' : ''}`}
                      role="button"
                      tabIndex={0}
                      title={mineHere ? 'Open your session' : 'Open the issue on GitHub'}
                      onClick={() => open(c)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(c))}
                    >
                      <div className="bcard-top">
                        <span className="muted" title={c.ticket.repo}>
                          {c.ticket.repo.split('/')[1]} #{c.ticket.number}
                        </span>
                        <span style={{ flex: 1 }} />
                        {c.ticket.status && <span className="team-status">{c.ticket.status}</span>}
                      </div>
                      <div className="bcard-title">{c.ticket.title || `${c.ticket.repo}#${c.ticket.number}`}</div>
                      <div className="team-people">
                        {c.people.map((p) => (
                          <div key={p.id} className="team-person" title={[p.login, p.teams.join(', ')].filter(Boolean).join(' · ') || undefined}>
                            <span className={`team-chip ${p.state}`}>
                              <span className="team-chip-dot" aria-hidden="true" />
                              {group === 'state' ? initials(p.name) : ''}
                            </span>
                            <span className="team-person-text">
                              {group === 'state' ? `${p.name} · ` : ''}
                              {STATE_LABEL[p.state]}
                              {p.at ? ` · ${ago(p.at, now)}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
                {!col.cards.length && <div className="muted team-none">Nothing here.</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
