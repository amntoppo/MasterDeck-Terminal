import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatCost } from '@shared/format'
import { prMarkers } from '@shared/githubBar'
import {
  canRewind,
  checkpointAt,
  checkpointOf,
  formatSpan,
  KIND_INFO,
  MAIN,
  MARKER_INFO,
  NO_VIZ_FILTER,
  replayStops,
  shortTokens,
  stepAt,
  todosAt,
  tokenSeries,
  VIZ_KINDS,
  vizRange,
  vizStats,
  type MarkerType,
  type VizFilter,
  type VizKind,
  type VizModel,
  type VizStats,
  type VizStep,
  type VizTurn,
} from '@shared/visualize'
import type { AppState, Session } from '@shared/types'
import { load, save } from '../../deck'
import { useGithubBar } from '../../githubBar'
import { useViz } from '../../viz'
import { can } from '../../web'
import { kindVar, markerVar } from './colors'
import { FilesMap } from './FilesMap'
import { FlowTree } from './FlowTree'
import { GithubBar } from './GithubBar'
import { PromptPanel, RewindMenu } from './PromptPanel'
import { RewindDialog } from './RewindDialog'
import { StepPanel } from './StepPanel'
import { Timeline } from './Timeline'

/**
 * A session's Visualize tab (#189): what the agent did, from its transcript. A strip of figures,
 * then one of three views (Timeline, Flow, Files) with filters, a side panel for the step you
 * click, and replay. It reads only while it is on screen (useViz); hidden, it does nothing.
 */

type View = 'timeline' | 'flow' | 'files'
const VIEWS: { id: View; name: string; title: string }[] = [
  { id: 'timeline', name: 'Timeline', title: 'When each step ran, by agent' },
  { id: 'flow', name: 'Flow', title: 'Prompt → to-dos → tool calls and subagents' },
  { id: 'files', name: 'Files', title: 'Every file the session read or edited' },
]
const VIEW_KEY = 'md.viz.view'
const FOLD_KEY = 'md.viz.fold'
/** Replay's pace: one stop this often. */
const PLAY_MS = 450
const EVENT_KEY: MarkerType[] = ['user', 'deck', 'notice', 'error', 'retry', 'permission', 'compact', 'commit', 'push', 'pr', 'review', 'checks-ok', 'checks-bad', 'rewind']

