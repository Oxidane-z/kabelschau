import { type Half, coaxWords, declaredPairs, settled } from '../boardWires'
import { baseName, freeId, harnessPins, idOf, likelyPartner, partOf, placeAdded, sameDesign } from '../boards'
import { asFile, normalize } from '../model/normalize'
import { coaxOf, isRf } from '../model/coax'
import { wireCss } from '../model/colors'
import type { Doc, Style } from '../model/types'
import { withKnown } from '../model/wireTypes'
import { pinColour } from '../made'
import { type Look, type Proposal, type WireLook, type Wires, fromProposal, gaugesFor, harnessEnds, insulationFor, looksOf, odMissing, odOf, pairsOf, stillMissing } from '../requests'
import { BUILTIN, fromBuiltin } from '../shelf'
import { type EngineIssue, noEngine, refused } from './bridge'
import { args } from './check'
import { type Board, CONTENT, type Content, readContent } from './content'
import { type Opened, put } from './project'
import { notFound, refuse } from './refuse'
import type { Command, Context, Engine, Refusal, Schema } from './types'

// Harnesses and the boards they plug into, read from KiCad or Altium (src/kabelschau/kicad.py, altium.py). The
// engine reads the boards, says which housings mate a connector, and proposes wires between nets of one name, or by
// rules; the wires a call names are the ones made. A length is never made up: a board does not say it.

type Part = Board['parts'][number]
interface Housing { style: string; model: string; maker: string; part: string; basis: string[] }
interface Plan { boards: Board[]; issues: EngineIssue[]; parts: { count: number; housings: Housing[] }[][] }
export type BoardGiven = Content & { board?: object }
type Given = BoardGiven
interface End { board: number; ref: string; housing?: string }
interface Wanted { from: string; to: string; color?: string; awg?: number; net?: string; other?: string; basis?: string }

const object = (description: string, properties: Record<string, Schema>, required: string[]): Schema => ({ type: 'object', additionalProperties: false, description, properties, required })

export const BOARDS: Schema = { type: 'array', minItems: 1, description: 'the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0',
  items: object('one board: its file, as one of text and base64, or what file.read answered for it in "board"', { ...CONTENT, board: { type: 'object', description: 'a board as file.read answers it, in place of the file' } }, []) }
const BOARD: Schema = { type: 'integer', minimum: 0, description: 'which board, by its place in what board.list answers, from 0' }
const REF: Schema = { type: 'string', description: 'the reference of the connector on that board, as J1' }
const HOUSING: Schema = { type: 'string', description: 'the id of the connector model that plugs into it, as board.list offers them, or any other model of the library with that many pins. If not given, the best match is taken; "" for none yet' }
const LENGTH: Schema = { type: 'number', exclusiveMinimum: 0, description: 'the length of the run in mm. No board says it: if it is not given the harness has none, and cannot be made until it has' }
const AWG: Schema = { type: 'integer', minimum: 0, description: 'the AWG size of every wire that has none of its own' }
const TYPE: Schema = { type: 'string', minLength: 1, description: 'what kind of wire every one is, as UL1061. With its size it brings the diameter over the insulation and the other figures that are known of it: as wires of the open design have them, or from the data sheet of a type that wire.types lists' }
/** Whether it is a diameter at all, the engine says too: in words for the person at the dialog. */
const OD: Schema = { type: 'number', description: 'the diameter over the insulation of every wire, in mm, above 0, measured or from its data sheet. Where a type is given it is that of the size in awg, and need not be given if it is known. A terminal takes only some: board.propose answers which in "insulation_mm", and the engine refuses another. If it is not given, whether the terminals take the wires stays open' }
const COLOURS: Schema = { type: 'boolean', description: 'true to give each wire a colour that has none of its own: the usual one of the connector\'s pins, black for a ground, red for a supply, and the others in turn' }
const RULES: Schema = { type: 'boolean', description: 'false to propose wires only between nets of one name, and not between nets of different names that belong together by a rule, as TX to RX. Only counts where wires are not given; true if not given' }
const TWIST: Schema = { type: 'boolean', description: 'false to leave wires side by side that a board declares as the two halves of a differential pair ("pair" and "polarity" of its pins). Otherwise such two are twisted together and marked as a pair. True if not given' }
const COAX = ' Between two connector models for coaxial cable (category "RF coaxial") each wire is the centre conductor of a coax of its own, and has no gauge, insulation or colour. The type of the coax is given only where one known type alone fits both, and is otherwise in "missing".'
const wires = (from: string, to: string): Schema => ({ type: 'array', minItems: 1, description: `the wires to make, each from ${from} to ${to}. If not given, those that board.propose proposes. A pin of ${to} takes one wire`,
  items: object('one wire', { from: { type: 'string', description: `the pin of ${from}` }, to: { type: 'string', description: `the pin of ${to}` },
    color: { type: 'string', description: 'its colour, as its code: BK, RD, BU, YE, GN, WH…' }, awg: { type: 'integer', minimum: 0, description: 'its AWG size' },
    ...Object.fromEntries(['net', 'other', 'basis'].map(k => [k, { type: 'string', description: 'as board.propose answers it. It may be left in, and is not read' }])) }, ['from', 'to']) })

