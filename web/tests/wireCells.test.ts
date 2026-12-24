// What the table of wires shows, and what a text pasted into it says.
import { describe, expect, it } from 'vitest'
import { cellsOf, HEADINGS, pasted } from '../src/dock/wireCells'
import type { Doc, Wire } from '../src/model/types'
import { harness } from './commands/help'

const doc = harness(), more = harness({ wires: doc.wires.map(w => (w.id === 'W2' ? { ...w, cable: 'C1', extra_mm: 5 } : w)) })
const line = (d: Doc, id: string) => { const c = cellsOf(d, null); return c.columns.map(col => c.text(d.wires.find(w => w.id === id)!, col)) }

describe('the cells', () => {
  it('are read from the design, and what is worked out is not known without a report', () => {
    expect(cellsOf(doc, null).columns.map(c => HEADINGS[c])).toEqual(['Wire', 'Signal', 'Colour', 'Size', 'From', 'To', 'Routed', 'Cut', 'Route'])
    expect(line(doc, 'W1')).toEqual(['W1', 'VCC', 'RD', 'AWG 22', 'J1.1', 'J2.1', '', '', ''])
    expect(line(doc, 'W4')).toEqual(['W4', '', '', '', 'J1.4', 'LE1', '', '', ''])
  })
  it('have a column for the cable and the extra length only where a wire has one', () => {
    expect(cellsOf(more, null).columns.slice(5, 8)).toEqual(['to', 'cable', 'extra'])
    expect(line(more, 'W2')).toEqual(['W2', 'GND', '', '0.5 mm²', 'J1.2', 'J2.2', 'C1', '5 mm', '', '', ''])
  })
})

describe('a text pasted', () => {
  /** What it comes to at a row (counted from 0) and a column. */
  const at = (text: string, row: number, col: number, d = doc, block: [number, number] = [1, 1]) => {
    const cells = cellsOf(d, null), r = pasted(text, { doc: d, cells, row, col, block })
    return { rows: r.rows.map(x => x.row), wrong: r.wrong.map(w => `${w.who}, ${w.heading}: ${w.message}`) }
  }
  it('goes to the cells from there on, and leaves what says the same', () => {
    expect(at('SDA\tblue\t26\nGND\tBK\t0,5 mm2\n', 0, 1)).toEqual({ wrong: [], rows: [{ id: 'W1', signal: 'SDA', color: 'BU', awg: 26, mm2: null }, { id: 'W2', color: 'BK' }] })
    expect(at('0,5 mm2', 2, 3).rows).toEqual([{ id: 'W3', mm2: 0.5, awg: null }])
    expect(at(line(doc, 'W1').join('\t'), 0, 0)).toEqual({ rows: [], wrong: [] })
    expect(at('\t\t\n', 0, 1).rows).toEqual([{ id: 'W1', signal: null, color: null, awg: null, mm2: null }])
  })
  it('fills a block with one value', () => {
    expect(at('RD', 1, 2, doc, [3, 1]).rows).toEqual([{ id: 'W2', color: 'RD' }, { id: 'W3', color: 'RD' }, { id: 'W4', color: 'RD' }])
  })
  it('makes new wires below the last, which take what is not said from beside them', () => {
    expect(at('J2.3\tJ3.2\nJ2.4\tJ3.1\n\t\n', 5, 4).rows).toEqual([{ from: 'J2.3', to: 'J3.2' }, { from: 'J2.4', to: 'J3.1' }])
    expect(at('\t24\tJ2.3\tJ3.2', 5, 2).rows).toEqual([{ awg: 24, from: 'J2.3', to: 'J3.2' }])
  })
  it('names every cell that cannot be read', () => {
    expect(at('x\tRD\t0.5\nx\tRD\tthick\nx\tRD\tAWG 24', 4, 1).wrong).toEqual([
      'W5, Size: 0.5 has no unit: write AWG or mm² with it.', 'New wire 1, Size: thick is no gauge: write AWG 24 or 0.5 mm².'])
    expect(at('J2.2\t250 mm', 0, 5).wrong).toEqual(['W1, Routed: This is worked out, and not given.'])
    expect(at('W9', 0, 0).wrong).toEqual(['W1, Wire: The id of a wire stays.'])
    expect(at('a\tb', 0, 8).wrong).toEqual(['W1, Route: This is worked out, and not given.', 'W1, column 10: The table has no column there.'])
  })

  describe('with the names of the columns in its first row', () => {
    it('goes by them, also to a column that is not shown', () => {
      expect(at('To\tExtra\tcable\nJ2.3\t5\tC1\nJ2.2\t\t', 0, 1).rows).toEqual([{ id: 'W1', to: 'J2.3', extra_mm: 5, cable: 'C1' }])
      expect(at('Extra\n5\n6 mm', 0, 0).rows).toEqual([{ id: 'W1', extra_mm: 5 }, { id: 'W2', extra_mm: 6 }])
    })
    it('takes the unit from them', () => {
      expect(at('Color\tmm²\nred\t0.5', 0, 0).rows).toEqual([{ id: 'W1', mm2: 0.5, awg: null }])
      expect(at('Colour\tSize (AWG)\nBK\t16', 0, 0).rows).toEqual([{ id: 'W1', color: 'BK', awg: 16, mm2: null }])
    })
    it('finds a wire by its id, wherever the keyboard is', () => {
      expect(at('Wire\tSignal\nW3\tSDA\nW1\tSCL\n', 4, 2).rows).toEqual([{ id: 'W3', signal: 'SDA' }, { id: 'W1', signal: 'SCL' }])
      expect(at('Wire\tFrom\tTo\n\tJ2.3\tJ3.2\nW9\tJ1.1\tJ2.1', 0, 0)).toEqual({ rows: [{ from: 'J2.3', to: 'J3.2' }], wrong: ['W9, Wire: There is no wire W9.'] })
    })
    it('says which of them the table does not have, or has twice', () => {
      expect(at('Signal\tFrom\tColour of the day\nx\tJ1.1\ty', 0, 0).wrong).toEqual(['The first row, Colour of the day: The table has no such column.'])
      expect(at('AWG\tmm²\n24\t', 0, 0).wrong).toEqual(['The first row, mm²: Size is there twice.'])
    })
    it('and is a value where it is one: the control', () => expect(at('Size\tRD', 0, 1).rows).toEqual([{ id: 'W1', signal: 'Size' }]))
  })
})

it('a wire keeps its own size where that is a cable', () => {
  const w: Wire = { ...doc.wires[2], cable: 'C1' }, d = { ...doc, wires: [w], cables: [{ id: 'C1', kind: 'coax', type: 'RG316' }] } as Doc
  const report = { cut_list: [], twists: [], issues: [], cables: [{ cable: 'C1', kind: 'coax', type: 'RG316', wires: ['W3'], impedance_ohm: 50 }] } as never
  expect(cellsOf(d, report).text(w, 'size')).toBe('C1: RG316 coax, 50 Ω')
  expect(cellsOf(d, report).given(w, 'size')).toBe('')
})
