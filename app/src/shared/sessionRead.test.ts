import { describe, expect, it } from 'vitest'
import { READ_MAX, sessionTurns, toolLine, TOOL_LINE_MAX, TURN_TEXT_MAX, TURN_TOOLS_MAX } from './sessionRead'

const T = '2026-12-30T10:00:00.000Z'
const user = (text: unknown, extra: object = {}) => JSON.stringify({ type: 'user', timestamp: T, message: { role: 'user', content: text }, ...extra })
const say = (id: string, text: string) => JSON.stringify({ type: 'assistant', timestamp: T, message: { id, role: 'assistant', content: [{ type: 'text', text }] } })
const tool = (id: string, tid: string, name: string, input: object) =>
  JSON.stringify({ type: 'assistant', timestamp: T, message: { id, role: 'assistant', content: [{ type: 'tool_use', id: tid, name, input }] } })
const result = (tid: string) => user([{ type: 'tool_result', tool_use_id: tid, content: 'SECRET OUTPUT' }])

describe('toolLine', () => {
  it('names the tool and what it was run on, in one line', () => {
    expect(toolLine('Bash', { command: 'npm test\n  --run', description: 'Run tests' })).toBe('Bash: npm test --run')
    expect(toolLine('Read', { file_path: '/w/acme/src/app.ts' })).toBe('Read: /w/acme/src/app.ts')
    // An unknown tool's input is not shown, and neither is a known tool's other fields.
    expect(toolLine('mcp__db__query', { n: 1, sql: 'select secret from t' })).toBe('mcp__db__query')
    expect(toolLine('Edit', { old_string: 'password = 1' })).toBe('Edit')
    expect(toolLine('TodoWrite', { todos: [] })).toBe('TodoWrite')
    expect(toolLine('Bash', { command: 'x'.repeat(500) })).toHaveLength(TOOL_LINE_MAX)
    expect(toolLine('Bash', { command: 'a\u001b[31mb' })).toBe('Bash: a [31mb')
  })
})

describe('sessionTurns', () => {
  it('gives prompts and replies, a tool call as one line, never its output', () => {
    const r = sessionTurns('k1', [
      user('Add a limit per account.'),
      say('m1', 'I will look first.'),
      tool('m1', 't1', 'Read', { file_path: 'src/limit.ts' }),
      result('t1'),
      tool('m2', 't2', 'Bash', { command: 'npm test' }),
      result('t2'),
      say('m3', 'Done: the limit is in.'),
      user('Thanks. Now the docs.'),
    ], 20)
    expect(r).toEqual({
      key: 'k1',
      more: false,
      turns: [
        { role: 'user', at: Date.parse(T), text: 'Add a limit per account.', tools: [] },
        { role: 'assistant', at: Date.parse(T), text: 'I will look first.\n\nDone: the limit is in.', tools: ['Read: src/limit.ts', 'Bash: npm test'] },
        { role: 'user', at: Date.parse(T), text: 'Thanks. Now the docs.', tools: [] },
      ],
    })
    expect(JSON.stringify(r)).not.toContain('SECRET')
  })

  it('counts a repeated assistant line once', () => {
    const r = sessionTurns('k', [user('go'), say('m1', 'One.'), say('m1', 'One.'), tool('m1', 't1', 'Bash', { command: 'ls' }), tool('m1', 't1', 'Bash', { command: 'ls' })], 20)
    expect(r.turns[1]).toMatchObject({ text: 'One.', tools: ['Bash: ls'] })
  })

  it('leaves out subagents, meta lines and what MasterDeck or a hook typed', () => {
    const r = sessionTurns('k', [
      user('real'),
      user('side', { isSidechain: true }),
      user('meta', { isMeta: true }),
      user('This session is being continued', { isCompactSummary: true }),
      user('[MasterDeck PR watch] acme/app#3: merged.'),
      user('<system-reminder>x</system-reminder>'),
      JSON.stringify({ type: 'assistant', isSidechain: true, message: { id: 's', content: [{ type: 'text', text: 'subagent' }] } }),
      'not json',
    ], 20)
    expect(r.turns.map((t) => t.text)).toEqual(['real'])
  })

  it('keeps the last turns and says when there are more', () => {
    const lines = Array.from({ length: 6 }, (_, i) => [user(`q${i}`), say(`m${i}`, `a${i}`)]).flat()
    const r = sessionTurns('k', lines, 3)
    expect(r.turns.map((t) => t.text)).toEqual(['a4', 'q5', 'a5'])
    expect(r.more).toBe(true)
    expect(sessionTurns('k', lines, 50).more).toBe(false)
    expect(sessionTurns('k', lines, 50, true).more).toBe(true)
  })

  it('caps a turn, its tool lines and the whole answer', () => {
    const long = sessionTurns('k', [user('x'.repeat(9000))], 5)
    expect(long.turns[0]!.text).toHaveLength(TURN_TEXT_MAX)
    const reply = sessionTurns('k', [user('go'), say('m1', 'a'.repeat(5000)), say('m2', 'The answer is 42.')], 5).turns[1]!.text
    expect(reply).toHaveLength(TURN_TEXT_MAX)
    expect(reply.startsWith('…') && reply.endsWith('The answer is 42.')).toBe(true)
    const many = sessionTurns('k', [user('go'), ...Array.from({ length: 80 }, (_, i) => tool('m', `t${i}`, 'Bash', { command: `c${i}` }))], 5)
    expect(many.turns[1]!.tools).toHaveLength(TURN_TOOLS_MAX + 1)
    expect(many.turns[1]!.tools[0]).toBe('…')
    expect(many.turns[1]!.tools.at(-1)).toBe('Bash: c79')
    const exact = sessionTurns('k', [user('go'), ...Array.from({ length: TURN_TOOLS_MAX + 1 }, (_, i) => tool('m', `t${i}`, 'Bash', { command: `c${i}` }))], 5)
    expect(exact.turns[1]!.tools[0]).toBe('Bash: c0')
    const big = sessionTurns('k', Array.from({ length: 50 }, (_, i) => user(`${i} ${'y'.repeat(TURN_TEXT_MAX)}`)), 50)
    expect(JSON.stringify(big.turns).length).toBeLessThanOrEqual(READ_MAX)
    expect(big.more).toBe(true)
    expect(big.turns.at(-1)!.text.startsWith('49 ')).toBe(true)
  })

  it('nothing to read gives no turns', () => {
    expect(sessionTurns('k', [], 20)).toEqual({ key: 'k', turns: [], more: false })
  })
})
