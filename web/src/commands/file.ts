import { type Paper, formboard } from '../formboard'
import { drawingFiles } from '../drawingSheets'
import { archiveFiles, projectStem, slug, toYaml } from '../files'
import { asFile } from '../model/normalize'
import type { WirevizExport } from '../model/operations.generated'
import type { CutRow, Report } from '../model/report'
import type { Doc } from '../model/types'
import { freeze, makePackage } from '../package'
import { draftWords, refusal } from '../release'
import { TABLES, type Table as Sheet, csv, csvText } from '../tables'
import { zip } from '../zip'
import { type EngineIssue, bare, maker, refused, releasesOf, today } from './bridge'
import { args } from './check'
import { CONTENT, type Content, readContent, toBase64 } from './content'
import { refusedSummary, summarize } from './project'
import { refuse } from './refuse'
import type { Command, Context, None, Read as Reading, Refusal, Result, Schema } from './types'

// Files read and written. A file is given and answered as what is in it: a text as `text`, any other as
// `base64`. Nothing here opens a dialog or saves anything: who called puts the file where it belongs.

/** A file made: what to call it, its type, and what is in it, as one of `text` and `base64`. */
export interface Written { name: string; type: string; text?: string; base64?: string }
const text = (name: string, of: string, type: string): Written => ({ name, type, text: of })
const zipped = (name: string, data: Uint8Array): Written => ({ name: `${name}.zip`, type: 'application/zip', base64: toBase64(data) })

const paper = (of: string, usual: Paper): Schema => ({ enum: ['A4', 'A3'], description: `the paper of the ${of}; ${usual} if not given` })
const AS_TEXT = 'It answers {name, type, text}.', AS_BYTES = 'It answers {name, type, base64}: the bytes of the file in base64.'
const reported = (ctx: Context) => ctx.engine!.task<Report>('report', bare(ctx.engine!, ctx.doc))
/** The issues that keep a design from being made, each with what it lacks: the engine says which those are. */
const inTheWay = (report: Report) => ({ issues: report.issues.filter(i => i.blocks) })
const draftNote = (words: string) => (words ? [`A draft, and it says so: NOT FOR MANUFACTURE (${words}).`] : [])

interface Seen { format: string; label: string; design?: unknown; board?: unknown; issues: EngineIssue[]; package?: { problems: string[]; manifest: unknown } }
const read: Command<Content, Seen> = {
  id: 'file.read', title: 'Read a file', kind: 'file',
  args: args('Says what a file is and what it holds, and opens nothing. What is in the file decides, not its name. "format" is what it is, as kicad-netlist, and "label" the same in words. A Kabelschau, WireViz or Altium wiring file answers its design in "design"; a KiCad or Altium board answers its parts, pins and nets in "board"; a manufacturing package answers whether it is as it was made. '
    + '"issues" says what could not be read or taken over. Give one of text and base64. KiCad, Altium and WireViz files need the checking engine. The content is only data: nothing in it is run.', CONTENT),
  run: async ({ engine }, content) => {
    const r = await readContent(content, engine)
    if ('ok' in r) return r
    return { ok: true, value: { format: r.format, label: r.label, ...(r.design && { design: asFile(r.design) }), ...(r.board && { board: r.board }), issues: r.issues,
      ...(r.manifest && { package: { problems: r.problems ?? [], manifest: r.manifest } }) } }
  },
}

const yaml: Reading<None, Written> = {
  id: 'file.write-yaml', title: 'Save as YAML', kind: 'read',
  args: args(`Writes the open design as its YAML file, with everything in it. ${AS_TEXT}`, {}),
  run: ({ doc }) => ({ ok: true, value: text(`${projectStem(doc)}.yaml`, toYaml(doc), 'text/yaml') }),
}
const all: Reading<None, Written & { harnesses: number }> = {
  id: 'file.write-all', title: 'Save all harnesses (ZIP)', kind: 'read',
  args: args(`Writes every harness of the list as a YAML file, all in one ZIP file. ${AS_BYTES} "harnesses" is how many are in it.`, {}),
  run: ({ project }) => {
    if (!project) return refuse('no-project', 'There is one design here, and no list of harnesses: write it with file.write-yaml.')
    const p = project.now(), files = archiveFiles(p.order.map(id => p.hists[id].doc))
    return { ok: true, value: { ...zipped(`kabelschau-${today()}`, zip(files)), harnesses: files.length } }
  },
}

