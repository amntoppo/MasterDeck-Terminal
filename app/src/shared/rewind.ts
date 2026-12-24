/**
 * Rewind from the Visualize timeline (#200). Claude Code does the rewind itself: MasterDeck opens
 * its `/rewind` menu in the session's terminal, walks to the prompt and picks the option. This file
 * reads that menu off the screen. Nothing is ever picked by a fixed number: Claude Code renumbers
 * the options (no "Restore code" when no file changed), and next to them sit "Summarize from here"
 * and "Summarize up to here", which would change the conversation for good.
 */

export type RewindMode = 'both' | 'conversation' | 'code'
export const REWIND_MODES: RewindMode[] = ['both', 'conversation', 'code']

export const REWIND_LABEL: Record<RewindMode, string> = {
  both: 'Restore code and conversation',
  conversation: 'Restore conversation',
  code: 'Restore code',
}

/** A rewind made from MasterDeck, kept so the timeline shows it (Claude Code writes nothing until the next prompt, and nothing at all for code only). */
export interface RewindRecord {
  id: string
  at: number
  /** The prompt it went back to before (its transcript uuid). */
  uuid: string
  mode: RewindMode
  /** The files it put back (absolute paths). */
  files: string[]
}

export interface RewindFile {
  /** Absolute. */
  path: string
  /** Inside the session's folder, else null. */
  rel: string | null
  /** What the rewind does to it. */
  change: 'changed' | 'deleted' | 'recreated'
  add: number
  del: number
  binary?: true
  /** The saved copy is gone: Claude Code cannot put this one back. */
  missing?: true
}

export type RewindPreview =
  | {
      ok: true
      files: RewindFile[]
      /** Claude Code kept a checkpoint for this prompt (false: file checkpoints are off, or it is too old). */
      checkpoint: boolean
      /** Claude Code saw files change in ways it did not track (Bash, another program). */
      untracked: boolean
    }
  | { ok: false; message: string }

export type RewindDiff = { ok: true; patch: string } | { ok: false; message: string }

/** `busy`: the session is mid-turn; ask again with `interrupt`, or once it is idle. */
export type RewindResult = { ok: boolean; message: string; busy?: true }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Does a prompt shown on screen (one row, cut with … when long) stand for this prompt? */
export function rowMatches(row: string, prompt: string): boolean {
  const r = norm(row)
  const p = norm(prompt)
  if (!r || !p) return false
  if (r === p) return true
  if (!r.endsWith('…')) return false
  const head = r.slice(0, -1).trimEnd()
  return head.length > 0 && p.startsWith(head)
}

/** A prompt as `/rewind` lists it: a slash command by its name and arguments, not its tags. */
export function promptText(text: string): string {
  const name = /<command-name>([^<]*)<\/command-name>/.exec(text)?.[1]
  if (name === undefined) return text.trim()
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] ?? ''
  return `${name} ${args}`.trim()
}

/** The menu's rows on screen: from its last "Rewind" heading down, or null when it is not open. */
/** The menu's text in one line: a narrow terminal wraps its headings and labels. */
const flat = (rows: string[]) => norm(rows.join(' '))
/** The lines from `i` to the next blank one, as one. */
const para = (rows: string[], i: number) => {
  const end = rows.findIndex((l, j) => j > i && !l.trim())
  return flat(rows.slice(i, end < 0 ? undefined : end))
}

/** Whether `/rewind` is open, on any of its pages, also one that can't be read. */
export const rewindMenuOpen = (rows: string[]) => menuRows(rows) !== null

function menuRows(rows: string[]): string[] | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].trim() !== 'Rewind') continue
    // The menu takes the bottom of the screen: its top edge is right above the heading.
    return i > 0 && !/▔{8,}/.test(rows[i - 1]) ? null : rows.slice(i + 1)
  }
  return null
}

export interface RewindList {
  /** The prompt the pointer is on; null on "(current)". */
  selected: string | null
  /** Changes whenever the pointer moves, also between two prompts that read the same. */
  key: string
}

/** The list of prompts, when it is what the screen shows. */
export function parseRewindList(rows: string[]): RewindList | null {
  const m = menuRows(rows)
  if (!m || !/to the point before…/.test(flat(m)) || !/enter to continue/.test(flat(m))) return null
  const i = m.findIndex((l) => /^\s*❯\s/.test(l))
  if (i < 0) return null
  const text = m[i].replace(/^\s*❯\s+/, '').trim()
  return { selected: text === '(current)' ? null : text, key: m.map((l) => l.trimEnd()).join('\n') }
}

export interface RewindConfirm {
  /** The first line of the prompt it names. */
  prompt: string
  /** All it shows of it, its rows put together. */
  whole: string
  /** How long ago it was sent, in ms, and how coarse that is. */
  age: { ms: number; unit: number } | null
  /** The options by label, with the digit that picks each. */
  options: { key: string; label: string }[]
  /** What it says about the code ("The code will be restored +1 -1 in a.txt."). */
  code: string
}

