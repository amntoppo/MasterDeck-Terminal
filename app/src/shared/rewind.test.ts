import { describe, expect, it } from 'vitest'
import { confirmMatches, parseRewindConfirm, parseRewindList, parseRewinds, promptText, rewindBlocked, rewindMenuOpen, rewindOption, rowMatches, screenBusy } from './rewind'

// As Claude Code 2.1.357 draws them (read off a real session).
const EDGE = '▔'.repeat(60)
const LIST = `❯ Say hi
⏺ Hi!
${EDGE}
  Rewind

  Restore the code and/or conversation to the point before…

    ↑ 2 more
    Say hi
    2 files changed +1 -2

  ❯ Reply ok. This is a deliberately long prompt with many words so that the row has to be cut…
    No code changes

    (current)

  ↑/↓ to navigate · enter to continue · esc to cancel`.split('\n')
const page = (options: string[], code: string, age = '(5m ago)') =>
  `${EDGE}
  Rewind

  Restore to the point before you sent this message:

  │ Say hi
  │ ${age}

  The conversation goes back to before this message.
  ${code}

${options.map((o, i) => `  ${i ? ' ' : '❯'} ${i + 1}. ${o}`).join('\n')}

  enter to confirm · esc to go back`.split('\n')
const FULL = page(['Restore code and conversation', 'Restore conversation', 'Restore code', 'Summarize from here', 'Summarize up to here', 'Never mind'], 'The code will be restored +2 -1 in a.txt and b.txt.')
const NO_CODE = page(['Restore conversation', 'Summarize from here', 'Summarize up to here', 'Never mind'], 'The code will be unchanged.')

describe('the rewind menu on screen', () => {
  it('reads the prompt under the pointer', () => {
    expect(parseRewindList(LIST)?.selected).toMatch(/^Reply ok\. This is a deliberately long/)
    expect(parseRewindList(LIST.map((l) => l.replace('❯ Reply', '  Reply').replace('  (current)', '❯ (current)')))?.selected).toBeNull()
    expect(parseRewindList(FULL)).toBeNull()
    expect(parseRewindList(['❯ Rewind', 'Rewind', 'to the point before… enter to continue'])).toBeNull()
  })

  it('reads the confirmation page', () => {
    const c = parseRewindConfirm(FULL)!
    expect(c.prompt).toBe('Say hi')
    expect(c.age).toEqual({ ms: 300_000, unit: 60_000 })
    expect(c.options.map((o) => `${o.key} ${o.label}`)).toContain('4 Summarize from here')
    expect(c.code).toBe('The code will be restored +2 -1 in a.txt and b.txt.')
    expect(parseRewindConfirm(LIST)).toBeNull()
  })

  it('picks by label: the numbers move when no code changed', () => {
    const c = parseRewindConfirm(FULL)!
    expect([rewindOption(c, 'both'), rewindOption(c, 'conversation'), rewindOption(c, 'code')]).toEqual(['1', '2', '3'])
    const u = parseRewindConfirm(NO_CODE)!
    // "2" is Summarize from here now.
    expect([rewindOption(u, 'both'), rewindOption(u, 'conversation'), rewindOption(u, 'code')]).toEqual(['1', '1', null])
  })

  it('never takes a conversation restore for both when the code did change', () => {
    const c = parseRewindConfirm(page(['Restore conversation', 'Never mind'], 'The code could not be read.'))!
    expect(rewindOption(c, 'both')).toBeNull()
  })

  it('checks the page is about the prompt picked, also by its age', () => {
    const c = parseRewindConfirm(FULL)!
    const now = 10_000_000
    expect(confirmMatches(c, 'Say hi', now - 310_000, now)).toBe(true)
    expect(confirmMatches(c, 'Say hi', now - 3_600_000, now)).toBe(false)
    expect(confirmMatches(c, 'Say hello', now - 310_000, now)).toBe(false)
  })
})

