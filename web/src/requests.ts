// Requests to the engine from a dialog, and what may be done with a reply that comes after the
// person has moved on. Nothing here talks to the engine.
import type { Doc, Style, Terminal } from './doc'
import { COLOR_NAMES } from './model/colors'
import { type Change, figuresOf } from './model/wireTypes'

/** Of several requests, only the one started last counts. `start` gives a check that stays true
 *  until another request starts, or `stop` is called because the dialog closed. */
export function latestOnly() {
  let n = 0
  return { start: () => { const mine = ++n; return () => mine === n }, stop: () => { n++ } }
}

/** Which board each recorded device is compared with, and which connector each recorded one is
 *  now (Update from boards). */
export interface Links { devices: Record<string, number | null>; interfaces: Record<string, string> }
export type Relink = { device: string; board: number | null } | { interface: string; ref: string }

/** The links with one choice changed. Choosing another board for a device forgets which connector
 *  each of its recorded ones was said to be: those were references on the other board. */
export function relink(doc: Doc, links: Links, change: Relink): Links {
  if ('interface' in change) return { ...links, interfaces: { ...links.interfaces, [change.interface]: change.ref } }
  const mine = new Set((doc.devices ?? []).filter(d => d.id === change.device).flatMap(d => (d.interfaces ?? []).map(i => i.id)))
  return { devices: { ...links.devices, [change.device]: change.board },
           interfaces: Object.fromEntries(Object.entries(links.interfaces).filter(([id]) => !mine.has(id))) }
}

/** Wires between two board connectors, by end 1 pin. `rule`: proposed between nets of different names. */
export type Wires = Record<string, { to: string; basis: string; rule?: boolean }>
/** Nets that fit each other in more than one way, on each side: nothing is chosen between them. */
export interface Unclear { a: { net: string; pins: string[] }[]; b: { net: string; pins: string[] }[]; basis: string }
/** What the engine proposes between two connectors (kicad.propose_wires). `other` is the net's name on b, where it is not `net`. */
export interface Proposal { pairs: { a: string; b: string; net: string; other?: string; basis: string }[]; unclear?: Unclear[]
  unmatched: { a: string[]; b: string[] } }

/** Wires proposed after the person chose some: each pin the person chose keeps their choice (no wire
 *  included), and a proposed wire is added only where neither of its pins is taken. */
export function mergeProposal(chosen: Wires, proposed: Wires): Wires {
  const taken = new Set(Object.values(chosen).map(w => w.to).filter(Boolean))
  const out: Wires = { ...chosen }
  for (const [pin, w] of Object.entries(proposed))
    if (!(pin in chosen) && !taken.has(w.to)) { out[pin] = w; taken.add(w.to) }
  return out
}

/** The wires of a proposal, with those between nets of different names or without. */
export const fromProposal = (p: Proposal, rules = true): Wires => Object.fromEntries(p.pairs.filter(x => rules || x.other === undefined)
  .map(x => [x.a, { to: x.b, basis: x.basis, ...(x.other === undefined ? {} : { rule: true }) }]))

/** The wires with those proposed between nets of different names switched on, where their pins are free,
 *  or off. A wire the person chose, and one between nets of one name, stays as it is. */
export function withRules(wires: Wires, p: Proposal, on: boolean): Wires {
  if (!on) return Object.fromEntries(Object.entries(wires).filter(([, w]) => !w.rule))
  return mergeProposal(wires, Object.fromEntries(Object.entries(fromProposal(p)).filter(([, w]) => w.rule)))
}

/** What was not proposed because more than one net fits, in words, while pins on both sides are free. */
export function unclearText(p: Proposal, wires: Wires): string[] {
  const taken = new Set(Object.values(wires).map(w => w.to))
  const named = (nets: Unclear['a']) => nets.map(n => `${n.net} (${n.pins.join(', ')})`).join(' or ')
  return (p.unclear ?? []).filter(u => u.a.some(n => n.pins.some(x => !wires[x]?.to)) && u.b.some(n => n.pins.some(x => !taken.has(x))))
    .map(u => `${named(u.a)} may go to ${named(u.b)}: ${u.basis}`)
}

