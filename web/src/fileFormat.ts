// Which format a file is, decided from its content before anything reads it as a design.
// The same check as src/kabelschau/file_format.py, tested on the same files
// (tests/fixtures/formats): keep the two in step, messages included. A file that is not text
// (isCompound) is an Altium document, if it is one: which one, only the engine says.
//
// 'supported' files open as they always have. 'unsupported' ones are recognised and refused with
// a message saying so, rather than opened as an empty harness. 'refused' covers empty, broken,
// unrecognised and ambiguous files. The file name is never consulted.
import { parse, typed } from './yamlRead'

export type FileFormat = 'kabelschau-5' | 'kabelschau-4' | 'kabelschau-3' | 'kabelschau-2' | 'kabelschau-1' | 'wireviz' | 'kicad-pcb' | 'kicad-netlist' | 'kicad-sch'
  | 'altium-pcb' | 'altium-sch' | 'altium-wiring' | 'altium-library' | 'altium-text'
/** The same shape as the engine's issues: `where` names the section or field. */
export interface FormatIssue { level: 'error' | 'warning'; code: string; where: string; message: string }
export interface Detection {
  format: FileFormat | null
  status: 'supported' | 'unsupported' | 'refused'
  label: string
  issues: FormatIssue[]
  /** the parsed YAML, only when the file can be opened */
  data?: unknown
}

const FORMAT_VERSION = 2
const BOARD_FORMAT_VERSION = 3                 // format 2 with devices and bindings
const END_FORMAT_VERSION = 4                   // format 3 with the ends of a cable's shield
const FINISHED_FORMAT_VERSION = 5              // format 4 with cables bought finished
const VERSIONS: Record<number, FileFormat> = { [FORMAT_VERSION]: 'kabelschau-2', [BOARD_FORMAT_VERSION]: 'kabelschau-3', [END_FORMAT_VERSION]: 'kabelschau-4',
  [FINISHED_FORMAT_VERSION]: 'kabelschau-5' }
export const LABELS: Record<FileFormat | 'null', string> = {
  'kabelschau-5': 'a Kabelschau design (format 5)',
  'kabelschau-4': 'a Kabelschau design (format 4)',
  'kabelschau-3': 'a Kabelschau design with boards (format 3)',
  'kabelschau-2': 'a Kabelschau design (format 2)',
  'kabelschau-1': 'a Kabelschau cable list (format 1)',
  wireviz: 'a WireViz harness',
  'kicad-pcb': 'a KiCad board',
  'kicad-netlist': 'a KiCad netlist',
  'kicad-sch': 'a KiCad schematic',
  'altium-pcb': 'an Altium board',
  'altium-sch': 'an Altium schematic',
  'altium-wiring': 'an Altium harness wiring diagram',
  'altium-library': 'an Altium library',
  'altium-text': 'an Altium document saved as text',
  null: 'an unrecognized file',
}
/** What the editor opens: designs, cable lists (converted), WireViz files and Altium wiring diagrams (imported) and boards (read). */
export const SUPPORTED: FileFormat[] = ['kabelschau-5', 'kabelschau-4', 'kabelschau-3', 'kabelschau-2', 'kabelschau-1', 'wireviz', 'kicad-pcb', 'kicad-netlist', 'altium-pcb', 'altium-wiring']
const NAMES: Record<string, string> = { 'kabelschau-5': 'Kabelschau format 5', 'kabelschau-4': 'Kabelschau format 4', 'kabelschau-3': 'Kabelschau format 3', 'kabelschau-2': 'Kabelschau format 2', 'kabelschau-1': 'Kabelschau format 1', wireviz: 'WireViz' }
const UNSUPPORTED: Record<string, string> = {
  'kicad-sch': "Recognized as a KiCad schematic. Kabelschau reads a board's netlist: export it from KiCad (File > Export > Netlist, KiCad format), or open the board (.kicad_pcb).",
  'altium-sch': 'Recognized as an Altium schematic. Open the board (.PcbDoc) instead: it has every connector with the nets on its pins.',
  'altium-text': "Recognized as an Altium document saved as text. Save it in Altium's own format (File > Save As, PCB Binary Files) and open that .PcbDoc.",
}
/** Designs Kabelschau opens as they are (format 3 is format 2 with the boards it connects, and
 *  formats 4 and 5 add what an older Kabelschau would drop: see formatOf in doc.ts). */
