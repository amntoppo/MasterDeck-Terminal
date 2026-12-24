import { formatClock } from './time'
import { Icon } from './icons'

/** Replay's controls: shown while the session is played back. */
export function ReplayBar({ index, count, at, playing, live, onGo, onPlay, onLeave }: { index: number; count: number; at: number; playing: boolean; live: boolean; onGo: (i: number) => void; onPlay: () => void; onLeave: () => void }) {
  return (
    <div className="viz-replay viz-in" role="group" aria-label="Replay">
      <button className="viz-ib" onClick={() => onGo(index - 1)} disabled={index <= 0} title="One step back" aria-label="One step back">
        <Icon name="back" />
      </button>
      <button className="viz-ib solid" onClick={onPlay} title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : 'Play'}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <button className="viz-ib" onClick={() => onGo(index + 1)} disabled={index >= count - 1} title="One step forward" aria-label="One step forward">
        <Icon name="forward" />
      </button>
      <input className="viz-scrub" type="range" min={0} max={Math.max(0, count - 1)} value={Math.max(0, index)} onChange={(e) => onGo(Number(e.target.value))} aria-label="Moment in the session" aria-valuetext={`${formatClock(at)}, ${index + 1} of ${count}`} />
      <span className="viz-replay-at">
        {formatClock(at)} · {index + 1} of {count}
      </span>
      <button className="btn" onClick={onLeave}>
        {live ? 'Back to live' : 'Close'}
      </button>
    </div>
  )
}
