/**
 * Large bridge messages travel compressed (`{k:'z', d}`): a Mac's state is mostly repeated keys and
 * shrinks about tenfold, so a state far over one frame still fits one, and a full state crosses the
 * relay faster. Only to a browser that said it can read it (`{k:'caps', z:1}`).
 */

/** JSON under this many bytes goes as it is: keys, echoes and patches gain nothing. */
export const Z_MIN = 64_000
/** Inflated JSON over this is refused: no real message comes near it. */
export const Z_MAX = 64_000_000

/** Whether this browser can read compressed messages. */
export function canInflate(): boolean {
  try {
    return typeof DecompressionStream === 'function' && !!new DecompressionStream('deflate-raw')
  } catch {
    return false
  }
}

/** The message inside a `z`: base64 of raw-deflated JSON. Rejects on anything else. */
export async function inflateJson(d: string): Promise<unknown> {
  const bin = atob(d)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > Z_MAX) {
      void reader.cancel()
      throw new Error('message too large')
    }
    parts.push(value)
  }
  return JSON.parse(await new Blob(parts as BlobPart[]).text())
}