export const NATIVE: FileFormat[] = ['kabelschau-2', 'kabelschau-3', 'kabelschau-4', 'kabelschau-5']
const ROOTS: Record<string, FileFormat> = { kicad_pcb: 'kicad-pcb', kicad_sch: 'kicad-sch' }
const ALTIUM_TEXT = /^\|(?:RECORD=Board\||HEADER=(?:Protel for Windows|Altium Designer) - )/i
const TOKEN = /"(?:[^"\\]|\\[\s\S])*"|[()]|[^\s()"]+|"/g

const issue = (code: string, message: string, where = '', level: FormatIssue['level'] = 'error'): FormatIssue =>
  ({ level, code, where, message })

function result(format: FileFormat | null, issues: FormatIssue[], data?: unknown): Detection {
  const label = LABELS[format ?? 'null']
  if (format && SUPPORTED.includes(format) && !issues.some(i => i.level === 'error'))
    return { format, status: 'supported', label, issues, ...(/^(kicad|altium)/.test(format) ? {} : { data }) }
  if (format && !issues.length)
    return { format, status: 'unsupported', label, issues: [issue('unsupported-format', UNSUPPORTED[format] ?? `Recognized as ${label}, which Kabelschau cannot open yet.`)] }
  return { format, status: 'refused', label, issues }
}

