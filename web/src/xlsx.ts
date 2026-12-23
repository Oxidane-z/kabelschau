import { zip } from './zip'

// One table as an Excel workbook: the few XML files that format needs, in a ZIP. A number is a number, and
// all else is text as it is, so that a part number keeps its zeros and no cell is ever a formula.

const esc = (s: string) => s.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const column = (i: number): string => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + i % 26)
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const OPEN = 'http://schemas.openxmlformats.org/', MAIN = `xmlns="${OPEN}spreadsheetml/2006/main"`

/** `alert` fills the head row red: the table of a draft. */
export function xlsx(sheet: string, cols: string[], rows: unknown[][], when: Date, alert = false): Uint8Array {
  const cellXml = (v: unknown, r: number, c: number, style: number) => v == null || v === '' ? ''
    : typeof v === 'number' && Number.isFinite(v) ? `<c r="${column(c)}${r}" s="${style}"><v>${v}</v></c>`
      : `<c r="${column(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`
  const row = (cells: unknown[], r: number, style: number) => `<row r="${r}">${cells.map((v, c) => cellXml(v, r, c, style)).join('')}</row>`
  const width = (c: number) => Math.min(60, Math.max(8, ...[cols, ...rows].map(r => String(r[c] ?? '').length + 2)))
  const span = `A1:${column(cols.length - 1)}${rows.length + 1}`
  return zip([
    { name: '[Content_Types].xml', text: `${HEAD}<Types xmlns="${OPEN}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', text: `${HEAD}<Relationships xmlns="${OPEN}package/2006/relationships"><Relationship Id="rId1" Type="${OPEN}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', text: `${HEAD}<workbook ${MAIN} xmlns:r="${OPEN}officeDocument/2006/relationships"><sheets><sheet name="${esc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: `${HEAD}<Relationships xmlns="${OPEN}package/2006/relationships"><Relationship Id="rId1" Type="${OPEN}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
      + `<Relationship Id="rId2" Type="${OPEN}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: `${HEAD}<styleSheet ${MAIN}><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/>${alert ? '<color rgb="FFFFFFFF"/>' : ''}<name val="Arial"/></font></fonts>`
      + `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="${alert ? 'FFC8102E' : 'FFE3E8EB'}"/></patternFill></fill></fills>`
      + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', text: `${HEAD}<worksheet ${MAIN}><dimension ref="${span}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${cols.map((_, c) => `<col min="${c + 1}" max="${c + 1}" width="${width(c)}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${row(cols, 1, 1)}${rows.map((r, i) => row(r, i + 2, 0)).join('')}</sheetData><autoFilter ref="${span}"/></worksheet>` },
  ], when)
}
