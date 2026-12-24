import { addStyle, inOrder, markPins, patchStyle, removeStyle, setStyle, terminalsOf } from '../model/edit'
import { RF } from '../model/coax'
import { COUNTED, type Counted, MOST_PINS, MOST_ROWS, STARTS, type Start, drawnFrom, faceOf } from '../model/face'
import { ORDER } from '../model/geometry'
import type { Doc, Exit, Pos, Style, Terminal } from '../model/types'
import { asPins, namesOf, pinNameProblems, setPinNames, strayPins, styleCount } from '../pins'
import { BUILTIN, withCatalogueTerminals, withStyle } from '../shelf'
import { ACCEPT, flag, id, number, oneOf, text, values } from './args'
import { already, count, done, missing, some } from './done'
import { offPins } from './connector'
import { refuse } from './refuse'
import type { Edit, Refusal, Schema } from './types'

// The connector models of the design. It carries its own copy of each, so that its file is complete by itself.

const MODEL = id('the model, by its id in the design, as cs1'), MOST_PIXELS = 640
interface Given { model?: string; pins?: number; rows?: number; counted?: Counted; pin_1?: Start; pitch_mm?: number | null; maker?: string | null; part?: string | null; prebuilt?: boolean; exit?: Exit | null; terminals?: Terminal[] | null
  category?: string | null; cables?: string[] | null; impedance_ohm?: number | null
  picture?: { data: string; width: number; height: number } | null; pin_marks?: Record<string, { x: number; y: number } | null> | null }
