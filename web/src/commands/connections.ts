import { type Count, ROLES, type Role, countOf, countText } from '../connections'
import { asFile, normalize } from '../model/normalize'
import type { Lines } from '../model/operations.generated'
import { type BoardGiven, BOARDS, boardsOf, library } from './board'
import { bare, refused } from './bridge'
import { args } from './check'
import { CONTENT, bytesOf } from './content'
import { changesOf, count, done, some } from './done'
import type { Command, Context, Refusal, Schema } from './types'

// A list of the cables of a system, a line for each, and the boards it names. The engine reads it and says which
// lines are certain and why the others wait (src/kabelschau/taking.py). No cable is made of it here.

export interface Given {
  text?: string; base64?: string; name?: string; delimiter?: string; heading?: number; columns?: Partial<Record<Role, number>>
  boards?: BoardGiven[]; ties?: Record<string, string | { device: string } | null>; insulation?: Record<string, number | null>; remove?: string[]
}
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
}
const LIST = 'The list has a line for each cable: its id, the board and connector it comes from, the board and connector it goes to, and any of kind (loose, twisted, coax, finished), wire size, length, insulation, type, pins and note. '
  + 'Headings are known in English and German. A size or length needs its unit, in the heading or in the cell. '

/** What the engine says of the list, or why it cannot be read: `details` then has the columns that were found. */
async function look(ctx: Context, action: 'read' | 'take', { text, base64, boards, ...list }: Given): Promise<Lines | Refusal> {
  const engine = ctx.engine!, bytes = text === undefined && base64 === undefined ? undefined : bytesOf({ text, base64 })
  if (bytes && 'ok' in bytes) return bytes
  const given = await boardsOf(engine, boards ?? [])
  if ('ok' in given) return given
  const doc = action === 'take' ? asFile(ctx.doc) : bare(engine, ctx.doc)              // a design that comes back needs all it has
  const got = await engine.task<Lines>('connections', { action, doc, boards: given, styles: library(ctx), list }, bytes)
  return got.issues.some(i => i.level === 'error') ? { ...refused(got.issues, 'The list could not be read.'), details: { list: got.list, boards: got.boards } } : got
}

const read: Command<Given, Omit<Lines, 'document' | 'format'> & { count: Count }> = {
  id: 'connections.read', title: 'Read a list of connections', kind: 'engine',
  args: args<Given>(`Reads a list of the cables of a system and says what connections.take would do with it, and changes nothing. ${LIST}`
    + 'value.lines has each line with its state: certain (all that is needed to make it is known), waits, or made. "reasons" are all that is open on a line that waits, each with a code and in words: '
    + 'bad-line (a cell that cannot be used), no-board, no-connector, not-fitted, names-open (the nets do not say which pins go together), pin-taken, no-housing, several-housings, kind-differs, no-terminal, insulation-missing. '
    + '"wires" are the pins it would join, "left" the nets no wire takes, "not_given" what the list leaves out: that is never filled in. value.boards says for each board of the list which file it is, and in "proposed" a file of the same name. '
    + 'value.sizes are the wire sizes whose insulation is asked for. Refused if it cannot be read as a list; "list" in the details then has its columns. '
    + 'For example {"text": "ID;From board;From connector;To board;To connector;Gauge (AWG);Length (mm)\\nK01;fc;J1;sensor-A;J1;28;350", "boards": [{"name": "fc.kicad_pcb", "text": "(kicad_pcb …)"}, {"name": "sensor.kicad_pcb", "text": "(kicad_pcb …)"}], "ties": {"fc": "fc.kicad_pcb", "sensor-A": "sensor.kicad_pcb"}, "insulation": {"28 AWG": 0.95}}.',
  PROPERTIES),
  run: async (ctx, given) => {
    const got = await look(ctx, 'read', given)
    if ('ok' in got) return got
    const { document: _, format: _f, ...value } = got
    return { ok: true, value: { count: countOf(got), ...value } }
  },
}

const take: Command<Given, { certain: string[]; waits: string[]; gone: string[]; boards: Lines['boards'] }> = {
  id: 'connections.take', title: 'Take a list of connections', kind: 'engine',
  args: args<Given>(`Takes a list of the cables of a system into the design, and records each board it names with all its connectors and their nets. ${LIST}No cable, wire or connector is made of it yet. `
    + 'Read the same list again when it has changed: a line is known by its id and brought up to date, and one the list no longer has stays, named in "gone", until it is in "remove". A board the design has stays as it is, and a difference is said: board.update takes it. '
    + 'connections.read, with the same arguments, says beforehand what each line is, and has an example. value has the ids of the lines that are certain, that wait, and that are gone from the list.', PROPERTIES),
  run: async (ctx, given) => {
    const got = await look(ctx, 'take', given)
    if ('ok' in got) return got
    const next = normalize(got.document), ids = (state: string) => got.lines.filter(l => l.state === state).map(l => l.id)
    const value = { certain: ids('certain'), waits: ids('waits'), gone: got.gone, boards: got.boards }, differ = got.boards.filter(b => b.state === 'differs')
    const now = `${countText(countOf(got))} No cable is made of them yet.`
    const more = [got.gone.length > 0 && `${count(got.gone.length, 'line')} ${got.gone.length > 1 ? 'are' : 'is'} no longer in the list and ${got.gone.length > 1 ? 'stay until they are' : 'stays until it is'} taken out: ${some(got.gone)}.`,
      ...differ.map(b => b.message), ...got.issues.map(i => i.message)]
    if (!Object.keys(changesOf(ctx.doc, next)).length) return { ok: true, value, notes: [`The list changes nothing. ${now}`, ...more].filter((n): n is string => !!n) }
    return done(ctx.doc, next, { value, notes: [now, ...more] })
  },
}

export const connections = { 'connections.read': read, 'connections.take': take }
