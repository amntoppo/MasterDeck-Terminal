import { contextBridge, ipcRenderer } from 'electron'
// Type-only imports: a sandboxed preload may require nothing but electron (see capture.ts).
import type { DirectCmd, DirectMsg } from '@shared/directPort'

/** DIRECT_CH (shared/directPort.ts), written out here for the reason above. */
const CH = { cmd: 'direct:cmd', ev: 'direct:ev' } as const

/**
 * The direct-connection window's preload (main/directWindow.ts). The page can only tell main what
 * its connections did and hear what to do with them; it reads no file, setting or other channel.
 */
const direct = {
  emit: (m: DirectMsg) => ipcRenderer.send(CH.ev, m),
  on: (cb: (c: DirectCmd) => void) => void ipcRenderer.on(CH.cmd, (_e, c: DirectCmd) => cb(c)),
}
contextBridge.exposeInMainWorld('direct', direct)
