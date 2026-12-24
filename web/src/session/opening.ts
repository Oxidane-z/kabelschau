import type { useEngine } from '../engine'
import { type Detection, detectText, isCompound } from '../fileFormat'
import { type ImportRow as Row, altiumRow } from '../model/answers'
import { normalize } from '../model/normalize'
import { type Doc, emptyDoc } from '../model/types'
import { MANIFEST, sha256, verifyPackage } from '../package'
import { BUILTIN, refreshBuiltins } from '../shelf'
import type { useDocStore } from '../store'
import { zip } from '../zip'
import type { Dialog } from './dialogs'
import { type Notices, message } from './notices'
import type { Run } from './run'

interface Uses {
  store: ReturnType<typeof useDocStore>; run: Run; engine: ReturnType<typeof useEngine>; notices: Notices
  dialog: (d: Dialog) => void
  /** a design took the place of the empty one: nothing is selected, and all of it is in view */ opened: () => void
  /** the list of harnesses, where several came */ list: () => void
}

/** The kinds of file that are shown to choose from. A schematic cannot be read, and is shown all the same: what is
 *  said of it then is which file to take instead. */
export const BOARD_FILES = '.kicad_pcb,.net,.PcbDoc,.kicad_sch,.SchDoc', DESIGN_FILES = '.yaml,.yml,.zip,.WirDoc'
/** Asks for files by the page's one field for them, showing only these kinds. What is in a file decides, not this. */
export function chooseFiles(field: HTMLInputElement | null, kinds: string) {
  const all = field?.getAttribute('accept') ?? ''
  field?.setAttribute('accept', kinds)
  field?.click()
  field?.setAttribute('accept', all)                         // the browser's window keeps what it was opened with
}

/** A manufacturing package, or null if these files are not one: a ZIP, or every file of one unpacked. */
async function packageOf(files: File[]): Promise<Uint8Array | null> {
  if (files.some(f => f.name === MANIFEST))
    return zip(await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))))
  if (files.length !== 1) return null
  const head = new Uint8Array(await files[0].slice(0, 4).arrayBuffer())
  return head[0] === 0x50 && head[1] === 0x4b ? new Uint8Array(await files[0].arrayBuffer()) : null
}

