import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { sessionTicket } from '@shared/derive'
import { formatAgo } from '@shared/format'
import { askMessage, barBadges, knownTickets, prPending, prState, quietText, type AskKind, type BarBadge, type Pending } from '@shared/githubBar'
import { checkCounts, type PrDetail } from '@shared/prDetail'
import { parsePrUrl } from '@shared/prSummary'
import { sameTicket, ticketLabel, ticketUrl } from '@shared/ticket'
import type { AppState, Session } from '@shared/types'
import type { WatchInfo } from '@shared/watches'
import { deck, load, save, useNow } from '../../deck'
import type { GithubBarData } from '../../githubBar'
import { can } from '../../web'
import { AskDialog } from './AskDialog'
import { TicketDialog } from './TicketDialog'

/**
 * Visualize's GitHub bar (#197): the session's ticket, its PR and what the PR waits for, on one line
 * above the figures; Show details opens the card in place. The rules are in shared/githubBar.ts.
 */

const OPEN_KEY = 'md.viz.github'
const ASK: Record<AskKind, string> = { checks: 'Ask to fix', conflicts: 'Ask to fix', threads: 'Send to session', behind: 'Ask to update' }

const out = (url: string) => deck().openExternal(url)
const Badge = ({ b }: { b: BarBadge }) => <span className={`gh-badge tone-${b.tone}`}>{b.text}</span>
const Dot = ({ tone }: { tone: string }) => <i className={`viz-gh-dot tone-${tone}`} aria-hidden="true" />

/** Mounted only while the tab shows: its clock ticks then and not otherwise. */
function Ago({ at, every = 30_000 }: { at: number; every?: number }) {
  const now = useNow(every)
  return <>{formatAgo(Math.max(0, now - at))} ago</>
}
const Checked = ({ at }: { at: number }) => (
  <span className="viz-gh-muted">
    Checked <Ago at={at} every={5000} />
  </span>
)

export function GithubBar({ session, state, github, visible }: { session: Session; state: AppState; github: GithubBarData; visible: boolean }) {
  const { url, urls, detail, at, error } = github
  const [open, setOpen] = useState(() => load<boolean>(OPEN_KEY, false) === true)
  const [linking, setLinking] = useState(false)
  const [asking, setAsking] = useState<{ kind: AskKind; url: string; text: string } | null>(null)
  useEffect(() => {
    setLinking(false)
    setAsking(null)
  }, [session.key])
  const ticket = sessionTicket(session)
  const card = useMemo(() => (ticket ? knownTickets(state).find((t) => sameTicket(t, ticket)) : undefined), [state.board, state.repoView, state.issues, ticket?.repo, ticket?.number])
  const pending = useMemo(() => (detail && url ? prPending(detail, url) : []), [detail, url])
  const pr = detail?.pr
  const number = url ? parsePrUrl(url)?.number : null
  const watch = url ? state.watches.find((w) => w.id === `pr:${url}`) : undefined

  return (
    <>
      <div className="viz-gh" role="group" aria-label="GitHub">
        {ticket ? (
          <>
            <button className="viz-gh-ref" title={card?.title ?? 'Open the ticket on GitHub'} onClick={() => out(ticketUrl(ticket.repo, ticket.number))}>
              {ticketLabel(ticket.repo, ticket.number)}
            </button>
            {card?.status && <Badge b={{ tone: 'info', text: card.status }} />}
          </>
        ) : (
          <>
            <span>No ticket linked</span>
            {can('linkSession') && (
              <button className="viz-link" onClick={() => setLinking(true)}>
                Link a ticket
              </button>
            )}
          </>
        )}
        <span className="viz-gh-muted" aria-hidden="true">
          →
        </span>
        {!url && <span className="viz-gh-muted">No pull request yet</span>}
        {url &&
          (urls.length > 1 ? (
            <select className="viz-select" aria-label="Pull request" value={url} onChange={(e) => github.pick(e.target.value)}>
              {urls.map((u) => (
                <option key={u} value={u}>
                  {prName(u)} {state.prLive[u]?.title ?? ''}
                </option>
              ))}
            </select>
          ) : (
            <button className="viz-gh-ref" title={pr?.title ?? 'Open the pull request on GitHub'} onClick={() => out(url)}>
              PR #{number}
            </button>
          ))}
        {pr && detail && (
          <>
            <Badge b={prState(detail)} />
            {barBadges(detail, pending).map((b) => (
              <Badge key={b.text} b={b} />
            ))}
            {pr.state !== 'OPEN' && (
              <span className="viz-gh-muted">
                {pr.mergedBy && `by ${pr.mergedBy} `}
                {visible && pr.closedAt && <Ago at={pr.closedAt} />}
              </span>
            )}
          </>
        )}
        {url && !detail && !error && <span className="viz-gh-muted">Reading from GitHub…</span>}
        {detail && !pr && <span className="viz-gh-muted">Update MasterDeck on your computer to see this PR here</span>}
        <span className="viz-gap" />
        {error ? (
          <>
            <span className="viz-gh-warn" title={error}>
              {detail ? 'Not up to date' : 'Could not read the PR'}
            </span>
            {visible && detail && at && <Checked at={at} />}
            <button className="btn" onClick={github.refresh}>
              Try again
            </button>
          </>
        ) : (
          visible && at && <Checked at={at} />
        )}
        {(ticket || pr) && (
          <button
            className="btn"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open)
              save(OPEN_KEY, !open)
            }}
          >
            {open ? 'Hide details' : 'Show details'}
          </button>
        )}
      </div>
      {open && (ticket || pr) && (
        <div className="viz-gh-card">
          {pr && detail && url && (
            <>
              <Section title={pending.length ? `Pending, ${pending.length}` : 'Pending'}>
                {!pending.length && <span className="viz-gh-muted">{pr.state === 'OPEN' ? `${quietText(detail)}.` : 'Nothing: the PR is over.'}</span>}
                {pending.map((p) => (
                  <PendingRow key={p.kind} p={p} ended={session.state === 'done'} onAsk={(kind) => setAsking({ kind, url, text: askMessage(kind, url, detail) })} />
                ))}
              </Section>
              <PrSection detail={detail} url={url} visible={visible} />
            </>
          )}
          {ticket && (
            <Section title="Ticket" action={<Out url={ticketUrl(ticket.repo, ticket.number)} label="Open" />}>
              <div>
                <span className="mono">{ticketLabel(ticket.repo, ticket.number)}</span> <b>{card?.title ?? ''}</b>
              </div>
              {card ? (
                <>
                  <div className="viz-gh-line">
                    {card.status && <Badge b={{ tone: 'info', text: card.status }} />}
                    {card.sprint && <Badge b={{ tone: 'off', text: card.sprint }} />}
                    {card.labels.map((l) => (
                      <Badge key={l} b={{ tone: 'off', text: l }} />
                    ))}
                  </div>
                  <span className="viz-gh-muted">{card.assignees.length ? `Assigned to ${card.assignees.join(', ')}` : 'Nobody assigned'}</span>
                </>
              ) : (
                <span className="viz-gh-muted">Not on the board as it is shown now.</span>
              )}
            </Section>
          )}
        </div>
      )}
      {linking && <TicketDialog session={session} state={state} onClose={() => setLinking(false)} />}
      {asking && <AskDialog session={session} text={asking.text} sentAt={asking.kind === 'threads' ? sentAt(watch) : null} onClose={() => setAsking(null)} />}
    </>
  )
}

