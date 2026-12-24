const two = (n: number) => String(n).padStart(2, '0')
/** `14:03`, or `14:03:20` with seconds. */
export const clock = (t: number, seconds = false): string => {
  const d = new Date(t)
  return `${two(d.getHours())}:${two(d.getMinutes())}${seconds ? `:${two(d.getSeconds())}` : ''}`
}
export const day = (t: number): string => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
/** Day, time and seconds, for one exact moment. */
export const formatClock = (t: number): string => `${day(t)}, ${clock(t, true)}`