describe('in a terminal 30 columns wide', () => {
  const list = `∷ Interrupted · What should
  Claude do instead?
${'▔'.repeat(30)}
  Rewind

  Restore the code and/or
  conversation to the point
  before…

    Use the Write tool …
    e2e.txt +1

  ❯ Use the Write tool …
    e2e.txt +1 -1

    (current)

  enter to continue · esc to
  cancel`.split('\n')
  const confirm = `${'▔'.repeat(30)}
  Rewind

  Restore to the point
  before you sent this
  message:

  │ Use the Write tool to
  │ overwrite e2e.txt with
  │ exactly: v2 and creat…
  │ (39s ago)

  The conversation goes back
  to before this message.
  The code will be restored
  +1 -1 in e2e.txt.

  ❯ 1. Restore code and
       conversation
    2. Restore conversation
    3. Restore code
    4. Summarize from here
    5. Summarize up to here
    6. Never mind

  ⚠ Restored files go back
  whole, losing later
  changes by anyone.

  enter to confirm · esc to
  go back`.split('\n')

  it('reads the list and the page, wrapped', () => {
    expect(parseRewindList(list)?.selected).toBe('Use the Write tool …')
    const c = parseRewindConfirm(confirm)!
    expect(c.code).toBe('The code will be restored +1 -1 in e2e.txt.')
    expect(c.options.map((o) => o.label)).toEqual(['Restore code and conversation', 'Restore conversation', 'Restore code', 'Summarize from here', 'Summarize up to here', 'Never mind'])
    expect([rewindOption(c, 'both'), rewindOption(c, 'conversation'), rewindOption(c, 'code')]).toEqual(['1', '2', '3'])
    expect(confirmMatches(c, 'Use the Write tool to overwrite e2e.txt with exactly: v2 and create two.txt', 0, 39_000)).toBe(true)
  })
  it('knows a menu it cannot read is open, and a working session by its spinner', () => {
    expect(rewindMenuOpen([`${'▔'.repeat(30)}`, '  Rewind', '  something new'])).toBe(true)
    expect(rewindMenuOpen(['❯ '])).toBe(false)
    expect(screenBusy(['✱ Cultivating… (3s)', '  ctrl+y to paste deleted t…', '────', '❯', '────', '  ⏵⏵ accept edits on · ← 7 a'])).toBe(true)
    expect(screenBusy(['✱ Baked for 4s', '────', '❯', '────'])).toBe(false)
  })
})

describe('prompts as the menu shows them', () => {
  it('matches a cut row and a prompt of several lines', () => {
    expect(rowMatches('Reply ok.…', 'Reply ok.\nLine two')).toBe(true)
    expect(rowMatches('Say hi', 'Say hi')).toBe(true)
    expect(rowMatches('Say hi', 'Say hi again')).toBe(false)
    expect(rowMatches('…', 'anything')).toBe(false)
  })
  it('names a slash command without its tags', () => {
    expect(promptText('<command-message>x</command-message>\n<command-name>/notes</command-name>\n<command-args>just this</command-args>')).toBe('/notes just this')
  })
})

it('sees a turn in progress in the footer only', () => {
  expect(screenBusy(['❯ ', '────', '  ⏵⏵ accept edits on · esc to interrupt', ''])).toBe(true)
  expect(screenBusy(['press esc to interrupt', 'a', 'b', 'c', 'd'])).toBe(false)
})

it('drops broken records and says why a session cannot be rewound', () => {
  const ok = { id: 'a', at: 1, uuid: 'u', mode: 'both', files: ['/a'] }
  expect(parseRewinds([ok, { ...ok, mode: 'summarize' }, null, { ...ok, files: [1] }])).toEqual([ok])
  expect(parseRewinds({})).toEqual([])
  expect(rewindBlocked({ state: 'working', kind: 'background' })).toBeNull()
  expect(rewindBlocked({ state: 'needs-input', kind: 'background' })).toMatch(/waiting for your answer/)
  expect(rewindBlocked({ state: 'idle', kind: 'interactive' })).toMatch(/another terminal/)
  expect(rewindBlocked({ state: 'done', kind: 'background' })).toMatch(/ended/)
})