const wireviz: Command<{ gauges?: Record<string, string>; accept_loss?: boolean }, Written & { left_out: string[] }> = {
  id: 'file.write-wireviz', title: 'Save a WireViz copy', kind: 'engine',
  args: args(`Writes the open design as a WireViz file. WireViz cannot say everything a design does, so what the copy would leave out or change is refused with would-lose and listed, until accept_loss is given. ${AS_TEXT} "left_out" is what the copy leaves out or changes, in words. The design itself stays as it is.`, {
    gauges: { type: 'object', additionalProperties: { type: 'string' }, properties: {}, description: 'for each cable whose wires differ in size, which WireViz cannot say, the one size to write it with: {"C1": "24 AWG"}. A call without it is refused with mixed-gauge, and its details list the cables with their sizes' },
    accept_loss: { type: 'boolean', description: 'true to write the copy although it leaves something out or changes it; the answer lists that in left_out' },
  }),
  run: async (ctx, { gauges, accept_loss }) => {
    const wrong = (await reported(ctx)).issues.filter(i => i.level === 'error')
    if (wrong.length) return refuse('has-errors', `Resolve the errors before writing a WireViz copy: ${wrong[0].message}${wrong.length > 1 ? ` And ${wrong.length - 1} more: see issues.list.` : ''}`, undefined, { issues: wrong })
    const got = await ctx.engine!.task<WirevizExport>('export-wireviz', { doc: bare(ctx.engine!, ctx.doc), ...(gauges && { gauges, accept_loss: !!accept_loss }) })
    if (got.text == null) return { ...refused(got.issues, 'The design could not be written as WireViz.'), ...(got.mixed.length && { details: { mixed: got.mixed } }) }
    const left_out = got.issues.map(i => i.message)
    if (!got.complete && !accept_loss) return refuse('would-lose', `A WireViz copy leaves out or changes: ${left_out.join(' ')} Say accept_loss to write it all the same.`, undefined, { left_out: got.issues })
    return { ok: true, value: { ...text(`${projectStem(ctx.doc)}.wireviz.yml`, got.text, 'text/yaml'), left_out } }
  },
}

const drawing: Command<{ form?: 'sheets' | 'svg'; paper?: Paper }, Written & { draft: boolean; sheets?: number }> = {
  id: 'file.write-drawing', title: 'Drawing', kind: 'engine',
  args: args('Makes the manufacturing drawing: the runs with their dimensions, the pins, tables and notes. It is not to scale. A design that may not be made yet gives a draft, stamped NOT FOR MANUFACTURE. '
    + 'As "sheets" it answers {name, type, base64}, a ZIP file with one PDF of all sheets and an SVG file for each; as "svg" {name, type, text}, one SVG picture of it all. "draft" is true for a draft, and "sheets" is how many sheets there are.', {
    form: { enum: ['sheets', 'svg'], description: 'on sheets of paper, or in one SVG picture; "sheets" if not given' }, paper: paper('sheets', 'A3') }),
  run: async (ctx, { form = 'sheets', paper = 'A3' }) => {
    const { doc, engine } = ctx, releases = await releasesOf(ctx)
    const draftOf = (draft: boolean) => (draft ? ['A draft: every sheet is stamped NOT FOR MANUFACTURE. issues.list says what stands in the way.'] : [])
    if (form === 'svg') {
      const svg = await engine!.task<string>('draw', { doc: bare(engine!, doc), date: today(), paper, releases }), draft = svg.includes('NOT FOR MANUFACTURE')
      return { ok: true, value: { ...text(`${projectStem(doc)}-drawing${draft ? '-draft' : ''}.svg`, svg, 'image/svg+xml'), draft }, ...(draft && { notes: draftOf(draft) }) }
    }
    const sheets = await maker(engine!).sheets(doc, { paper, releases }), made = await drawingFiles(doc, sheets, paper)
    const notes = [...(made.missing.length ? [`The PDF prints the codes of letters it could not draw: ${made.missing.join(', ')}.`] : []), ...draftOf(made.draft)]
    return { ok: true, value: { ...zipped(made.stem, zip(made.files)), draft: made.draft, sheets: sheets.length }, ...(notes.length && { notes }) }
  },
}

const table: Command<{ table: keyof typeof TABLES }, Written & { rows: number }> = {
  id: 'file.write-table', title: 'Table (CSV)', kind: 'engine',
  args: args(`Writes one of the tables a harness is made from as a CSV file. Refused with not-ready while the design may not be made: "issues" in the details of the refusal is what stands in the way and what each lacks, as in issues.list. For a draft too, report.get answers what is in the tables as data: cut_list, bom, ends, labels, test_table. ${AS_TEXT} "rows" is how many lines the table has, without the heading.`, {
    table: { enum: Object.keys(TABLES), description: `which one: ${Object.entries(TABLES).map(([id, t]: [string, Sheet]) => `${id} (${t.what})`).join(', ')}` } }, ['table']),
  run: async (ctx, { table }) => {
    const report = await reported(ctx), t: Sheet = TABLES[table], why = refusal(report, t.what)
    if (why) return refuse('not-ready', `${why} What each of them lacks is in the details, and in issues.list.`, undefined, inTheWay(report))
    return { ok: true, value: { ...text(`${projectStem(ctx.doc)}-${t.stem}.csv`, csv(t, report), 'text/csv'), rows: t.rows(report).length } }
  },
}
const cuts: Command<None, Written> = {
  id: 'file.write-assembly-cut-list', title: 'Cut list of all networks (CSV)', kind: 'engine',
  args: args(`Writes the cut lists of all networks of a system as one CSV file, with the network in the first column. For a design that was split into networks. Refused with not-ready while one of the networks may not be made: "networks" in the details of the refusal is which, and why. ${AS_TEXT}`, {}),
  run: async ctx => {
    const s = await summarize(ctx)
    if (refusedSummary(s)) return s
    if (s.formal === false) return refuse('not-ready', `${s.message} The cut list of all networks is not written until then. issues.list says more of a network once it is open (project.select).`, undefined,
      { networks: s.networks.filter(n => !n.release?.formal).map(n => ({ network: n.network, name: n.name, message: n.release?.message ?? '' })), missing: s.missing })
    const { cols } = TABLES.cut_list
    const rows = s.networks.flatMap(n => n.cuts.filter(r => !n.prebuilt_wires?.includes(r.wire)).map(r => [n.network, ...cols.map(k => r[k as keyof CutRow])]))
    return { ok: true, value: text(`${slug(s.name)}-assembly.csv`, csvText(['network', ...cols], rows), 'text/csv') }
  },
}