/** 2, 3, 4 and 5. */
const spoken = (n: number[]) => n.length < 3 ? n.join(' and ') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`

const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date)

/** Whether a file is an OLE compound file, as Altium's documents are, and so not text. */
export const isCompound = (file: Uint8Array) => [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((b, i) => file[i] === b)

/** The format of a file's text (a leading byte order mark is ignored). */
export function detectText(text: string): Detection {
  if (text.startsWith('\uFEFF')) text = text.slice(1)
  if (ALTIUM_TEXT.test(text)) return result('altium-text', [])
  if (/^\s*\(/.test(text)) return detectSexpr(text)
  let raw: unknown
  try { raw = parse(text) }
  catch (e) {
    const err = e as { reason?: string; mark?: { line: number; column: number }; message?: string }
    const reason = err.mark && err.reason ? `${err.reason} (line ${err.mark.line + 1}, column ${err.mark.column + 1})`
      : String(err.message ?? e).split('\n')[0]
    return result(null, [issue('parse-error', `Not valid YAML: ${reason}`)])
  }
  const found = detectData(typed(raw, 'design'))
  if (found.status === 'supported' && !NATIVE.includes(found.format!))
    found.data = typed(raw, found.format === 'kabelschau-1' ? 'cables-v1' : 'any')
  return found
}

/** The data says it is a design of a later format than this editor reads. */
export const isLater = (data: unknown): boolean => {
  const v = isMap(data) ? data.kabelschau : null
  return (typeof v === 'number' || typeof v === 'string') && Number(v) > Math.max(...Object.keys(VERSIONS).map(Number))
}

const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length

/** Read the root and the names of its children, checking that the brackets balance. */
function detectSexpr(text: string): Detection {
  let depth = 0, root: string | null = null, head = false, closed = false, error = ''
  const children = new Set<string>()
  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0]
    if (closed) { error = `there is text after the closing parenthesis (line ${lineAt(text, m.index)})`; break }
    if (tok === '(') { depth++; head = true }
    else if (tok === ')') {
      depth--; head = false
      if (depth < 0) { error = `a ')' closes nothing (line ${lineAt(text, m.index)})`; break }
      closed = depth === 0
    }
    else if (tok === '"') { error = `a string is never closed (line ${lineAt(text, m.index)})`; break }
    else {
      if (head && depth === 1 && root === null && !tok.startsWith('"')) root = tok
      else if (head && depth === 2) children.add(tok)
      head = false
    }
  }
  if (!error && depth > 0) error = 'the file ends before its closing parenthesis'
  const netlist = root === 'export' && ['version', 'components', 'nets'].every(k => children.has(k))
  const format = netlist ? 'kicad-netlist' : (root !== null && Object.hasOwn(ROOTS, root) ? ROOTS[root] : null)
  if (error) return result(format, [issue('parse-error', `The S-expression is incomplete: ${error}.`)])
  if (format) return result(format, [])
  const message = root === 'export' ? "An S-expression with root 'export' but without a KiCad netlist's version, components and nets."
    : root ? `An S-expression with root '${root}', which is not a format Kabelschau reads.`
    : 'An S-expression without a root name.'
  return result(null, [issue('unknown-structure', message)])
}

function endpointCable(c: unknown): boolean {
  if (!isMap(c)) return false
  const ends = [c.from, c.to]
  return ends.some(isMap) && ends.every(e => e == null || isMap(e))
}

/** The format of a YAML file already read (yamlRead.load: the same values as in Python). */
export function detectData(data: unknown): Detection {
  if (data == null) return result(null, [issue('empty-file', 'The file is empty.')])
  if (!isMap(data)) return result(null, [issue('unknown-structure', `The top level is ${Array.isArray(data) ? 'a list' : 'a single value'}, not a mapping of sections.`)])
  if (!Object.keys(data).length) return result(null, [issue('empty-file', 'The file has no sections.')])

  const key = 'kabelschau' in data ? 'kabelschau' : 'kabelplot' in data ? 'kabelplot' : null
  let version: number | null = null
  if (key !== null) {
    const v = data[key]
    const known = Object.keys(VERSIONS).map(Number).sort((a, b) => a - b)
    version = known.find(n => v === n || v === String(n)) ?? null
    if (version === null)
      return result(null, [issue('unknown-version', `'${key}: ${String(JSON.stringify(v)).replace(/^"|"$/g, '')}' is not a version this Kabelschau reads (it reads ${spoken(known)}).`, key)])
  }

  const matches: [FileFormat, string[]][] = []          // a format, and the sections that say so
  if (key !== null) matches.push([VERSIONS[version!], [key]])
  else if (isMap(data.topology)) matches.push(['kabelschau-2', ['topology']])
  else if (Array.isArray(data.connectors) && Array.isArray(data.wires)) matches.push(['kabelschau-2', ['connectors', 'wires']])
  const cables = data.cables
  if (Array.isArray(cables) && cables.length && cables.every(endpointCable)) matches.push(['kabelschau-1', ['cables']])
  let partialWireviz = false
  // a design may keep the list it is made from under this name (docs/harnesses-from-a-list.md): a mapping, where WireViz has a list
  const ours = matches.some(([f]) => NATIVE.includes(f)) && (data.connections == null || isMap(data.connections))
  if ('connections' in data && !ours) {
    const maps = (['connectors', 'cables'] as const).filter(k => isMap(data[k]))
    const whole = Array.isArray(data.connections) && maps.length > 0
      && (['connectors', 'cables'] as const).every(k => !(k in data) || maps.includes(k))
    matches.push(['wireviz', ['connections', ...(whole ? maps : [])]])
    partialWireviz = !whole
  }

  if (matches.length > 1) {
    const what = matches.map(([f, keys]) => `${NAMES[f]} (${keys.join(', ')})`).join(', ')
    return result(null, [issue('format-conflict', `It matches more than one format: ${what}.`, matches.flatMap(([, keys]) => keys).join(', '))])
  }
  if (partialWireviz)
    return result(null, [issue('unknown-structure', "It has a WireViz 'connections' list, but its 'connectors' and 'cables' are not WireViz mappings.", 'connections')])
  if (!matches.length) {
    const found = Object.keys(data).sort().slice(0, 8).join(', ')
    return result(null, [issue('unknown-structure', `No known format has these sections (${found}). Kabelschau opens format 2 designs and format 1 cable lists.`)])
  }
  const format = matches[0][0]
  const issues = format === 'kabelschau-2' && key === null
    ? [issue('format-version', "No 'kabelschau: 2' line at the top; read as a format 2 design.", '', 'warning')] : []
  return result(format, issues, data)
}
