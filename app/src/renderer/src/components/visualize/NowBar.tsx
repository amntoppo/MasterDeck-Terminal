import { formatSpan } from '@shared/visualize'
import type { NowLine } from '@shared/vizView'
import { Icon } from './icons'

/** The top line (#198): what the session is doing now, or what it needs from you. */
export function NowBar({ line, onAnswer, more, onMore }: { line: NowLine; /** Go and answer it (only when it needs you). */ onAnswer?: () => void; /** Beside the terminal the figures fold behind a button here. */ more?: boolean; onMore?: () => void }) {
  return (
    <div className={`viz-now tone-${line.tone}`}>
      <span className="viz-now-icon">
        <Icon name={line.icon} />
      </span>
      <div className="viz-now-text">
        {/* Announced when it changes; the ticking time is outside it. */}
        <b role="status">{line.title}</b>
        {line.detail && (
          <span className={line.code ? 'mono' : undefined} title={line.detail}>
            {line.detail}
          </span>
        )}
      </div>
      {line.ms !== null && (
        <span className="viz-now-time" title={line.tone === 'done' ? 'From its first line to its last' : 'For this long'}>
          {formatSpan(Math.round(line.ms / 1000) * 1000)}
        </span>
      )}
      {onMore && (
        <button className="viz-ib" aria-expanded={more} aria-label="Figures" title={more ? 'Hide the figures' : 'Show the figures: to-dos, steps, tokens, cost'} onClick={onMore}>
          <Icon name={more ? 'down' : 'right'} />
        </button>
      )}
      {onAnswer && (
        <button className="btn primary viz-answer" onClick={onAnswer}>
          Answer in Terminal
        </button>
      )}
    </div>
  )
}