const AWG = { anyOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' }, minItems: 2 }], description: 'the wire it is for: one AWG size, or two for a range, as [22, 26]' } satisfies Schema
const OD = 'the diameters over the insulation it takes, in mm, as [0.8, 1.4]; [0, 1.4] where only the largest is known', STRIP = 'how much of the wire is bared for it, in mm'
const SEAL = 'part number of the wire seal', BY = 'who makes it, if not the maker of the housing', DIAMETERS = { items: { type: 'number', minimum: 0 }, minItems: 2, description: OD } satisfies Schema
const FIELDS: { [K in keyof Given]-?: Schema } = {
  model: id('what it is called, as Pico-Lock 1.00 mm, 4 circuits'), pins: { type: 'integer', minimum: 1, description: `how many pins it has, up to ${MOST_PINS}` },
  rows: { type: 'integer', minimum: 1, description: `in how many rows they stand, up to ${MOST_ROWS}, for a model without a picture: it is then drawn as a plain housing with each pin in its place. Where they do not come out even, the first rows have one more, as a D-Sub has. Say with it how they are counted` },
  counted: oneOf(COUNTED, 'how the pins of several rows are counted, seen from the side the wires go in, as the maker\'s drawing has it: along (1 2 3 above 4 5 6) or across (1 3 5 above 2 4 6)'),
  pin_1: oneOf(STARTS, 'where pin 1 of several rows is, seen the same way: at the top left, which it is if not given, or at the top right'),
  pitch_mm: number('from one pin of a row to the next, in mm: the scale of the formboard', { exclusiveMinimum: 0 }),
  maker: text('who makes it'), part: text('its part number, to order it by'),
  prebuilt: flag('true if it comes only on a finished cable, which is bought and not made here'),
  exit: oneOf([...ORDER, null], 'the side of the picture its cable leaves by; null for not known'),
  category: text(`the kind of connector, by which the library sorts it. ${RF} says that it is one for coaxial cable, whose shell is the outer conductor: a wire drawn to it is a coax`),
  cables: { type: ['array', 'null'], items: { type: 'string' }, description: 'for a connector for coaxial cable: the types of cable it is made for, as ["RG174", "RG316"]' },
  impedance_ohm: number('for a connector for coaxial cable: its nominal impedance, in ohm', { exclusiveMinimum: 0 }),
  terminals: { type: ['array', 'null'], description: 'the crimp terminals it takes, in place of those listed now; null for none. The one for a wire is chosen by the size and the diameter of the wire', items: {
    type: 'object', required: ['part'], additionalProperties: false, properties: {
      part: id('its part number'), maker: { type: 'string', description: BY }, seal: { type: 'string', description: SEAL }, awg: AWG, od_mm: { type: 'array', ...DIAMETERS }, strip_mm: { type: 'number', minimum: 0, description: STRIP },
    } } },
  picture: { type: ['object', 'null'], required: ['data', 'width', 'height'], additionalProperties: false, description: 'a picture of it, looking into the wire side; the pins marked on the one before are gone. null for none', properties: {
    data: id('a PNG or JPEG as a data URL: data:image/png;base64,…'), width: { type: 'integer', minimum: 1, description: `in pixels, up to ${MOST_PIXELS}` }, height: { type: 'integer', minimum: 1, description: `in pixels, up to ${MOST_PIXELS}` } } },
  pin_marks: { type: ['object', 'null'], minProperties: 1, description: 'where pins are on the picture, by pin: {"1": {"x": 0.25, "y": 0.5}} is a quarter from the left and half way down; null takes a mark away, and null in place of them all takes every mark away', additionalProperties: {
    type: ['object', 'null'], required: ['x', 'y'], additionalProperties: false, properties: { x: number('from the left, 0 to 1', { minimum: 0 }), y: number('from the top, 0 to 1', { minimum: 0 }) } } },
}

const long = (t: { awg?: unknown; od_mm?: unknown }) => (['awg', 'od_mm'] as const).find(k => Array.isArray(t[k]) && t[k].length > 2)
/** The design with a model changed so, and what to say of it. */
function apply(doc: Doc, style: string, given: Given): { ok: true; doc: Doc; notes: string[] } | Refusal {
  const { pins, rows, counted, pin_1, terminals, picture, pin_marks: marks, ...rest } = given, was = doc.styles.find(s => s.id === style)!, wrong = (at: string, says: string) => refuse('bad-arguments', `${at} ${says}.`, at)
  if (pins !== undefined && pins > MOST_PINS) return wrong('pins', `has to be ${MOST_PINS} or less, not ${pins}`)
  const range = terminals?.findIndex(t => !!long(t)) ?? -1
  if (range >= 0) return wrong(`terminals[${range}]`, 'has a range of more than two numbers')
  if (terminals?.length && (given.prebuilt ?? was.prebuilt)) return refuse('finished', `${was.model ?? style} comes on a finished cable: no terminal is crimped here.`, 'terminals')
  if (picture && !/^data:image\/(png|jpeg);base64,/.test(picture.data)) return wrong('picture.data', 'has to be a PNG or JPEG as a data URL, data:image/png;base64,…')
  if (picture && Math.max(picture.width, picture.height) > MOST_PIXELS) return wrong('picture', `may be ${MOST_PIXELS} pixels wide and high: scale it down first`)
  const said = values(rest)
  if (given.cables) said.cables = given.cables.map(c => c.trim()).filter(Boolean)
  if (Array.isArray(said.cables) && !said.cables.length) said.cables = undefined
  if ('prebuilt' in said) said.prebuilt = said.prebuilt || undefined
  let next = setStyle(doc, style, { ...said, ...(pins !== undefined && { pincount: pins }), ...(terminals !== undefined && { terminals: terminals?.map(inOrder) }),
    ...(picture !== undefined && { image: picture?.data, image_size: picture ? [picture.width, picture.height] : undefined }) })
  const drawn = drawnFrom(was), asked = (['rows', 'counted', 'pin_1'] as const).find(k => given[k] !== undefined)
  if (asked || (drawn && pins !== undefined && !picture)) {
    const all = pins ?? styleCount(was), many = Math.min(rows ?? drawn?.rows ?? 1, rows === undefined ? all : MOST_PINS), how = counted ?? drawn?.counted
    if (next.styles.find(s => s.id === style)!.image) return refuse('has-picture', `${was.model ?? style} has a picture, and its pins are marked on that.`, asked)
    if (many > Math.min(MOST_ROWS, all)) return wrong('rows', `has to be ${Math.min(MOST_ROWS, all)} or less, not ${many}`)
    if (many > 1 && !how) return refuse('bad-arguments', 'Say how the pins of several rows are counted, as the maker\'s drawing has them: along (1 2 3 above 4 5 6) or across (1 3 5 above 2 4 6).', 'counted')
    next = setStyle(next, style, many > 1 ? { rows: many, ...faceOf({ pins: all, rows: many, counted: how!, start: pin_1 ?? drawn?.start ?? 'left' }) } : { rows: undefined, image_size: undefined, pin_at: undefined })
  }
  const now = next.styles.find(s => s.id === style)!, names = namesOf(now), n = styleCount(now)
  if (marks === null && Object.keys(now.pin_at ?? {}).length) next = patchStyle(next, style, { pin_at: {} })
  if (marks) {
    if (!now.image) return refuse('no-picture', `${was.model ?? style} has no picture to mark pins on.`, 'pin_marks')
    const put: Record<string, Pos | null> = {}
    for (const [pin, at] of Object.entries(marks)) {
      const i = names.includes(pin) ? names.indexOf(pin) + 1 : Number(pin)
      if (!(Number.isInteger(i) && i >= 1 && i <= n)) return refuse('not-found', `${was.model ?? style} has no pin ${pin}. It has ${n}.`, `pin_marks.${pin}`)
      if (at && (at.x > 1 || at.y > 1)) return wrong(`pin_marks.${pin}`, 'is a share of the picture, from 0 to 1')
      put[i] = at && [at.x, at.y]
    }
    next = markPins(next, style, put)
  }
  const off = pins === undefined ? [] : doc.connectors.filter(c => c.style === style).flatMap(c => offPins(doc, next, c.id))
  return { ok: true, doc: next, notes: [...(off.length ? [`${some([...new Set(off)])} ${off.length > 1 ? 'are' : 'is'} on a pin the model no longer has.`] : []), ...(pins === undefined ? [] : pinNameProblems(names, n).map(p => p.message))] }
}

const add: Edit<Given, { style: string }> = {
  id: 'style.add', title: 'New model', kind: 'edit',
  args: { type: 'object', additionalProperties: false, description: 'Adds a connector model to the design, for connector.add. Look in the catalogue first: style.take has over 200 with their pins and terminals. If not given it is called New connector and has 4 pins. value.style is its id.', properties: FIELDS },
  run: ({ doc }, given) => {
    const [base, style] = addStyle(doc), r = apply(base, style, given)
    return r.ok ? done(doc, r.doc, { value: { style }, notes: r.notes }) : r
  },
}
const set: Edit<{ id: string } & Given> = {
  id: 'style.set', title: 'Change a model', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: 'Changes what is given of one model and leaves the rest, for every connector of the design that has it. null takes a value away.', properties: { id: MODEL, ...FIELDS } },
  run: ({ doc }, { id: style, ...given }) => {
    const none = missing(doc, 'model', style)
    if (none) return none
    const r = apply(doc, style, given)
    return r.ok ? done(doc, r.doc, { notes: r.notes }) : r
  },
}

