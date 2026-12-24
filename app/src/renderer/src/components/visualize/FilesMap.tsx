import { useMemo, useState, type ReactNode } from 'react'
import type { FileRow, VizFilter, VizModel, VizStep } from '@shared/visualize'
import { fileLists, fileSteps, stepLines } from '@shared/vizView'
import type { Session } from '@shared/types'
import { sessionTabs } from '../../sessionTabsStore'
import { kindVar } from './colors'
import { Icon } from './icons'
import { moveInList } from './keys'
import { Lines } from './StepList'
import { clock } from './time'

/**
 * The Files view: what changed, most first, then the files only read (folded). Picking one shows
 * every step that touched it, beside the list or in place; a file inside the session's folder
 * opens in a tab, and so does its diff.
 */

/** Rows drawn at most per list; the rest are counted in a line below. */
const MAX_ROWS = 400

export function FilesMap({ model, filter, session, upTo, compact, onStep }: { model: VizModel; filter: VizFilter; session: Session; upTo: number | null; compact: boolean; onStep: (s: VizStep) => void }) {
  const lists = useMemo(() => fileLists(model, session.cwd, filter, upTo), [model, session.cwd, filter, upTo])
  // undefined: nothing picked or closed yet, so the wide view opens the first.
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  const [readOpen, setReadOpen] = useState(false)
  const { changed, read } = lists
  const path = picked === undefined ? (compact ? null : (changed[0]?.path ?? null)) : picked
  const file = changed.find((f) => f.path === path) ?? read.find((f) => f.path === path)
  const most = Math.max(1, ...changed.map((f) => f.add + f.del))
  if (!changed.length && !read.length) return <div className="viz-void short">{filter.errorsOnly || filter.hidden.length || filter.lane ? 'No files in the steps this filter shows.' : `No files read or changed${upTo !== null ? ' by then' : ' yet'}.`}</div>
  const details = (f: FileRow) => <FileDetails file={f} steps={fileSteps(model, f.path, filter, upTo)} session={session} onStep={onStep} />
  const rows = (files: FileRow[]): ReactNode =>
    files.slice(0, MAX_ROWS).map((f) => {
      const shown = f.rel ?? f.path
      const on = f.path === file?.path
      return (
        <div key={f.path}>
          <button className={`viz-row file${on ? ' on' : ''}`} aria-expanded={compact ? on : undefined} aria-pressed={compact ? undefined : on} title={shown} onClick={() => setPicked(on ? null : f.path)}>
            <span className="viz-kind-icon" style={{ color: kindVar(f.edits ? 'edit' : 'read') }}>
              <Icon name={f.edits ? 'edit' : 'read'} />
            </span>
            <span className="viz-row-main">
              <span className="mono">{f.name}</span> <span className="viz-dim">{shown.slice(0, Math.max(0, shown.length - f.name.length - 1))}</span>
            </span>
            {f.edits > 0 && !compact && (
              <span className="viz-file-bar" aria-hidden="true">
                <i className="add" style={{ width: `${(f.add / most) * 100}%` }} />
                <i className="del" style={{ width: `${(f.del / most) * 100}%` }} />
              </span>
            )}
            <span className="viz-row-end">{f.edits > 0 ? <Lines add={f.add} del={f.del} /> : f.reads === 1 ? 'Read once' : `Read ${f.reads} times`}</span>
          </button>
          {compact && on && <div className="viz-inline still viz-in">{details(f)}</div>}
        </div>
      )
    })
  const more = (files: FileRow[]) => files.length > MAX_ROWS && <div className="viz-note">And {files.length - MAX_ROWS} more files.</div>
  return (
    <div className="viz-split">
      <div className="viz-list files" role="group" aria-label="Files" onKeyDown={(e) => moveInList(e, '.viz-row:is(button)')}>
        <div className="viz-row turn" role="heading" aria-level={3}>
          <span className="viz-row-main">
            {changed.length} {changed.length === 1 ? 'file' : 'files'} changed
          </span>
          <span className="viz-row-end" title="Counted from the session's own steps. What a command changed is included when Claude Code recorded it.">
            {changed.length > 0 && <Lines add={lists.add} del={lists.del} />}
          </span>
        </div>
        {rows(changed)}
        {more(changed)}
        {read.length > 0 && (
          <button className="viz-row turn" aria-expanded={readOpen} onClick={() => setReadOpen(!readOpen)}>
            <span className="viz-row-main">{read.length} only read</span>
            <span className="viz-row-end">
              <Icon name={readOpen ? 'down' : 'right'} />
            </span>
          </button>
        )}
        {readOpen && rows(read)}
        {readOpen && more(read)}
      </div>
      {!compact && file && (
        <aside className="viz-panel" aria-label={`${file.name} details`}>
          {details(file)}
        </aside>
      )}
    </div>
  )
}

function FileDetails({ file, steps, session, onStep }: { file: FileRow; steps: VizStep[]; session: Session; onStep: (s: VizStep) => void }) {
  const { rel } = file
  const shown = rel ?? file.path
  return (
    <div className="viz-panel-body viz-in" key={file.path}>
      <header className="viz-panel-head">
        <Icon name="file" />
        <b>{file.name}</b>
      </header>
      <div className="mono viz-dim viz-path">{shown.includes('/') ? shown.slice(0, shown.lastIndexOf('/')) : 'In the session’s folder'}</div>
      {rel ? (
        <div className="viz-acts">
          <button className="btn" onClick={() => sessionTabs.open(session.key, { kind: 'file', path: rel })}>
            Open file
          </button>
          {file.edits > 0 && (
            <button className="btn" title="Its changes on this branch" onClick={() => sessionTabs.open(session.key, { kind: 'diff', path: rel, base: 'branch' })}>
              Open diff
            </button>
          )}
        </div>
      ) : (
        <div className="viz-hint">Outside the session’s folder, so it cannot be opened here.</div>
      )}
      <div className="viz-touches" role="group" aria-label="Steps that touched it" onKeyDown={(e) => moveInList(e, '.viz-row')}>
        {steps.map((s) => {
          const own = stepLines({ ...s, files: s.files?.filter((t) => t.path === file.path) })
          return (
            <button key={s.id} className="viz-row" title="Show this step in the Timeline" onClick={() => onStep(s)}>
              <span className="viz-row-time">{clock(s.start)}</span>
              <span className="viz-kind-icon" style={{ color: s.error ? 'var(--red)' : kindVar(s.kind) }}>
                <Icon name={s.kind} />
              </span>
              <span className="viz-row-main">{s.tool}</span>
              <span className="viz-row-end">{own ? <Lines {...own} /> : null}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
