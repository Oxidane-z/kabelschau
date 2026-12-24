import { COLOR_NAMES } from './colors'

// What a person types or pastes into a cell of a table, read. The engine reads the cells of a file (src/kabelschau/cells.py)
// by the same rules for a gauge, but there a heading can give the unit. Here none does, so a number that could be two
// things is refused.

export type Read<T> = { ok: true; value: T } | { ok: false; message: string }
const no = (message: string) => ({ ok: false as const, message })
const decimal = (n: string) => Number(n.replace(',', '.'))

/** The whole numbers that are common cross-sections (IEC 60228) and AWG sizes too. */
const EITHER = [1, 4, 6, 10, 16, 25, 35, 50]
export type Unit = 'awg' | 'mm2'
/** A gauge: `AWG 24`, `24 AWG`, `24`, `0.5 mm²`, `0,5 mm2`; null for none. `is` is the unit where something else says it, as the heading of a column. */
export function readGauge(text: string, is?: Unit): Read<{ awg: number } | { mm2: number } | null> {
  const said = text.trim(), plain = said.normalize('NFKC').toLowerCase().replace(/mm\^2|qmm/g, 'mm2')
  if (!said) return { ok: true, value: null }
  const m = /^(awg|mm2)?\s*(\d+(?:[.,]\d+)?)\s*(awg|mm2)?$/.exec(plain), n = m ? decimal(m[2]) : NaN, unit = m?.[1] ?? m?.[3] ?? is
  if (!m || (m[1] && m[3])) return no(`${said} is no gauge: write AWG 24 or 0.5 mm².`)
  if (unit === 'mm2') return n > 0 && n <= 500 ? { ok: true, value: { mm2: n } } : no(`${said} is no gauge: a cross-section is more than 0 and up to 500 mm².`)
  if (!unit && !Number.isInteger(n)) return no(`${said} has no unit: write AWG or mm² with it.`)
  if (!unit && EITHER.includes(n)) return no(`${said} could be AWG ${n} or ${n} mm²: write which.`)
  return Number.isInteger(n) && n <= 50 ? { ok: true, value: { awg: n } } : no(`${said} is no gauge: AWG goes from 0 to 50, in whole numbers.`)
}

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
