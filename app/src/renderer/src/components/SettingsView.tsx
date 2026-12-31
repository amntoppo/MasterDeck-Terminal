import { useEffect, useState, type ReactNode } from 'react'
import { saveFailed, type Settings } from '@shared/settings'
import { SHORTCUTS, showKeys } from '@shared/shortcuts'
import type { AppState } from '@shared/types'
import { formatAgo } from '@shared/format'
import { deck, useNow } from '../deck'
import { webConfirm } from '../webConfirm'
import { can, isWeb, keyPlatform, setWebStartView, webStartView, type StartView } from '../web'
import { AccountPanel, Field } from './AccountPanel'
import { MeetingsSetup } from './MeetingsSetup'
import { NotificationsPanel } from './NotificationsPanel'
import { MODS_ABOUT, ModsPanel } from './ModsPanel'
import { setWebThemePref, useWebThemePref } from '../theme'
import { isDefaultOrder } from '@shared/railOrder'
import { THEME_PREFS, THEMES, type ThemePref } from '@shared/themes'
import type { UpdateState } from '@shared/updates'
import { UpdatesPanel } from './Updates'
import { TeamPanel } from './TeamPanel'
import { SharesList } from './ShareDialog'
import { HandoversList } from './HandoverDialog'

export type SettingsSection = Section
type Section = 'account' | 'team' | 'general' | 'notifications' | 'alerts' | 'sessions' | 'meetings' | 'hooks' | 'remote' | 'keys' | 'updates' | 'about'

const SECTIONS: [Section, string][] = [
  ['account', 'Account'],
  ['team', 'Team'],
  ['general', 'General'],
  ['notifications', 'Notifications'],
  ['alerts', 'Needs you & alerts'],
  ['sessions', 'Sessions'],
  ['meetings', 'Meetings'],
  ['hooks', 'Hooks, mods & skills'],
  ['remote', 'Remote'],
  ['keys', 'Keyboard shortcuts'],
  ['updates', 'Updates'],
  ['about', 'About'],
]

