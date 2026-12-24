// What a person types or pastes into a table: a gauge, a colour, a number, and the text of a spreadsheet.
import { describe, expect, it } from 'vitest'
import { joinCells, readColor, readGauge, readNumber, splitCells } from '../src/model/cells'

describe('a gauge', () => {
  it.each([['AWG 24', 24], ['24 AWG', 24], ['awg24', 24], ['24', 24], [' AWG  0 ', 0], ['26awg', 26]])('%s is AWG', (text, awg) => {
    expect(readGauge(text)).toEqual({ ok: true, value: { awg } })
  })
  it.each([['0.5 mm²', 0.5], ['0,5 mm2', 0.5], ['1.5mm^2', 1.5], ['16 mm²', 16], ['2,5 qmm', 2.5], ['mm² 0.75', 0.75]])('%s is a cross-section', (text, mm2) => {
    expect(readGauge(text)).toEqual({ ok: true, value: { mm2 } })
  })
  it('is none where the cell is empty', () => expect(readGauge('  ')).toEqual({ ok: true, value: null }))
  it('is not guessed for a number that could be either', () => {
    expect(readGauge('0.5')).toEqual({ ok: false, message: '0.5 has no unit: write AWG or mm² with it.' })
    expect(readGauge('0,5')).toMatchObject({ ok: false, message: '0,5 has no unit: write AWG or mm² with it.' })
    expect(readGauge('16')).toEqual({ ok: false, message: '16 could be AWG 16 or 16 mm²: write which.' })
    expect([1, 4, 6, 10, 16, 25, 35, 50].filter(n => readGauge(String(n)).ok)).toEqual([])
    expect([0, 8, 12, 14, 18, 20, 22, 24, 26, 28, 30, 32].filter(n => !readGauge(String(n)).ok)).toEqual([])
  })
  it('has the unit that its column says, if it says none itself', () => {
    expect([readGauge('0.5', 'mm2'), readGauge('16', 'awg'), readGauge('AWG 24', 'mm2')]).toEqual([{ mm2: 0.5 }, { awg: 16 }, { awg: 24 }].map(value => ({ ok: true, value })))
    expect(readGauge('0.5', 'awg').ok).toBe(false)
  })
  it.each(['thick', 'AWG', 'AWG 24.5', 'AWG 51', '24 AWG mm²', '-24', '0 mm²', '501 mm²', '1.234,5 mm²', '60'])('%s is none', text => {
    expect(readGauge(text)).toMatchObject({ ok: false, message: expect.stringContaining(text) })
  })
})

describe('a colour', () => {
  it.each([['rd', 'RD'], ['Red', 'RD'], ['light blue', 'LB'], ['gray', 'GY'], ['GN/YE', 'GN/YE'], ['green / yellow', 'GN/YE'], ['gn-ye', 'GN/YE'], ['BU:WH', 'BU/WH'], ['#ff8000', '#ff8000'], ['', '']])('%s is %s', (text, code) => {
    expect(readColor(text)).toBe(code)
  })
  it('that nobody knows stays as it was written, for the command to say so', () => {
    expect(['ZZ', 'mauve', 'RD/mauve'].map(readColor)).toEqual(['ZZ', 'mauve', 'RD/mauve'])
  })
})

describe('a length', () => {
  it.each([['1.2', 1.2], ['1,2', 1.2], ['12 mm', 12], ['-5', -5], ['0', 0]])('%s', (text, n) => expect(readNumber(text)).toEqual({ ok: true, value: n }))
  it('is none where the cell is empty', () => expect(readNumber('')).toEqual({ ok: true, value: null }))
  it.each(['long', '1.2.3', '1 2', '12 in', '1e3'])('%s is none', text => expect(readNumber(text)).toEqual({ ok: false, message: `${text} is no number of millimetres.` }))
})

describe('the text of a spreadsheet', () => {
  it('has a line for each row and a tab between two cells, and one at its end is none', () => {
    expect(splitCells('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']])
    expect(splitCells('a\n\nc')).toEqual([['a'], [''], ['c']])
    expect(splitCells('a')).toEqual([['a']])
    expect(splitCells('')).toEqual([['']])
  })
  it('is quoted where a cell has a tab, a line or a quote in it', () => {
    expect(splitCells('"a\tb"\t"say ""no"""\nc\t')).toEqual([['a\tb', 'say "no"'], ['c', '']])
    expect(splitCells('5" pipe\tx')).toEqual([['5" pipe', 'x']])                        // a quote inside is only one
  })
  it('comes back as it was written', () => {
    for (const rows of [[['a', 'b'], ['', 'd']], [['']], [['say "no"', 'a\tb']], [['"', 'two\nlines']], [['a'], ['']]]) expect(splitCells(joinCells(rows))).toEqual(rows)
  })
})