const NTH = (more: string): Schema => ({ type: 'integer', minimum: 1, description: `which of the terminals listed, from 1${more}` })
/** What a call says of one terminal of a model: the model and those it lists, or why there is no such one. */
function listed(doc: Doc, style: string, nth: number | undefined): { ok: true; all: Terminal[] } | Refusal {
  const s = doc.styles.find(x => x.id === style), all = s && terminalsOf(s)
  if (!all) return missing(doc, 'model', style)!
  return nth !== undefined && nth > all.length ? refuse('not-found', `${s.model ?? style} lists ${count(all.length, 'terminal')}, and has no number ${nth}.`, 'nth') : { ok: true, all }
}
const terminal: Edit<{ id: string; nth?: number } & { [K in keyof Terminal]?: Terminal[K] | null }, { nth: number }> = {
  id: 'style.terminal', title: 'Change a terminal of a model', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false,
    description: 'Changes what is given of one crimp terminal a model lists, and leaves the rest of it and the other terminals. Without nth it lists one more, which needs its part number. null takes a value away. value.nth is its place in the list.',
    properties: { id: MODEL, nth: NTH('; one more if not given'), part: { type: 'string', description: 'its part number' }, maker: text(BY), seal: text(SEAL), awg: { ...AWG, anyOf: [...AWG.anyOf, { type: 'null' }] },
      od_mm: { type: ['array', 'null'], ...DIAMETERS }, strip_mm: number(STRIP, { minimum: 0 }) } },
  run: ({ doc }, { id: style, nth, ...given }) => {
    const r = listed(doc, style, nth), range = long(given), said = values(given), s = doc.styles.find(x => x.id === style)
    if (!r.ok) return r
    if (s!.prebuilt) return refuse('finished', `${s!.model ?? style} comes on a finished cable: no terminal is crimped here.`, style)
    if (nth === undefined || 'part' in given) {
      said.part = given.part?.trim()
      if (!said.part) return refuse('bad-arguments', 'A terminal needs its part number.', 'part')
    }
    if (range) return refuse('bad-arguments', `${range} has a range of more than two numbers.`, range)
    const at = nth ?? r.all.length + 1, now = Object.fromEntries(Object.entries({ ...r.all[at - 1], ...said, ...inOrder(said as Terminal) }).filter(([, v]) => v !== undefined)) as unknown as Terminal
    return done(doc, setStyle(doc, style, { terminals: [...r.all.slice(0, at - 1), now, ...r.all.slice(at)] }), { value: { nth: at } })
  },
}
const unlist: Edit<{ id: string; nth: number }> = {
  id: 'style.terminal-delete', title: 'Remove a terminal of a model', kind: 'edit', destructive: true,
  args: { type: 'object', required: ['id', 'nth'], additionalProperties: false, description: 'Takes one crimp terminal from those a model lists. The ones after it are then one place further up.', properties: { id: MODEL, nth: NTH('') } },
  run: ({ doc }, { id: style, nth }) => { const r = listed(doc, style, nth); return r.ok ? done(doc, setStyle(doc, style, { terminals: r.all.filter((_, i) => i !== nth - 1) })) : r },
}

