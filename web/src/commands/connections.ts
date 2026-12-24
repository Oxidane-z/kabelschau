import { type Count, ROLES, type Role, countOf, countText } from '../connections'
import { placeAll } from '../boards'
import { finishMade } from '../made'
import { asFile, normalize } from '../model/normalize'
import type { Lines } from '../model/operations.generated'
import type { Doc, Settled } from '../model/types'
import { type BoardGiven, BOARDS, boardsOf, full, library } from './board'
import { bare, refused } from './bridge'
import { args } from './check'
import { refuse } from './refuse'
import { CONTENT, bytesOf } from './content'
import { changesOf, count, done, some } from './done'
import type { Command, Context, Refusal, Schema } from './types'

// A list of the cables of a system, a line for each, and the boards it names. The engine reads it and says which
// lines are certain and why the others wait (src/kabelschau/taking.py). Those that are certain are made into cables where a
// call asks for it: the engine makes them (making.py), and made.ts and boards.ts say what they are and where they go.

export interface Given {
  text?: string; base64?: string; name?: string; delimiter?: string; heading?: number; columns?: Partial<Record<Role, number>>
  boards?: BoardGiven[]; ties?: Record<string, string | { device: string } | null>; insulation?: Record<string, number | null>; remove?: string[]
  settle?: Record<string, Settled | null>
}
/** What connections.take is told besides: what to make. */
export interface Taken extends Given { make?: boolean | string[]; colours?: boolean }
const { minItems: _, ...FILES } = BOARDS                       // none is right too: the design may have them all
const FILE_NAME = 'the name of its file, as sensor.kicad_pcb'
const PROPERTIES: Record<keyof Given, Schema> = {
  text: { type: 'string', description: 'the list as text: CSV with commas or semicolons, or cells copied from a spreadsheet. If neither text nor base64 is given, the list the design has is looked at again, with the boards and choices given now' },
  base64: { ...CONTENT.base64, description: 'instead: the bytes of the CSV file in base64, for one that is not in UTF-8' },
  name: { type: 'string', description: 'the file name of the list, as cables.csv. The design keeps it' },
  delimiter: { type: 'string', description: 'what stands between two cells: "," or ";" or a tab. Found out if not given' },
  heading: { type: 'integer', minimum: 0, description: 'the line with the headings, from 1; 0 for none. Found out if not given' },
  columns: { type: 'object', additionalProperties: false, description: 'which column has what, counted from 0: {"id": 0, "from_board": 1}. As the headings say if not given; a column that is not named is not read',
    properties: Object.fromEntries(ROLES.map(([role, , about]) => [role, { type: 'integer', minimum: 0, description: about }])) },
  boards: { ...FILES, description: 'the files of the boards, KiCad or Altium, each with its file name. One file may be several boards of the list. A board the design has needs no file again' },
  ties: { type: 'object', description: 'which file each board of the list is, by its name in the list: {"fc": "fc.kicad_pcb", "receiver": null}. A board not named here has no file, or is the one of that name in the design; the answer names a file with the same name in "proposed", and does not take it by itself',
    additionalProperties: { description: `${FILE_NAME}; a board of the design as {"device": id}; or null for a board without a file`, anyOf: [{ type: 'string', description: FILE_NAME }, { type: 'null', description: 'no file' },
      { type: 'object', additionalProperties: false, description: 'a board of the design', required: ['device'], properties: { device: { type: 'string', description: 'its id, as devices in design.get has it' } } }] } },
  insulation: { type: 'object', description: 'the diameter over the insulation in mm for every wire of a size, where a line does not give its own: {"28 AWG": 0.95}. null forgets it. Measured or from the data sheet of the wire',
    additionalProperties: { description: 'in mm', anyOf: [{ type: 'number', exclusiveMinimum: 0, description: 'in mm' }, { type: 'null', description: 'forget it' }] } },
  remove: { type: 'array', items: { type: 'string' }, description: 'the ids of lines to take out that the list no longer has. A line something was made of stays' },
  settle: { type: 'object', description: 'what a person decided of a line that waits, by its id: {"K08": {"pins": "1-1, 2-3", "from": "jst-zh-03"}}. It goes before the list and the names of the nets, and is kept with the line until the list gives it other ends or pins. null forgets it',
    additionalProperties: { description: 'all that is settled of the line; what is left out is settled no more', anyOf: [{ type: 'null', description: 'forget it' }, { type: 'object', additionalProperties: false, description: 'any of these', properties: {
      pins: { type: 'string', description: 'which pins go together: "straight", or pairs as "1-4, 2-3", the pin of the board it comes from first' },
      from: { type: 'string', description: 'the id of the connector model that plugs into the board it comes from: one of "housings" there, or any other of the library with that many pins' },
      to: { type: 'string', description: 'the same at the other end' } } }] } },
}
const MAKE: Record<Exclude<keyof Taken, keyof Given>, Schema> = {
  make: { description: 'true to make every line that is certain into a cable, or the ids of those to make. None is made if not given', anyOf: [{ type: 'boolean', description: 'true: every line that is certain' }, { type: 'array', items: { type: 'string' }, description: 'the ids of lines that are certain' }] },
  colours: { type: 'boolean', description: 'true to give the wires that are made a colour: the usual one of the connector\'s pins, black for a ground, red for a supply, and the others in turn. A list does not say any' },
}
const LIST = 'The list has a line for each cable: its id, the board and connector it comes from, the board and connector it goes to, and any of kind (loose, twisted, coax, finished), wire size, length, insulation, type, pins and note. '
  + 'Headings are known in English and German. A size or length needs its unit, in the heading or in the cell. '