const clock = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function VisualizeTab({ session, state, visible, contextPct }: { session: Session; state: AppState; visible: boolean; contextPct: number | null }) {
  const live = session.state !== 'done' && session.state !== 'suspended'
  /** Rewinds done here: each reads the session again at once. */
  const [rewinds, setRewinds] = useState(0)
  const { model, loaded, error, asOf } = useViz(session.key, visible, `${session.state}/${rewinds}`)
  const now = live ? asOf : 0
  const github = useGithubBar(session, state, visible)
  const [view, setView] = useState<View>(() => {
    const v = load<string>(VIEW_KEY, 'timeline')
    return VIEWS.some((x) => x.id === v) ? (v as View) : 'timeline'
  })
  const [filter, setFilter] = useState<VizFilter>(NO_VIZ_FILTER)
  const [selected, setSelected] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<string | null>(null)
  const [rewind, setRewind] = useState<{ turn: VizTurn & { uuid: string }; snapped: boolean } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; of: { step: VizStep } | { turn: VizTurn } } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [follow, setFollow] = useState(true)
  const [fold, setFold] = useState(() => load<boolean>(FOLD_KEY, true) !== false)
  const [todosOpen, setTodosOpen] = useState(false)

  // Another session in this pane: its own selection and replay.
  useEffect(() => {
    setSelected(null)
    setPrompt(null)
    setRewind(null)
    setMenu(null)
    setNote(null)
    setCursor(null)
    setPlaying(false)
    setFilter(NO_VIZ_FILTER)
  }, [session.key])

  const stops = useMemo(() => replayStops(model), [model])
  const stopIndex = useMemo(() => {
    if (cursor === null) return stops.length - 1
    let i = -1
    for (let k = 0; k < stops.length && stops[k] <= cursor; k++) i = k
    return i
  }, [stops, cursor])
  const goTo = (i: number) => {
    if (!stops.length) return
    setCursor(stops[Math.max(0, Math.min(stops.length - 1, i))])
  }
  // Playing: a timer only while it plays and the tab shows.
  useEffect(() => {
    if (!playing || !visible) return
    const t = setInterval(() => {
      setCursor((c) => {
        const at = c === null ? -1 : stops.findIndex((s) => s > c)
        if (c !== null && at < 0) {
          setPlaying(false)
          return c
        }
        return stops[c === null ? 0 : at] ?? c
      })
    }, PLAY_MS)
    return () => clearInterval(t)
  }, [playing, visible, stops])
  useEffect(() => {
    if (!visible) setPlaying(false)
  }, [visible])
  useEffect(() => {
    if (!selected && !prompt) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.backdrop') && (setSelected(null), setPrompt(null))
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, prompt])

  const stats = useMemo(() => vizStats(model, now, live, cursor), [model, now, live, cursor])
  const range = useMemo(() => vizRange(model, now, live), [model, now, live])
  // The PR's moments while the session ran: the Timeline has no place for others.
  const prMoments = useMemo(() => prMarkers(github.detail, model.markers, MAIN).filter((m) => m.at >= range.start && m.at <= range.end), [github.detail, model.markers, range])
  const series = useMemo(() => tokenSeries(model, range, 48, cursor), [model, range, cursor])
  const todos = useMemo(() => todosAt(model, cursor), [model, cursor])
  const current = useMemo(() => stepAt(model, cursor), [model, cursor])
  const step: VizStep | null = useMemo(() => (selected ? (model.steps.find((s) => s.id === selected) ?? null) : null), [model, selected])
  const turn = useMemo(() => (prompt ? (model.turns.find((t) => t.id === prompt) ?? null) : null), [model, prompt])
  /** The kinds the session used, rewound steps included: they are still drawn. */
  const kinds = useMemo(() => new Set(model.steps.map((s) => s.kind)), [model.steps])
  // One panel: a step's or a prompt's.
  const pickStep = (s: VizStep | null) => (setSelected(s?.id ?? null), setPrompt(null))
  const pickPrompt = (t: VizTurn) => (setPrompt(t.id), setSelected(null))
  const canHere = can('rewind')
  const toTurn = (t: VizTurn) => canRewind(t) && setRewind({ turn: t, snapped: false })
  /** A step's rewind goes to the prompt it came from; undefined: there is none left. */
  const fromStep = (s: VizStep): (() => void) | undefined => {
    const t = canHere ? checkpointOf(model, s) : null
    return canRewind(t) ? () => setRewind({ turn: t, snapped: true }) : undefined
  }
  /** What the right-click menu rewinds to: a prompt itself, else the one before that step or report. */
  const fromMenu = (of: { step: VizStep } | { turn: VizTurn }): (() => void) | null => {
    if ('step' in of) return fromStep(of.step) ?? null
    if (canRewind(of.turn)) return () => toTurn(of.turn)
    const t = of.turn.rewoundAt === undefined ? checkpointAt(model, of.turn.start) : null
    return canRewind(t) ? () => setRewind({ turn: t, snapped: true }) : null
  }
  const closeRewind = useCallback(() => setRewind(null), [])
  const closeMenu = useCallback(() => setMenu(null), [])
  const onMenu = canHere ? (at: { x: number; y: number }, of: { step: VizStep } | { turn: VizTurn }) => setMenu({ ...at, of }) : undefined
  const toggleKind = (k: VizKind) => setFilter((f) => ({ ...f, hidden: f.hidden.includes(k) ? f.hidden.filter((x) => x !== k) : [...f.hidden, k] }))
  const pick = (v: View) => {
    setView(v)
    save(VIEW_KEY, v)
  }

  if (!loaded && !error) return <div className="viz"><div className="ftab-note">Reading what the session did…</div></div>
  if (error && !model.lanes.length) return <div className="viz"><div className="ftab-note">{error}</div></div>
  if (!model.lanes.length) return <div className="viz"><div className="ftab-note">Nothing yet: the session has not said or done anything.</div></div>

  return (
    <div className="viz">
      <StatsStrip stats={stats} series={series} live={live && cursor === null} contextPct={cursor === null ? contextPct : null} todos={todos} todosOpen={todosOpen} onTodos={() => setTodosOpen(!todosOpen)} />
      <GithubBar session={session} state={state} github={github} visible={visible} />
      <div className="viz-bar">
        <div className="seg" role="tablist" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? 'on' : undefined} title={v.title} onClick={() => pick(v.id)}>
              {v.name}
            </button>
          ))}
        </div>
        <div className="viz-kinds" role="group" aria-label="Show kinds of step">
          {VIZ_KINDS.filter((k) => kinds.has(k) || filter.hidden.includes(k)).map((k) => (
            <button key={k} className={`viz-kind${filter.hidden.includes(k) ? ' off' : ''}`} aria-pressed={!filter.hidden.includes(k)} title={`${KIND_INFO[k].name}: click to ${filter.hidden.includes(k) ? 'show' : 'hide'}`} onClick={() => toggleKind(k)}>
              <i className="viz-dot" style={{ background: kindVar(k) }} />
              {KIND_INFO[k].name} <b>{stats.byKind[k]}</b>
            </button>
          ))}
        </div>
        <span className="viz-bar-gap" />
        {model.lanes.length > 1 && (
          <select className="viz-select" aria-label="Agent" value={filter.lane ?? ''} onChange={(e) => setFilter((f) => ({ ...f, lane: e.target.value || null }))}>
            <option value="">All agents</option>
            {model.lanes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.detail ? `: ${l.detail.slice(0, 40)}` : ''}
              </option>
            ))}
          </select>
        )}
        <label className="viz-check">
          <input type="checkbox" checked={filter.errorsOnly} onChange={(e) => setFilter((f) => ({ ...f, errorsOnly: e.target.checked }))} /> Errors only
        </label>
        {view === 'timeline' && (
          <>
            <label className="viz-check" title="Fold stretches where nothing happened to a narrow column">
              <input
                type="checkbox"
                checked={fold}
                onChange={(e) => {
                  setFold(e.target.checked)
                  save(FOLD_KEY, e.target.checked)
                }}
              />{' '}
              Fold idle time
            </label>
            {live && (
              <label className="viz-check" title="Keep the newest work in view as it happens">
                <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
              </label>
            )}
          </>
        )}
      </div>
      {note && (
        <div className="viz-note" role="status">
          ↺ {note}
          <button className="viz-panel-x" onClick={() => setNote(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {error && <div className="viz-warn">Not up to date: {error}</div>}
      <div className="viz-main">
        <div className="viz-view">
          {view === 'timeline' && (
            <>
              <Timeline model={model} filter={filter} now={now} live={live} cursor={cursor} selected={selected} onSelect={pickStep} onPrompt={pickPrompt} onRewind={canHere ? toTurn : undefined} onMenu={onMenu} follow={follow && live} onFollow={setFollow} fold={fold} cwd={session.cwd} extra={prMoments} />
              <div className="viz-events-key" aria-label="Events key">
                {EVENT_KEY.filter((t) => model.markers.some((m) => m.type === t) || prMoments.some((m) => m.type === t)).map((t) => (
                  <span key={t}>
                    <b style={{ color: markerVar(t) }}>{MARKER_INFO[t].glyph}</b> {MARKER_INFO[t].name}
                  </span>
                ))}
                <span>
                  <i className="viz-band" /> the main agent working
                </span>
              </div>
            </>
          )}
          {view === 'flow' && <FlowTree model={model} filter={filter} current={current?.id ?? null} selected={selected} onSelect={pickStep} live={live && cursor === null} cwd={session.cwd} upTo={cursor} onRewind={canHere ? toTurn : undefined} onMenu={onMenu} />}
          {view === 'files' && <FilesMap model={model} filter={filter} session={session} upTo={cursor} />}
        </div>
        {step && <StepPanel step={step} lane={model.lanes.find((l) => l.id === step.lane)} session={session} live={live} now={now} onRewind={fromStep(step)} onClose={() => setSelected(null)} />}
        {turn && <PromptPanel model={model} turn={turn} onRewind={canHere ? () => toTurn(turn) : undefined} onClose={() => setPrompt(null)} />}
      </div>
      {menu && (
        <RewindMenu
          x={menu.x}
          y={menu.y}
          step={!('turn' in menu.of && canRewind(menu.of.turn))}
          onRewind={fromMenu(menu.of)}
          onOpen={() => ('step' in menu.of ? pickStep(menu.of.step) : pickPrompt(menu.of.turn))}
          onClose={closeMenu}
        />
      )}
      {rewind && (
        <RewindDialog
          session={session}
          model={model}
          turn={rewind.turn}
          snapped={rewind.snapped}
          onClose={closeRewind}
          onDone={(m) => {
            setRewind(null)
            setNote(m)
            setCursor(null)
            setRewinds((x) => x + 1)
          }}
        />
      )}
      <div className="viz-replay" role="group" aria-label="Replay">
        <button className="btn" onClick={() => goTo(stopIndex - 1)} disabled={stopIndex <= 0} title="One step back" aria-label="One step back">
          ◀
        </button>
        <button
          className="btn primary"
          onClick={() => {
            // Play from the start when at the end (or not replaying yet).
            if (!playing && (cursor === null || stopIndex >= stops.length - 1)) setCursor(stops[0] ?? null)
            setPlaying(!playing)
          }}
          disabled={stops.length < 2}
          title={playing ? 'Pause' : 'Play the session back, step by step'}
        >
          {playing ? '❚❚ Pause' : '▶ Replay'}
        </button>
        <button className="btn" onClick={() => goTo(stopIndex + 1)} disabled={cursor === null || stopIndex >= stops.length - 1} title="One step forward" aria-label="One step forward">
          ▶
        </button>
        <input
          className="viz-scrub"
          type="range"
          min={0}
          max={Math.max(0, stops.length - 1)}
          value={Math.max(0, stopIndex)}
          onChange={(e) => {
            setPlaying(false)
            goTo(Number(e.target.value))
          }}
          aria-label="Moment in the session"
          disabled={stops.length < 2}
        />
        <span className="viz-replay-at">{cursor === null ? (live ? 'Live' : 'The end') : `${clock(cursor)} · ${stopIndex + 1} of ${stops.length}`}</span>
        {cursor !== null && (
          <button
            className="btn"
            onClick={() => {
              setPlaying(false)
              setCursor(null)
            }}
            title="Leave replay"
          >
            {live ? 'Back to live' : 'Back to the end'}
          </button>
        )}
      </div>
    </div>
  )
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => `${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)},${(22 - (v / max) * 20).toFixed(1)}`).join(' ')
  return (
    <svg className="viz-spark" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label="Tokens used over the session">
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}

function StatsStrip({
  stats,
  series,
  live,
  contextPct,
  todos,
  todosOpen,
  onTodos,
}: {
  stats: VizStats
  series: number[]
  live: boolean
  contextPct: number | null
  todos: { text: string; status: string }[]
  todosOpen: boolean
  onTodos: () => void
}) {
  const total = Math.max(1, stats.activeMs + stats.waitingMs)
  const nTodo = stats.todo.done + stats.todo.doing + stats.todo.pending
  const doing = todos.find((t) => t.status === 'in_progress')
  const problems = stats.errors + stats.denied
  return (
    <>
    <div className="viz-strip">
      <div className="viz-tile" title="From the first line of the transcript to the last (or now)">
        <span className="eyebrow">Duration</span>
        <b>{formatSpan(stats.end - stats.start)}</b>
        <span className="viz-split" aria-hidden>
          <i className="work" style={{ width: `${(stats.activeMs / total) * 100}%` }} />
        </span>
        <small>
          {formatSpan(stats.activeMs)} working · {formatSpan(stats.waitingMs)} waiting
        </small>
      </div>
      <div className="viz-tile">
        <span className="eyebrow">Work</span>
        <b>
          {stats.steps} <small>tool calls</small>
        </b>
        <small title={stats.rewound > 0 ? `${stats.rewound} more tool calls were rewound` : undefined}>
          {stats.turns} {stats.turns === 1 ? 'turn' : 'turns'}
          {stats.rewound > 0 && ` · ${stats.rewound} rewound`}
          {stats.subagents > 0 && ` · ${stats.subagents} subagent${stats.subagents === 1 ? '' : 's'}`}
          {stats.commits > 0 && ` · ${stats.commits} commit${stats.commits === 1 ? '' : 's'}`}
        </small>
      </div>
      <div className="viz-tile wide" title="Every token of every message, this session and its subagents; the line is the running total">
        <span className="eyebrow">Tokens{stats.cost !== null ? ' and cost' : ''}</span>
        <b>
          {shortTokens(stats.tokens)}
          {stats.cost !== null && <small> · {formatCost(stats.cost)}</small>}
        </b>
        <Spark values={series} />
      </div>
      <div className="viz-tile" title="What the main agent was last sent. A compaction shrinks it.">
        <span className="eyebrow">Context</span>
        <b>
          {contextPct !== null ? `${Math.round(contextPct)}%` : shortTokens(stats.context)}
          {contextPct !== null && <small> · {shortTokens(stats.context)}</small>}
        </b>
        {contextPct !== null && (
          <span className={`bar ${contextPct >= 80 ? 'high' : contextPct >= 60 ? 'warn' : ''}`} style={{ width: '100%' }}>
            <i style={{ width: `${Math.min(100, contextPct)}%` }} />
          </span>
        )}
        <small>
          {stats.compactions} {stats.compactions === 1 ? 'compaction' : 'compactions'}
        </small>
      </div>
      <div className={`viz-tile${problems ? ' bad' : ''}`}>
        <span className="eyebrow">Errors</span>
        <b>{stats.errors}</b>
        <small>
          {stats.retries} {stats.retries === 1 ? 'retry' : 'retries'} · {stats.denied} refused
        </small>
      </div>
      <div className="viz-tile todo">
        <span className="eyebrow">To-dos</span>
        {nTodo === 0 ? (
          <>
            <b>—</b>
            <small>{live ? 'No list yet' : 'No list kept'}</small>
          </>
        ) : (
          <>
            <b>
              {stats.todo.done}/{nTodo} <small>done</small>
            </b>
            <span className="viz-split todo" aria-hidden>
              <i className="done" style={{ width: `${(stats.todo.done / nTodo) * 100}%` }} />
              <i className="doing" style={{ width: `${(stats.todo.doing / nTodo) * 100}%` }} />
            </span>
            <button className="viz-todo-btn" onClick={onTodos} aria-expanded={todosOpen} title={doing ? `In progress: ${doing.text}` : 'Show the list'}>
              {doing ? doing.text : `${stats.todo.pending} pending`} {todosOpen ? '▴' : '▾'}
            </button>
          </>
        )}
      </div>
    </div>
    {/* The list itself, under the strip (the strip scrolls sideways, so nothing can hang from a tile). */}
    {todosOpen && nTodo > 0 && (
      <ul className="viz-todos" aria-label="To-do list">
        {todos.map((t, i) => (
          <li key={i} className={t.status}>
            <span aria-hidden>{t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '▸' : '○'}</span> {t.text}
          </li>
        ))}
      </ul>
    )}
    </>
  )
}