/** The models a housing is looked for in: the design's keeper's own first, then the built-in ones, without pictures. */
export const library = (ctx: Context): Style[] => {
  const own = (ctx.library ?? []).map(({ image: _i, pin_at: _p, ...s }) => s as Style)
  return [...own, ...BUILTIN.filter(b => !own.some(s => s.id === b.id)).map(({ url: _u, iso: _s, ...s }) => s as Style)]
}
/** A model with its picture, to go into the design. */
export async function full(ctx: Context, id: string): Promise<Style | undefined> {
  const b = BUILTIN.find(x => x.id === id)
  return ctx.library?.find(s => s.id === id) ?? (b ? fromBuiltin(b) : undefined)
}

export async function boardsOf(engine: Engine, given: Given[]): Promise<Board[] | Refusal> {
  const out: Board[] = []
  for (const [i, { board, ...content }] of given.entries()) {
    if (board) {
      const b = board as Board
      if (typeof b.name !== 'string' || !Array.isArray(b.parts)) return refuse('bad-arguments', `boards[${i}].board is not a board as file.read answers it.`, `boards[${i}].board`)
      out.push(b)
      continue
    }
    const read = await readContent(content, engine, `boards[${i}]`)
    if ('ok' in read) return read
    if (!read.board) return refuse('not-a-board', `${read.name} is ${read.label}, not a board.`, `boards[${i}]`)
    out.push(read.board)
  }
  return out
}
async function planOf(ctx: Context, given: Given[], what: string): Promise<Plan | Refusal> {
  if (!ctx.engine) return noEngine(what)
  const boards = await boardsOf(ctx.engine, given)
  return 'ok' in boards ? boards : ctx.engine.task<Plan>('kicad', { action: 'plan', boards, styles: library(ctx) })
}

const refs = (b: Board) => b.parts.filter(p => p.connector && p.pins.length).map(p => p.ref)
/** The connector an argument names, with the housing chosen for it or the best match. */
function endOf(ctx: Context, plan: Plan, e: End, where: string): { board: number; part: Part; housing?: string; style?: Style } | Refusal {
  const b = plan.boards[e.board]
  if (!b) return refuse('not-found', `There is no board ${e.board}: there are ${plan.boards.length}, counted from 0.`, `${where}.board`)
  const at = b.parts.findIndex(p => p.ref === e.ref && p.pins.length)
  if (at < 0) return refuse('not-found', `There is no part ${e.ref} with pins on ${b.name}. Its connectors: ${refs(b).join(', ') || 'none was recognised'}.`, `${where}.ref`, { connectors: refs(b) })
  const housing = e.housing ?? plan.parts[e.board][at].housings[0]?.style
  if (!housing) return { board: e.board, part: b.parts[at] }
  const style = library(ctx).find(s => s.id === housing)
  return style ? { board: e.board, part: b.parts[at], housing, style } : notFound('connector model', housing)
}

