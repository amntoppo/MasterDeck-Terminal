import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { prMarkers } from '@shared/githubBar'
import { canRewind, checkpointAt, checkpointOf, MAIN, NO_VIZ_FILTER, replayStops, shortLabel, stepAt, todosAt, tokenSeries, vizRange, vizStats, type VizFilter, type VizStep, type VizTurn } from '@shared/visualize'
import { flowList, nowLine, storyRows, timelineSummary, type NowLine } from '@shared/vizView'
import { TERMINAL_ID } from '@shared/sessionTabs'
import type { AppState, Session } from '@shared/types'
import { load, save } from '../../deck'
import { sessionTabs } from '../../sessionTabsStore'
import { useGithubBar } from '../../githubBar'
import { useViz } from '../../viz'
import { can } from '../../web'
import { Figures } from './Figures'
import { FilesMap } from './FilesMap'
import { FilterMenu } from './FilterMenu'
import { GithubBar } from './GithubBar'
import { Icon } from './icons'
import { MiniStrip } from './MiniStrip'
import { NowBar } from './NowBar'
import { PromptPanel, RewindMenu } from './PromptPanel'
import { ReplayBar } from './ReplayBar'
import { RewindDialog } from './RewindDialog'
import { StepList, type RewindOf } from './StepList'
import { StepPanel } from './StepPanel'
import { Timeline } from './Timeline'

/**
 * A session's Visualize tab (#189, redesigned in #198): what the agent did, from its transcript. On
 * top what it is doing now or needs from you, then its ticket and PR (#197), its figures, then one of three views: Timeline
 * (when), Flow (why: to-do by to-do) and Files (what changed). In a narrow pane (beside the
 * terminal, a phone) the timeline is a thin strip, the figures fold and details open in place.
 * It reads only while it is on screen (useViz); hidden, it does nothing.
 */

type View = 'timeline' | 'flow' | 'files'
const VIEWS: { id: View; name: string; title: string }[] = [
  { id: 'timeline', name: 'Timeline', title: 'When each step ran' },
  { id: 'flow', name: 'Flow', title: 'Which to-do each step was for' },
  { id: 'files', name: 'Files', title: 'What the session changed and read' },
]
const VIEW_KEY = 'md.viz.view'
const FOLD_KEY = 'md.viz.fold'
const FIGURES_KEY = 'md.viz.figures'
/** Replay's pace: one stop this often. */
const PLAY_MS = 450
/** Narrower than this, the compact layout. */
const COMPACT_PX = 620