/** Everything that brings a design in: files, packages, and the networks of an assembly. */
export function opening({ store, run, engine, notices: { say, attempt }, dialog, opened, list }: Uses) {
  /** A design from outside: it takes the place of an empty harness, and otherwise joins the list.
   *  Which harness is open is read when it arrives, not when it was asked for. */
  const openDoc = (next: Doc) => { if (store.place(next)) opened() }
  const openDocs = (docs: Doc[]) => {
    try {
      if (docs.length === 1) openDoc(docs[0])
      else if (docs.length) store.addBatch(docs)
      if (docs.some(d => d.assembly || d.topology.segments.some(s => s.network))) list()
    } catch (e) { say(message(e)) }
  }

  /** A design from a file whose content the format check accepted. */
  const prepare = async (found: Pick<Detection, 'data' | 'format'>, fileName: string): Promise<Doc> => {
    let raw = found.data as Partial<Doc>
    if (found.format === 'kabelschau-1') {
      // A v1 file normally keeps its connector library alongside it. Supply
      // the catalogue's pin counts when only the cable list was selected.
      const styles = [...BUILTIN.map(({ id, pincount }) => ({ id, pincount })), ...(raw.styles ?? [])]
      raw = await engine.task<Doc>('convert', { source: { ...raw, styles }, name: raw.name || fileName.replace(/\.ya?ml$/i, '') })
    }
    // Resolve catalogue pictures before layout. Their dimensions and exit sides
    // can differ from the plain housings in a converted cable list.
    const updated = Array.isArray(raw?.styles)
      ? await refreshBuiltins({ ...emptyDoc(), styles: raw.styles.filter(s => s?.id) }).catch(() => null)
      : null
    return normalize(updated ? { ...raw, styles: raw.styles!.map(s => updated.styles.find(u => u.id === s?.id) ?? s) } : raw)
  }

  /** An earlier design to compare with: a design file, or the design in a package that is as it was made. */
  const earlier = async (file: File): Promise<Doc> => {
    const packed = await packageOf([file])
    if (packed) {
      const { problems, doc } = await verifyPackage(packed)
      if (problems.length || !doc) throw new Error(`${file.name} is not a package as it was made. ${problems.join(' ')}`)
      return prepare({ data: doc, format: null }, file.name)
    }
    const found = detectText(await file.text())
    if (found.status !== 'supported' || !found.format?.startsWith('kabelschau')) throw new Error(`${file.name} is not a Kabelschau design (${found.label}).`)
    return prepare(found, file.name)
  }

  /** What one file holds: recognised by its content first, then read. A WireViz file is read by the engine, with
   *  PyYAML as WireViz reads it, into a design and what was left out or refused. Nothing in a file is fetched or run. */
  const read = async (f: File): Promise<Row> => {
    let row: Row, text: string
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      // not text: the engine says which Altium document, and reads it
      if (isCompound(bytes)) return altiumRow(f.name, await engine.task('kicad', { action: 'read', name: f.name }, bytes))
      text = new TextDecoder().decode(bytes)
      row = { name: f.name, detection: detectText(text) }
    } catch (err) {
      return { name: f.name, detection: { format: null, status: 'refused', label: 'an unreadable file', issues: [] }, error: message(err) }
    }
    if (row.detection.status !== 'supported') return row
    try {
      if (row.detection.format === 'wireviz') {
        const imported = await engine.task<NonNullable<Row['imported']>>('import-wireviz', { text, name: f.name.replace(/\.ya?ml$/i, '') })
        return { ...row, imported, ...(imported.document ? { doc: normalize(imported.document) } : {}) }
      }
      if (row.detection.format === 'kicad-pcb' || row.detection.format === 'kicad-netlist')
        return { ...row, board: await engine.task<NonNullable<Row['board']>>('kicad', { action: 'read', text, name: f.name }) }
      return { ...row, doc: await prepare(row.detection, f.name) }
    } catch (err) { return { ...row, error: message(err) } }
  }

  /** One design that can be opened opens at once. Anything else, and every WireViz file and Altium wiring diagram,
   *  is listed file by file with what it holds, and nothing is opened until that list is confirmed. */
  const files = async (chosen: File[]) => {
    const rows: Row[] = []
    let shown = false
    await attempt('Opening designs…', async () => {
      const packed = await packageOf(chosen).catch(() => null)      // one that cannot be read says so below
      if (packed) {
        shown = true
        const { problems, manifest, doc } = await verifyPackage(packed)
        const name = chosen.length === 1 ? chosen[0].name : `${chosen.length} files`
        dialog({ kind: 'package-check', checked: { name, sha256: await sha256(packed), problems, manifest, doc, readable: !!doc } })
      } else for (const f of chosen) rows.push(await read(f))
    })
    if (shown) return
    if (rows.length === 1 && rows[0].doc && !rows[0].imported) openDocs([rows[0].doc])
    else if (rows.length) dialog({ kind: 'import-report', rows })
  }

  const networkCount = new Set(store.doc.topology.segments.map(s => s.network).filter(Boolean)).size
  /** The networks of the design: how they sum up, or each as a harness of its own. */
  const networks = {
    /** what can be done with them, as a menu says it: '' for nothing */
    action: store.doc.assembly ? 'Assembly summary' : networkCount > 1 ? `Split into ${networkCount} networks` : '',
    run: () => attempt(store.doc.assembly ? 'Checking all networks…' : 'Creating independent projects…', store.doc.assembly ? sum : split),
  }
  /** `attempt` says what goes wrong. */
  const sure = <T,>(r: { ok: true; value?: T; notes?: string[] } | { ok: false; message: string }) => { if (!r.ok) throw new Error(r.message); return r }
  const sum = async () => dialog({ kind: 'summary', summary: sure(await run('project.summary', {}, { quiet: true })).value! })
  const split = async () => { const { notes } = sure(await run('project.split', {}, { quiet: true })); list(); say(notes!.join(' ')) }

  /** A design that comes with the editor. */
  const demo = async () => { if ((await run('project.example', { example: 'demo' })).ok) opened() }
  const move = () => attempt('Opening MOVE-IIIa…', async () => {
    const r = await run('project.example', { example: 'move-iiia' }, { quiet: true })
    if (!r.ok) throw new Error(`Could not open MOVE-IIIa: ${r.message}`)
    opened(); list()
  })
  return { files, openDocs, opened, prepare, earlier, networks, demo, move }
}
export type Opening = ReturnType<typeof opening>
