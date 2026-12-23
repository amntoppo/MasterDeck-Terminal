import { useMemo } from 'react'
import { vizFiles, type VizFilter, type VizModel } from '@shared/visualize'
import type { Session } from '@shared/types'
import { sessionTabs } from '../../sessionTabsStore'
import { kindVar } from './colors'

/**
 * The files map (#189): every file the session read or edited, by folder, with how often and how
 * many lines went in and out. A file inside the session's folder opens in a tab; its ± opens its diff.
 */

/** Rows drawn at most; the rest are counted in a line below. */
const MAX_ROWS = 800

export function FilesMap({ model, filter, session, upTo }: { model: VizModel; filter: VizFilter; session: Session; upTo: number | null }) {
  const groups = useMemo(() => vizFiles(model, session.cwd, filter, upTo), [model, session.cwd, filter, upTo])
  const total = groups.reduce((n, g) => n + g.files.length, 0)
  const most = Math.max(1, ...groups.flatMap((g) => g.files.map((f) => f.add + f.del)))
  if (!total) return <div className="ftab-note">No files read or edited{upTo !== null ? ' by then' : ' yet'}.</div>
  let left = MAX_ROWS
  return (
    <div className="viz-files">
      <div className="viz-files-head">
        <span>
          <b>{total}</b> {total === 1 ? 'file' : 'files'} in <b>{groups.length}</b> {groups.length === 1 ? 'folder' : 'folders'}
        </span>
        <span className="viz-key">
          <i className="viz-dot" style={{ background: kindVar('read') }} /> read
        </span>
        <span className="viz-key">
          <i className="viz-dot" style={{ background: kindVar('edit') }} /> edited
        </span>
        <span className="viz-hint">Counted from the session’s own tool calls; what a command changed is included when Claude Code recorded it.</span>
      </div>
      {groups.map((g) => {
        if (left <= 0) return null
        const files = g.files.slice(0, left)
        left -= files.length
        return (
          <section key={g.folder} className="viz-folder">
            <header>
              <span className="viz-folder-name mono" title={g.folder}>
                {g.folder === '.' ? 'the session’s folder' : g.folder}
              </span>
              <span className="viz-row-meta">
                {g.reads > 0 && `${g.reads} read${g.reads === 1 ? '' : 's'}`}
                {g.reads > 0 && g.edits > 0 && ' · '}
                {g.edits > 0 && `${g.edits} edit${g.edits === 1 ? '' : 's'}`}
              </span>
              {(g.add > 0 || g.del > 0) && (
                <span className="viz-lines">
                  <b className="add">+{g.add}</b> <b className="del">−{g.del}</b>
                </span>
              )}
            </header>
            {files.map((f) => {
              const openable = f.rel !== null
              return (
                <div key={f.path} className={`viz-file${f.edits ? ' edited' : ''}`}>
                  <button
                    className="viz-file-name mono"
                    disabled={!openable}
                    title={openable ? `Open ${f.rel}` : `${f.path}\nOutside the session’s folder: it cannot be opened here.`}
                    onClick={() => f.rel && sessionTabs.open(session.key, { kind: 'file', path: f.rel })}
                  >
                    {f.name}
                  </button>
                  <span className="viz-file-counts">
                    {f.reads > 0 && (
                      <span title={`Read ${f.reads} time${f.reads === 1 ? '' : 's'}`}>
                        <i className="viz-dot" style={{ background: kindVar('read') }} />
                        {f.reads}
                      </span>
                    )}
                    {f.edits > 0 && (
                      <span title={`Edited ${f.edits} time${f.edits === 1 ? '' : 's'}`}>
                        <i className="viz-dot" style={{ background: kindVar('edit') }} />
                        {f.edits}
                      </span>
                    )}
                  </span>
                  <span className="viz-file-bar" aria-hidden>
                    <i className="add" style={{ width: `${(f.add / most) * 100}%` }} />
                    <i className="del" style={{ width: `${(f.del / most) * 100}%` }} />
                  </span>
                  <span className="viz-lines">
                    {f.edits > 0 ? (
                      <>
                        <b className="add">+{f.add}</b> <b className="del">−{f.del}</b>
                      </>
                    ) : (
                      ''
                    )}
                  </span>
                  {f.edits > 0 && openable ? (
                    <button className="btn viz-file-diff" title="Open its changes on this branch" onClick={() => f.rel && sessionTabs.open(session.key, { kind: 'diff', path: f.rel, base: 'branch' })}>
                      ± Diff
                    </button>
                  ) : (
                    <span className="viz-file-diff" />
                  )}
                </div>
              )
            })}
          </section>
        )
      })}
      {total > MAX_ROWS && <div className="ftab-note">And {total - MAX_ROWS} more files.</div>}
    </div>
  )
}
