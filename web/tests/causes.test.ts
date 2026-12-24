import { describe, expect, it } from 'vitest'
import { causeTitle, causesOf, oneForAll } from '../src/causes'
import { type Doc, normalize } from '../src/doc'
import type { Issue } from '../src/model/report'
import { startEngine } from './engine'

const problem = (where: string, blocks: boolean, cause?: string, ...needs: [kind: string, id: string, field: string][]): Issue =>
  ({ level: 'warning', code: 'x', where, message: '', blocks, ...(cause ? { cause } : {}), ...(needs.length ? { needs: needs.map(([kind, id, field]) => ({ kind, id, field })) } : {}) }) as Issue
const said = (issues: Issue[]) => causesOf(issues).map(c => [c.problems.map(i => i.where).join(' '), c.blocks])

describe('the causes of the problems', () => {
  it('put what keeps the design from being made first, else keep the order of the checks', () => {
    expect(said([problem('A', false), problem('B', true), problem('C', false), problem('D', true)])).toEqual([['B', true], ['D', true], ['A', false], ['C', false]])
  })
  it('hold together what has one cause, first what blocks; one that blocks makes the cause one that does', () => {
    expect(said([problem('A', false), problem('P1', false, 'c'), problem('P2', false, 'c'), problem('W1', true, 'c')])).toEqual([['W1 P1 P2', true], ['A', false]])
  })
  it('do not join problems that have no cause, though they are alike', () => {
    expect(said([problem('A', true), problem('A', true)])).toEqual([['A', true], ['A', true]])
  })
  it('say each need once', () => {
    const [c] = causesOf([problem('P1', false, 'c', ['wire', 'W1', 'awg']), problem('W1', true, 'c', ['wire', 'W1', 'awg'], ['wire', 'W1', 'color'])])
    expect(c.needs.map(n => `${n.id} ${n.field}`)).toEqual(['W1 awg', 'W1 color'])
  })
})

describe('the gauge and the colour of the wires', () => {
  const bare = (id: string, blocks = true, ...fields: string[]) => problem(id, blocks, `wires ${id} ${fields}`, ...fields.map((f): [string, string, string] => ['wire', id, f]))
  it('are one question, whichever of them lacks which', () => {
    const all = causesOf([bare('W10', true, 'awg'), problem('S1', true, 'l', ['segment', 'S1', 'length_mm']), bare('W2', true, 'awg', 'color'), bare('W1', false, 'color')])
    expect(all.map(c => c.problems.map(i => i.where))).toEqual([['W10', 'W2', 'W1'], ['S1']])
    expect(all[0].needs.map(n => `${n.id} ${n.field}`), 'the wires in their order').toEqual(['W2 awg', 'W10 awg', 'W1 color', 'W2 color'])
    expect([all[0].blocks, all[0].parts.length]).toEqual([true, 3])
  })
  it('do not take in what is wrong, nor what needs more than them', () => {
    const wrong = { ...bare('W3', true, 'awg'), level: 'error' } as Issue
    const both = problem('J1.1', true, 'fit', ['wire', 'W1', 'od_mm'], ['wire', 'W1', 'awg']), cable = problem('C1', true, 'coax', ['cable', 'C1', 'color'])
    expect(causesOf([bare('W1', true, 'awg'), wrong, both, cable, problem('W9', true)]).map(c => c.problems.map(i => i.where))).toEqual([['W1'], ['W3'], ['J1.1'], ['C1'], ['W9']])
  })
  it('leave each run its own length', () => {
    expect(causesOf(['S1', 'S2'].map(id => problem(id, true, id, ['segment', id, 'length_mm']))).length).toBe(2)
  })
})

describe('a new harness of two connectors and four wires, with the real engine', () => {
  const fresh = normalize({
    kabelschau: 4, name: 'Fresh', styles: [{ id: 'cs1', model: 'Housing', pincount: 4, terminals: [{ part: 'T-28', awg: [28, 26] }, { part: 'T-24', awg: [24, 22] }] }],
    connectors: [{ id: 'J1', style: 'cs1', pos: [0, 0] }, { id: 'J2', style: 'cs1', pos: [600, 0] }],
    topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }] },
    wires: [1, 2, 3, 4].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}` })),
  } as unknown as Partial<Doc>)
  const give = (doc: Doc, id: string, what: object): Doc => ({ ...doc, wires: doc.wires.map(w => (w.id === id ? { ...w, ...what } : w)) })
  it('lacks two things, and what is given one after the other never makes them more', async () => {
    const engine = await startEngine(), of = (doc: Doc) => causesOf(engine.report(doc).issues)
    expect([engine.report(fresh).issues.length, of(fresh).length]).toEqual([10, 2])
    const steps: [string, object][] = [['W1', { awg: 26 }], ['W2', { color: 'BK' }], ['W3', { awg: 26 }], ['W2', { awg: 24 }], ['W1', { color: 'RD' }], ['W4', { awg: 26 }], ['W3', { color: 'BU' }], ['W4', { color: 'GN' }]]
    const counts: number[] = []
    steps.reduce((doc, [id, what]) => { const next = give(doc, id, what); counts.push(of(next).length); return next }, fresh)
    expect(counts).toEqual([2, 2, 2, 2, 2, 2, 2, 1])
  }, 30_000)
  it('says of each wire what it lacks, and keeps a gauge that cannot be by itself', async () => {
    const engine = await startEngine(), of = (doc: Doc) => causesOf(engine.report(doc).issues)
    expect(of(give(fresh, 'W1', { awg: 26 })).map(causeTitle)[0]).toBe('Needed: gauge of W2, W3 and W4; colour of W1, W2, W3 and W4')
    const wrong = of(give(fresh, 'W1', { awg: 99 })).filter(c => c.problems.some(i => i.level === 'error'))
    expect(wrong.length).toBeGreaterThan(0)
    expect(wrong.every(c => c.problems.every(i => i.level === 'error' || i.cause === c.problems[0].cause))).toBe(true)
  }, 30_000)
})

describe('one value for all', () => {
  const fields = ['awg', 'color'] as const
  it('is for a field that every problem needs, of all the wires it is needed of', () => {
    expect(oneForAll([problem('P1', false, 'c', ['wire', 'W1', 'awg']), problem('W1', true, 'c', ['wire', 'W1', 'awg'], ['wire', 'W2', 'awg'], ['wire', 'W2', 'color'])], fields))
      .toEqual([{ field: 'awg', ids: ['W1', 'W2'] }])
  })
  it('of several causes in one is for what one of them needs throughout, and of all the wires that lack it', () => {
    const [c] = causesOf([problem('W1', true, 'a', ['wire', 'W1', 'color']), problem('W2', true, 'b', ['wire', 'W2', 'awg'], ['wire', 'W2', 'color']), problem('P2', true, 'b', ['wire', 'W2', 'awg'])])
    expect(oneForAll(c.problems, fields), 'not of all the problems at once').toEqual([])
    expect(oneForAll(c.problems, fields, c.parts)).toEqual([{ field: 'color', ids: ['W1', 'W2'] }])
  })
  it('is not for one wire, nor for a field of something else', () => {
    expect(oneForAll([problem('W1', true, 'c', ['wire', 'W1', 'awg'])], fields)).toEqual([])
    expect(oneForAll([problem('S1', true, 'c', ['segment', 'S1', 'color'], ['segment', 'S2', 'color'])], fields)).toEqual([])
  })
})