/** One end of a harness between boards, as the dialog holds it: its board's place in the list of
 *  boards read, and the reference of the board connector. */
export interface BoardEnd { board: number; ref: string; housing?: string }

/** The boards and ends of a harness between boards, as the engine takes them (`board_harness`): each
 *  board sent once, and each end naming its board by its place in that list and the physical board
 *  of that design it is on. Both ends are on one board only when they are two connectors of the same
 *  board and `oneBoard` says so; otherwise each is on a board of its own, which for one design is a
 *  second board of it. The engine names the devices; `devices` says what it will call them. */
export function harnessEnds<B extends { name?: string }>(boards: B[], ends: BoardEnd[], oneBoard: boolean) {
  const used = [...new Set(ends.map(e => e.board))]
  const one = oneBoard && used.length === 1 && ends.length === 2 && ends[0].ref !== ends[1].ref
  const sent = ends.map((e, i) => ({ board: used.indexOf(e.board), instance: one ? 0 : i, ref: e.ref,
                                     ...(e.housing ? { housing: e.housing } : {}) }))
  const devices: string[] = [], of = new Map<string, string>()
  sent.forEach((e, i) => {
    const key = `${ends[i].board}/${e.instance}`
    let dev = of.get(key)
    if (dev === undefined) {
      const base = (boards[ends[i].board]?.name ?? '').replace(/[^0-9A-Za-z_-]+/g, '_').replace(/^_+|_+$/g, '') || `BOARD${i + 1}`
      dev = base
      for (let n = 2; devices.includes(dev); n++) dev = `${base}-${n}`
      of.set(key, dev)
    }
    devices.push(dev)
  })
  return { boards: used.map(b => boards[b]), ends: sent, devices }
}

// What two boards do not say of the wires between them: the gauge, the diameter over the insulation and
// the colour. The person gives them, or leaves them open; one left open is not sent, and the checks ask for it.

/** What one wire is: its AWG size and colour, '' where it is not given. */
export interface WireLook { gauge: string; color: string }
/** What is chosen in a dialog: one type, gauge and diameter over the insulation (`od`, in mm) for all wires, whether to
 *  colour them, and what single wires have instead, by end 1 pin. */
export interface Look { type: string; gauge: string; od: string; colour: boolean; own: Record<string, Partial<WireLook>> }
export const NO_LOOK: Look = { type: '', gauge: '', od: '', colour: false, own: {} }

/** The inspector's palette (WIRE_COLORS), in the order the wires take them. */
export const COLOURS: Record<string, string> = Object.fromEntries('BU YE GN WH OG VT BN GY PK TQ RD BK'.split(' ').map(c => [c, COLOR_NAMES[c]]))
const GROUND = /^([ADPS]?GND|VSS|GROUND)$/i
const SUPPLY = /^(\+?\d+(\.\d+)?V\d*|\+?V(CC|DD|IN|BAT|BUS|SYS)|\+BATT?)$/i

/** A colour for each wire: the first ground black and the first supply red, going by the name of the net
 *  (without its sheet path), and the others in turn, by the place of their pin, so that a wire keeps its
 *  colour when another goes. One given already stays, and no other wire takes it while there are colours left. */
export function wireColours(pins: { pin: string; net: string }[], wired: string[], given: Record<string, string> = {}): Record<string, string> {
  const named = (what: RegExp) => pins.find(p => what.test(p.net))?.pin
  const all = Object.keys(COLOURS), first: Record<string, string | undefined> = { BK: named(GROUND), RD: named(SUPPLY) }
  const turn = all.filter(c => !first[c])
  let n = 0
  const place = Object.fromEntries(pins.map(p => [p.pin, all.find(c => first[c] === p.pin) ?? turn[n++ % turn.length]]))
  const open = wired.filter(p => !given[p]), taken = new Set(wired.map(p => given[p]).filter(Boolean))
  const spare = all.filter(c => !taken.has(c) && !open.some(p => place[p] === c))
  const out = Object.fromEntries(wired.map(p => [p, given[p] ?? '']))
  for (const p of open) {
    out[p] = taken.has(place[p]) ? spare.shift() ?? place[p] : place[p]
    taken.add(out[p])
  }
  return out
}