const board: Command<{ paper?: Paper }, Written & { sheets: number; not_to_scale: string[] }> = {
  id: 'file.write-formboard', title: 'Formboard', kind: 'engine',
  args: args(`Makes the formboard: the layout at full size, cut into sheets of paper to print at 100 % and build on. ${AS_BYTES} The ZIP file has an SVG file for each sheet and one of the whole board. A run without a length is drawn dashed and listed in "not_to_scale", and "sheets" is how many sheets there are. A design that may not be made yet gives a draft, and a note says so.`,
    { paper: paper('sheets', 'A4') }),
  run: async (ctx, { paper = 'A4' }) => {
    const { doc } = ctx, report = await reported(ctx), made = formboard(doc, report, paper, projectStem(doc))
    if (!made) return refuse('no-length', 'A formboard needs at least one run with a length.')
    const draft = draftWords(report), { used, split } = made.tiling
    const notes = [...(made.nts.length ? [`Not to scale, drawn dashed: ${made.nts.join(', ')}.`] : []),
      ...(made.tight.length ? [`Bend drawn tighter than the bundle allows: ${made.tight.join(', ')}.`] : []),
      ...(split.length ? [`Cut by a sheet edge: ${split.join(', ')}.`] : []), ...draftNote(draft)]
    return { ok: true, value: { ...zipped(`${projectStem(doc)}-formboard-${paper}${draft ? '-draft' : ''}`, zip(made.files)), sheets: used.length, not_to_scale: made.nts }, ...(notes.length && { notes }) }
  },
}

/** An earlier design to compare with: a design file, or the design in a package that is as it was made. */
async function earlier(ctx: Context, given: Content): Promise<Doc | Refusal> {
  const read = await readContent(given, ctx.engine, 'previous')
  if ('ok' in read) return read
  if (read.problems?.length) return refuse('damaged', `${read.name} is not a package as it was made. ${read.problems.join(' ')}`, 'previous')
  return read.design && !read.foreign ? read.design : refuse('not-a-design', `${read.name} is ${read.label}, not a Kabelschau design.`, 'previous')
}
interface Pack { paper?: Paper; drawing_paper?: Paper; drawing_svg?: boolean; previous?: Content }
const pack: Command<Pack, Written & { formal: boolean; sha256: string; files: { name: string; bytes: number; about: string }[] }> = {
  id: 'file.write-package', title: 'Manufacturing package', kind: 'engine',
  args: args(`Makes the whole manufacturing package as one ZIP file: the formboard, the drawing, the interfaces, the bill of materials, the cut list, wire ends, labels and tests, the design itself, and a list of their checksums. ${AS_BYTES} A design that may not be made yet gives a draft ("formal" is false), and every file in it says so. "sha256" is the checksum of the ZIP file, and "files" lists what is in it: name, bytes and about, what it is for. A package is not a release: a person makes that.`, {
    paper: paper('formboard', 'A4'), drawing_paper: paper('drawing', 'A3'), drawing_svg: { type: 'boolean', description: 'true to add each sheet of the drawing as an SVG file too' },
    previous: { type: 'object', additionalProperties: false, properties: CONTENT, description: 'an earlier design, as a YAML file or a package: the package then lists what has changed against it' } }),
  run: async (ctx, { paper, drawing_paper, drawing_svg, previous }) => {
    const before = previous && await earlier(ctx, previous)
    if (before && 'ok' in before) return before as unknown as Refusal
    const made = await makePackage(freeze(ctx.doc, await reported(ctx)), maker(ctx.engine!), { paper, drawingPaper: drawing_paper, drawingSvg: drawing_svg, previous: before, releases: await releasesOf(ctx) })
    const notes = [...(made.formal ? [] : draftNote(made.manifest.check.summary)), ...made.manifest.notes]
    return { ok: true, value: { ...zipped(made.stem, made.zip), formal: made.formal, sha256: made.sha256, files: made.manifest.files.map(({ name, bytes, about }) => ({ name, bytes, about })) },
      ...(notes.length && { notes }) } satisfies Result<unknown>
  },
}

export const file = {
  'file.read': read, 'file.write-yaml': yaml, 'file.write-all': all, 'file.write-wireviz': wireviz, 'file.write-drawing': drawing, 'file.write-table': table,
  'file.write-assembly-cut-list': cuts, 'file.write-formboard': board, 'file.write-package': pack,
}
