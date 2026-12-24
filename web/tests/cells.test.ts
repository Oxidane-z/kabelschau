// What a person types or pastes into a table: a colour, a number, and the text of a spreadsheet.
import { describe, expect, it } from 'vitest'
import { joinCells, readColor, readNumber, splitCells } from '../src/model/cells'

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