const prName = (url: string) => {
  const p = parsePrUrl(url)
  return p ? `${p.repo}#${p.number}` : url
}
/** When the PR watch last gave the session threads that are still open. */
const sentAt = (w: WatchInfo | undefined): number | null => Math.max(0, ...(w?.threads ?? []).filter((t) => t.outcome !== 'resolved').map((t) => t.at)) || null

const Out = ({ url, label }: { url: string; label: string }) => (
  <button className="btn" onClick={() => out(url)}>
    {label}
  </button>
)

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <header>
        <span className="eyebrow">{title}</span>
        {action}
      </header>
      {children}
    </section>
  )
}

function PendingRow({ p, ended, onAsk }: { p: Pending; ended: boolean; onAsk: (k: AskKind) => void }) {
  return (
    <div className="viz-gh-pending">
      <Dot tone={p.tone} />
      <span className="viz-gh-what">
        <b>{p.title}</b> <span className="viz-gh-muted">{p.detail}</span>
      </span>
      {p.link && <Out url={p.link.url} label={p.link.label} />}
      {p.ask && can('sendText') && (
        <button className="btn" disabled={ended} title={ended ? 'The session ended' : 'Shows the message first'} onClick={() => onAsk(p.ask!)}>
          {ASK[p.ask]}
        </button>
      )}
    </div>
  )
}

function PrSection({ detail, url, visible }: { detail: PrDetail; url: string; visible: boolean }) {
  const pr = detail.pr!
  const n = checkCounts(detail.checks)
  return (
    <Section title="Pull request" action={<Out url={url} label="Open on GitHub" />}>
      <div>
        <span className="mono">#{pr.number}</span> <b>{pr.title}</b>
      </div>
      <span className="mono viz-gh-branches">
        {pr.head} → {pr.base}
      </span>
      <span className="viz-gh-muted">
        {pr.author}
        {visible && pr.updatedAt && (
          <>
            , updated <Ago at={pr.updatedAt} />
          </>
        )}
      </span>
      <div className="viz-gh-line viz-lines">
        <span>
          {pr.files} {pr.files === 1 ? 'file' : 'files'}
        </span>
        <b className="add">+{pr.additions}</b>
        <b className="del">−{pr.deletions}</b>
        <span>
          {pr.commits} {pr.commits === 1 ? 'commit' : 'commits'}
        </span>
      </div>
      {!detail.checks.length && <span className="viz-gh-muted">No checks</span>}
      {detail.checks
        .filter((c) => c.state === 'failure' || c.state === 'pending')
        .map((c, i) => (
          <div key={`${c.name}-${i}`} className="viz-gh-line">
            <Dot tone={c.state === 'failure' ? 'bad' : 'wait'} />
            {c.url ? (
              <button className="link-btn" title="Open its log" onClick={() => out(c.url!)}>
                {c.name}
              </button>
            ) : (
              <span>{c.name}</span>
            )}
            <span className="viz-gh-muted">
              {c.state === 'failure' ? 'failing' : 'running'}
              {c.required && ', required'}
            </span>
          </div>
        ))}
      {n.passed > 0 && (
        <div className="viz-gh-line">
          <Dot tone="ok" />
          <span>
            {n.passed} {n.passed === 1 ? 'check' : 'checks'}
          </span>
          <span className="viz-gh-muted">passed or skipped</span>
        </div>
      )}
    </Section>
  )
}
