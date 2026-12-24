import type { Doc, Report } from './doc'
import { version } from '../package.json'
import { type Named, changesPaper, icd, named } from './documents'
import type { Changes } from './model/operations.generated'
import { type DrawingOptions, type DrawingSheet, type PastRelease, isDraft, sheetFiles } from './drawingSheets'
import { type Paper, board, sheet, tiling } from './formboard'
import { pdf } from './pdf'
import type { ReleaseMark } from './releases'
import { detectText, isLater } from './fileFormat'
import { fromYaml, projectStem, toYaml } from './files'
import { DRAFT_COLUMN, TABLES, type Table, csv, grid } from './tables'
import { xlsx } from './xlsx'
import { load } from './yamlRead'
import { unzip, zip } from './zip'

// The manufacturing package: everything a harness is made from, written from one frozen design and the
// engine's report of exactly that design, with a manifest that lets the receiver check it is complete and
// unchanged and rebuild the design. It is made in memory: nothing is handed over unless every file was
// written and the archive reads back as its manifest says.

/** A design as it was when it was checked, and what the engine found then. Later edits do not reach it. */
export interface Frozen { doc: Doc; report: Report; at: string; /** for the package of a release (releases.ts) */ release?: ReleaseMark }

export function freeze(doc: Doc, report: Report, at = new Date().toISOString()): Frozen {
  return structuredClone({ doc, report, at })
}

export interface PackageFile { name: string; data: Uint8Array; about: string }

export interface Manifest {
  kabelschau_package: 1
  design: { name: string; part_number: string; revision: string }
  /** what wrote it, and when (the one thing two packages of one design may differ in) */
  tool: { name: 'kabelschau'; version: string }
  created: string
  /** "draft": the design may not be made as it is, and every file says so */
  status: 'draft' | 'formal'
  /** on a draft: that it is one, and what stands in the way */
  warning?: string
  units: Record<string, string>
  check: { formal: boolean; faults: number; blocking: number; review: number; confirmed: number; summary: string }
  /** the review it was released with, where this is the package of a release */ release?: ReleaseMark
  /** the board files the design was read from, as it records them */
  sources: { device: string; source: Record<string, unknown> }[]
  /** the design it says the changes against, when it was made with one */
  previous?: Named
  /** what the receiver should know: a file that is not here and why, what is not drawn to scale */
  notes: string[]
  files: { name: string; bytes: number; sha256: string; about: string }[]
}

export interface Package { stem: string; formal: boolean; files: PackageFile[]; manifest: Manifest; zip: Uint8Array; sha256: string }

export const MANIFEST = 'manifest.json', SOURCE = 'Source.yaml'
export const UNITS = { length: 'mm', cross_section: 'mm2', wire_size: 'AWG', bom_quantity: 'the unit column of each row' }

const utf8 = new TextEncoder()
export const textFile = (name: string, text: string, about: string): PackageFile => ({ name, data: utf8.encode(text), about })

