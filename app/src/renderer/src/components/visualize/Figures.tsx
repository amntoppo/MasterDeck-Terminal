import { formatCost } from '@shared/format'
import { formatSpan, shortTokens, type VizStats, type VizTodo } from '@shared/visualize'
import { Icon } from './icons'

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/** The session's few key figures in one quiet line; More opens the rest (tokens, refused permissions, times) and the to-do list. */
export function Figures({ stats, contextPct, series, todos, open, onOpen }: { stats: VizStats; contextPct: number | null; series: number[]; todos: VizTodo[]; open: boolean; /** Absent: the line itself was asked for (the top line's button), so everything shows. */ onOpen?: () => void }) {
  const nTodo = stats.todo.done + stats.todo.doing + stats.todo.pending
  const all = open || !onOpen
  const context = contextPct !== null ? `${Math.round(contextPct)}%` : shortTokens(stats.context)
  return (
    <div className="viz-figs-box">
      <div className="viz-figs">
        {nTodo > 0 && (
          <span>
            <b>
              {stats.todo.done} of {nTodo}
            </b>{' '}
            to-dos
          </span>
        )}
        <span>
          <b>{stats.steps.toLocaleString()}</b> {stats.steps === 1 ? 'step' : 'steps'}
        </span>
        {stats.errors > 0 && (
          <span className="bad">
            <b>{stats.errors}</b> failed
          </span>
        )}
        {stats.cost !== null && (
          <span title="As Claude Code counts it">
            <b>{formatCost(stats.cost)}</b>
          </span>
        )}
        <span className={contextPct !== null && contextPct >= 80 ? 'warn' : undefined} title={`What the main agent was last sent: ${shortTokens(stats.context)} tokens. A compaction shrinks it.`}>
          <b>{context}</b> context
        </span>
        {onOpen && (
          <button className="viz-link" aria-expanded={open} onClick={onOpen}>
            {open ? 'Less' : 'More'} <Icon name={open ? 'down' : 'right'} />
          </button>
        )}
      </div>
      {all && (
        <div className="viz-more viz-in">
          <dl className="viz-facts">
            <dt>Time</dt>
            <dd>{formatSpan(stats.end - stats.start)}</dd>
            <dt>Working</dt>
            <dd>{formatSpan(stats.activeMs)}</dd>
            <dt title="Between a turn's end and your next message">Between turns</dt>
            <dd>{formatSpan(stats.waitingMs)}</dd>
          </dl>
          <dl className="viz-facts">
            <dt>Turns</dt>
            <dd>{stats.turns}</dd>
            <dt>Subagents</dt>
            <dd>{stats.subagents}</dd>
            <dt>Commits</dt>
            <dd>{stats.commits}</dd>
            {stats.rewound > 0 && (
              <>
                <dt>Rewound</dt>
                <dd>{n(stats.rewound, 'step')}</dd>
              </>
            )}
          </dl>
          <dl className="viz-facts">
            <dt title="Every token of every message, this session and its subagents">Tokens</dt>
            <dd>{shortTokens(stats.tokens)}</dd>
            {stats.denied > 0 && (
              <>
                <dt>Refused</dt>
                <dd>{stats.denied}</dd>
              </>
            )}
            <dt>Retries</dt>
            <dd>{stats.retries}</dd>
            <dt>Compactions</dt>
            <dd>{stats.compactions}</dd>
            <dt>Tokens over time</dt>
            <dd>
              <Spark values={series} />
            </dd>
          </dl>
          {nTodo > 0 && (
            <ul className="viz-todos" aria-label={`To-do list: ${n(stats.todo.done, 'item')} of ${nTodo} done`}>
              {todos.map((t, i) => (
                <li key={i} className={t.status} title={t.text}>
                  <TodoMark status={t.status} />
                  <span>{t.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export function TodoMark({ status }: { status: VizTodo['status'] }) {
  const word = { completed: 'Done', in_progress: 'In progress', pending: 'Not started' }[status]
  return (
    <span className={`viz-mark ${status}`} role="img" aria-label={word} title={word}>
      {status !== 'pending' && <Icon name={status === 'completed' ? 'check' : 'dot'} />}
    </span>
  )
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  const pts = values.map((v, i) => `${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)},${(17 - (v / max) * 15).toFixed(1)}`).join(' ')
  return (
    <svg className="viz-spark" viewBox="0 0 100 18" preserveAspectRatio="none" role="img" aria-label="Running total of the tokens used">
      <polyline points={pts} fill="none" stroke="var(--text-3)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}
