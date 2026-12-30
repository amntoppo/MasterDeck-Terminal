import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { createShareViewer, type ShareEvent, type ShareOver, type ShareSocket } from '@shared/shareClient'
import { shareEnds, stateWord, type ShareDetails, type ShareSession } from '@shared/shareWire'
import { xtermTheme } from '@shared/themes'
import { currentTheme, onTheme } from '@renderer/theme'

declare const __MD_API__: string
const WS = __MD_API__.replace(/^http/, 'ws')
const FONTS = 'SF Mono, Menlo, Cascadia Mono, Consolas, Geist Mono Variable, monospace'

type Phase = 'connecting' | 'macOffline' | 'handshake' | 'open'

const OVER: Record<ShareOver | 'bad', { title: string; text: string }> = {
  revoked: { title: 'This link has ended', text: 'The person who shared this session ended the link.' },
  expired: { title: 'This link has ended', text: 'Its time ran out. Ask for a new one.' },
  full: { title: 'Too many people are watching', text: 'This link is open in as many places as it allows. Try again when someone leaves.' },
  gone: { title: 'This link does not work', text: 'It has ended, or it is not a link MasterDeck made.' },
  bad: { title: 'This link is not complete', text: 'Part of it is missing. Copy the whole link, including everything after the #.' },
}

/**
 * A shared session (#214), for whoever holds its link: the session's terminal, live and read-only,
 * with its name, state, ticket and pull requests. No sign-in, and nothing here can type: the
 * terminal takes no input and the channel has no message for any.
 */
export function SharePage({ link }: { link: { id: string; key: string } | 'bad' }) {
  const host = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('connecting')
  const [over, setOver] = useState<ShareOver | 'bad' | null>(link === 'bad' ? 'bad' : null)
  const [details, setDetails] = useState<ShareDetails | null>(null)
  const [session, setSession] = useState<ShareSession | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [drawn, setDrawn] = useState(false)
  const [, tickNow] = useState(0)

  useEffect(() => {
    if (link === 'bad' || !host.current) return
    const t = new Terminal({
      fontFamily: FONTS,
      fontSize: 13,
      lineHeight: 1.15,
      theme: xtermTheme(currentTheme()),
      minimumContrastRatio: currentTheme().termMinContrast,
      // Looking only: no keyboard, no cursor to type at.
      disableStdin: true,
      cursorBlink: false,
      allowProposedApi: true,
      scrollback: 5000,
    })
    try {
      t.loadAddon(new Unicode11Addon())
      t.unicode.activeVersion = '11'
    } catch {
      // the default widths
    }
    t.open(host.current)
    const offTheme = onTheme(() => {
      t.options.theme = xtermTheme(currentTheme())
      t.options.minimumContrastRatio = currentTheme().termMinContrast
    })
    // The terminal keeps the session's own size: the whole of it is scaled to the room there is.
    const fit = () => {
      const el = host.current, room = box.current
      if (!el || !room) return
      const screen = el.querySelector('.xterm-screen') as HTMLElement | null
      const w = screen?.offsetWidth ?? 0
      const scale = w > 0 ? Math.min(1, (room.clientWidth - 16) / w) : 1
      el.style.transform = scale < 1 ? `scale(${scale})` : ''
      el.style.height = scale < 1 && screen ? `${screen.offsetHeight * scale}px` : ''
    }
    const ro = new ResizeObserver(fit)
    if (box.current) ro.observe(box.current)

    const on = (e: ShareEvent) => {
      switch (e.t) {
        case 'phase':
          setPhase(e.phase)
          if (e.phase !== 'open') setSession(null)
          return
        case 'hello': return setExpiresAt(e.expiresAt)
        case 'details': return setDetails(e.d)
        case 'status':
          setSession(e.session)
          return
        case 'screen':
          t.resize(e.cols, e.rows)
          // RIS, then the screen as the Mac holds it.
          t.write('\x1bc' + e.d, () => {
            fit()
            setDrawn(true)
          })
          return
        case 'size':
          t.resize(e.cols, e.rows)
          return requestAnimationFrame(fit)
        case 'data': return t.write(e.d)
        case 'over': return setOver(e.why)
      }
    }
    const v = createShareViewer({ url: `${WS}/share/socket`, id: link.id, key: link.key, socket: (url) => new WebSocket(url) as unknown as ShareSocket, on })
    const vis = () => v.visible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', vis)
    vis() // a link opened in a background tab is not sent output until it is looked at
    // A page that was left can be kept whole by the browser (its back/forward cache), socket and all:
    // it would hold one of the link's places while nobody looks. Leaving ends the connection; coming back starts afresh.
    const left = () => v.stop()
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload()
    }
    window.addEventListener('pagehide', left)
    window.addEventListener('pageshow', back)
    const clock = setInterval(() => tickNow((n) => n + 1), 30_000)
    return () => {
      clearInterval(clock)
      document.removeEventListener('visibilitychange', vis)
      window.removeEventListener('pagehide', left)
      window.removeEventListener('pageshow', back)
      ro.disconnect()
      offTheme()
      v.stop()
      t.dispose()
    }
  }, [link])

  useEffect(() => {
    document.title = details?.name ? `${details.name} · MasterDeck` : 'Shared session · MasterDeck'
  }, [details?.name])

  const wait =
    over || (phase === 'open' && session === 'live' && drawn)
      ? null
      : phase === 'macOffline'
        ? { title: 'The Mac is offline', text: 'The session shows again as soon as the Mac it runs on is back.' }
        : phase !== 'open'
          ? { title: 'Connecting…', text: '' }
          : session === 'ended'
            ? { title: 'The session has ended', text: 'It is no longer in MasterDeck on its owner’s Mac.' }
            : session === 'notRunning'
              ? { title: 'The session is not running', text: 'Its terminal shows here when it runs again.' }
              : { title: 'Loading the terminal…', text: '' }
  const note = over ? OVER[over] : wait

  return (
    <div className="share-page">
      <header className="share-head">
        <span className="share-brand">MasterDeck</span>
        <b className="share-name">{details?.name ?? 'Shared session'}</b>
        {details?.state && !over && <span className={`chip share-state st-${details.state}`}>{stateWord(details.state)}</span>}
        <span className="chip muted" title="You can look. Nothing you do here reaches the session">
          Read-only
        </span>
        <span style={{ flex: 1 }} />
        {expiresAt && !over && <span className="muted share-ends">The link {shareEnds(expiresAt, Date.now())}</span>}
      </header>
      {details && !over && (details.ticket || details.prs.length > 0) && (
        <nav className="share-links" aria-label="Ticket and pull requests">
          {details.ticket && (
            <a href={details.ticket.url} target="_blank" rel="noreferrer noopener">
              {details.ticket.repo}#{details.ticket.number}
              {details.ticket.title ? ` ${details.ticket.title}` : ''}
            </a>
          )}
          {details.prs.map((p) => (
            <a key={p.url} href={p.url} target="_blank" rel="noreferrer noopener">
              PR {p.repo}#{p.number}
              {p.title ? ` ${p.title}` : ''}
            </a>
          ))}
        </nav>
      )}
      <main className="share-main" ref={box}>
        {note && (
          <div className="share-note" role="status">
            <h2>{note.title}</h2>
            {note.text && <p>{note.text}</p>}
            {over === 'full' || over === 'gone' ? (
              <button className="btn" onClick={() => location.reload()}>
                Try again
              </button>
            ) : null}
          </div>
        )}
        <div className="share-term" ref={host} style={{ visibility: note ? 'hidden' : 'visible' }} aria-label="The session’s terminal, read-only" />
      </main>
    </div>
  )
}
