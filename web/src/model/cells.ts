import { COLOR_NAMES } from './colors'

// What a person types or pastes into a cell of a table, read. What a wire is, its type and size, wireTypes.ts reads.

export type Read<T> = { ok: true; value: T } | { ok: false; message: string }
const no = (message: string) => ({ ok: false as const, message })
const decimal = (n: string) => Number(n.replace(',', '.'))

const CODES = new Map(Object.entries(COLOR_NAMES).flatMap(([code, name]) => [[code.toLowerCase(), code], [name.replace(' ', ''), code]]).concat([['gray', 'GY']]) as [string, string][])
/** A colour by its code or its name, or two with a stroke between them, as its code. One that is not known stays as it was written. */
export function readColor(text: string): string {
  const said = text.trim(), codes = said.split(/[/:-]/).map(p => CODES.get(p.toLowerCase().replace(/\s/g, '')))
  return codes.every(Boolean) ? codes.join('/') : said
}

/** A length in millimetres: `1.2`, `1,2 mm`; null for none. */
export function readNumber(text: string): Read<number | null> {
  const said = text.trim(), m = /^(-?\d+(?:[.,]\d+)?)\s*(?:mm)?$/i.exec(said)
  return !said ? { ok: true, value: null } : m ? { ok: true, value: decimal(m[1]) } : no(`${said} is no number of millimetres.`)
}

/** The rows and cells of a text copied from a spreadsheet: tabs between cells, and a cell with a tab, a line or a quote in it
 *  in quotes. The end of the last line is no row. */
export function splitCells(text: string): string[][] {
  const rows: string[][] = [[]], cell = /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r\n|\r|\n|$)/y
  while (cell.lastIndex < text.length || !rows[0].length) {
    const [, quoted, bare, end] = cell.exec(text)!
    rows.at(-1)!.push(quoted === undefined ? bare : quoted.replaceAll('""', '"'))
    if (end === '\t' && cell.lastIndex === text.length) rows.at(-1)!.push('')
    if (end && end !== '\t' && cell.lastIndex < text.length) rows.push([])
  }
  return rows
}
/** The same back: what a spreadsheet, or splitCells, reads as these rows. */
export const joinCells = (rows: string[][]): string =>
  rows.map(r => r.map(c => (/[\t\r\n]|^"/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join('\t') + '\n').join('')