/** The look with another wire for all. The diameter of one with a type is that of this type in this size. */
export function withWire(l: Look, c: Change): Look {
  const next = (was: string, is: string | number | null | undefined) => (is === undefined ? was : is === null ? '' : String(is))
  const type = next(l.type, c.type), gauge = next(l.gauge, c.awg), same = type === l.type && gauge === l.gauge
  return { ...l, type, gauge, od: next(same || !l.type ? l.od : '', c.od_mm) }
}
/** The diameter over the insulation of a wire of this gauge among them, '' where it is not known: the one given for all, but
 *  of a type each size has its own. `doc` is the design whose wires may say what a type has. */
export function odOf(doc: Doc, l: Pick<Look, 'type' | 'gauge' | 'od'>, gauge: string): string {
  if (l.od && (!l.type || gauge === l.gauge)) return l.od
  return String((l.type && gauge && figuresOf(doc, { type: l.type, awg: Number(gauge) })?.od_mm) || '')
}
/** Whether a terminal asks for the diameter of one of these wires, and it is not known. */
export const odMissing = (doc: Doc, l: Pick<Look, 'type' | 'gauge' | 'od'>, styles: (Style | undefined)[], looks: WireLook[]): boolean => {
  const open = looks.filter(x => !odOf(doc, l, x.gauge))
  return open.length > 0 && insulationFor(styles, open).asked
}

/** The look with one wire's gauge or colour chosen. A gauge that is the one of all wires is not its own. */
export function withOwn(l: Look, pin: string, what: keyof WireLook, value: string): Look {
  const { [what]: _, ...rest } = l.own[pin] ?? {}
  return { ...l, own: { ...l.own, [pin]: what === 'gauge' && value === l.gauge ? rest : { ...rest, [what]: value } } }
}

/** What each wire is, by its end 1 pin. `color`: one the pin comes with, by a fixed pinout or a wire on it already. */
export function looksOf(l: Look, pins: { pin: string; net: string; color?: string }[], wired: string[]): Record<string, WireLook> {
  const colours = l.colour ? wireColours(pins, wired, Object.fromEntries(pins.map(p => [p.pin, l.own[p.pin]?.color || p.color || '']))) : {}
  return Object.fromEntries(wired.map(p => [p, { gauge: l.own[p]?.gauge ?? l.gauge, color: l.own[p]?.color ?? colours[p] ?? '' }]))
}

/** The wires as the engine takes them (`pairs`): two pins, and what is given for the wire where something is.
 *  `odFor`: the diameter for a gauge, sent as it was typed, for the engine to refuse one that is none. */
export const pairsOf = (wired: string[][], looks: Record<string, WireLook>, odFor: (gauge: string) => string = () => '', type = '') => wired.map(([a, b]) => {
  const { gauge, color } = looks[a], od = odFor(gauge)
  return gauge || color || od || type ? [a, b, { ...(color && { color }), ...(type && { type }), ...(gauge && { awg: Number(gauge) }), ...(od && { od_mm: Number(od) }) }] : [a, b]
})

