import { describe, expect, it } from 'vitest'
import { causesOf, oneForAll } from '../src/causes'
import type { Issue } from '../src/model/report'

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

describe('one value for all', () => {
  const fields = ['awg', 'color'] as const
  it('is for a field that every problem needs, of all the wires it is needed of', () => {
    expect(oneForAll([problem('P1', false, 'c', ['wire', 'W1', 'awg']), problem('W1', true, 'c', ['wire', 'W1', 'awg'], ['wire', 'W2', 'awg'], ['wire', 'W2', 'color'])], fields))
      .toEqual([{ field: 'awg', ids: ['W1', 'W2'] }])
  })
  it('is not for one wire, nor for a field of something else', () => {
    expect(oneForAll([problem('W1', true, 'c', ['wire', 'W1', 'awg'])], fields)).toEqual([])
    expect(oneForAll([problem('S1', true, 'c', ['segment', 'S1', 'color'], ['segment', 'S2', 'color'])], fields)).toEqual([])
  })
})