export async function sha256(data: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Checksums need a secure page (https, or localhost).')
  const hash = await crypto.subtle.digest('SHA-256', data as BufferSource)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

/** What a package is made with besides the design: made from the same frozen design, or chosen. */
export interface Given {
  /** the paper the formboard is cut into; A4 if not chosen */ paper: Paper
  /** the engine's drawing of the design, sheet by sheet */ drawing?: DrawingSheet[]
  /** each sheet of the drawing as an SVG file too, beside the PDF */ drawingSvg?: boolean
  /** what the design changes against an earlier one, by the engine */ changes?: Changes
}
/** A note for the manifest. */
export type Note = (text: string) => void

/** One output of the package: `draft` says what stands in the way, or '' when the design may be made. It
 *  may throw: then no package is made at all. What it cannot be made from, it leaves out with a note. */
export type Maker = (frozen: Frozen, draft: string, given: Given, note: Note) => PackageFile[] | Promise<PackageFile[]>

const fileName = (stem: string, kind: string, draft: string) => `${stem}${draft ? '-draft' : ''}.${kind}`
const titleOf = (doc: Doc) => [doc.name, doc.meta?.part_number, doc.meta?.revision ? `rev ${doc.meta.revision}` : ''].filter(Boolean).join('  ·  ')
const madeBy = (at: string) => `Kabelschau ${version}  ·  ${at.slice(0, 16).replace('T', ' ')} UTC`

/** A paper of the package as a PDF, which says so on every page of a draft. Text no font here could show is noted. */
async function paperFile(stem: string, sheets: string[], about: string, { doc, at }: Frozen, draft: string, note: Note,
  o: { shared?: Record<string, string>; stamp?: string } = {}): Promise<PackageFile> {
  const missing = new Set<string>(), name = fileName(stem, 'pdf', draft)
  const data = await pdf(sheets, { title: `${stem}: ${titleOf(doc)}${draft ? ' (DRAFT, NOT FOR MANUFACTURE)' : ''}`, at, stamp: draft, missing, ...o })
  if (missing.size) note(`${name} prints the codes of letters it could not draw: ${[...missing].join(', ')}.`)
  return { name, data, about }
}

const table = (t: Table): Maker => (frozen, draft, _given, note) => {
  const { report, at } = frozen, lacks = t.from.filter(k => !report[k])
  if (lacks.length) { note(`There is no ${t.what}: the report it is made from has no ${lacks.join(' or ')}.`); return [] }
  if (t.some && !t.rows(report).length) return []
  if (t !== TABLES.bom) return [textFile(fileName(t.file, 'csv', draft), csv(t, report, draft), t.about)]
  const { cols, rows } = grid(t, report, draft)
  return [{ name: fileName(t.file, 'xlsx', draft), data: xlsx(draft ? 'BOM DRAFT' : 'BOM', cols, rows, new Date(at), !!draft), about: t.about }]
}

/** What goes in, in order. An output not made here is not in the package, and the manifest does not claim it. */
export const MAKERS: Maker[] = [
  ({ doc }, draft) => [textFile(SOURCE, (draft ? `# DRAFT, ${DRAFT_COLUMN}: ${draft}\n` : '') + toYaml(doc), 'The design. Open it in Kabelschau to rebuild everything here.')],
  async (frozen, draft, { paper }, note) => {
    const { doc, report } = frozen, made = report.segment_load ? board(doc, report) : null
    if (!made) { note(`There is no formboard: ${report.segment_load ? 'no segment of the design has a length' : 'the report has no wires for its segments'}.`); return [] }
    const t = tiling(made, paper), nts = made.runs.filter(r => r.nts).map(r => r.id)
    if (nts.length) note(`Not to scale on the formboard, drawn dashed and marked NTS: ${nts.join(', ')}.`)
    if (t.split.length) note(`Cut by the edge of a sheet of the formboard: ${t.split.join(', ')}.`)
    // the board is in the file once; every sheet shows its part of it
    const sheets = t.used.map(([i, j]) => sheet({ ...made, body: '<use href="#board"/>' }, t, i, j, titleOf(doc)))
    return [await paperFile('Formboard', sheets, `The layout at full size on ${sheets.length} ${paper} sheet${sheets.length === 1 ? '' : 's'}. Print at 100 % and measure the 100 mm scale before use.`,
      frozen, draft, note, { shared: { board: made.body } })]
  },
  async (frozen, draft, { drawing, drawingSvg }, note) => {
    if (!drawing?.length) { note('There is no assembly drawing: it was not made with this package.'); return [] }
    // the engine stamps every sheet of a design that may not be made
    if (draft && !isDraft(drawing)) throw new Error('The drawing does not say that the design is a draft.')
    const about = `The assembly drawing on ${drawing.length} sheet${drawing.length === 1 ? '' : 's'}: runs with their dimensions, pins, tables, notes, revisions. Not to scale.`
    return [await paperFile('Drawing', drawing.map(s => s.svg), about, frozen, draft, note, { stamp: '' }),
      ...(drawingSvg ? sheetFiles(`Drawing${draft ? '-draft' : ''}`, drawing).map((f, i) => textFile(f.name, f.text, `Sheet ${i + 1} of the assembly drawing, to edit or place in another document.`)) : [])]
  },
  async (frozen, draft, _given, note) => {
    const { doc, report, at } = frozen
    if (!report.system) { note('There is no interface control document: the report it is made from has no connectivity graph.'); return [] }
    return [await paperFile('ICD', icd(doc, report, madeBy(at), draft), 'Interface control: every pin of every connector, with its net, wire, far end and terminal.', frozen, draft, note)]
  },
  async (frozen, draft, { changes }, note) => {
    if (!changes) { note('There is no list of changes: no earlier design was given to compare with.'); return [] }
    return [await paperFile('Changes', changesPaper(changes, madeBy(frozen.at), draft), 'What this design changes against the earlier one, and which tests that calls for.', frozen, draft, note)]
  },
  ...Object.values(TABLES).map(table),
]

export async function buildPackage(frozen: Frozen, makers: Maker[] = MAKERS, given: Partial<Given> = {}): Promise<Package> {
  const { doc, report, at } = frozen, release = report.release
  if (!release) throw new Error('The design has not been checked.')
  const files: PackageFile[] = [], notes: string[] = [], draft = release.formal ? '' : release.summary || 'not ready'
  for (const make of makers) files.push(...await make(frozen, draft, { paper: 'A4', ...given }, n => { notes.push(n) }))
  const twice = files.find((f, i) => f.name === MANIFEST || files.findIndex(g => g.name === f.name) !== i)
  if (twice) throw new Error(`${twice.name} would be written twice.`)
  const manifest: Manifest = {
    kabelschau_package: 1, design: named(doc),
    tool: { name: 'kabelschau', version }, created: at, status: release.formal ? 'formal' : 'draft',
    ...(draft ? { warning: `DRAFT, ${DRAFT_COLUMN}: ${draft}` } : {}), units: UNITS,
    check: { formal: release.formal, faults: release.faults, blocking: release.blocking.length, review: release.review.length,
      confirmed: release.confirmed.length, summary: release.summary },
    ...(frozen.release ? { release: frozen.release } : {}),
    sources: (doc.devices ?? []).flatMap(d => (d.sources ?? (d.source ? [d.source] : [])).map(source => ({ device: d.id, source }))),
    ...(given.changes ? { previous: given.changes.before } : {}), notes,
    files: await Promise.all(files.map(async f => ({ name: f.name, bytes: f.data.length, sha256: await sha256(f.data), about: f.about }))),
  }
  const all = [...files, textFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', '')]
  const bytes = zip(all, new Date(at))
  const read = await verifyPackage(bytes)
  if (read.problems.length) throw new Error(`The package did not read back as written: ${read.problems.join(' ')}`)
  return { stem: `${projectStem(doc)}-package${release.formal ? '' : '-draft'}`, formal: release.formal, files, manifest,
    zip: bytes, sha256: await sha256(bytes) }
}

/** What the engine makes for a package from a design given to it (`useEngine` in engine.ts). */
export interface PackageEngine {
  /** the assembly drawing, on sheets of paper */ sheets: (doc: Doc, options?: DrawingOptions) => Promise<DrawingSheet[]>
  /** what the second design changes against the first */ changes: (before: Doc, after: Doc) => Promise<Changes>
}

/** What a package may be made with. */
export interface PackageOptions {
  /** of the formboard */ paper?: Paper
  /** an earlier design to list the changes against */ previous?: Doc
  drawingPaper?: Paper; drawingSvg?: boolean
  /** those kept in this browser, for the drawing's table of revisions */ releases?: PastRelease[]
}
/** The whole package of a frozen design: the one way to make one, from the Export menu or for a release.
 *  Throws, and makes nothing, if any output fails. */
export async function makePackage(frozen: Frozen, engine: PackageEngine, { paper = 'A4', previous, drawingPaper = 'A3', drawingSvg, releases = [] }: PackageOptions = {}): Promise<Package> {
  const { doc, at, release: r } = frozen
  // the release this is the package of is not kept yet, but its drawing is of the revision released
  const mine: PastRelease[] = r ? [{ name: doc.name, revision: String(doc.meta?.revision ?? ''), released: at, by: r.review.by, why: r.review.why,
    fingerprint: r.fingerprint, ...(r.parent ? { parent: r.parent } : {}) }] : []
  const [drawing, changes] = await Promise.all([engine.sheets(doc, { date: at.slice(0, 10), paper: drawingPaper, releases: [...mine, ...releases] }),
    previous && engine.changes(previous, doc)])
  return buildPackage(frozen, MAKERS, { paper, drawing, drawingSvg, changes })
}

/** What reading a package back comes to. */
export interface ReadBack {
  /** what is wrong with it: nothing, when it is complete and unchanged */ problems: string[]
  manifest: Manifest | null; doc: Doc | null
  /** all that is wrong is that a later version made it: it may well be as it was made, and could not be checked in full */ newer: boolean
}

/** A package read back: what is wrong with it, and its design. */
export async function verifyPackage(bytes: Uint8Array): Promise<ReadBack> {
  let entries: { name: string; data: Uint8Array }[]
  try { entries = unzip(bytes) } catch (err) { return { problems: [(err as Error).message], manifest: null, doc: null, newer: false } }
  const text = (name: string) => { const e = entries.find(x => x.name === name); return e && new TextDecoder().decode(e.data) }
  let manifest: Manifest | null = null
  try { manifest = JSON.parse(text(MANIFEST) ?? 'null') } catch { /* said below */ }
  if (manifest?.kabelschau_package !== 1 || !Array.isArray(manifest.files))
    return { problems: [`There is no ${MANIFEST} this version can read.`], manifest: null, doc: null, newer: Number(manifest?.kabelschau_package) > 1 }
  const problems: string[] = []
  for (const f of manifest.files) {
    const e = entries.find(x => x.name === f.name)
    if (!e) problems.push(`${f.name} is missing.`)
    else if (await sha256(e.data) !== f.sha256) problems.push(`${f.name} is not the file the manifest lists.`)
  }
  for (const e of entries) if (e.name !== MANIFEST && !manifest.files.some(f => f.name === e.name)) problems.push(`${e.name} is not in the manifest.`)
  let doc: Doc | null = null, later = false
  try {
    // of a format this editor does not know: a newer one made the package, and read as one of these it would lose its number
    const unknown = detectText(text(SOURCE)!).issues.find(i => i.code === 'unknown-version')
    if (unknown) {
      later = isLater(load(text(SOURCE)!, 'design'))
      problems.push(`The design in ${SOURCE} cannot be read: ${unknown.message}`)
    } else doc = fromYaml(text(SOURCE)!)
  } catch { problems.push(`The design in ${SOURCE} cannot be read.`) }
  return { problems, manifest, doc, newer: later && problems.length === 1 }
}