/** The wires as the engine takes them, and what they are: or why they cannot be made. */
function wiresOf(doc: Doc, wired: Wires, given: Wanted[] | undefined, { type = '', awg, od_mm }: Pick<Make, 'type' | 'awg' | 'od_mm'>, colour: boolean, pins: { pin: string; net: string; color?: string }[], models: (Style | undefined)[]):
  { pairs: ReturnType<typeof pairsOf>; looks: WireLook[]; /** the terminals ask for a diameter that is not given */ insulation: boolean; /** what else is open */ open: string[]; notes: string[] } | Refusal {
  if (models.every(isRf)) {
    const said = type || awg !== undefined || od_mm !== undefined || colour || given?.some(w => w.awg !== undefined || w.color)
    return { pairs: pins.flatMap(p => (wired[p.pin]?.to ? [[p.pin, wired[p.pin].to]] : [])), looks: [], insulation: false, open: coaxWords(models).missing,
      notes: said ? ['The type, gauge, insulation and colour given are left out: a wire between two connectors for coaxial cable is a coax, which has none of its own.'] : [] }
  }
  const own: Look['own'] = Object.fromEntries((given ?? []).map(w => [w.from, { ...(w.awg !== undefined && { gauge: String(w.awg) }), ...(w.color && { color: w.color }) }]))
  const pairs = pins.flatMap(p => (wired[p.pin]?.to ? [[p.pin, wired[p.pin].to]] : []))
  const look: Look = { type, gauge: awg === undefined ? '' : String(awg), od: od_mm === undefined ? '' : String(od_mm), colour, own }, looks = looksOf(look, pins, pairs.map(([pin]) => pin)), { sizes, limits } = gaugesFor(models)
  const unfit = [...new Set(Object.values(looks).map(l => l.gauge))].filter(g => g && !sizes.includes(Number(g)))
  if (unfit.length) return refuse('unfit-gauge', `No terminal listed for the housings takes AWG ${unfit.join(', ')}. They take AWG ${sizes.join(', ') || 'none in common'}.`, 'awg', { sizes, limits })
  return { pairs: pairsOf(pairs, looks, gauge => odOf(doc, look, gauge), type), looks: Object.values(looks), insulation: odMissing(doc, look, models, Object.values(looks)), open: [], notes: [] }
}
/** The declared pairs among the wires sent, by their places. */
const twins = (on: boolean | undefined, pairs: ReturnType<typeof pairsOf>, a: (Half & { pin: string })[], b: (Half & { pin: string })[]) =>
  (on === false ? [] : declaredPairs(pairs.map(([x, y]) => [a.find(p => p.pin === x), b.find(p => p.pin === y)])))
/** What the answer says of the new wires beyond their number: the coaxes made, and the wires twisted in twos. */
const special = (doc: Doc, ids: string[]) => {
  const mine = doc.wires.filter(w => ids.includes(w.id)), coax = mine.filter(w => coaxOf(doc, w)).map(w => w.cable!), twisted = [...new Set(mine.flatMap(w => w.twist ?? []))].map(t => mine.filter(w => w.twist === t).map(w => w.id))
  return { ...(coax.length && { coax }), ...(twisted.length && { twisted }) }
}
/** The wires a call names, each pin where it has to be; `twice`: a `from` pin may be named once only. */
function named(given: Wanted[], from: string[], to: string[]): Wires | Refusal {
  const out: Wires = {}, taken = new Set<string>()
  for (const [i, w] of given.entries()) {
    if (!from.includes(w.from)) return refuse('not-found', `There is no pin ${w.from} at the first end. Its pins: ${from.join(', ')}.`, `wires[${i}].from`)
    if (!to.includes(w.to)) return refuse('not-found', `There is no pin ${w.to} at the second end. Its pins: ${to.join(', ')}.`, `wires[${i}].to`)
    if (out[w.from] || taken.has(w.to)) return refuse('pin-taken', `Pin ${out[w.from] ? w.from : w.to} is in two of the wires.`, `wires[${i}]`)
    out[w.from] = { to: w.to, basis: 'given' }
    taken.add(w.to)
  }
  return out
}
const isRefusal = (x: object): x is Refusal => 'ok' in x && x.ok === false
const unnamed = () => refuse('no-wires', 'No net of the one connector fits one of the other, so there is no wire to propose. Say which wires to make.', 'wires')
const checks = (issues: EngineIssue[]) => (issues.length ? { notes: issues.map(i => i.message) } : {})