/** Settings as a page (Command Center): sections on the left; changes save as you make them. */
export function SettingsView({
  settings,
  state,
  onSetup,
  onSkills,
  initial,
  update,
}: {
  settings: Settings
  state: AppState
  onSetup: () => void
  onSkills: () => void
  initial?: { section: Section; at: number } | null
  /** The update state (null on the web and until it is read). */
  update?: UpdateState | null
}) {
  // Meetings are recorded on a Mac, from its own window (never the web app, never Windows); a browser never updates the Mac.
  const sections = SECTIONS.filter(
    ([k]) => (k !== 'team' || can('teamsList')) && (k !== 'meetings' || (deck().platform === 'darwin' && can('meetingsSetup'))) && (k !== 'updates' || (!isWeb() && can('updateState'))),
  )
  const [section, setSection] = useState<Section>(initial?.section ?? 'general')
  useEffect(() => {
    if (initial) setSection(initial.section)
  }, [initial])
  const [s, setS] = useState<Settings>(settings)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => setS(settings), [settings])
  const flash = (t: string, ms = 1800) => {
    setNote(t)
    setTimeout(() => setNote((cur) => (cur === t ? null : cur)), ms)
  }
  const put = async (next: Settings) => {
    setS(next)
    const saved = await deck().setSettings(next)
    setS(saved)
    if (saveFailed(settings, next, saved)) flash('Not saved: MasterDeck could not write its settings file', 8000)
    else flash('Saved')
  }
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => void put({ ...s, [k]: v })
  const num = (k: keyof Settings, min: number, max?: number) => (
    <input
      className="input narrow"
      type="number"
      min={min}
      max={max}
      value={s[k] as number}
      onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })}
      onBlur={(e) => set(k, Math.max(min, Math.min(max ?? Infinity, Number(e.target.value) || min)) as never)}
    />
  )
  const toggle = (k: keyof Settings, label: string) => (
    <button className={`switch ${s[k] ? 'on' : ''}`} role="switch" aria-checked={!!s[k]} aria-label={label} onClick={() => set(k, !s[k] as never)} />
  )

  // The window saves the Mac's setting; a browser keeps its own choice (theme.ts).
  const webTheme = useWebThemePref()
  const theme = isWeb() ? webTheme : s.theme
  const setTheme = (t: ThemePref) => (isWeb() ? setWebThemePref(t) : set('theme', t))
  // Open on, the same way: the Mac's setting, or this browser's own (web.ts).
  const [webStart, setWebStart] = useState<StartView>(webStartView)
  const startView = isWeb() ? webStart : s.startView
  const setStartView = (v: StartView) => (isWeb() ? (setWebStartView(v), setWebStart(v)) : set('startView', v))

  const now = useNow(5_000)
  const r = state.remote
  const dot = !r || r.conn === 'off' ? 'off' : r.conn === 'connected' ? 'ok' : r.conn === 'error' ? 'bad' : 'wait'

  const c = state.config
  const hooks = state.hooks

  const body: Record<Section, ReactNode> = {
    account: <AccountPanel account={state.account} />,
    // Read from the server only while the section shows.
    team:
      section === 'team' && sections.some(([k]) => k === 'team') ? (
        <>
          <TeamPanel state={state} onAccount={() => setSection('account')} onRemote={() => setSection('remote')} />
          <HandoversList state={state} />
          <SharesList state={state} />
        </>
      ) : null,
    general: (
      <>
        <Field label="Appearance" hint={isWeb() ? 'For this browser. System follows its light or dark mode.' : `System follows ${deck().platform === 'win32' ? 'Windows' : 'macOS'} light or dark mode.`}>
          <div className="seg" role="radiogroup" aria-label="Appearance">
            {THEME_PREFS.map((t) => (
              <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)}>
                {t === 'system' ? 'System' : THEMES[t].label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Open MasterDeck on" hint={isWeb() ? 'For this browser.' : 'The view MasterDeck shows when it starts.'}>
          <div className="seg" role="radiogroup" aria-label="Open MasterDeck on">
            {(['last', 'dashboard'] as const).map((v) => (
              <button key={v} role="radio" aria-checked={startView === v} className={startView === v ? 'on' : ''} onClick={() => setStartView(v)}>
                {v === 'last' ? 'Last view' : 'Dashboard'}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Rail icons" hint={`Drag an icon on the left rail to move it, or press ${deck().platform === 'darwin' ? '⌥' : 'Alt+'}↑ / ↓ on it.`}>
          <div className="f-row">
            <button className="btn" disabled={isDefaultOrder(s.railOrder)} onClick={() => set('railOrder', [])}>
              Reset icon order
            </button>
          </div>
        </Field>
        <Field label="GitHub and boards" hint="Your account, repositories and boards (Setup).">
          <div className="f-row">
            {c.configured ? (
              <span>
                <code>
                  {c.owner}/{c.issueRepo}
                </code>
                {c.allRepos ? ' · all repositories' : c.repos.length > 1 ? ` + ${c.repos.length - 1} more` : ''}
                {c.allProjects ? ' · all boards' : c.projects.length > 1 ? ` · ${c.projects.length} boards` : c.projects.length === 1 ? ` · ${c.projects[0].title}` : ' · no board'}
              </span>
            ) : (
              <span className="bad">Not set up</span>
            )}
            <span style={{ flex: 1 }} />
            <button className="btn" onClick={onSetup}>
              {c.configured ? 'Open setup…' : 'Set up…'}
            </button>
          </div>
        </Field>
        <Field label="Workspace" hint="+ Shell opens here, on its default branch (changes on another branch are stashed first).">
          <code>{c.workspace || 'not set'}</code>
        </Field>
        <Field label="After the Mac restarts" hint="Background sessions the restart stopped.">
          <select className="input" value={s.afterRestart} onChange={(e) => set('afterRestart', e.target.value as Settings['afterRestart'])}>
            <option value="ask">Offer to resume them</option>
            <option value="resume">Resume them when MasterDeck starts</option>
            <option value="off">Do nothing</option>
          </select>
        </Field>
        <Field label="Instant typing (web)" hint="Show typed characters right away in the web terminal and correct them when the Mac's output arrives.">
          {toggle('instantTyping', 'Instant typing (web)')}
        </Field>
      </>
    ),
    notifications: <NotificationsPanel settings={s} save={put} mobilePush={state?.mobilePush ?? 0} signedIn={state?.account?.kind === 'signedIn'} />,
    alerts: (
      <>
        <Field label="Dock badge" hint="The Needs-you count on the dock icon.">
          {toggle('dockBadge', 'Dock badge')}
        </Field>
        <Field label="Open a session when it blocks" hint="Switch to a session's terminal when it waits on a prompt.">
          {toggle('autoOpenNeedsInput', 'Open a session when it blocks')}
        </Field>
        <Field label="Nudge a quiet session after" hint="A session working a ticket but quiet this long shows in Needs you.">
          {num('idleNudgeMinutes', 1)} <span className="muted">minutes</span>
        </Field>
        <Field label="Ready for Review after" hint="A PR with no new comments for this long counts as ready for review.">
          {num('reviewQuietMinutes', 1)} <span className="muted">minutes</span>
        </Field>
      </>
    ),
    sessions: (
      <>
        <Field label="Budget per ticket" hint="USD; 0 turns it off. Over budget shows in Needs you.">
          {num('budgetPerTicketUsd', 0)} <span className="muted">USD</span>
        </Field>
        {/* The Mac's own window only (remoteSettings), and not on Windows: the deck hook that answers is not installed there. */}
        {!isWeb() && deck().platform !== 'win32' && (
          <Field label="Always allow worktree" hint="Sessions enter a git worktree without asking you first; their working folder and write access move there. Applies to every Claude session on this computer, also ones started outside MasterDeck or while it is closed. Every other permission prompt stays.">
            {toggle('alwaysAllowWorktree', 'Always allow worktree')}
          </Field>
        )}
        <Field label="Watch new PRs" hint="MasterDeck follows each open PR a session makes: new review threads, comments, changes requested, merge conflicts, a stalled automated review, and the merge reach the session as messages once its turn is over.">
          {toggle('watchPrs', 'Watch new PRs')}
        </Field>
        <Field
          label="Monitors run by"
          hint="Claude Code stops each monitor after 30 minutes, so sessions re-arm them. MasterDeck runs them with no limit and sends each event to the session once its turn is over, but only while MasterDeck is open (closed: the session's monitor goes to Claude Code). Sessions started before a change keep the old way until restarted."
        >
          <select className="input" value={s.monitorsBy} onChange={(e) => set('monitorsBy', e.target.value as Settings['monitorsBy'])}>
            <option value="claude">Claude Code (30 minutes, re-armed)</option>
            <option value="masterdeck">MasterDeck (no time limit)</option>
          </select>
        </Field>
        <Field label="Context warning at" hint="From this much context used, Details offers Compact now.">
          {num('contextWarnPct', 10, 100)} <span className="muted">%</span>
        </Field>
      </>
    ),
    updates: section !== 'updates' || isWeb() ? null : update ? <UpdatesPanel u={update} settings={s} set={set} /> : <p className="set-hint">Loading…</p>,
    meetings: section === 'meetings' && sections.some(([k]) => k === 'meetings') ? <MeetingsSetup settings={s} save={put} /> : null,
    hooks: (
      <>
        <Field label="Status line" hint="Exact cost and context for every session (a status line command in Claude Code's settings).">
          <div className="f-row">
            <span className={state.statuslineInstalled ? 'ok' : 'muted'}>{state.statuslineInstalled ? 'Installed' : 'Not installed'}</span>
            <span style={{ flex: 1 }} />
            <button
              className="btn"
              onClick={async () => {
                const off = state.statuslineInstalled
                if (!(await webConfirm(`${off ? 'Remove' : 'Install'} the status line on your Mac?`, { confirmLabel: off ? 'Remove' : 'Install', danger: off }))) return
                const r = off ? await deck().statuslineUninstall() : await deck().statuslineInstall()
                flash(r.ok ? 'Done' : r.message)
              }}
            >
              {state.statuslineInstalled ? 'Remove' : 'Install'}
            </button>
          </div>
        </Field>
        <Field label="Queue" hint="/queue <prompt> in any Claude session stores a prompt; the next one runs when a turn ends.">
          <span className={hooks.queue ? 'ok' : 'muted'}>
            {hooks.foreignQueue && hooks.queue ? 'Handled by queue hooks you installed by hand' : hooks.foreignQueue ? "Only one of the queue skill's hooks is in settings.json; MasterDeck's queue is off" : hooks.queue ? "MasterDeck's hook" : 'MasterDeck\'s hook is not installed (macOS and Linux only, or the install failed; see the log)'}
          </span>
        </Field>
        <Field label="Self-review gate" hint="Before gh pr create, a session reviews its branch first. A step of the Default workflow (pr-review): a workflow without it skips the gate.">
          <span className={hooks.reviewGate ? 'ok' : 'muted'}>{hooks.reviewGate ? 'Installed' : 'Not installed'}</span>
        </Field>
        <Field label="Master reports guard" hint="A session's report (#12: done, blocked, question, answered) goes only to the master session; SendMessage to any other session is stopped and the session asks you instead.">
          <span className={hooks.masterGuard ? 'ok' : 'muted'}>{hooks.masterGuard ? 'Installed' : 'Not installed'}</span>
        </Field>
        <Field label="MasterDeck hook" hint="Permissions from Needs you, exact status, API errors, compactions and ticket context. Installed at launch (macOS and Linux).">
          <span className="ok">Managed by MasterDeck</span>
        </Field>
        <Field label="Mods" hint={`${MODS_ABOUT} An app update brings new mods; running sessions take them at a reload.`}>
          <ModsPanel state={state} />
        </Field>
        <Field label="Skills" hint="The bundled skills, for use by hand. MasterDeck needs none of them.">
          <button className="btn" onClick={onSkills}>
            Manage skills…
          </button>
        </Field>
      </>
    ),
    remote: (
      <>
        <p className="set-hint" style={{ padding: '12px 0 0' }}>
          Sends Tasks and Needs you to your MasterDeck backend, and runs what you do from the phone: answers, starting a session from a board issue, stopping,
          resuming and messaging sessions. Anyone signed in to your account can drive your sessions.
        </p>
        {/* The web must not be able to cut itself off (the Mac also ignores remoteEnabled from the web). */}
        {!isWeb() && (
          <Field label="Connect to the backend" hint="Off by default. Needs a signed-in account.">
            {toggle('remoteEnabled', 'Connect to the backend')}
          </Field>
        )}
        {!r?.hasToken && (
          <Field label="Account" hint="Remote needs a signed-in account.">
            <span>Sign in first</span>
            <button className="btn" onClick={() => setSection('account')}>
              Go to Account
            </button>
          </Field>
        )}
        <Field label="Status">
          <span className={`remote-dot ${dot}`} aria-hidden="true" />
          <span>
            {r?.conn === 'connected'
              ? `Connected${r.lastSyncAt ? ` · last sync ${formatAgo(now - r.lastSyncAt)} ago` : ''}`
              : (r?.message ?? (s.remoteEnabled ? 'Connecting…' : 'Off'))}
          </span>
        </Field>
        {r?.warning && (
          <p className="set-hint error" role="alert">
            {r.warning}
          </p>
        )}
        <Field label="Browsers" hint="Each browser is approved once here by comparing three words.">
          {(state.browsers ?? []).length === 0 ? (
            <span className="muted">No browsers. Open app.masterdeck.dev to add one.</span>
          ) : (
            <ul className="browser-list">
              {state.browsers!.map((b) => (
                <li key={b.id}>
                  <span>
                    {b.name}
                    {b.connected ? ' · connected' : ''}
                  </span>
                  {can('browserRevoke') && (
                    <button className="btn" aria-label={`Revoke ${b.name}`} onClick={() => void deck().browserRevoke(b.id)}>
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Field>
      </>
    ),
    keys: (
      <div className="keys">
        {(['Move around', 'Tabs', 'Sessions', 'App'] as const).map((g) => (
          <div key={g} className="keys-group">
            <div className="eyebrow">{g}</div>
            {SHORTCUTS.filter((k) => k.group === g).map((k) => (
              <div key={k.id} className="keys-row">
                <kbd>{showKeys(k.keys, keyPlatform())}</kbd>
                <span>{k.what}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    ),
    about: (
      <>
        <Field label="MasterDeck" hint="One window for many Claude Code sessions.">
          <span className="muted">Open source · github.com/amntoppo/MasterDeck-Terminal</span>
        </Field>
        <Field label="Setup" hint="Run the first-run setup again: tools, GitHub, repositories and boards.">
          <button className="btn" onClick={onSetup}>
            Open setup…
          </button>
        </Field>
      </>
    ),
  }

  return (
    <section className="board-view settings-view">
      <nav className="set-nav" aria-label="Settings sections">
        <div className="eyebrow" style={{ padding: '0 12px 8px' }}>
          Settings
        </div>
        {sections.map(([k, label]) => (
          <button key={k} className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined} onClick={() => setSection(k)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="set-main">
        <header className="board-head">
          <h2>{SECTIONS.find(([k]) => k === section)![1]}</h2>
          <span style={{ flex: 1 }} />
          <span className="muted">{note ?? 'Changes save as you make them'}</span>
        </header>
        <div className="set-body">{body[section]}</div>
      </div>
    </section>
  )
}