const names: Edit<{ id: string; pins: string[] | null }> = {
  id: 'style.pin-names', title: 'Name the pins of a model', kind: 'edit',
  args: { type: 'object', required: ['id', 'pins'], additionalProperties: false, description: 'Names the pins of a model as its housing does, such as T, R, S. What is on a pin stays on its cavity: J1.1 and J1.T are then the same pin.',
    properties: { id: MODEL, pins: { type: ['array', 'null'], items: { type: 'string' }, description: 'the names, pin 1 first; an empty one goes by its number. null for all by number' } } },
  run: ({ doc }, a) => {
    const none = missing(doc, 'model', a.id)
    if (none) return none
    const pins = asPins((a.pins ?? []).map(p => p.trim())), wrong = pinNameProblems(pins, styleCount(doc.styles.find(s => s.id === a.id)))
    if (wrong.length) return refuse('bad-pins', wrong.map(p => p.message).join(' '), 'pins')
    const next = setPinNames(doc, a.id, pins), stray = strayPins(next, a.id), users = doc.connectors.filter(c => c.style === a.id).map(c => c.id)
    return done(doc, next, { notes: [users.length > 1 && `The names change for ${some(users)}.`, stray.length > 0 && `${some(stray, 6)}: no single pin has that name.`] })
  },
}

const del: Edit<{ id: string }> = {
  id: 'style.delete', title: 'Delete model', kind: 'edit', destructive: true,
  args: { type: 'object', required: ['id'], additionalProperties: false, description: 'Deletes a model that no connector of the design has.', properties: { id: MODEL } },
  run: ({ doc }, a) => {
    const users = doc.connectors.filter(c => c.style === a.id).map(c => c.id)
    return missing(doc, 'model', a.id) ?? (users.length ? refuse('in-use', `${some(users)} ${users.length > 1 ? 'have' : 'has'} this model. Give ${users.length > 1 ? 'them' : 'it'} another first, with connector.replace.`, a.id) : done(doc, removeStyle(doc, a.id)))
  },
}