const USUAL = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]
/** The terminals a person crimps in a housing: those of a finished cable come with it. */
const crimped = (s: Style | undefined) => (s && !s.prebuilt ? s.terminals ?? [] : [])
const spanOf = (awg: Terminal['awg']) => { const n = [awg].flat().map(Number); return [Math.min(...n), Math.max(...n)] }
const modelsOf = (styles: (Style | undefined)[]) => [...new Map(styles.flatMap(s => (s ? [[s.id, s] as const] : []))).values()]
/** The AWG sizes a housing's terminals are listed for, as [from, to]; none where they set no limit. */
function listed(s: Style | undefined): number[][] {
  const awg = crimped(s).map(t => t.awg)
  return awg.some(a => a == null) ? [] : awg.map(spanOf)
}
/** The AWG sizes to offer for wires that end in these housings: the usual ones, or those with a terminal
 *  listed in each. `limits` says which housing takes only some. Which terminal it then is, the engine says. */
export function gaugesFor(styles: (Style | undefined)[]): { sizes: number[]; limits: { model: string; sizes: number[] }[] } {
  const limited = modelsOf(styles).filter(s => listed(s).length)
  const all = [...new Set([...USUAL, ...limited.flatMap(s => listed(s).flat())])].sort((x, y) => x - y)
  const limits = limited.map(s => ({ model: s.model ?? s.id, sizes: all.filter(n => listed(s).some(([from, to]) => from <= n && n <= to)) }))
  return { sizes: (limits.length ? all : USUAL).filter(n => limits.every(l => l.sizes.includes(n))), limits }
}

const ANY = [[0, Infinity]]
const inBoth = (a: number[][], b: number[][]) => a.flatMap(x => b.map(y => [Math.max(x[0], y[0]), Math.min(x[1], y[1])])).filter(([from, to]) => from <= to)
const inEither = (ranges: number[][]) => [...ranges].sort((x, y) => x[0] - y[0]).reduce<number[][]>((out, [from, to]) => {
  const last = out[out.length - 1]
  return last && from <= last[1] ? [...out.slice(0, -1), [last[0], Math.max(last[1], to)]] : [...out, [from, to]]
}, [])
/** The diameters over the insulation, as [from, to] in mm, that the terminals of these housings take for wires of these
 *  gauges, one diameter for all: `taken` at both ends, and in `limits` by each housing that takes only some. `asked`:
 *  one of the terminals has a range, so the checks ask for the diameter. Whether a wire fits, the engine says. */
export function insulationFor(styles: (Style | undefined)[], looks: WireLook[]): { asked: boolean; taken: number[][]; gauges: string[]; limits: { model: string; taken: number[][] }[] } {
  const gauges = looks.length ? [...new Set(looks.map(l => l.gauge))] : ['']
  const mine = (s: Style, gauge: string) => crimped(s).filter(t => !gauge || t.awg == null || (spanOf(t.awg)[0] <= Number(gauge) && Number(gauge) <= spanOf(t.awg)[1]))
  const takes = (s: Style, gauge: string) => { const od = mine(s, gauge).map(t => t.od_mm); return od.length && od.every(r => !!r) ? inEither(od) : ANY }
  const models = modelsOf(styles)
  const limits = models.map(s => ({ model: s.model ?? s.id, taken: gauges.map(g => takes(s, g)).reduce(inBoth, ANY) })).filter(l => l.taken[0]?.[1] !== Infinity)
  return { asked: models.some(s => gauges.some(g => mine(s, g).some(t => t.od_mm))), taken: limits.map(l => l.taken).reduce(inBoth, ANY), gauges, limits }
}

/** What a harness made of these choices will still lack, in words. `bare`: the board connectors with no housing
 *  chosen; `insulation`: its diameter is asked for and not given. */
export function stillMissing(length: boolean, looks: WireLook[], bare: string[], insulation = false): string[] {
  const without = (what: keyof WireLook) => {
    const n = looks.filter(l => !l[what]).length, all = looks.length
    return n ? [`the ${what === 'color' ? 'colour' : what} of ${n < all ? `${n} of ${all} wires` : all === 1 ? 'the wire' : `all ${all} wires`}`] : []
  }
  return [...(length ? [] : ['the length']), ...without('gauge'), ...without('color'), ...(insulation ? ['the insulation diameter'] : []), ...bare.map(x => `a housing for ${x}`)]
}