export function VisualizeTab({ session, state, visible, contextPct }: { session: Session; state: AppState; visible: boolean; contextPct: number | null }) {
  const live = session.state !== 'done' && session.state !== 'suspended'
  /** Rewinds done here: each reads the session again at once. */
  const [rewinds, setRewinds] = useState(0)
  const { model, loaded, error, asOf, retry } = useViz(session.key, visible, `${session.state}/${rewinds}`)
  const now = live ? asOf : 0
  const github = useGithubBar(session, state, visible)
  const [view, setView] = useState<View>(() => {
    const v = load<string>(VIEW_KEY, 'timeline')
    return VIEWS.some((x) => x.id === v) ? (v as View) : 'timeline'
  })
  const [filter, setFilter] = useState<VizFilter>(NO_VIZ_FILTER)
  const [selected, setSelected] = useState<string | null>(null)
  /** A prompt picked instead of a step: one or the other. */
  const [prompt, setPrompt] = useState<string | null>(null)
  const [rewind, setRewind] = useState<{ turn: VizTurn & { uuid: string }; snapped: boolean } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; of: RewindOf } | null>(null)
  /** What the last rewind did. */
  const [note, setNote] = useState<string | null>(null)
  /** The details beside the list were closed: they stay closed until a step is picked. */
  const [closed, setClosed] = useState(false)
  const [cursor, setCursor] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [follow, setFollow] = useState(true)
  const [fold, setFold] = useState(() => load<boolean>(FOLD_KEY, true) !== false)
  const [figures, setFigures] = useState(() => load<boolean>(FIGURES_KEY, false) === true)
  const [open, setOpen] = useState<ReadonlyMap<string, boolean>>(new Map())

  // Another session in this pane: its own selection and replay.
  useEffect(() => {
    setSelected(null)
    setPrompt(null)
    setRewind(null)
    setMenu(null)
    setNote(null)
    setClosed(false)
    setCursor(null)
    setPlaying(false)
    setFollow(true)
    setFilter(NO_VIZ_FILTER)
    setOpen(new Map())
  }, [session.key])

  const root = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const measure = () => el.clientWidth > 0 && setCompact(el.clientWidth < COMPACT_PX)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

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

  const stats = useMemo(() => vizStats(model, now, live, cursor), [model, now, live, cursor])
  const range = useMemo(() => vizRange(model, now, live), [model, now, live])
  // The PR's moments while the session ran: the Timeline has no place for others.
  const prMoments = useMemo(() => prMarkers(github.detail, model.markers, MAIN).filter((m) => m.at >= range.start && m.at <= range.end), [github.detail, model.markers, range])
  const series = useMemo(() => tokenSeries(model, range, 48, cursor), [model, range, cursor])
  const todos = useMemo(() => todosAt(model, cursor), [model, cursor])
  const current = useMemo(() => stepAt(model, cursor), [model, cursor])
  const summary = useMemo(() => timelineSummary(stats), [stats])
  const cur = current?.id ?? null
  const turn = useMemo(() => (prompt ? (model.turns.find((t) => t.id === prompt) ?? null) : null), [model, prompt])
  const used = useMemo(() => new Set(model.steps.map((s) => s.kind)), [model.steps])
  // Wide, the details show the step the session is on until you pick one.
  const step: VizStep | null = useMemo(() => (selected ? (model.steps.find((s) => s.id === selected) ?? null) : compact || closed || turn ? null : current), [model, selected, turn, compact, closed, current])
  const listNow = live && cursor === null ? now : null
  const rows = useMemo(() => {
    if (view === 'files') return []
    const o = { upTo: cursor, open, reveal: [cur, selected] }
    return view === 'flow' ? flowList(model, filter, listNow, o) : storyRows(model, filter, listNow, o)
  }, [view, model, filter, listNow, cursor, open, cur, selected])

  const close = () => {
    setSelected(null)
    setPrompt(null)
    setClosed(true)
  }
  useEffect(() => {
    if (!selected && !prompt) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.backdrop') && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, prompt])
  /** A step picked: again in the compact list, it closes. */
  const select = (s: VizStep | null) => {
    setPrompt(null)
    if (!s) return setSelected(null)
    setClosed(false)
    setSelected(compact && s.id === selected ? null : s.id)
    // What was folded by hand opens again if it holds this step.
    setOpen((o) => new Map([...o].filter(([, on]) => on)))
  }
  const pickPrompt = (t: VizTurn) => {
    setSelected(null)
    setClosed(false)
    setPrompt(compact && t.id === prompt ? null : t.id)
  }
  const canHere = can('rewind')
  const toTurn = (t: VizTurn) => canRewind(t) && setRewind({ turn: t, snapped: false })
  /** A step's rewind goes to the prompt it came from; undefined: there is none left. */
  const fromStep = (s: VizStep): (() => void) | undefined => {
    const t = canHere ? checkpointOf(model, s) : null
    return canRewind(t) ? () => setRewind({ turn: t, snapped: true }) : undefined
  }
  /** What the right-click menu rewinds to: a prompt itself, else the one before that step or report. */
  const fromMenu = (of: RewindOf): (() => void) | null => {
    if ('step' in of) return fromStep(of.step) ?? null
    if (canRewind(of.turn)) return () => toTurn(of.turn)
    const t = of.turn.rewoundAt === undefined ? checkpointAt(model, of.turn.start) : null
    return canRewind(t) ? () => setRewind({ turn: t, snapped: true }) : null
  }
  const closeRewind = useCallback(() => setRewind(null), [])
  const closeMenu = useCallback(() => setMenu(null), [])
  const onMenu = canHere ? (at: { x: number; y: number }, of: RewindOf) => setMenu({ ...at, of }) : undefined
  const pick = (v: View) => {
    setView(v)
    save(VIEW_KEY, v)
  }
  const leaveReplay = () => {
    setPlaying(false)
    setCursor(null)
    setFollow(true)
  }

  const ready = model.lanes.length > 0
  const said: NowLine =
    cursor !== null && current
      ? { tone: 'rest', icon: current.kind, title: `Replaying: ${current.tool}`, detail: current.label, code: true, ms: null }
      : nowLine(model, session, asOf)
  const line = said.code ? { ...said, detail: shortLabel(said.detail, session.cwd) } : said
  const at = cursor ?? stops[stops.length - 1] ?? 0
  const panel = turn ? <PromptPanel model={model} turn={turn} inline={compact} onRewind={canHere ? () => toTurn(turn) : undefined} onClose={close} /> : step && <StepPanel step={step} lane={model.lanes.find((l) => l.id === step.lane)} session={session} live={live} now={now} inline={compact} hold={playing} onRewind={fromStep(step)} onClose={close} />
  const figuresLine = <Figures stats={stats} contextPct={cursor === null ? contextPct : null} series={series} todos={todos} open={figures} onOpen={compact ? undefined : () => toggleFigures()} />
  const toggleFigures = () => {
    setFigures(!figures)
    save(FIGURES_KEY, !figures)
  }

  return (
    <div className={`viz${compact ? ' compact' : ''}`} ref={root}>
      {!ready ? (
        <Before loaded={loaded} error={error} live={live} onRetry={() => void retry()} onTerminal={() => sessionTabs.activate(session.key, TERMINAL_ID)} />
      ) : (
        <>
          <NowBar line={line} onAnswer={line.tone === 'ask' ? () => sessionTabs.activate(session.key, TERMINAL_ID) : undefined} more={figures} onMore={compact ? toggleFigures : undefined} />
          {compact && <MiniStrip model={model} filter={filter} now={now} live={live} cursor={cursor} selected={selected} summary={summary} onSelect={select} />}
          <GithubBar session={session} state={state} github={github} visible={visible} />
          {(!compact || figures) && figuresLine}
          <div className="viz-bar">
            <div className="viz-tabs" role="tablist" aria-label="View">
              {VIEWS.map((v) => (
                <button key={v.id} role="tab" aria-selected={view === v.id} title={v.title} onClick={() => pick(v.id)}>
                  {v.name}
                </button>
              ))}
            </div>
            <span className="viz-gap" />
            {live && cursor === null && !follow && view !== 'files' && (
              <button className="viz-link" title="Keep the newest work in view" onClick={() => setFollow(true)}>
                Back to now
              </button>
            )}
            <FilterMenu
              filter={filter}
              onFilter={setFilter}
              stats={stats}
              used={used}
              lanes={model.lanes}
              compact={compact}
              fold={view === 'timeline' && !compact ? fold : null}
              onFold={(on) => {
                setFold(on)
                save(FOLD_KEY, on)
              }}
            />
            {cursor === null && (
              <button
                className={`viz-ib${compact ? '' : ' wide'}`}
                aria-label="Replay"
                title="Play the session back, step by step"
                disabled={stops.length < 2}
                onClick={() => {
                  setSelected(null)
                  setPrompt(null)
                  setFollow(true)
                  setCursor(stops[0])
                  setPlaying(true)
                }}
              >
                <Icon name="play" />
                {!compact && <span>Replay</span>}
              </button>
            )}
          </div>
          {note && (
            <div className="viz-said" role="status">
              <Icon name="rewind" />
              <span>{note}</span>
              <button className="viz-ib" onClick={() => setNote(null)} aria-label="Dismiss" title="Dismiss">
                <Icon name="close" />
              </button>
            </div>
          )}
          {error && (
            <div className="viz-warn" role="status">
              Not up to date: {error}{' '}
              <button className="viz-link" onClick={() => void retry()}>
                Try again
              </button>
            </div>
          )}
          {view === 'timeline' && !compact && <Timeline model={model} filter={filter} now={now} live={live} cursor={cursor} selected={selected} onSelect={select} onPrompt={pickPrompt} onRewind={canHere ? toTurn : undefined} onMenu={onMenu} follow={follow && live} onFollow={setFollow} fold={fold} cwd={session.cwd} extra={prMoments} summary={summary} />}
          {view === 'files' ? (
            <FilesMap
              key={session.key}
              model={model}
              filter={filter}
              session={session}
              upTo={cursor}
              compact={compact}
              onStep={(s) => {
                setPrompt(null)
                setClosed(false)
                setSelected(s.id)
                pick('timeline')
              }}
            />
          ) : (
            <div className="viz-split">
              <StepList
                key={`${session.key}:${view}`}
                rows={rows}
                label={view === 'flow' ? 'Steps by to-do' : 'Steps in order'}
                cwd={session.cwd}
                live={live && cursor === null}
                compact={compact}
                upTo={cursor}
                selected={prompt ?? selected}
                shown={turn?.id ?? step?.id ?? null}
                current={cur}
                follow={(follow && !selected && !prompt) || playing}
                onFollow={setFollow}
                onSelect={select}
                onPrompt={pickPrompt}
                onRewind={canHere ? toTurn : undefined}
                onMenu={onMenu}
                onToggle={(id, on) => setOpen((o) => new Map(o).set(id, on))}
                inline={compact ? panel : null}
                empty={filter.errorsOnly || filter.hidden.length || filter.lane ? 'No steps match the filter.' : 'No steps yet.'}
              />
              {!compact && panel}
            </div>
          )}
          {cursor !== null && (
            <ReplayBar
              index={stopIndex}
              count={stops.length}
              at={at}
              playing={playing}
              live={live}
              onGo={(i) => {
                setPlaying(false)
                goTo(i)
              }}
              onPlay={() => {
                // Play from the start when at the end.
                if (!playing && stopIndex >= stops.length - 1) setCursor(stops[0] ?? null)
                setPlaying(!playing)
              }}
              onLeave={leaveReplay}
            />
          )}
          {menu && (
            <RewindMenu
              x={menu.x}
              y={menu.y}
              step={!('turn' in menu.of && canRewind(menu.of.turn))}
              onRewind={fromMenu(menu.of)}
              onOpen={() => {
                // Show it, also when it is the one picked (a second pick closes it in the compact list).
                const { of } = menu
                setClosed(false)
                setSelected('step' in of ? of.step.id : null)
                setPrompt('step' in of ? null : of.turn.id)
              }}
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
                leaveReplay()
                setRewinds((x) => x + 1)
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

/** Before there is anything to draw: reading it, unable to, or nothing done yet. */
function Before({ loaded, error, live, onRetry, onTerminal }: { loaded: boolean; error: string | null; live: boolean; onRetry: () => void; onTerminal: () => void }) {
  if (error)
    return (
      <div className="viz-void" role="alert">
        <span className="bad">
          <Icon name="cross" />
        </span>
        <b>This session could not be read</b>
        <span>{error}</span>
        <button className="btn" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  if (!loaded)
    return (
      <div className="viz-skel page" role="status" aria-label="Reading what the session did">
        {[38, 64, 100, 100, 56, 82, 70, 48].map((w, i) => (
          <i key={i} style={{ width: `${w}%` }} />
        ))}
      </div>
    )
  return (
    <div className="viz-void">
      <Icon name="message" />
      <b>No steps yet</b>
      <span>{live ? 'Send the session a message and its work shows up here.' : 'This session ended before it did anything.'}</span>
      {live && (
        <button className="btn" onClick={onTerminal}>
          Go to Terminal
        </button>
      )}
    </div>
  )
}