const list: Command<{ boards: Given[]; all?: boolean }, object> = {
  id: 'board.list', title: 'Read boards', kind: 'engine',
  args: args<{ boards: Given[]; all?: boolean }>('Says what is on KiCad or Altium boards a harness may plug into: for each board its connectors, with what each pin carries, and the connector models that mate them ("housings", best first, and why). A board has no lengths. Read this first; then board.propose or board.harness.',
    { boards: BOARDS, all: { type: 'boolean', description: 'true to list every part with pins, for a connector that was not recognised as one' } }, ['boards']),
  run: async (ctx, { boards, all }) => {
    const plan = await planOf(ctx, boards, 'Reading boards')
    if (isRefusal(plan)) return plan
    return { ok: true, value: { boards: plan.boards.map((b, i) => ({ board: i, name: b.name, title: b.title, files: (b.sources ?? [b.source]).map(s => s.file),
      connectors: b.parts.flatMap((p, k) => (!p.pins.length || !(all || p.connector) ? [] : [{ ref: p.ref, value: p.value, part: [p.maker, p.part].filter(Boolean).join(' '), footprint: p.footprint,
        fitted: p.dnp === null ? 'not known' : !p.dnp, recognised_by: p.why, pins: p.pins, housings: plan.parts[i][k].housings.map(h => ({ id: h.style, model: h.model, part: [h.maker, h.part].filter(Boolean).join(' '), why: h.basis })) }])) })),
      issues: plan.issues } }
  },
}

/** An end of a proposal: a connector of a board, or one of the open harness. */
type Side = { board: number; ref: string } | { connector: string }
const side = (which: string): Schema => ({ anyOf: [object('a connector on a board', { board: BOARD, ref: REF }, ['board', 'ref']), object('a connector of the open harness', { connector: { type: 'string', description: 'its id, as X1' } }, ['connector'])],
  description: `the ${which} connector: one of a board as {board, ref}, or one of the open harness as {connector}` })
const propose: Command<{ boards: Given[]; a: Side; b: Side; rules?: boolean }, object> = {
  id: 'board.propose', title: 'Propose wires', kind: 'engine',
  args: args<{ boards: Given[]; a: Side; b: Side; rules?: boolean }>('Proposes wires between two connectors, by the names of their nets, and by rules between nets of different names that belong together. A name only ever proposes a wire: "basis" says why. '
    + '"unclear" lists nets that fit in more than one way, which nothing chooses between. "sizes" are the AWG sizes a terminal of both housings takes, and "insulation_mm" the diameters over the insulation, as [from, to] in mm, where their terminals take only some. To make them, give them as "wires" to board.harness or board.add, changed as needed.',
    { boards: BOARDS, a: side('first'), b: side('second'), rules: RULES }, ['boards', 'a', 'b']),
  run: async (ctx, { boards, a, b, rules }) => {
    const plan = await planOf(ctx, boards, 'Proposing wires')
    if (isRefusal(plan)) return plan
    const pinsOf = (s: Side, where: string) => {
      if (!('connector' in s)) return endOf(ctx, plan, s, where)
      const c = ctx.doc.connectors.find(x => x.id === s.connector)
      return c ? { part: partOf(harnessPins(ctx.doc, s.connector)), style: ctx.doc.styles.find(x => x.id === c.style) } : { ...notFound('connector', s.connector), where }
    }
    const x = pinsOf(a, 'a'), y = pinsOf(b, 'b')
    if (isRefusal(x)) return x
    if (isRefusal(y)) return y
    const p = await ctx.engine!.task<Proposal>('kicad', { action: 'propose', a: x.part, b: y.part }), wired = fromProposal(p, rules ?? true), models = [x.style, y.style], { limits, taken } = insulationFor(models, [])
    return { ok: true, value: { wires: p.pairs.filter(q => wired[q.a]?.to === q.b).map(q => ({ from: q.a, to: q.b, net: q.net, ...(q.other !== undefined && { other: q.other }), basis: q.basis })),
      unclear: p.unclear ?? [], unmatched: p.unmatched, sizes: gaugesFor(models).sizes, ...(limits.length && { insulation_mm: taken }) } }
  },
}

