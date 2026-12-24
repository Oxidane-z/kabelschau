// What of a harness between boards is certain, and may be folded, and what a person has to look at.
import { describe, expect, it } from 'vitest'
import type { BoardPart, BoardPinState } from '../src/model/answers'
import type { EngineIssue } from '../src/model/operations.generated'
import { type Fits, certainEnd, foldedText, housingDoubt, openText, partDoubts, sameNet, wantsLook, wireDoubt } from '../src/doubts'

const part = (more: object = {}) => ({ ref: 'J3', connector: true, pins: [], mechanical: [], why: [], dnp: false, ...more }) as unknown as BoardPart
const fits = (...styles: string[]) => ({ count: 4, housings: styles.map(style => ({ style, model: style, maker: '', part: '', pincount: 4, basis: [], score: 3 })) }) as Fits
const issue = (...refs: string[]) => ({ severity: 'warning', code: 'dnp-conflict', where: refs[0], message: `${refs[0]} is fitted in one file and not in the other`, refs }) as unknown as EngineIssue
const pin = (state: string, net?: string) => ({ pin: '1', state, ...(net && { net }) }) as unknown as BoardPinState

describe('an end', () => {
  it('is certain with the one housing that is known to mate it', () => expect(certainEnd(part(), fits('a'), 'a', [])).toBe(true))
  it.each([['two fit', part(), fits('a', 'b'), 'a', []], ['none is known', part(), fits(), '', []], ['another was chosen', part(), fits('a'), 'x', []], ['none was chosen', part(), fits('a'), '', []],
    ['it is not fitted', part({ dnp: true }), fits('a'), 'a', []], ['its files disagree on that', part({ dnp_by: { pcb: true, net: false } }), fits('a'), 'a', []],
    ['it was not known as a connector', part({ connector: false }), fits('a'), 'a', []], ['its files disagree about it', part(), fits('a'), 'a', [issue('J3')]],
  ] as [string, BoardPart, Fits, string, EngineIssue[]][])('is not where %s', (_, p, f, housing, issues) => {
    expect(certainEnd(p, f, housing, issues)).toBe(false)
    expect(f.housings.length > 1 || !!housingDoubt(p, f, housing) || partDoubts(p, issues).length > 0).toBe(true)
  })
  it('is none the worse for what is said of another part', () => expect(certainEnd(part(), fits('a'), 'a', [issue('J1')])).toBe(true))
  it('says once that the files disagree on whether it is fitted', () => expect(partDoubts(part({ dnp_by: { pcb: true, net: false } }), [issue('J3')])).toHaveLength(1))
})

describe('a pin', () => {
  const of = (more: object = {}) => ({ doubt: '', same: true, own: false, carries: true, free: false, ...more })
  it.each([
    ['a wire by the same name', { to: '1', basis: 'same net name' }, {}, false],
    ['a wire by a rule', { to: '1', basis: 'not the same name: TX and RX', rule: true }, { same: false }, true],
    ['a wire between two names', { to: '1', basis: 'pin to pin' }, { same: false, doubt: 'the nets are named differently' }, true],
    ['a wire on a pin with nothing on it', { to: '1', basis: 'pin to pin' }, { same: false }, true],
    ['a wire a person chose', { to: '1', basis: 'chosen' }, {}, true],
    ['no wire, by choice', { to: '', basis: 'chosen' }, {}, true],
    ['a wire with a gauge of its own', { to: '1', basis: 'same net name' }, { own: true }, true],
    ['no wire, and a pin left it could go to', undefined, { free: true }, true],
    ['no wire, and nothing left', undefined, {}, false],
    ['no wire, and nothing on it', undefined, { carries: false, free: true }, false],
  ] as const)('with %s', (_, wire, more, look) => expect(wantsLook(wire as never, of(more))).toBe(look))
  it('may be wrong where the board says so, or the names differ', () => {
    expect([sameNet(pin('net', '/CAN_H'), pin('net', 'can_h')), sameNet(pin('unnamed', 'Net-(U1-1)'), pin('unnamed', 'Net-(U1-1)'))]).toEqual([true, false])
    expect([wireDoubt(pin('net', '/A'), pin('net', 'a')), wireDoubt(pin('net', 'A'), undefined)]).toEqual(['', ''])
    expect([wireDoubt(pin('nc'), pin('net', 'A')), wireDoubt(pin('net', 'A'), pin('conflict')), wireDoubt(pin('net', 'A'), pin('net', 'B'))])
      .toEqual(['a pin the board marks not connected', 'the board files disagree about this pin', 'the nets are named differently'])
  })
})

it('what is folded, and what stays open, in a line', () => {
  expect([foldedText(6, 0), foldedText(1, 2), foldedText(0, 1)]).toEqual(['6 wires by the same net name', '1 wire by the same net name, 2 pins without a wire', '1 pin without a wire'])
  expect([openText([{ pin: '5', name: 'VBAT' }, { pin: '6', name: '' }]), openText([{ pin: '1', name: 'A' }, { pin: '2', name: 'B' }]), openText([{ pin: '1', name: '' }, { pin: '2', name: '' }])])
    .toEqual(['5 (VBAT) and 1 with nothing on it', '1 (A), 2 (B)', '2 with nothing on them'])
})
