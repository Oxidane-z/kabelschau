import { STAMP, drawingFiles, isDraft, printPage } from '../drawingSheets'
import type { useEngine } from '../engine'
import { type Paper, formboard } from '../formboard'
import { measured } from '../lengthPreview'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import { type PackageOptions, freeze, makePackage } from '../package'
import { draftWords, refusal } from '../release'
import type { ReleaseInfo } from '../releases'
import { archiveFiles, download, projectStem, slug, toYaml, type useDocStore } from '../store'
import { TABLES, type Table, csv, csvText } from '../tables'
import { zip } from '../zip'
import type { Dialog, Of } from './dialogs'
import { type Notices, message } from './notices'
import type { OnPaper } from './paper'

interface Uses {
  store: ReturnType<typeof useDocStore>; engine: ReturnType<typeof useEngine>; notices: Notices
  /** the releases kept beside the design */ releases: ReleaseInfo[]
  /** the source file of the release that is open */ released?: string
  dialog: (d: Dialog) => void; close: () => void
  /** an earlier design to compare with, from its file */ earlier: (file: File) => Promise<Doc>
}
const NO_BOARD = 'A formboard needs at least one segment with a length.'
const zipped = (name: string, files: Parameters<typeof zip>[0]) => download(`${name}.zip`, zip(files), 'application/zip')