/** What the engine says of the list, or why it cannot be read: `details` then has the columns that were found. */
async function look(ctx: Context, action: 'read' | 'take', { text, base64, boards, ...list }: Omit<Taken, 'colours'>): Promise<Lines | Refusal> {
  const engine = ctx.engine!, bytes = text === undefined && base64 === undefined ? undefined : bytesOf({ text, base64 })
  if (bytes && 'ok' in bytes) return bytes
  const given = await boardsOf(engine, boards ?? [])
  if ('ok' in given) return given
  const doc = action === 'take' ? asFile(ctx.doc) : bare(engine, ctx.doc)              // a design that comes back needs all it has
  const got = await engine.task<Lines>('connections', { action, doc, boards: given, styles: library(ctx), list: { ...list, ...(list.make && ctx.doc.last && { last: ctx.doc.last }) } }, bytes)
  return got.issues.some(i => i.level === 'error') ? { ...refused(got.issues, 'The list could not be read.'), details: { list: got.list, boards: got.boards } } : got
}

const read: Command<Given, Omit<Lines, 'document' | 'format' | 'made'> & { count: Count }> = {
  id: 'connections.read', title: 'Read a list of connections', kind: 'engine',
  args: args<Given>(`Reads a list of the cables of a system and says what connections.take would do with it, and changes nothing. ${LIST}`
    + 'value.lines has each line with its state: certain (all that is needed to make it is known), waits, or made. "reasons" are all that is open on a line that waits, each with a code and in words: '
    + 'bad-line (a cell that cannot be used), no-board, no-connector, not-fitted, names-open (the nets do not say which pins go together), pin-taken, no-housing, several-housings, kind-differs, no-terminal, insulation-missing. '
    + '"wires" are the pins it would join, "left" the nets no wire takes, "not_given" what the list leaves out: that is never filled in. "ends" have the pins of both connectors and the connector models that mate them: with these a person can settle names-open, pin-taken, no-housing and several-housings, in "settle". value.boards says for each board of the list which file it is, and in "proposed" a file of the same name. '
    + 'value.sizes are the wire sizes whose insulation is asked for. Refused if it cannot be read as a list; "list" in the details then has its columns. '
    + 'For example {"text": "ID;From board;From connector;To board;To connector;Gauge (AWG);Length (mm)\\nK01;fc;J1;sensor-A;J1;28;350", "boards": [{"name": "fc.kicad_pcb", "text": "(kicad_pcb …)"}, {"name": "sensor.kicad_pcb", "text": "(kicad_pcb …)"}], "ties": {"fc": "fc.kicad_pcb", "sensor-A": "sensor.kicad_pcb"}, "insulation": {"28 AWG": 0.95}}.',
  PROPERTIES),
  run: async (ctx, given) => {
    const got = await look(ctx, 'read', given)
    if ('ok' in got) return got
    const { document: _, format: _f, made: _m, ...value } = got
    return { ok: true, value: { count: countOf(got), ...value } }
  },
}