interface Make { boards: Given[]; ends: End[]; wires?: Wanted[]; rules?: boolean; type?: string; awg?: number; od_mm?: number; colours?: boolean; length_mm?: number; name?: string; one_board?: boolean; twist_pairs?: boolean }
interface Special { coax?: string[]; twisted?: string[][] }
const make: Command<Make, Opened & { wires: number; missing: string[] } & Special> = {
  id: 'board.harness', title: 'New harness between boards…', kind: 'file',
  args: args<Make>('Makes a harness between two board connectors and opens it: in place of the open harness if that is empty, otherwise beside it. Its connectors know which board pin each meets, so that the checks see what a wire joins. '
    + 'What is not given stays open, and the answer lists it in "missing": the length, and the gauge, insulation and colour of the wires.' + COAX, {
    boards: BOARDS, ends: { type: 'array', minItems: 2, description: 'the two connectors it joins, two of them', items: object('one end', { board: BOARD, ref: REF, housing: HOUSING }, ['board', 'ref']) },
    wires: wires('ends[0]', 'ends[1]'), rules: RULES, twist_pairs: TWIST, type: TYPE, awg: AWG, od_mm: OD, colours: COLOURS, length_mm: LENGTH, name: { type: 'string', minLength: 1, description: 'its name; made of the boards and connectors if not given' },
    one_board: { type: 'boolean', description: 'true where both ends are on one physical board. Two ends on one board file are otherwise on two boards of that design' } }, ['boards', 'ends']),
  run: async (ctx, { boards, ends, wires, rules, twist_pairs, type, awg, od_mm, colours, length_mm, name, one_board }) => {
    if (ends.length !== 2) return refuse('bad-arguments', 'A harness from boards joins two connectors: give two ends. Add a third with board.add.', 'ends')
    const plan = await planOf(ctx, boards, 'A harness between boards')
    if (isRefusal(plan)) return plan
    const engine = ctx.engine!, at = ends.map((e, i) => endOf(ctx, plan, e, `ends[${i}]`))
    for (const e of at) if (isRefusal(e)) return e
    const [a, b] = at as Exclude<(typeof at)[number], Refusal>[]
    const chosen = wires ? named(wires, a.part.pins.map(p => p.pin), b.part.pins.map(p => p.pin))
      : fromProposal(await engine.task<Proposal>('kicad', { action: 'propose', a: a.part, b: b.part }), rules ?? true)
    if (isRefusal(chosen)) return chosen
    if (!Object.keys(chosen).length) return unnamed()
    const models = [a.style, b.style], numbered = [...a.part.pins, ...b.part.pins].every(p => /^\d+$/.test(p.pin)), pinout = numbered && models.some(m => m?.colors)
    const made = wiresOf(ctx.doc, chosen, wires, { type, awg, od_mm }, !!colours, a.part.pins.map(p => {
      const to = chosen[p.pin]?.to, q = b.part.pins.find(x => x.pin === to)
      return { pin: p.pin, net: baseName([p, q].find(x => x?.state === 'net')?.net), ...(pinout && { color: pinColour(a.style, p.pin) ?? pinColour(b.style, to) }) }
    }), models)
    if (isRefusal(made)) return made
    const sent = harnessEnds(plan.boards, [a, b].map(e => ({ board: e.board, ref: e.part.ref, housing: e.housing })), !!one_board)
    const styles = (await Promise.all([a, b].map(e => (e.housing ? full(ctx, e.housing) : undefined)))).filter(Boolean)
    const r = await engine.task<{ document: unknown | null; issues: EngineIssue[] }>('kicad', { action: 'harness', styles,
      spec: { name, length_mm, pairs: made.pairs, boards: sent.boards, ends: sent.ends } })
    if (!r.document) return refused(r.issues, 'The harness could not be made.')
    const bought = !!a.style?.prebuilt && a.style === b.style                       // a finished cable has its gauge and colours already
    const missing = stillMissing(!!length_mm, bought ? [] : made.looks, [a, b].flatMap((e, i) => (e.housing ? [] : [`${sent.devices[i]} ${e.part.ref}`])), made.insulation).concat(made.open)
    const base = normalize(r.document), ids = base.wires.map(w => w.id), doc = settled(withKnown(base, ids, ctx.doc), ids, twins(twist_pairs, made.pairs, a.part.pins, b.part.pins))
    return put(ctx, doc, { wires: made.pairs.length, missing, ...special(doc, ids) }, [...r.issues.map(i => i.message), ...made.notes])
  },
}