const take: Edit<{ catalogue?: string; style?: Style; keep_names?: boolean; accept_loss?: boolean }, { style: string }> = {
  id: 'style.take', title: 'Take a model from the library', kind: 'edit',
  args: {
    type: 'object', additionalProperties: false,
    description: 'Puts a connector model into the design, for connector.add: one of the catalogue that comes with the editor, or one given whole. value.style is its id. One of the catalogue that is in the design already stays as it is there.',
    properties: {
      catalogue: id('a model of the catalogue, by its part number (503764-0401) or its id'),
      style: { type: 'object', required: ['id'], description: 'instead: a whole model, as another design or a library file has it under styles', properties: { id: id('its id; a model of the design with the same id is replaced') } },
      keep_names: flag('true to keep the names the design gives its pins, where the new one names none'), accept_loss: ACCEPT,
    },
  },
  run: ({ doc }, a) => {
    if ((a.catalogue === undefined) === (a.style === undefined)) return refuse('bad-arguments', 'Give either catalogue or style.', a.style === undefined ? 'catalogue' : 'style')
    if (a.catalogue !== undefined) {
      const wanted = a.catalogue.trim().toLowerCase(), found = BUILTIN.filter(b => b.id === a.catalogue || (wanted && String(b.part ?? '').toLowerCase() === wanted))
      if (!found.length) {
        const near = BUILTIN.filter(b => `${b.model} ${b.maker ?? ''} ${b.part ?? ''}`.toLowerCase().includes(wanted)).map(b => `${b.model} (${b.part ?? b.id})`)
        return refuse('not-found', `The catalogue has no ${a.catalogue}.${near.length ? ` It has ${some(near, 8)}.` : ''}`, a.catalogue)
      }
      if (found.length > 1) return refuse('ambiguous', `Several have that part number: ${some(found.map(b => `${b.model} (${b.id})`))}. Give the id.`, a.catalogue)
      if (doc.styles.some(s => s.id === found[0].id)) return already(`${found[0].model} is in the design already.`, { style: found[0].id })
      const { url, iso: _, ...rest } = found[0]
      return done(doc, withStyle(doc, rest, a.keep_names), { value: { style: rest.id }, notes: [!!url && `${rest.model} is taken without its picture.`] })
    }
    const given = a.style!, copy = doc.styles.find(s => s.id === given.id)
    if (copy && JSON.stringify(copy) === JSON.stringify(given)) return already(`${copy.model ?? copy.id} is in the design already.`, { style: copy.id })
    if (copy && !a.accept_loss) return refuse('would-lose', `${copy.model ?? copy.id} is in the design already, and differs. Call it with accept_loss: true to replace the copy of the design.`, 'accept_loss')
    return done(doc, withStyle(doc, given, a.keep_names), { value: { style: given.id } })
  },
}

const figures: Edit<Record<string, never>, { styles: string[] }> = {
  id: 'style.catalogue-figures', title: "Take the catalogue's figures", kind: 'edit',
  args: { type: 'object', additionalProperties: false, properties: {},
    description: 'Takes the wire sizes, insulation diameters and strip lengths of the terminals of every model from the catalogue, where it has the model and says otherwise. Which terminals are listed stays. value.styles are the models changed.' },
  run: ({ doc }) => {
    const [next, n] = withCatalogueTerminals(doc)
    return n ? done(doc, next, { value: { styles: next.styles.filter((s, i) => s !== doc.styles[i]).map(s => s.id) }, notes: [`Took the catalogue's figures for the terminals of ${count(n, 'model')}.`] })
      : already('No terminal of the design differs from the catalogue.', { styles: [] })
  },
}

export const style = { 'style.add': add, 'style.set': set, 'style.terminal': terminal, 'style.terminal-delete': unlist, 'style.pin-names': names, 'style.delete': del, 'style.take': take, 'style.catalogue-figures': figures }
