import { Icon, type IconName } from './icons'
import { usePopover } from './popover'

export type View = 'steps' | 'timeline' | 'flow' | 'files'

/** The ways to look at a session. Steps, the plain list, is the default; the rest wait in the menu. */
export const VIEWS: { id: View; name: string; title: string; icon: IconName }[] = [
  { id: 'steps', name: 'Steps', title: 'Every step, in order', icon: 'list' },
  { id: 'timeline', name: 'Timeline', title: 'When each step ran, as a chart', icon: 'timeline' },
  { id: 'flow', name: 'Flow', title: 'Steps grouped by to-do', icon: 'flow' },
  { id: 'files', name: 'Files', title: 'What changed and what was read', icon: 'file' },
]

/** The view picker: one quiet button that names the view, and a menu with each view and what it shows. */
export function ViewMenu({ view, onView }: { view: View; onView: (v: View) => void }) {
  const { open, setOpen, box, button } = usePopover()
  const now = VIEWS.find((v) => v.id === view) ?? VIEWS[0]
  return (
    <div className="viz-menu-box" ref={box}>
      <button ref={button} className="viz-view" aria-haspopup="menu" aria-expanded={open} aria-label={`View: ${now.name}`} title="Change how the session is shown" onClick={() => setOpen(!open)}>
        <Icon name={now.icon} />
        <span>{now.name}</span>
        <Icon name="down" className="viz-view-caret" />
      </button>
      {open && (
        <div className="viz-menu viz-views viz-in" role="menu" aria-label="View">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="menuitemradio"
              aria-checked={v.id === view}
              className={v.id === view ? 'on' : undefined}
              onClick={() => {
                onView(v.id)
                setOpen(false)
                button.current?.focus()
              }}
            >
              <Icon name={v.icon} />
              <span>
                <b>{v.name}</b>
                <small>{v.title}</small>
              </span>
              {v.id === view && <Icon name="check" className="viz-views-on" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