interface Add { boards: Given[]; end: End & { device?: string; name?: string }; to?: string; at?: string; wires?: Wanted[]; rules?: boolean; type?: string; awg?: number; od_mm?: number; colours?: boolean; length_mm?: number; twist_pairs?: boolean }
const add: Command<Add, { connector: string; device: string; run: string; wires: string[]; missing: string[] } & Special> = {
  id: 'board.add', title: 'Add a board…', kind: 'engine',
  args: args<Add>('Adds one more board connector to the open harness, on a run of its own, and wires it to a connector the harness has: a third board, another board of a design it has already, or another connector of a board it has. As board.harness, it leaves open what is not given.' + COAX, {
    boards: BOARDS, end: object('the board connector to add', { board: BOARD, ref: REF, housing: HOUSING,
      device: { type: 'string', description: 'which physical board it is on: the id of a board in the harness (devices in design.get) that was read from the same file, or a new id for another one. A new board named after its file if not given' },
      name: { type: 'string', description: 'what a new board is called' } }, ['board', 'ref']),
    to: { type: 'string', description: 'the harness connector it is wired to, as X1. If not given, the one whose nets fit best' },
    at: { type: 'string', description: 'the connector, splice or branch point its run starts from; the connector in "to" if not given' },
    wires: wires('the harness connector', 'the board connector'), rules: RULES, twist_pairs: TWIST, type: TYPE, awg: AWG, od_mm: OD, colours: COLOURS, length_mm: LENGTH }, ['boards', 'end']),
  run: async (ctx, { boards, end, to, at, wires, rules, twist_pairs, type, awg, od_mm, colours, length_mm }) => {
    const { doc } = ctx, plan = await planOf(ctx, boards, 'Adding a board')
    if (isRefusal(plan)) return plan
    const engine = ctx.engine!, e = endOf(ctx, plan, end, 'end')
    if (isRefusal(e)) return e
    const board = plan.boards[e.board], partner = to ?? likelyPartner(doc, board, e.part.pins), c = doc.connectors.find(x => x.id === partner)
    if (!c) return to ? { ...notFound('connector', to), where: 'to' } : refuse('nothing-to-add-to', 'The open harness has no connector yet. Make one between two boards with board.harness.')
    if (at !== undefined && ![...doc.connectors, ...doc.topology.nodes].some(x => x.id === at)) return { ...notFound('connector or branch point', at), where: 'at' }
    const pins = harnessPins(doc, partner)
    const chosen = wires ? named(wires, pins.map(p => p.pin), e.part.pins.map(p => p.pin))
      : fromProposal(await engine.task<Proposal>('kicad', { action: 'propose', a: partOf(pins), b: e.part }), rules ?? true)
    if (isRefusal(chosen)) return chosen
    if (!Object.keys(chosen).length) return unnamed()
    const finished = doc.finished_cables?.some(f => f.ends.includes(partner))                // its terminals come with the cable
    const models = [finished ? undefined : doc.styles.find(s => s.id === c.style), e.style]
    const already = (on: string[]) => doc.wires.find(w => on.includes(w.id) && w.color && wireCss(w.color) !== wireCss())?.color
    const made = wiresOf(doc, chosen, wires, { type, awg, od_mm }, !!colours, pins.map(p => ({ pin: p.pin, net: p.name, color: already(p.wires) ?? pinColour(models[0], p.pin) ?? pinColour(models[1], chosen[p.pin]?.to) })), models)
    if (isRefusal(made)) return made
    const styles = e.housing ? [await full(ctx, e.housing)].filter(Boolean) : []
    const known = doc.devices?.some(d => d.id === end.device)
    const device = known ? end.device! : idOf(end.device ?? '', '') || freeId(idOf(board.name, 'BOARD'), (doc.devices ?? []).map(d => d.id))
    if (known && !sameDesign(doc, board).includes(device)) return refuse('other-board', `${device} was read from another file than ${board.name}, so ${e.part.ref} is not on it.`, 'end.device')
    const r = await engine.task<{ document: Record<string, unknown> | null; issues: EngineIssue[]; added: { device: string; connector: string; segment: string; wires: string[] } | null }>('kicad', { action: 'add', doc: asFile(doc), styles,
      spec: { boards: [board], end: { board: 0, ref: e.part.ref, ...(e.housing && { housing: e.housing }), device, ...(!known && end.name && { name: end.name }) },
        to: partner, at: at ?? partner, length_mm, pairs: made.pairs, last: doc.last } })
    if (!r.document || !r.added) return refused(r.issues, 'The board could not be added.')
    const ids = r.added.wires, next = settled(withKnown(placeAdded(r.document, r.added.connector, at ?? partner, doc), ids), ids, twins(twist_pairs, made.pairs, pins, e.part.pins)), notes = [...r.issues.map(i => i.message), ...made.notes]
    return { ok: true, doc: next, select: { kind: 'connector', id: r.added.connector }, ...(notes.length && { notes }),
      value: { connector: r.added.connector, device: r.added.device, run: r.added.segment, wires: ids, missing: stillMissing(!!length_mm, made.looks, e.housing ? [] : [e.part.ref], made.insulation).concat(made.open), ...special(next, ids) } }
  },
}

