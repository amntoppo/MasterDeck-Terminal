/// <reference types="vite/client" />
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '@renderer/styles.css'
import './web.css'
import { Gate } from './Gate'
import { SharePage } from './share/SharePage'
import { parseShareLink } from '@shared/shareWire'
import { bootTheme } from '@renderer/theme'
import { lineState, termLatency } from '@shared/latency'

bootTheme()
// Key-to-output times of this tab's terminals (#192) and whether its line to the Mac is direct, for the browser's console: mdLatency(), mdLatency('reset').
;(window as unknown as { mdLatency: (cmd?: string) => unknown }).mdLatency = (cmd) => (cmd === 'reset' ? termLatency.reset() : { ...termLatency.stats(), direct: lineState.direct })

const root = createRoot(document.getElementById('root')!)
const preview = new URLSearchParams(location.search).get('preview')
// Dev server only (?preview, ?preview=gate): the app on fixture data, no Mac or sign-in. Dropped from build:web.
if (import.meta.env.DEV && preview !== null) void import('./preview/preview').then((m) => m.mountPreview(root, preview))
else {
  // A read-only share link (#214) needs no sign-in: it is its own page, before the gate.
  const share = parseShareLink(location.pathname, location.hash)
  root.render(share ? <SharePage link={share} /> : <Gate />)
}