const UNIT: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 7 * 86_400_000 }

/** The page that names one prompt and offers what to restore. */
export function parseRewindConfirm(rows: string[]): RewindConfirm | null {
  const m = menuRows(rows)
  if (!m || !/Restore to the point before you sent this message/.test(flat(m))) return null
  const quote = m.map((l) => /^\s*│ ?(.*)$/.exec(l)?.[1].trim()).filter((l): l is string => !!l)
  const options: RewindConfirm['options'] = []
  let open = false
  for (const l of m) {
    const o = /^\s*(?:❯\s*)?(\d)\.\s+(.+?)\s*$/.exec(l)
    if (o) options.push({ key: o[1], label: o[2] })
    // A label goes on under itself in a narrow terminal.
    else if (open && /^\s{4,}\S/.test(l)) options[options.length - 1].label += ` ${l.trim()}`
    open = !!o || (open && !!l.trim())
  }
  if (!quote.length || !options.length || !/enter to confirm/.test(flat(m))) return null
  const code = m.findIndex((l) => /^\s*The code /.test(l))
  const last = quote[quote.length - 1]
  const a = /^\((\d+)\s?([smhdw])\w* ago\)$/.exec(last)
  const lines = a || /^\(.*\)$/.test(last) ? quote.slice(0, -1) : quote
  return {
    prompt: lines[0] ?? '',
    age: a ? { ms: Number(a[1]) * UNIT[a[2]], unit: UNIT[a[2]] } : null,
    options,
    code: code < 0 ? '' : para(m, code),
    whole: lines.join(' '),
  }
}

/** Is the page about the prompt sent at `at`? Two prompts can read the same; their ages differ. */
export function confirmMatches(c: RewindConfirm, prompt: string, at: number, now: number): boolean {
  // Where it breaks the rows is the terminal's: compare without spaces.
  const bare = (t: string) => t.replace(/\s+/g, '')
  const whole = bare(c.whole)
  const same = whole.endsWith('…') ? bare(prompt).startsWith(whole.slice(0, -1)) : bare(prompt) === whole
  const first = prompt.trim().split('\n')[0]
  // The page wraps a long prompt: its first row is then the prompt's beginning, with no …
  const shown = norm(c.prompt)
  if (!same && !rowMatches(shown, prompt) && !(shown.length > 0 && norm(first).startsWith(shown.replace(/…$/, '').trimEnd()))) return false
  return !c.age || Math.abs(now - at - c.age.ms) <= c.age.unit * 1.5 + 5000
}

/**
 * The digit for what was asked, by its label. With no file to put back Claude Code offers only
 * "Restore conversation": the same as both. No code to restore: null.
 */
export function rewindOption(c: RewindConfirm, mode: RewindMode): string | null {
  const key = (label: string) => c.options.find((o) => o.label === label)?.key ?? null
  if (mode === 'both') return key(REWIND_LABEL.both) ?? (/unchanged/.test(c.code) ? key(REWIND_LABEL.conversation) : null)
  return key(REWIND_LABEL[mode])
}

/** Claude Code is in a turn: its footer offers "esc to interrupt". */
export function screenBusy(rows: string[]): boolean {
  const tail = rows.filter((l) => l.trim())
  if (tail.slice(-4).some((l) => /esc to interrupt/.test(l))) return true
  // A narrow terminal cuts that hint: then the spinner's line says it ("✽ Cultivating… (3s)"; done, it reads "✻ Baked for 4s").
  return tail.slice(-10).some((l) => /^\s*[·✢✳✶✱✺✻✽∗*]\s+\p{L}[\p{L}' -]*…(\s+\(.*)?$/u.test(l))
}

/** Old or broken records are dropped. */
export function parseRewinds(v: unknown): RewindRecord[] {
  if (!Array.isArray(v)) return []
  return v.filter(
    (r): r is RewindRecord =>
      !!r && typeof r === 'object' && typeof r.id === 'string' && typeof r.uuid === 'string' && Number.isFinite(r.at) && REWIND_MODES.includes(r.mode) && Array.isArray(r.files) && r.files.every((f: unknown) => typeof f === 'string'),
  )
}

/** Why this session can't be rewound from here now, before asking it; null: it can (or its turn must end first). */
export function rewindBlocked(s: { state: string; kind: string }): string | null {
  if (s.state === 'done') return 'This session has ended. Resume it, then rewind.'
  if (s.kind !== 'background') return 'This session runs in another terminal. Use /rewind there.'
  if (s.state === 'needs-input') return 'This session is waiting for your answer. Answer it first, then rewind.'
  return null
}