interface LinksGiven { devices?: Record<string, number | null>; interfaces?: Record<string, string> }
const LINKS: Schema = object('which board and connector each recorded one is, where board.compare asks or found another one than it should', {
  devices: { type: 'object', additionalProperties: { type: ['integer', 'null'] }, description: 'by the id of the recorded board: the board to compare it with, by its place in the list; null not to compare it' },
  interfaces: { type: 'object', additionalProperties: { type: 'string' }, description: 'by the id of the recorded board connector: the reference it has now, or its path where two have one reference; "" if it is not on the board any more' } }, [])
interface Comparison { devices: unknown[]; interfaces: unknown[]; changes: { id: string; options: string[]; default: string }[]; issues: EngineIssue[]; ready: boolean; token: string; boards: Board[] }
const against = (ctx: Context, boards: Board[], links: LinksGiven | undefined) =>
  ({ doc: asFile(ctx.doc), boards, links: { devices: links?.devices ?? {}, interfaces: links?.interfaces ?? {} }, styles: library(ctx) })

const compare: Command<{ boards: Given[]; links?: LinksGiven }, Omit<Comparison, 'boards'>> = {
  id: 'board.compare', title: 'Compare with revised boards', kind: 'engine',
  args: args<{ boards: Given[]; links?: LinksGiven }>('Compares revised boards with what the open harness has recorded about them, and changes nothing. Each of "changes" has an id, what is different, the wires and tests it meets, what may be done about it ("options": keep the record, accept the board\'s, or follow: re-pin the harness so that each wire keeps its net) and which of them is taken if nothing is said ("default"). '
    + 'Where "ready" is false, "interfaces" says which connector has to be chosen, in "links". Then call board.update with the "token".', { boards: BOARDS, links: LINKS }, ['boards']),
  run: async (ctx, { boards, links }) => {
    const read = await boardsOf(ctx.engine!, boards)
    if (isRefusal(read)) return read
    const { boards: _, ...value } = await ctx.engine!.task<Comparison>('kicad', { action: 'compare', ...against(ctx, read as Board[], links) })
    return { ok: true, value }
  },
}
interface Update { boards: Given[]; token: string; links?: LinksGiven; decisions?: Record<string, string> }
const update: Command<Update, { applied: string[]; kept: string[] }> = {
  id: 'board.update', title: 'Update from boards', kind: 'engine',
  args: args<Update>('Takes over the changes of revised boards that board.compare found, as decided: into what the harness has recorded about its boards, and with "follow" into which pins its wires end on. No wire is removed. It is refused with stale-comparison if the harness, the boards or the links are not the ones compared.', {
    boards: BOARDS, links: LINKS, token: { type: 'string', minLength: 1, description: 'the token board.compare answered, called with the same boards and links' },
    decisions: { type: 'object', additionalProperties: { enum: ['keep', 'accept', 'follow'] }, description: 'by the id of the change: what to do about it, one of its options. A change not named takes its default' } }, ['boards', 'token']),
  run: async (ctx, { boards, links, token, decisions }) => {
    const read = await boardsOf(ctx.engine!, boards)
    if (isRefusal(read)) return read
    const r = await ctx.engine!.task<{ document: unknown | null; applied: string[]; kept: string[]; issues: EngineIssue[] }>('kicad', { action: 'apply', ...against(ctx, read as Board[], links), decisions: decisions ?? {}, token })
    if (!r.document) return refused(r.issues.slice(-1), 'The design could not be updated.')
    return { ok: true, doc: normalize(r.document), value: { applied: r.applied, kept: r.kept }, ...checks(r.issues) }
  },
}

export const board = { 'board.list': list, 'board.propose': propose, 'board.harness': make, 'board.add': add, 'board.compare': compare, 'board.update': update }
