import { useEffect, useId, useState, type ReactNode } from "react";
import { sameTicket, ticketKey, ticketLabel, ticketUrl, type Ticket } from "@shared/ticket";
import { sessionTicket } from "@shared/derive";
import { formatAgo } from "@shared/format";
import { attentionFor, sessionStatus } from "@shared/review";
import { STEPS, taskStep } from "@shared/tasks";
import { subIssueProgress, subIssueRows, type SubIssueRow } from "@shared/subIssues";
import {
  checkCounts,
  worstPrStatus,
  type PrDetail,
  type PrStatusLine,
  type PrWorst,
} from "@shared/prDetail";
import type { WatchEvent, WatchInfo } from "@shared/watches";
import type { TrackedThread } from "@shared/prWatch";
import type { NoteMeta } from "@shared/notes";
import type { NoteTarget } from "@shared/noteEditor";
import type { AppState, Session } from "@shared/types";
import { byPr, samePr, sharedBrief, sharedLabel, sharedLogHeader, sharedPrUrl, type SharedLogAnswer, type SharedPrView, type SharedRole } from "@shared/sharedPr";
import { deck, useNow } from "../deck";
import { ticketNote } from "../notes";
import { can } from "../web";
import { SubIssueDetail, useOpenSubs, useSubIssues } from "./SubIssues";
import { TicketNote } from "./TicketNote";

interface Props {
  session: Session;
  state: AppState;
  notes?: NoteMeta[];
  onNote?: (t: NoteTarget) => void;
}

/** Which rows are open, per session (Session.key): kept while the window lives, across tab and session switches. */
const openRows = new Map<string, Set<string>>();

function useOpenRows(key: string): [(id: string) => boolean, (id: string) => void] {
  const [, redraw] = useState(0);
  const set = openRows.get(key) ?? openRows.set(key, new Set()).get(key)!;
  return [
    (id) => set.has(id),
    (id) => {
      if (!set.delete(id)) set.add(id);
      redraw((n) => n + 1);
    },
  ];
}

