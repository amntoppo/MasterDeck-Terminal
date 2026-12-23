import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { emptyModel, mergeViz, type VizDelta, type VizModel } from '@shared/visualize'
import { VizIndex } from './visualize'

const T0 = Date.parse('2026-10-01T10:00:00.000Z')
const at = (s: number) => new Date(T0 + s * 1000).toISOString()
const line = (o: object) => `${JSON.stringify(o)}\n`
const prompt = (s: number, text: string) => line({ parentUuid: null, type: 'user', uuid: `u${s}`, timestamp: at(s), origin: { kind: 'human' }, message: { role: 'user', content: text } })
const use = (s: number, id: string, name: string, input: object) => line({ parentUuid: 'p', type: 'assistant', uuid: `a-${id}`, timestamp: at(s), message: { id: `m-${id}`, content: [{ type: 'tool_use', id, name, input }] } })
const result = (s: number, id: string, content: string) => line({ parentUuid: 'p', type: 'user', uuid: `r-${id}`, timestamp: at(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } })

let dir: string
let file: string
let clock: number
let index: VizIndex
const SID = 'sess-1'

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'viz-'))
  file = join(dir, `${SID}.jsonl`)
  clock = 1_000_000
  index = new VizIndex(
    (id) => (id === SID ? file : id === 'other' ? join(dir, 'other.jsonl') : null),
    async (_path, uuid) => ({ messages: [{ uuid, role: 'result', text: 'x'.repeat(9000), at: T0 }], focus: uuid }),
    () => clock,
  )
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

async function pull(model: VizModel, max = 1000, key = 'k1', sid = SID): Promise<VizModel> {
  let m = model
  for (;;) {
    const d = await index.read(key, sid, m.cursor, m.epoch, max)
    if (!d.ok) throw new Error(d.message)
    m = mergeViz(m, d as VizDelta)
    if (!d.more) return m
  }
}