/** Everything that is written to a file or printed. What may be made, and what is a draft, the engine says. */
export function saving({ store, engine, notices: { say, attempt }, releases, released, dialog, close, earlier }: Uses) {
  const { doc } = store
  /** Why there is no report of the design as it is now, or ''. */
  const unchecked = (what: string): string => engine.error || engine.state === 'failed' ? `The ${what} is unavailable. Check Problems for details.`
    : !engine.report || engine.stale ? 'Still checking the wiring. Try again when the check finishes.' : ''
  /** That report, or null once it was said why there is none. */
  const checked = (what: string): Report | null => { const why = unchecked(what); return why ? (say(why), null) : engine.report }
  const started = (what: string): boolean => {
    if (engine.state !== 'ready') say(engine.state === 'failed' ? `${what} needs the checking engine, which ${engine.stopped ? 'has stopped' : 'could not start'}.` : 'The engine is still starting; try again in a moment.')
    return engine.state === 'ready'
  }

  const yaml = () => {
    if (released !== undefined) return download(`${projectStem(doc)}.yaml`, released, 'text/yaml')
    const now = store.now()
    download(`${projectStem(now)}.yaml`, toYaml(now), 'text/yaml')
  }
  const all = () => {
    const files = archiveFiles(store.all)
    zipped(`kabelschau-${new Date().toISOString().slice(0, 10)}`, files)
    say(`Saved ${files.length} harness${files.length > 1 ? 'es' : ''} in one archive.`)
  }

  /** One of the engine's tables as a CSV file, once the design has been checked and has no errors. */
  const table = (t: Table) => {
    const report = checked(t.what), refused = report && refusal(report, t.what)            // the engine's judgement, as the command line's
    if (refused) return say(refused)
    if (report) download(`${projectStem(doc)}-${t.stem}.csv`, csv(t, report), 'text/csv')
  }
  /** The cut lists of all networks of an assembly in one. */
  const allCuts = (sum: Of<'summary'>['summary']) => {
    if (sum.formal === false) return say(`${sum.message} The combined CSV is not exported until then.`)
    const cols = TABLES.cut_list.cols
    const rows = sum.networks.flatMap(n => n.cuts.filter(r => !n.prebuilt_wires?.includes(r.wire)).map(r => [n.network, ...cols.map(k => (r as unknown as Record<string, unknown>)[k])]))
    download(`${slug(sum.name)}-assembly.csv`, csvText(['network', ...cols], rows), 'text/csv')
  }

  /** Opens the dialog of the package, or answers why not. */
  const askPackage = (): string | void => unchecked('package') || dialog({ kind: 'package' })
  /** Asks for the paper of a drawing or a formboard, unless it could not be made now: then it says why. */
  const askPaper = (of: OnPaper) => {
    if (of === 'drawing' ? !started('The drawing') : !checked('formboard')) return
    if (of === 'formboard' && !doc.topology.segments.some(measured)) return say(NO_BOARD)
    dialog({ kind: 'paper', of })
  }
  /** The whole package as one file, or why there is none. */
  const makeIt = async (options: PackageOptions, previous: File | null): Promise<string> => {
    let why = ''
    await attempt('Making the package…', async () => {
      try {
        if (!engine.report || engine.stale) return why = 'the wiring is still being checked. Try again when the check finishes.'
        const frozen = freeze(doc, engine.report)                // what follows takes time, and an edit must not reach it
        const made = await makePackage(frozen, engine, { ...options, releases, previous: previous ? await earlier(previous) : undefined })
        download(`${made.stem}.zip`, made.zip, 'application/zip')
        close()
        say(`${made.formal ? 'Package' : 'A draft, not for manufacture'}: ${made.files.length} files and their checksums in ${made.stem}.zip.`
          + (made.manifest.notes.length ? ` ${made.manifest.notes.join(' ')}` : ''))
      } catch (err) { why = message(err) }
    })
    return why
  }

  /** The layout at full size, cut into sheets of paper, as a ZIP of SVG files. */
  const board = (paper: Paper) => {
    const report = checked('formboard')
    if (!report) return
    const made = formboard(doc, report, paper, projectStem(doc))
    if (!made) return say(NO_BOARD)
    const draft = draftWords(report)                         // a draft, stamped on every sheet, and named so
    zipped(`${projectStem(doc)}-formboard-${paper}${draft ? '-draft' : ''}`, made.files)
    const { cols, rows, used, split } = made.tiling, n = used.length
    say([`Formboard: ${n} ${paper} sheet${n > 1 ? 's' : ''} (${cols} x ${rows}) and the whole board as one file. Print at 100 % and measure the 100 mm scale.`,
      made.nts.length ? `Not to scale, drawn dashed: ${made.nts.join(', ')}.` : '',
      made.tight.length ? `Bend drawn tighter than the bundle allows: ${made.tight.join(', ')}.` : '',
      split.length ? `Cut by a sheet edge: ${split.join(', ')}.` : '',
      draft ? `A draft: every sheet is stamped NOT FOR MANUFACTURE (${draft}).` : ''].filter(Boolean).join(' '))
  }

  /** A copy of the design as a WireViz file: the engine writes it, and says what it leaves out first. */
  const wireviz = async (gauges?: Record<string, string>) => {
    if (!started('A WireViz copy')) return
    if (!engine.report || engine.stale) return say('Still checking the wiring. Try again when the check finishes.')
    if (engine.report.issues.some(i => i.level === 'error')) return say('Resolve the errors in Problems before saving a WireViz copy.')
    await attempt('Writing the WireViz copy…', async () => {
      try {
        const copy = await engine.exportWireviz(doc, gauges)
        // a cable of several sizes: the copy asks which to write it with
        if (copy.text == null && !copy.issues.some(i => i.code === 'mixed-gauge')) return say(copy.issues[0]?.message ?? 'The design could not be written as WireViz.')
        dialog({ kind: 'wireviz-copy', copy })
      } catch (err) { say(`Could not write the WireViz copy: ${message(err)}`) }
    })
  }

  /** The manufacturing drawing on sheets of paper: an SVG file for each, and one PDF of them all, as a ZIP. */
  const sheets = (paper: Paper) => attempt('Drawing the sheets…', async () => {
    if (!started('The drawing')) return
    const from = structuredClone(doc), got = await engine.sheets(from, { paper, releases }), made = await drawingFiles(from, got, paper)
    zipped(made.stem, made.files)
    say([`Drawing: ${got.length} ${paper} sheet${got.length === 1 ? '' : 's'}, each as an SVG file, and one PDF of them all. Not to scale: build from the dimensions.`,
      made.missing.length ? `The PDF prints the codes of letters it could not draw: ${made.missing.join(', ')}.` : '',
      made.draft ? 'A draft: every sheet is stamped NOT FOR MANUFACTURE. See Problems for what stands in the way.' : ''].filter(Boolean).join(' '))
  })
  /** The drawing saved as one SVG file, or its sheets opened in a new tab to print (or save as PDF). */
  const drawing = async (print: boolean) => {
    if (!started('The drawing')) return
    const tab = print ? window.open('', '_blank') : null      // opened now, while the click still allows it
    try {
      const sheets = print ? await engine.sheets(doc, { paper: 'A4', releases }) : [], svg = print ? '' : await engine.draw(doc, { releases })
      // the engine stamps a design that may not be made; such a drawing is a draft, and named so
      const draft = print ? isDraft(sheets) : svg.includes(STAMP)
      if (draft) say('A draft: the drawing is stamped NOT FOR MANUFACTURE. See Problems for what stands in the way.')
      if (!print) return download(`${projectStem(doc)}-drawing${draft ? '-draft' : ''}.svg`, svg, 'image/svg+xml')
      if (!tab) return say('The browser blocked the print window. Allow pop-ups for this page, or save the SVG instead.')
      tab.document.write(printPage(doc, sheets, 'A4'))
      tab.document.close()
      tab.focus()
      tab.print()
    } catch (err) {
      tab?.close()
      say(`Could not make the drawing: ${err instanceof Error ? err.message.split('\n').pop() : err}`)
    }
  }
  return { yaml, all, table, allCuts, askPackage, askPaper, package: makeIt, board, wireviz, sheets, drawing }
}
export type Saving = ReturnType<typeof saving>
