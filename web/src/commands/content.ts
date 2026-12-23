import { type Detection, NATIVE, detectData, detectText, isCompound } from '../fileFormat'
import { emptyDoc, type Doc, type Style } from '../model/types'
import { normalize } from '../model/normalize'
import type { sameDesign } from '../boards'
import { type Manifest, verifyPackage } from '../package'
import { BUILTIN, refreshBuiltins } from '../shelf'
import { type EngineIssue, noEngine } from './bridge'
import { refuse } from './refuse'
import type { Engine, Refusal, Schema } from './types'

// The content of files, as arguments and answers have it: a text as it is, any other file as base64. A file is
// data. It is read into a design or a board, and nothing in it is run, fetched or taken as a command.

export type Board = Parameters<typeof sameDesign>[1]
export interface Content { text?: string; base64?: string; name?: string }

export const CONTENT: Record<keyof Content, Schema> = {
  text: { type: 'string', description: 'what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)' },
  base64: { type: 'string', description: 'the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too' },
  name: { type: 'string', description: 'its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by' },
}

export function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

/** The bytes given, or why they cannot be had: one of `text` and `base64` has to be there. */
export function bytesOf(c: Content, where = ''): Uint8Array | Refusal {
  const at = (key: string) => (where ? `${where}.${key}` : key)
  if ((c.text === undefined) === (c.base64 === undefined)) return refuse('bad-arguments', `Give the content of the file as ${at('text')} or as ${at('base64')}, one of them.`, at('text'))
  if (c.text !== undefined) return new TextEncoder().encode(c.text)
  try { return Uint8Array.from(atob(c.base64!), x => x.charCodeAt(0)) } catch { return refuse('bad-arguments', `${at('base64')} is not base64.`, at('base64')) }
}

/** What a file was read as: a design or a board, and what the reader said of it. */
export interface Read {
  format: string; label: string; name: string; design?: Doc; board?: Board
  /** the engine's, or the format check's: for a design of another program, what opening it leaves out or changes */ issues: EngineIssue[]
  /** of a design from another program */ foreign?: boolean
  /** of a manufacturing package */ manifest?: Manifest; problems?: string[]
}

const stem = (name: string) => name.replace(/\.[A-Za-z0-9_]+$/, '')
const cannot = (found: Pick<Detection, 'label' | 'issues' | 'format'>, name: string) =>
  refuse(found.issues[0]?.code ?? 'not-readable', `${name} is ${found.label} and cannot be opened. ${found.issues.map(i => i.message).join(' ')}`, name, { format: found.format, issues: found.issues })

/** A design as its file has it, made into one the editor works with. The built-in models in it are brought up to date. */
async function design(found: Pick<Detection, 'format' | 'data'>, name?: string, engine?: Engine): Promise<Doc | Refusal> {
  let raw = found.data as Partial<Doc>
  if (found.format === 'kabelschau-1') {
    if (!engine) return noEngine('Reading a cable list (format 1)')
    const styles = [...BUILTIN.map(({ id, pincount }) => ({ id, pincount })), ...(raw.styles ?? [])]       // its library is another file
    raw = await engine.task<Doc>('convert', { source: { ...raw, styles }, name: raw.name || (name ? stem(name) : 'Untitled harness') })
  }
  const fresh = Array.isArray(raw.styles) ? await refreshBuiltins({ ...emptyDoc(), styles: raw.styles.filter(s => s?.id) }).catch(() => null) : null
  return normalize(fresh ? { ...raw, styles: raw.styles!.map(s => fresh.styles.find((f: Style) => f.id === s?.id) ?? s) } : raw)
}

/** Reads one file by what is in it: a design, a board, or why it is neither. */
export async function readContent(c: Content, engine?: Engine, where = ''): Promise<Read | Refusal> {
  const bytes = bytesOf(c, where), name = c.name || 'the file'
  if ('ok' in bytes) return bytes
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && c.text === undefined) {
    const { problems, manifest, doc } = await verifyPackage(bytes)
    if (!manifest) return refuse('not-readable', `${name} is a ZIP file, and no manufacturing package. ${problems.join(' ')}`, name)
    const made = doc && await design({ format: 'kabelschau-2', data: doc }, c.name)
    return { format: 'package', label: 'a manufacturing package', name, ...(made && !('ok' in made) ? { design: made } : {}), issues: [], manifest, problems }
  }
  if (isCompound(bytes)) {                                       // the engine says which Altium document, and reads it
    if (!engine) return noEngine('Reading an Altium file')
    const { detection, document, board, issues = [] } = await engine.task<{ detection: Detection; document?: unknown; board?: Board | null; issues?: EngineIssue[] }>('kicad', { action: 'read', name: c.name || 'board' }, bytes)
    if (detection.status !== 'supported') return cannot(detection, name)
    if (!document && !board) return cannot({ ...detection, issues: issues as Detection['issues'] }, name)
    return { format: detection.format!, label: detection.label, name, issues, ...(board ? { board } : { design: normalize(document), foreign: true }) }
  }
  const text = c.text ?? new TextDecoder().decode(bytes), found = detectText(text), format = found.format!
  if (found.status !== 'supported') return cannot(found, name)
  const as = { format, label: found.label, name }
  if (format === 'wireviz') {
    if (!engine) return noEngine('Reading a WireViz file')
    const { document, issues } = await engine.task<{ document: unknown | null; issues: EngineIssue[] }>('import-wireviz', { text, name: stem(c.name || 'Untitled harness') })
    return document ? { ...as, design: normalize(document), issues, foreign: true } : cannot({ ...found, issues: issues.filter(i => i.level === 'error') as Detection['issues'] }, name)
  }
  if (format === 'kicad-pcb' || format === 'kicad-netlist') {
    if (!engine) return noEngine('Reading a KiCad file')
    const { board, issues } = await engine.task<{ board: Board | null; issues: EngineIssue[] }>('kicad', { action: 'read', text, name: c.name || 'board' })
    return board ? { ...as, board, issues } : cannot({ ...found, issues: issues as Detection['issues'] }, name)
  }
  const made = await design(found, c.name, engine)
  return 'ok' in made ? made : { ...as, design: made, issues: found.issues as EngineIssue[] }
}

/** A design given as data, as `file.read` and `design.get` answer it. */
export async function readDesign(raw: unknown): Promise<Read | Refusal> {
  const found = detectData(raw), name = 'the design'
  if (found.status !== 'supported' || !NATIVE.includes(found.format!)) return found.status === 'supported'
    ? refuse('bad-arguments', `design is ${found.label}, not a Kabelschau design. Give the file itself, as text.`, 'design') : { ...cannot(found, name), where: 'design' }
  return { format: found.format!, label: found.label, name, design: await design(found) as Doc, issues: [] }
}