describe('VizIndex', () => {
  it('says so when the session has no transcript', async () => {
    expect(await index.read('k', 'missing', 0, '', 100)).toEqual({ ok: false, message: 'This session has no transcript yet.' })
  })

  it('reads the transcript once, then only what it gained', async () => {
    writeFileSync(file, prompt(0, 'go') + use(1, 'a', 'Bash', { command: 'sleep 5' }))
    let m = await pull(emptyModel())
    expect(m.steps.map((s) => [s.id, s.end])).toEqual([['a', null]])
    const idle = await index.read('k1', SID, m.cursor, m.epoch, 100)
    expect(idle.ok && [idle.steps.length, idle.turns.length, idle.more]).toEqual([0, 0, false])
    // A line still being written (no newline yet) waits for its end.
    const next = result(6, 'a', 'done')
    appendFileSync(file, next.slice(0, 40))
    m = await pull(m)
    expect(m.steps[0].end).toBeNull()
    appendFileSync(file, next.slice(40) + use(7, 'b', 'Read', { file_path: '/work/acme/a.ts' }))
    m = await pull(m)
    expect(m.steps.map((s) => [s.id, s.end === null])).toEqual([['a', false], ['b', true]])
  })

  it('skips megabyte request records and keeps characters split across chunks whole', async () => {
    const big = line({ type: 'api-request-blob', message: { content: 'é'.repeat(700_000) } })
    writeFileSync(file, prompt(0, 'go') + big + use(1, 'a', 'Bash', { command: `echo ${'ü'.repeat(900_000)}` }) + result(2, 'a', 'naïve — done'))
    const m = await pull(emptyModel())
    expect(m.steps).toHaveLength(1)
    expect(m.steps[0].label.startsWith('echo üüü')).toBe(true)
    const d = await index.detail('k1', 'a', false)
    expect(d.ok && d.output).toBe('naïve — done')
    expect(d.ok && d.cut).toBe(true)
    expect(d.ok && d.input.length).toBe(30_000)
  })

  it('reads subagent transcripts into their own lanes, named from their meta file', async () => {
    writeFileSync(file, prompt(0, 'go') + use(1, 'ag', 'Agent', { subagent_type: 'Explore', description: 'Find callers' }))
    const sub = join(dir, SID, 'subagents')
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, 'agent-abc.jsonl'), use(2, 'g', 'Grep', { pattern: 'x' }) + result(3, 'g', 'a.ts'))
    writeFileSync(join(sub, 'agent-abc.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'Find callers' }))
    const m = await pull(emptyModel())
    expect(m.lanes.map((l) => [l.id, l.name, l.detail])).toEqual([
      ['main', 'Main agent', undefined],
      ['agent:abc', 'Explore', 'Find callers'],
    ])
    expect(m.steps.map((s) => [s.id, s.lane])).toEqual([['ag', 'main'], ['g', 'agent:abc']])
    const d = await index.detail('k1', 'g', false)
    expect(d.ok && [d.tool, JSON.parse(d.input), d.output]).toEqual(['Grep', { pattern: 'x' }, 'a.ts'])
  })

  it('starts over under a new epoch when the transcript was rewritten', async () => {
    writeFileSync(file, prompt(0, 'go') + use(1, 'a', 'Bash', { command: 'ls' }) + result(2, 'a', 'ok'))
    const m = await pull(emptyModel())
    writeFileSync(file, prompt(0, 'again'))
    const m2 = await pull(m)
    expect(m2.epoch).not.toBe(m.epoch)
    expect([m2.steps.length, m2.turns.map((t) => t.prompt)]).toEqual([0, ['again']])
  })

  it('starts over when a resume gave the session another transcript', async () => {
    writeFileSync(file, prompt(0, 'go'))
    writeFileSync(join(dir, 'other.jsonl'), prompt(0, 'resumed') + use(1, 'z', 'Bash', { command: 'ls' }))
    const m = await pull(emptyModel())
    const m2 = await pull(m, 1000, 'k1', 'other')
    expect(m2.epoch).not.toBe(m.epoch)
    expect(m2.turns.map((t) => t.prompt)).toEqual(['resumed'])
  })

  it('pages an answer for the web and loses nothing', async () => {
    let text = prompt(0, 'go')
    for (let i = 0; i < 120; i++) text += use(1 + i, `s${i}`, 'Read', { file_path: `/f${i}` }) + result(1 + i, `s${i}`, 'ok')
    writeFileSync(file, text)
    const first = await index.read('k1', SID, 0, '', 50)
    expect(first.ok && first.more).toBe(true)
    const m = await pull(emptyModel(), 50)
    expect(m.steps).toHaveLength(120)
    expect(m.steps.every((s) => s.end !== null)).toBe(true)
  })

  it('gives a step\'s input, output and the conversation around it', async () => {
    writeFileSync(file, prompt(0, 'go') + use(1, 'a', 'Bash', { command: 'npm test', description: 'Run the tests' }) + result(4, 'a', '2 failed'))
    await pull(emptyModel())
    const d = await index.detail('k1', 'a', true)
    expect(d).toMatchObject({ ok: true, tool: 'Bash', output: '2 failed', cut: false, focus: 'r-a' })
    expect(d.ok && JSON.parse(d.input)).toEqual({ command: 'npm test', description: 'Run the tests' })
    expect(d.ok && d.around?.[0].text.length).toBe(4001)
    expect(await index.detail('k1', 'nope', false)).toMatchObject({ ok: false })
    expect(await index.detail('unknown', 'a', false)).toMatchObject({ ok: false })
  })

  it('forgets a session nobody asked about for ten minutes, at the next ask', async () => {
    writeFileSync(file, prompt(0, 'go'))
    writeFileSync(join(dir, 'other.jsonl'), prompt(0, 'two'))
    await pull(emptyModel())
    clock += 5 * 60_000
    await pull(emptyModel(), 1000, 'k2', 'other')
    expect(index.size).toBe(2)
    clock += 6 * 60_000
    await pull(emptyModel(), 1000, 'k2', 'other')
    expect(index.size).toBe(1)
  })
})
