import type { Doc, ParentRecord } from './doc'
import type { Paper } from './formboard'
import { pdf } from './pdf'
import { projectStem } from './store'
import type { Entry } from './zip'

// The manufacturing drawing as the sheets of paper the engine makes of it (src/kabelschau/drawing.py): each
// as an SVG file, all of them as one PDF, and as a page to print. The engine lays them out, numbers them
// and stamps those of a design that may not be made; nothing here changes what is on one.

/** One sheet, `sheet` of `of`; `network` is the set it belongs to ('' where the design has one only). */
export interface DrawingSheet { sheet: number; of: number; network: string; svg: string }
/** What the drawing's table of revisions reads of a release (`ReleaseInfo` in releases.ts). */
export interface PastRelease {
  name: string; revision: string; released: string; by: string; why: string
  fingerprint?: string; sha256?: string; source_sha256?: string; parent?: ParentRecord
}
export interface DrawingOptions { /** printed in the title block unless the design has one */ date?: string; paper?: Paper; /** those kept beside the design */ releases?: PastRelease[] }

export const STAMP = 'NOT FOR MANUFACTURE'
/** Whether the engine drew it as a draft. Throws where only some of its sheets say so. */
export function isDraft(sheets: DrawingSheet[]): boolean {
  const said = sheets.filter(s => s.svg.includes(STAMP)).length
  if (said && said < sheets.length) throw new Error('Not every sheet of the drawing says that the design is a draft.')
  return said > 0
}

/** `Drawing-A3-01.svg` and on, numbered as the sheets are. */
export const sheetFiles = (stem: string, sheets: DrawingSheet[]) => {
  const digits = Math.max(2, String(sheets.length).length)
  return sheets.map(s => ({ name: `${stem}-${String(s.sheet).padStart(digits, '0')}.svg`, text: s.svg }))
}

export interface DrawingFiles { stem: string; draft: boolean; files: Entry[]; /** letters the PDF prints as their codes */ missing: string[] }

/** The drawing to hand over by itself: an SVG file for each sheet, and one PDF of them all. */
export async function drawingFiles(doc: Doc, sheets: DrawingSheet[], paper: Paper, at = new Date().toISOString()): Promise<DrawingFiles> {
  const draft = isDraft(sheets), stem = `${projectStem(doc)}-drawing-${paper}${draft ? '-draft' : ''}`, missing = new Set<string>()
  const data = await pdf(sheets.map(s => s.svg), { title: `${doc.name}: drawing${draft ? ` (DRAFT, ${STAMP})` : ''}`, at, missing })
  return { stem, draft, files: [{ name: `${stem}.pdf`, data }, ...sheetFiles(stem, sheets)], missing: [...missing] }
}

/** A page that prints each sheet on a piece of paper of its own. A sheet has its size in mm, and its own margin. */
export const printPage = (doc: Doc, sheets: DrawingSheet[], paper: Paper): string =>
  `<!doctype html><title>${doc.name.replace(/[<&]/g, '')}</title><style>@page{size:${paper} landscape;margin:0}body{margin:0}svg{display:block}`
  + `@media print{svg{max-height:100vh;break-after:page}svg:last-child{break-after:auto}}</style>${sheets.map(s => s.svg.trim()).join('')}`