type Tone = "ok" | "bad" | "wait" | "done" | "off" | "info";
const Badge = ({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) => (
  <span className={`gh-badge tone-${tone}`} title={title}>
    {children}
  </span>
);

const out = (url: string | null | undefined) => url && deck().openExternal(url);

function OutLink({ url, what = "Open on GitHub" }: { url: string | null | undefined; what?: string }) {
  if (!url) return null;
  return (
    <button className="gh-out" title={what} aria-label={what} onClick={() => out(url)}>
      ↗
    </button>
  );
}

/** A row that opens to its children: a summary (title, badges) while closed, a link out beside it. */
function GhRow({
  id,
  isOpen,
  toggle,
  title,
  badges,
  url,
  actions,
  children,
}: {
  id: string;
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  title: ReactNode;
  badges?: ReactNode;
  url?: string | null;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const open = isOpen(id);
  return (
    <div className={`gh-row${open ? " open" : ""}`}>
      <div className="gh-head">
        <button className="gh-toggle" aria-expanded={open} onClick={() => toggle(id)}>
          <span className="gh-caret" aria-hidden="true">
            ▸
          </span>
          <span className="gh-sum">
            <span className="gh-title">{title}</span>
            {badges && <span className="gh-badges">{badges}</span>}
          </span>
        </button>
        {actions}
        <OutLink url={url} />
      </div>
      {open && <div className="gh-kids">{children}</div>}
    </div>
  );
}

/** One leaf line: who/what, a line of text, when, and its page on GitHub. */
function GhItem({
  lead,
  text,
  at,
  url,
  now,
  tone,
}: {
  lead: ReactNode;
  text?: string;
  at?: number | null;
  url?: string | null;
  now: number;
  tone?: Tone;
}) {
  return (
    <div className={`gh-item${tone ? ` tone-${tone}` : ""}`}>
      <div className="gh-item-main">
        <div className="gh-item-lead">
          {tone && <i className="gh-dot" aria-hidden="true" />}
          {lead}
          {at ? (
            <span className="muted" title={new Date(at).toLocaleString()}>
              {lead ? " · " : ""}
              {formatAgo(now - at)} ago
            </span>
          ) : null}
        </div>
        {text ? <div className="gh-item-text">{text}</div> : null}
      </div>
      <OutLink url={url} />
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <div className="gh-empty muted">{children}</div>;

/**
 * Session details → GitHub (#103): the session's ticket, PRs and monitors, each a row that opens to
 * what is behind it (sub-issues; checks, reviews, threads, comments and the PR watch's finds; a
 * monitor's lines). What is not in AppState is read when a row opens and again when the state says
 * it changed.
 */
export function GitHubDetails({ session: s, state, notes, onNote }: Props) {
  const now = useNow(15_000);
  const [isOpen, toggle] = useOpenRows(s.key);
  const t = sessionTicket(s);
  const prUrls = sessionPrUrls(s, state, t);
  const watches = (state.watches ?? []).filter((w) => w.sessionId === s.sessionId);
  const monitors = watches.filter((w) => !w.id.startsWith("pr:"));
  const rowProps = { isOpen, toggle };

  return (
    <div className="gh-tab">
      {(s.account || s.ghActive) && (
        <section className="dsec">
          <div
            className="d-text"
            title="The GitHub account this session works as (its commits, PRs and gh calls); to change it, stop it and resume it as another"
          >
            Works as <b>{s.account ?? "gh's active account"}</b>
            {!s.account && <span className="muted"> (started without an account)</span>}
          </div>
        </section>
      )}
      <section className="dsec gh-list">
        <TicketRow session={s} state={state} ticket={t} notes={notes} onNote={onNote} {...rowProps} />
        <PrsRow urls={prUrls} state={state} watches={watches} now={now} {...rowProps} />
        {can("sharedPrAct") && <SharedPrRows session={s} state={state} ownPrs={prUrls} {...rowProps} />}
        {monitors.length > 0 && <MonitorsRow monitors={monitors} now={now} {...rowProps} />}
        {!t && !prUrls.length && !monitors.length && (
          <Empty>Nothing on GitHub for this session yet: no ticket, PR or monitor.</Empty>
        )}
      </section>
    </div>
  );
}

/** Every PR the session has (several, across repos), newest first; with none of its own, the PRs that reference its issue. */
export function sessionPrUrls(s: Session, state: AppState, t: Ticket | null): string[] {
  const linked = state.sessionPrs[s.sessionId] ?? [];
  const issuePrs = t
    ? state.prs
        .filter((p) => p.refsIssue !== null && sameTicket({ repo: p.refsRepo, number: p.refsIssue }, t))
        .map((p) => p.url)
    : [];
  return [...new Set(linked.length ? linked : issuePrs)].reverse();
}

type RowProps = { isOpen: (id: string) => boolean; toggle: (id: string) => void };

function TicketRow({
  session: s,
  state,
  ticket: t,
  notes,
  onNote,
  ...row
}: RowProps & { session: Session; state: AppState; ticket: Ticket | null; notes?: NoteMeta[]; onNote?: (t: NoteTarget) => void }) {
  if (!t)
    return (
      <div className="gh-row">
        <div className="gh-head">
          <span className="gh-toggle static">
            <span className="gh-caret" aria-hidden="true" />
            <span className="gh-sum">
              <span className="gh-title">
                <b>Ticket</b> <span className="muted">No issue linked</span>
              </span>
            </span>
          </span>
        </div>
      </div>
    );
  const issue = state.issues.find((i) => sameTicket(i, t));
  const url = issue?.url ?? ticketUrl(t.repo, t.number);
  const status = sessionStatus(s, state.prStage[s.key], attentionFor(s, state.proposals), state.manualStatus[s.key]);
  const step = taskStep(status.key, state.prStage[s.key], !!status.manual);
  const tn = onNote && can("notesList") ? ticketNote(notes ?? [], t.repo, t.number) : null;
  return (
    <GhRow
      id="ticket"
      {...row}
      url={url}
      title={
        <>
          <b>Ticket</b> <span className="mono gh-ref">{ticketLabel(t.repo, t.number)}</span> {issue?.title ?? ""}
        </>
      }
      badges={
        <>
          <span className={`gh-badge tone-${step.tone}`} title={STEPS.map((n, i) => `${i < step.at ? "✓" : i === step.at ? "▶" : "·"} ${n}`).join("\n")}>
            {step.at + 1}/5 {STEPS[step.at]}
          </span>
          {issue?.status && <Badge tone="info">{issue.status}</Badge>}
          {tn && (
            <Badge tone="off" title="This ticket has a note">
              Note
            </Badge>
          )}
        </>
      }
    >
      <div className={`d-steps tone-${step.tone}`}>
        {STEPS.map((n, i) => (
          <i key={n} className={i < step.at || (i === step.at && step.tone === "done") ? "past" : i === step.at ? "here" : ""} />
        ))}
      </div>
      <div className={`d-stepname tone-${step.tone}`}>
        {step.at + 1}/5 {STEPS[step.at]}
        {step.note ? <span className="muted"> · {step.note}</span> : null}
      </div>
      {onNote && can("notesList") && <TicketNote key={ticketKey(t.repo, t.number)} ticket={t} meta={tn} onNote={onNote} />}
      <SubIssuesRow ticket={t} state={state} {...row} />
    </GhRow>
  );
}

/** Mounted only while the ticket is open: the sub-issues are read then. */
function SubIssuesRow({ ticket, state, ...row }: RowProps & { ticket: Ticket; state: AppState }) {
  const { subs, error } = useSubIssues(ticket);
  const [open, toggle] = useOpenSubs();
  const rows = subIssueRows(subs ?? [], [...(state.repoView?.cards ?? []), ...(state.board?.cards ?? [])]);
  return (
    <GhRow
      id="ticket/subs"
      {...row}
      title="Sub-issues"
      badges={
        subs === null ? (
          <Badge tone="off">…</Badge>
        ) : error ? (
          <Badge tone="bad">not read</Badge>
        ) : rows.length ? (
          <Badge tone={rows.every((r) => r.done) ? "done" : "info"}>{subIssueProgress(rows)}</Badge>
        ) : (
          <Badge tone="off">none</Badge>
        )
      }
    >
      {subs === null && <Empty>Reading from GitHub…</Empty>}
      {error && <Empty>Could not read the sub-issues: {error}</Empty>}
      {subs !== null && !error && !rows.length && <Empty>No sub-issues.</Empty>}
      {rows.map((r) => {
        const key = ticketKey(r.repo, r.number);
        return <SubIssueItem key={key} row={r} open={open.has(key)} onToggle={() => toggle(key)} />;
      })}
    </GhRow>
  );
}

/** One sub-issue: a line that opens in place to its description, with the link out beside it. */
export function SubIssueItem({ row: r, open, onToggle }: { row: SubIssueRow; open: boolean; onToggle: () => void }) {
  const id = `${useId()}-sub`;
  return (
    <div className={`gh-sub${open ? " open" : ""}`}>
      <div className={`gh-item${r.done ? " done" : ""}`}>
        <button type="button" className="gh-item-main gh-sub-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>
          <span className="gh-item-lead">
            <span className="gh-caret" aria-hidden="true">
              ▸
            </span>{" "}
            <span className="mono gh-ref">{ticketLabel(r.repo, r.number)}</span> <span className="gh-sub-title">{r.title}</span>
          </span>
        </button>
        <Badge tone={r.done ? "done" : "off"}>{r.status}</Badge>
        <OutLink url={r.url || ticketUrl(r.repo, r.number)} />
      </div>
      {open && <SubIssueDetail row={r} id={id} />}
    </div>
  );
}

/** One PR's line as prLive and the snapshot give it. */
export function prLineOf(url: string, state: AppState): PrStatusLine & { prState: string | null } {
  const live = state.prLive[url];
  const snap = state.prs.find((p) => p.url === url);
  const ci =
    live?.ci ??
    (snap?.ci === "success" ? "success" : snap?.ci === "failure" || snap?.ci === "error" ? "failure" : snap?.ci ? "pending" : null);
  const prState = live?.state ?? null;
  return {
    done: prState === "MERGED" || prState === "CLOSED",
    ci,
    threads: snap?.unresolvedThreads ?? 0,
    review: live?.reviewDecision ?? null,
    prState,
  };
}

function PrBadges({ line }: { line: ReturnType<typeof prLineOf> }) {
  const { done, ci, threads, review, prState } = line;
  return (
    <>
      {!done && ci === "success" && <Badge tone="ok">CI passed</Badge>}
      {!done && ci === "failure" && <Badge tone="bad">CI failing</Badge>}
      {!done && ci === "pending" && <Badge tone="wait">CI running</Badge>}
      {!done && threads > 0 && (
        <Badge tone="wait">
          {threads} thread{threads === 1 ? "" : "s"}
        </Badge>
      )}
      {!done && review === "APPROVED" && <Badge tone="ok">approved</Badge>}
      {!done && review === "CHANGES_REQUESTED" && <Badge tone="bad">changes</Badge>}
      {prState === "MERGED" && <Badge tone="done">merged</Badge>}
      {prState === "CLOSED" && <Badge tone="off">closed</Badge>}
    </>
  );
}

const WORST: Record<Exclude<PrWorst, null>, [Tone, string]> = {
  "ci-failing": ["bad", "CI failing"],
  changes: ["bad", "changes asked"],
  threads: ["wait", "open threads"],
  "ci-running": ["wait", "CI running"],
  ok: ["ok", "all good"],
  done: ["done", "all ended"],
};

function PrsRow({ urls, state, watches, now, ...row }: RowProps & { urls: string[]; state: AppState; watches: WatchInfo[]; now: number }) {
  const lines = urls.map((u) => prLineOf(u, state));
  const worst = worstPrStatus(lines);
  return (
    <GhRow
      id="prs"
      {...row}
      title={<b>Pull requests</b>}
      badges={
        <>
          <Badge tone={urls.length ? "info" : "off"}>{urls.length}</Badge>
          {worst && <Badge tone={WORST[worst][0]}>{WORST[worst][1]}</Badge>}
        </>
      }
    >
      {!urls.length && <Empty>No PR yet.</Empty>}
      {urls.map((u, i) => (
        <PrRow key={u} url={u} line={lines[i]} state={state} watch={watches.find((w) => w.id === `pr:${u}`)} now={now} {...row} />
      ))}
    </GhRow>
  );
}

function PrRow({
  url,
  line,
  state,
  watch,
  now,
  ...row
}: RowProps & { url: string; line: ReturnType<typeof prLineOf>; state: AppState; watch?: WatchInfo; now: number }) {
  const m = /github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
  const title = state.prLive[url]?.title ?? state.prs.find((p) => p.url === url)?.title ?? "";
  return (
    <GhRow
      id={`pr:${url}`}
      {...row}
      url={url}
      title={
        <>
          <span className={`mono gh-ref${line.done ? " muted" : ""}`}>{m ? `${m[1]}#${m[2]}` : url}</span> {title}
        </>
      }
      badges={<PrBadges line={line} />}
    >
      <PrDetailRows url={url} state={state} watch={watch} now={now} {...row} />
    </GhRow>
  );
}

/** A PR's detail, read when its row opens, again when its live state changes and each minute. */
function usePrDetail(url: string, changed: string): { detail: PrDetail | null; error: string | null } {
  const [detail, setDetail] = useState<PrDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let alive = true;
    // The last answer stays on screen while this one is read.
    Promise.resolve(deck().prDetail(url)).then(
      (r) => {
        if (!alive) return;
        if (r.ok) {
          setDetail(r.detail);
          setError(null);
        } else setError(r.message);
      },
      (e) => alive && setError(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [url, changed, tick]);
  return { detail, error };
}

const REVIEW: Record<string, [Tone, string]> = {
  APPROVED: ["ok", "approved"],
  CHANGES_REQUESTED: ["bad", "changes requested"],
  COMMENTED: ["off", "commented"],
  DISMISSED: ["off", "dismissed"],
};
const CHECK_TONE: Record<string, Tone> = { success: "ok", failure: "bad", pending: "wait", neutral: "off" };

function PrDetailRows({ url, state, watch, now, ...row }: RowProps & { url: string; state: AppState; watch?: WatchInfo; now: number }) {
  const { detail, error } = usePrDetail(url, JSON.stringify(state.prLive[url] ?? null));
  const id = (k: string) => `pr:${url}/${k}`;
  const head = !detail ? (
    <Empty>{error ? `Could not read the PR from GitHub: ${error}` : "Reading from GitHub…"}</Empty>
  ) : error ? (
    <Empty>Showing the last read; the newest failed: {error}</Empty>
  ) : null;
  const n = detail ? checkCounts(detail.checks) : null;
  const decided = detail?.reviews.filter((r) => r.state !== "COMMENTED") ?? [];
  return (
    <>
      {head}
      {detail && n && (
        <>
          <GhRow
            id={id("checks")}
            {...row}
            url={`${url}/checks`}
            title="Checks"
            badges={
              detail.checks.length ? (
                <>
                  {n.failed > 0 && <Badge tone="bad">{n.failed} failed</Badge>}
                  {n.pending > 0 && <Badge tone="wait">{n.pending} running</Badge>}
                  {n.passed > 0 && <Badge tone="ok">{n.passed} passed</Badge>}
                </>
              ) : (
                <Badge tone="off">none</Badge>
              )
            }
          >
            {!detail.checks.length && <Empty>No checks on the latest commit.</Empty>}
            {detail.checks.map((c, i) => (
              <GhItem key={`${c.name}-${i}`} lead={c.name} url={c.url} now={now} tone={CHECK_TONE[c.state]} text={c.state === "neutral" ? "skipped or neutral" : c.state === "pending" ? "running" : c.state === "failure" ? "failed" : "passed"} />
            ))}
          </GhRow>
          <GhRow
            id={id("reviews")}
            {...row}
            url={url}
            title="Reviews"
            badges={
              detail.reviews.length ? (
                <>
                  {decided.map((r) => (
                    <Badge key={r.author} tone={(REVIEW[r.state] ?? ["off"])[0]} title={`${r.author}: ${(REVIEW[r.state] ?? ["", r.state])[1]}`}>
                      {r.author}
                    </Badge>
                  ))}
                  <Badge tone="off">{detail.reviews.length}</Badge>
                </>
              ) : (
                <Badge tone="off">none</Badge>
              )
            }
          >
            {!detail.reviews.length && <Empty>No reviews yet.</Empty>}
            {detail.reviews.map((r) => (
              <GhItem key={r.author} lead={<b>{r.author}</b>} text={(REVIEW[r.state] ?? ["", r.state.toLowerCase()])[1]} at={r.at} url={r.url} now={now} tone={(REVIEW[r.state] ?? ["off"])[0]} />
            ))}
          </GhRow>
          <GhRow
            id={id("threads")}
            {...row}
            url={`${url}/files`}
            title="Open threads"
            badges={<Badge tone={detail.threads.length ? "wait" : "off"}>{detail.threads.length}</Badge>}
          >
            {!detail.threads.length && <Empty>No unresolved threads.</Empty>}
            {detail.threads.map((th, i) => (
              <GhItem
                key={i}
                lead={
                  <>
                    <span className="mono gh-path">{th.path}</span> <span className="muted">· {th.author}</span>
                  </>
                }
                text={th.text}
                url={th.url}
                now={now}
              />
            ))}
          </GhRow>
          <GhRow id={id("comments")} {...row} url={url} title="Comments" badges={<Badge tone="off">{detail.comments.length}</Badge>}>
            {!detail.comments.length && <Empty>No comments.</Empty>}
            {detail.comments.map((c, i) => (
              <GhItem key={i} lead={<b>{c.author}</b>} text={c.text} at={c.at} url={c.url} now={now} />
            ))}
          </GhRow>
        </>
      )}
      {watch && <WatchRow watch={watch} title="PR watch" now={now} {...row} />}
    </>
  );
}

function MonitorsRow({ monitors, now, ...row }: RowProps & { monitors: WatchInfo[]; now: number }) {
  const last = Math.max(0, ...monitors.map((w) => w.lastEventAt ?? 0));
  return (
    <GhRow
      id="monitors"
      {...row}
      title={
        <>
          <span className="mon-dot gh-mon-dot" aria-hidden="true" />
          <b>Monitors</b>
        </>
      }
      badges={
        <>
          <Badge tone="info">{monitors.length}</Badge>
          {last > 0 && <Badge tone="off">last event {formatAgo(now - last)} ago</Badge>}
        </>
      }
    >
      {monitors.map((w) => (
        <WatchRow key={w.id} watch={w} title={w.description} now={now} {...row} />
      ))}
    </GhRow>
  );
}

/** A monitor or a PR watch: its counts, Stop, and its events newest first when open. */
function WatchRow({ watch: w, title, now, ...row }: RowProps & { watch: WatchInfo; title: string; now: number }) {
  return (
    <GhRow
      id={`watch:${w.id}`}
      {...row}
      title={<span title={w.command}>{title}</span>}
      badges={
        <>
          <Badge tone={w.events ? "info" : "off"}>
            {w.events} event{w.events === 1 ? "" : "s"}
          </Badge>
          {w.queued > 0 && (
            <Badge tone="wait" title="Waiting for the session's turn to end">
              {w.queued} waiting
            </Badge>
          )}
          {w.lastEventAt && <Badge tone="off">{formatAgo(now - w.lastEventAt)} ago</Badge>}
          {w.error && (
            <Badge tone="bad" title={w.error}>
              read failing
            </Badge>
          )}
        </>
      }
      actions={
        <button className="link-btn gh-stop" onClick={() => void deck().watchStop(w.id)} title="Stop it (the session is told)">
          Stop
        </button>
      }
    >
      <div className="gh-meta muted">
        On for {formatAgo(now - w.startedAt)} · runs in MasterDeck, with no time limit
        {w.okAt ? ` · last read from GitHub ${formatAgo(now - w.okAt)} ago` : ""}
      </div>
      {w.error && (
        <div className="gh-meta error">
          Could not read the PR{w.errorAt ? ` (${formatAgo(now - w.errorAt)} ago)` : ""}: {w.error}. It tries again every minute.
        </div>
      )}
      {!!w.unchecked && (
        <div className="gh-meta error">
          {w.unchecked} comment{w.unchecked === 1 ? "" : "s"} by the session's account not sent: MasterDeck could not read the session's transcript to tell them from its own replies.
        </div>
      )}
      {!!w.threads?.length && <WatchThreads threads={w.threads} now={now} />}
      <WatchEvents watch={w} now={now} />
    </GhRow>
  );
}

const OUTCOME: Record<TrackedThread["outcome"], [Tone, string]> = {
  resolved: ["ok", "resolved"],
  open: ["info", "waits on you"],
  pending: ["wait", "no reply yet"],
};

/** The threads the PR watch sent the session, newest first, and what became of each (#177). */
function WatchThreads({ threads, now }: { threads: TrackedThread[]; now: number }) {
  return (
    <div className="gh-events">
      <div className="gh-meta muted">Threads sent to the session</div>
      {[...threads].reverse().map((t) => (
        <GhItem
          key={t.id}
          tone={OUTCOME[t.outcome][0]}
          lead={
            <>
              <b>{OUTCOME[t.outcome][1]}</b>
              {t.path ? <span className="mono gh-path"> {t.path}{t.line ? `:${t.line}` : ""}</span> : null}
              {t.by ? <span className="muted"> · {t.by}</span> : null}
              {t.reminded && t.outcome === "pending" ? <span className="muted"> · reminded</span> : null}
            </>
          }
          text={t.text}
          at={t.at}
          url={t.url || null}
          now={now}
        />
      ))}
    </div>
  );
}

const KIND: Record<string, string> = {
  thread: "review thread",
  comment: "comment",
  review: "review",
  conflict: "conflict",
  stall: "review stalled",
  merged: "merged",
  closed: "closed",
  note: "MasterDeck",
};

/** A watch's events, read when it opens and again when its count or last event changes. */
function WatchEvents({ watch: w, now }: { watch: WatchInfo; now: number }) {
  const [events, setEvents] = useState<WatchEvent[] | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve(deck().watchEvents(w.id)).then(
      (r) => alive && setEvents(Array.isArray(r) ? r : []),
      () => alive && setEvents([]),
    );
    return () => {
      alive = false;
    };
  }, [w.id, w.events, w.lastEventAt, w.queued]);
  if (events === null) return <Empty>Reading…</Empty>;
  return (
    <div className="gh-events">
      {!events.length && <Empty>{w.events ? "Its earlier events were before MasterDeck started." : "No events yet."}</Empty>}
      {events.map((e, i) => (
        <GhItem
          key={`${e.at}-${i}`}
          lead={
            e.kind ? (
              <>
                <b>{KIND[e.kind] ?? e.kind}</b>
                {e.by ? <span className="muted"> · {e.by}</span> : null}
              </>
            ) : null
          }
          text={e.text}
          at={e.at}
          now={now}
        />
      ))}
      {events.length > 0 && events.length < w.events && (
        <Empty>
          The last {events.length} of {w.events}; earlier ones are not kept.
        </Empty>
      )}
    </div>
  );
}

const ROLE: Record<SharedRole, string> = { main: "main session", contributor: "contributor" };

/** A shared PR's work log, read while its row is open and every 15 s. */
function useSharedLog(url: string): SharedLogAnswer | null {
  const [log, setLog] = useState<SharedLogAnswer | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () =>
      Promise.resolve(deck().sharedPrLog(url)).then(
        (r) => alive && setLog(r),
        (e) => alive && setLog({ ok: false, message: String(e) }),
      );
    void read();
    const t = setInterval(read, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [url]);
  return log;
}

type ShareNote = { ok: boolean; text: string } | null;
type ShareOp = Parameters<ReturnType<typeof deck>["sharedPrAct"]>[0];

/** Send one op; the note says how it went. */
function useShareAct(): [ShareNote, (n: ShareNote) => void, (op: ShareOp) => Promise<boolean>] {
  const [note, setNote] = useState<ShareNote>(null);
  const act = (op: ShareOp) =>
    Promise.resolve(deck().sharedPrAct(op)).then(
      (r) => {
        setNote({ ok: r.ok, text: r.message });
        return r.ok;
      },
      (e) => {
        setNote({ ok: false, text: String(e) });
        return false;
      },
    );
  return [note, setNote, act];
}

const prTitle = (u: string, state: AppState) => byPr(state.prLive, u)?.title ?? state.prs.find((p) => samePr(p.url, u))?.title ?? "";
const prChoice = (u: string, state: AppState) => {
  const m = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(u);
  const t = prTitle(u, state);
  return `${m ? `${m[1]}/${m[2]}#${m[3]}` : u}${t ? ` · ${t.slice(0, 60)}` : ""}`;
};

/**
 * Details → GitHub → Shared PR: several sessions build on one PR. On each, this session is its main
 * session (it alone handles review comments and gets the PR watch's news) or a contributor (pushes
 * to its branch, logs what it pushed, leaves review comments alone). A session can be on several
 * shared PRs, in any repositories: one row each, and a Share… row to add another.
 */
function SharedPrRows({ session: s, state, ownPrs, ...row }: RowProps & { session: Session; state: AppState; ownPrs: string[] }) {
  const shared = state.sharedPrs ?? [];
  const mine = shared.filter((p) => p.main === s.key || p.contributors.includes(s.key));
  const live = s.state !== "done";
  return (
    <>
      {mine.map((p) => (
        <SharedPrItem key={p.url} session={s} state={state} pr={p} {...row} />
      ))}
      {(live || !mine.length) && <SharedPrAdd session={s} state={state} ownPrs={ownPrs} mine={mine} />}
    </>
  );
}

/** The Share… row: make this session the main session of a PR, or a contributor to one. */
function SharedPrAdd({ session: s, state, ownPrs, mine }: { session: Session; state: AppState; ownPrs: string[]; mine: SharedPrView[] }) {
  const shared = state.sharedPrs ?? [];
  const [asking, setAsking] = useState<SharedRole | null>(null);
  const [input, setInput] = useState("");
  const [tell, setTell] = useState(true);
  const [note, setNote, act] = useShareAct();
  const live = s.state !== "done";
  const nameOf = (k: string) => state.sessions.find((x) => x.key === k)?.name ?? null;
  const on = new Set(mine.map((p) => p.url));
  const join = (role: SharedRole, url: string) =>
    void act({ op: "join", key: s.key, url, role, tell }).then((ok) => {
      if (!ok) return;
      setAsking(null);
      setInput("");
    });
  // This session's open PRs it is not on yet and no other session leads; the shared PRs it is not on.
  const lead = ownPrs.filter((u) => !on.has(sharedPrUrl(u) ?? u) && !prLineOf(u, state).done && !shared.some((p) => samePr(u, p.url) && p.main && p.main !== s.key));
  const build = shared.filter((p) => !on.has(p.url));
  const onPick = (v: string) => {
    setNote(null);
    const i = v.indexOf(":");
    const [what, url] = [v.slice(0, i), v.slice(i + 1)];
    if (what === "ask-main" || what === "ask-contributor") setAsking(what === "ask-main" ? "main" : "contributor");
    else if (what === "main" || what === "contributor") join(what, url);
  };
  return (
    <div className="gh-row">
      <div className="gh-head">
        <span className="gh-toggle static">
          <span className="gh-caret" aria-hidden="true" />
          <span className="gh-sum">
            <span className="gh-title">
              <b>Shared PR</b>{" "}
              <span className="muted">
                {mine.length ? "Share another PR with other sessions" : live ? "Not shared with other sessions" : "Not shared"}
              </span>
            </span>
          </span>
        </span>
        {live && (
          <select
            className="fsel gh-share-menu"
            value=""
            aria-label="Share a PR with other sessions"
            title="Several sessions on one PR: one main session handles its review comments, the others push to its branch. A session can be on several shared PRs."
            onChange={(e) => onPick(e.target.value)}
          >
            <option value="" disabled>
              Share…
            </option>
            <optgroup label="Make this the main session for">
              {lead.map((u) => (
                <option key={u} value={`main:${u}`}>
                  {prChoice(u, state)}
                </option>
              ))}
              <option value="ask-main:">Another PR…</option>
            </optgroup>
            <optgroup label="Build on (contributor)">
              {build.map((p) => (
                <option key={p.url} value={`contributor:${p.url}`}>
                  {sharedLabel(p)}
                  {p.main ? ` · main: ${nameOf(p.main) ?? "?"}` : " · no main session"}
                </option>
              ))}
              <option value="ask-contributor:">Another PR…</option>
            </optgroup>
          </select>
        )}
      </div>
      {(asking || note) && (
        <div className="gh-share-foot">
          {asking && (
            <form
              className="gh-share-ask"
              onSubmit={(e) => {
                e.preventDefault();
                const url = sharedPrUrl(input);
                if (!url) return setNote({ ok: false, text: "Paste a PR link (https://github.com/owner/repo/pull/12) or owner/repo#12." });
                join(asking, url);
              }}
            >
              <input className="gh-share-input" autoFocus value={input} placeholder="PR link or owner/repo#12" aria-label="Pull request" onChange={(e) => setInput(e.target.value)} />
              <button className="btn primary" type="submit">
                {asking === "main" ? "Make main" : "Build on it"}
              </button>
              <button className="link-btn" type="button" onClick={() => setAsking(null)}>
                Cancel
              </button>
            </form>
          )}
          {asking && live && (
            <label className="gh-share-tell muted">
              <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} /> Tell the session (typed in when its turn is over)
            </label>
          )}
          {note && <div className={`gh-meta${note.ok ? " muted" : " error"}`}>{note.text}</div>}
        </div>
      )}
    </div>
  );
}

/** One shared PR this session is on: its role, the sessions on it, the work log, and Change…. */
function SharedPrItem({ session: s, state, pr, ...row }: RowProps & { session: Session; state: AppState; pr: SharedPrView }) {
  const role: SharedRole = pr.main === s.key ? "main" : "contributor";
  const [note, setNote, act] = useShareAct();
  const live = s.state !== "done";
  const nameOf = (k: string) => state.sessions.find((x) => x.key === k)?.name ?? null;
  const brief = sharedBrief(pr, role, s.key, { name: nameOf, branch: byPr(state.prLive, pr.url)?.headRef ?? null, log: pr.log });
  const onPick = (what: string) => {
    setNote(null);
    if (what === "tell") void act({ op: "tell", key: s.key, url: pr.url });
    else if (what === "leave") void act({ op: "leave", key: s.key, url: pr.url, tell: live });
    else if (what === "main" || what === "contributor") void act({ op: "join", key: s.key, url: pr.url, role: what, tell: true });
    else if (what === "copy")
      void navigator.clipboard.writeText(brief).then(
        () => setNote({ ok: true, text: "Copied what the session is told." }),
        () => setNote({ ok: false, text: "Could not copy." }),
      );
  };
  const untold = pr.untold.includes(s.key);
  const members = [...(pr.main ? [pr.main] : []), ...pr.contributors];
  return (
    <>
      <GhRow
        id={`shared:${pr.url}`}
        {...row}
        url={pr.url}
        title={
          <>
            <b>Shared PR</b> <span className="mono gh-ref">{sharedLabel(pr)}</span> {prTitle(pr.url, state)}
          </>
        }
        badges={
          <>
            <Badge tone={role === "main" ? "ok" : "info"}>{ROLE[role]}</Badge>
            <Badge tone="off" title={members.map((k) => nameOf(k) ?? k).join(", ")}>
              {members.length} session{members.length === 1 ? "" : "s"}
            </Badge>
            {untold && (
              <Badge tone="wait" title="Typed in when its turn is over">
                not told yet
              </Badge>
            )}
          </>
        }
        actions={
          <select
            className="fsel gh-share-menu"
            value=""
            aria-label={`Shared PR ${sharedLabel(pr)} actions`}
            onChange={(e) => onPick(e.target.value)}
          >
            <option value="" disabled>
              Change…
            </option>
            {live && <option value="tell">Tell it its role again</option>}
            <option value="copy">Copy what it is told</option>
            {live && role === "contributor" && <option value="main">Make this the main session</option>}
            {live && role === "main" && <option value="contributor">Make this a contributor</option>}
            <option value="leave">Leave this shared PR</option>
          </select>
        }
      >
        <SharedMembers pr={pr} state={state} self={s.key} />
        <div className="gh-meta muted">
          {role === "main"
            ? "This session handles the PR's review comments; MasterDeck sends the PR watch's news here only."
            : "This session pushes to the PR's branch and logs each push; it leaves review comments to the main session."}
        </div>
        <SharedLog pr={pr} />
        <details className="gh-share-brief">
          <summary className="muted">What it is told</summary>
          <pre>{brief}</pre>
        </details>
      </GhRow>
      {note && (
        <div className="gh-share-foot">
          <div className={`gh-meta${note.ok ? " muted" : " error"}`}>{note.text}</div>
        </div>
      )}
    </>
  );
}

function SharedMembers({ pr, state, self }: { pr: SharedPrView; state: AppState; self: string }) {
  const rows = [...(pr.main ? [{ key: pr.main, role: "main" as const }] : []), ...pr.contributors.map((key) => ({ key, role: "contributor" as const }))];
  return (
    <div className="gh-share-members">
      {!pr.main && <Empty>No main session: review news goes to whichever session has the PR, as for any PR.</Empty>}
      {pr.main && state.sessions.find((x) => x.key === pr.main)?.state === "done" && (
        <Empty>The main session has ended: make another session the main one to keep review comments in one place.</Empty>
      )}
      {rows.map(({ key, role }) => {
        const x = state.sessions.find((y) => y.key === key);
        return (
          <div key={key} className="gh-item">
            <div className="gh-item-main">
              <div className="gh-item-lead">
                <b>{x?.name ?? key.slice(0, 8)}</b>
                {key === self && <span className="muted"> (this session)</span>}
                <span className="muted"> · {x ? x.state : "not listed"}</span>
              </div>
            </div>
            {pr.untold.includes(key) && <Badge tone="wait">not told yet</Badge>}
            <Badge tone={role === "main" ? "ok" : "info"}>{ROLE[role]}</Badge>
          </div>
        );
      })}
    </div>
  );
}

function SharedLog({ pr }: { pr: SharedPrView }) {
  const log = useSharedLog(pr.url);
  // The header MasterDeck wrote is not news.
  const head = sharedLogHeader(pr);
  const body = log?.ok ? (log.text.startsWith(head) ? log.text.slice(head.length) : log.text).trim() : "";
  const lines = body ? body.split("\n") : [];
  return (
    <div className="gh-share-log">
      <div className="gh-meta muted">
        Work log <span className="mono" title={pr.log}>{pr.log.split("/").slice(-2).join("/")}</span>
      </div>
      {!log && <Empty>Reading…</Empty>}
      {log && !log.ok && <div className="gh-meta error">{log.message}</div>}
      {log?.ok && !lines.length && <Empty>No pushes logged yet.</Empty>}
      {log?.ok && lines.length > 0 && (
        <pre className="gh-share-pre">
          {log.cut ? "…\n" : ""}
          {lines.slice(-40).join("\n")}
        </pre>
      )}
    </div>
  );
}