/** What was made of a line. */
export interface MadeLine { id: string; connectors: string[]; runs: string[]; wires: string[] }
const madeOf = (doc: Doc, ids: string[]): MadeLine[] => (doc.connections?.rows ?? []).flatMap(({ id = '', made }) => (made && ids.includes(id)
  ? [{ id, connectors: made.ends.map(e => e.connector), runs: made.runs, wires: made.wires.map(w => w.id) }] : []))
/** The design the engine answered, with what it made drawn and finished: its new connector models have their pictures. */
async function finished(ctx: Context, got: Lines, colours: boolean): Promise<Doc | Refusal> {
  if (!got.made.length) return normalize(got.document)
  const raw = got.document as { styles?: { id: string }[] }, own = new Set(ctx.doc.styles.map(s => s.id))
  const styles = await Promise.all((raw.styles ?? []).map(async s => (own.has(s.id) ? s : await full(ctx, s.id) ?? s)))
  const r = finishMade(placeAll({ ...raw, styles } as Parameters<typeof placeAll>[0], ctx.doc), got.made, colours)
  return r.ok ? r.doc : refuse(r.code, r.message)
}

const take: Command<Taken, { made: MadeLine[]; certain: string[]; waits: string[]; gone: string[]; boards: Lines['boards'] }> = {
  id: 'connections.take', title: 'Take a list of connections', kind: 'engine',
  args: args<Taken>(`Takes a list of the cables of a system into the design, and records each board it names with all its connectors and their nets. ${LIST}`
    + 'With "make", the lines that are certain are made into cables in the same step: a connector for each board connector that has none yet, a run of the length in the list, and its wires, twisted, as a coax or as a finished cable where the list says so. A line that waits is made once what it waits for is given, in a later call; the list need not be given again. '
    + 'Read the same list again when it has changed: a line is known by its id and brought up to date, and one the list no longer has stays, named in "gone", until it is in "remove". A board the design has stays as it is, and a difference is said: board.update takes it. '
    + 'connections.read, with the same arguments, says beforehand what each line is, and has an example. value has in "made" what this call made, and the ids of the lines that are still certain, that wait, and that are gone from the list.', { ...PROPERTIES, ...MAKE }),
  run: async (ctx, { colours = false, ...given }) => {
    const got = await look(ctx, 'take', given)
    if ('ok' in got) return got
    const next = await finished(ctx, got, colours), ids = (state: string) => got.lines.filter(l => l.state === state).map(l => l.id)
    if ('ok' in next) return next
    const made = madeOf(next, got.made), wires = made.reduce((n, m) => n + m.wires.length, 0)
    const value = { made, certain: ids('certain'), waits: ids('waits'), gone: got.gone, boards: got.boards }, differ = got.boards.filter(b => b.state === 'differs')
    const now = countText(countOf(got))
    const more = [made.length > 0 && `Made ${some(got.made)}: ${count(made.length, 'cable')} with ${count(wires, 'wire')}.`, got.gone.length > 0 && `${count(got.gone.length, 'line')} ${got.gone.length > 1 ? 'are' : 'is'} no longer in the list and ${got.gone.length > 1 ? 'stay until they are' : 'stays until it is'} taken out: ${some(got.gone)}.`,
      ...differ.map(b => b.message), ...got.issues.map(i => i.message)]
    if (!Object.keys(changesOf(ctx.doc, next)).length) return { ok: true, value, notes: [`The list changes nothing. ${now}`, ...more].filter((n): n is string => !!n) }
    return done(ctx.doc, next, { value, notes: [now, ...more] })
  },
}

export const connections = { 'connections.read': read, 'connections.take': take }
