/**
 * A session's last turns for a remote reader (`session.read`): what the user wrote and what Claude
 * answered, each tool call as one line. Pure: the caller reads the transcript's tail.
 */
import { isUserWords } from './ask'
import type { SessionRead, SessionTurn } from './remote'

/** One turn's text, one tool line, tool lines per turn, and the whole answer (JSON characters). */
export const TURN_TEXT_MAX = 4000
export const TOOL_LINE_MAX = 160
export const TURN_TOOLS_MAX = 30
/** Under the server's limit for a read (200,000), with room for the envelope. */
export const READ_MAX = 150_000

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
/** Keeps the end: of a long reply the last part is the answer. */
const cutStart = (s: string, max: number): string => (s.length > max ? `…${s.slice(s.length - max + 1)}` : s)
// eslint-disable-next-line no-control-regex
const oneLine = (s: string): string => s.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * The field that says most about a call, per tool. A tool not listed (an MCP tool, say) gives its name only:
 * its input could be a query or a message's text, which is more than "what it ran".
 */
const TOOL_FIELD: Record<string, string> = {
  Bash: 'command', Read: 'file_path', Edit: 'file_path', Write: 'file_path', NotebookEdit: 'notebook_path',
  Grep: 'pattern', Glob: 'pattern', WebFetch: 'url', WebSearch: 'query', Agent: 'description', Task: 'description', Skill: 'skill',
}

/** "Bash: npm test", "Read: src/app.ts": one line, never the tool's output. */
export function toolLine(name: string, input: unknown): string {
  const i = obj(input)
  const field = TOOL_FIELD[name]
  const said = field ? str(i[field]) : ''
  const n = oneLine(name) || 'Tool'
  return cut(said ? `${n}: ${oneLine(said)}` : n, TOOL_LINE_MAX)
}

/**
 * The last `max` turns in `lines` (transcript lines, oldest first). A turn is one thing the user
 * wrote, or everything Claude said and ran until the user wrote again. `cutShort`: the lines are
 * only the file's end, so there is always more above them.
 */
export function sessionTurns(key: string, lines: string[], max: number, cutShort = false): SessionRead {
  const turns: SessionTurn[] = []
  let cur: SessionTurn | null = null
  const seen = new Set<string>()
  const assistant = (at: number | null): SessionTurn => {
    if (!cur) turns.push((cur = { role: 'assistant', at, text: '', tools: [] }))
    return cur
  }

  for (const line of lines) {
    if (!line.includes('"message"')) continue
    let d: Obj
    try {
      d = obj(JSON.parse(line))
    } catch {
      continue // a cut first line, or one being written
    }
    // A compaction's summary is Claude Code's text, not the user's.
    if (d.isSidechain === true || d.isMeta === true || d.isCompactSummary === true) continue
    const at = Date.parse(str(d.timestamp)) || null
    const m = obj(d.message)
    const blocks: Obj[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : Array.isArray(m.content) ? m.content.map(obj) : []
    if (d.type === 'user') {
      const text = blocks.filter((b) => b.type === 'text' && isUserWords(str(b.text))).map((b) => str(b.text).trim()).join('\n\n')
      if (!text) continue
      turns.push({ role: 'user', at, text: cut(text, TURN_TEXT_MAX), tools: [] })
      cur = null
    } else if (d.type === 'assistant') {
      // Claude Code repeats a message on several lines: count each block once.
      const mid = str(m.id)
      blocks.forEach((b, i) => {
        const id = b.type === 'tool_use' ? `t:${str(b.id) || `${mid}:${i}`}` : `x:${mid}:${str(b.text)}`
        if (mid && seen.has(id)) return
        seen.add(id)
        if (b.type === 'text' && str(b.text).trim()) {
          const t = assistant(at)
          t.text = cutStart(t.text ? `${t.text}\n\n${str(b.text).trim()}` : str(b.text).trim(), TURN_TEXT_MAX)
        } else if (b.type === 'tool_use') {
          const t = assistant(at)
          // Like the text, a long run keeps its end: the first line then says earlier calls were left out.
          t.tools.push(toolLine(str(b.name), b.input))
          if (t.tools.length > TURN_TOOLS_MAX + 1) t.tools.splice(0, t.tools.length - TURN_TOOLS_MAX, '…')
        }
      })
    }
  }

  let last = turns.slice(-Math.max(1, max))
  let more = cutShort || turns.length > last.length
  while (last.length > 1 && JSON.stringify(last).length > READ_MAX) {
    last = last.slice(1)
    more = true
  }
  return { key, turns: last, more }
}
