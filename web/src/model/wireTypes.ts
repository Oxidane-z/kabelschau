import TABLE from '../../../src/kabelschau/wires.json'
import { coaxOf, knownCoax } from './coax'
import type { Doc, Wire } from './types'

// What a wire is, said in one text: its type, its size and the diameter over its insulation. A size of a known type brings
// its data sheet's figures, which are written to the wire: the checks read them there, and the type is only its name.

const OF_TYPE = ['od_mm', 'ohm_per_m', 'g_per_m', 'min_bend_mm'] as const
type Figures = { [K in typeof OF_TYPE[number]]?: number }
/** A size of a type as wires.json has it. */
export interface WireSize extends Figures { awg?: number; mm2?: number; strands?: string; od_max_mm?: number }
export interface WireType { type: string; also?: string[]; insulation?: string; volts?: number; max_c?: number; source?: string; sizes: WireSize[] }
export const WIRE_TYPES: WireType[] = TABLE.types

/** What of a wire that text says. */
export interface Said { type?: string; awg?: number; mm2?: number; od_mm?: number }
type Size = Pick<Said, 'awg' | 'mm2'>
const sized = (w: Size) => w.awg != null || w.mm2 != null
const sameSize = (a: Size, b: Size) => (a.awg ?? null) === (b.awg ?? null) && (a.mm2 ?? null) === (b.mm2 ?? null)

// A name as it is compared: "ul 1061", "UL-1061" and "UL1061" are one. The stroke stays: M22759/11 is not M22759/1 1.
const name = (text: unknown) => String(text ?? '').replace(/[\s_-]/g, '').toUpperCase()
const BY_NAME = new Map(WIRE_TYPES.flatMap(t => [t.type, ...t.also ?? []].map(n => [name(n), t] as const)))
export const knownWire = (type: string | undefined): WireType | undefined => BY_NAME.get(name(type))
/** The type a person means who writes part of its name, as 1061: one of those known here or named in `more`, if it is just one. */
export function typeCalled(text: string, more: Iterable<string> = []): string | undefined {
  const n = name(text), own = [...more], all = new Map([...own.map(t => [name(t), t] as const), ...[...BY_NAME].map(([k, t]) => [k, t.type] as const)])
  if (all.has(n)) return own.find(t => name(t) === n) ?? all.get(n)
  const ends = new Set(/\D/.test(n) || n.length > 3 ? [...all].filter(([k]) => k.endsWith(n) && !/\d/.test(k.charAt(k.length - n.length - 1))).map(([, t]) => t) : [])
  return ends.size === 1 ? [...ends][0] : undefined
}

export const sameType = (a: string | undefined, b: string | undefined): boolean => name(a) === name(b)
/** The types the wires of a design name. */
export const typesOf = (doc: Doc): string[] => [...new Set(doc.wires.map(w => String(w.type ?? '').trim()).filter(Boolean))]
/** The wires a design has, each kind of them once: what has a size, with its type and diameter as far as they are given. */
export const usedIn = (doc: Doc): Said[] => [...new Map(doc.wires.filter(w => sized(w) && !coaxOf(doc, w)).map(w => [wireText(saidOf(w)), saidOf(w)])).values()]
/** What a wire of a design says of it. */
export const saidOf = (w: Wire): Said => Object.fromEntries((['type', 'awg', 'mm2', 'od_mm'] as const).flatMap(k => (w[k] == null || w[k] === '' ? [] : [[k, w[k]]])))
const figures = (x: Figures): Figures => Object.fromEntries(OF_TYPE.flatMap(k => (x[k] == null ? [] : [[k, x[k]]])))
/** The size of a type as the list has it, if it does. */
export const inTable = (w: Said): WireSize | undefined => knownWire(w.type)?.sizes.find(s => sameSize(s, w))
/** What is known of a type and size: as the wires of this design have it, if they agree, else as its data sheet says. */
export function figuresOf(doc: Doc, w: Said): Figures | undefined {
  if (!w.type || !sized(w)) return undefined
  const here = doc.wires.filter(x => name(x.type) === name(w.type) && sameSize(x, w) && x.od_mm != null), one = here.length > 0 && here.every(x => x.od_mm === here[0].od_mm)
  const row = inTable(w)
  return one ? { ...(row && here[0].od_mm === row.od_mm ? figures(row) : {}), ...figures(here[0]) } : row && figures(row)
}

const mm = (v: number) => `⌀${v} mm`
const sizeText = (w: Size) => (w.awg != null ? `AWG ${w.awg}` : w.mm2 != null ? `${w.mm2} mm²` : '')
/** What a wire is, as it is written in its field: `UL1061 AWG 28`. The diameter is there where it is not the one of the data sheet. */
export const wireText = (w: Said): string => [w.type, sizeText(w), w.od_mm != null && w.od_mm !== inTable(w)?.od_mm && mm(w.od_mm)].filter(Boolean).join(' ')

/** What of a wire is to be changed, null for what is to be taken away. */
export type Change = { [K in keyof Said]?: Said[K] | null }
/** What a text typed in place of another changes: all that it says, and what it leaves out stays. A text that says nothing
 *  new was typed to leave something out: that goes. A diameter that goes from a known type is that of its data sheet again. */
export function changeOf(was: Said, said: Said): Change {
  const all = ['type', 'awg', 'mm2', 'od_mm'] as const, out: Change = { ...said }
  if (all.some(k => said[k] != null && said[k] !== was[k])) return out
  const sheet = inTable(was)?.od_mm
  for (const k of all) if (was[k] != null && said[k] == null && !(k === 'od_mm' && was.od_mm === sheet)) out[k] = null
  if (out.od_mm === null && sheet != null && sameType(said.type, was.type) && sameSize(said, was)) out.od_mm = sheet
  return out
}

const N = String.raw`(\d+(?:[.,]\d+)?)`
const AREA = new RegExp(String.raw`${N}\s*(?:mm\s*(?:²|\^?2)|qmm|sq\s?mm)(?![a-z0-9])`, 'i')
const AWG = [String.raw`(?<![a-z])awg\s*#?\s*${N}`, String.raw`(?<![\d.,/])#?${N}\s*awg(?![a-z])`].map(r => new RegExp(r, 'i'))
const WIDTH = [String.raw`(?:[⌀øØ]|(?<![a-z0-9])(?:od|dia)\.?)\s*=?\s*${N}\s*(?:mm)?(?![a-z0-9²^])`, String.raw`(?<![\d.,/])${N}\s*mm(?![a-z0-9²^])`].map(r => new RegExp(r, 'i'))
/** What is left of a size or a diameter that was written wrongly: no name of a type. */
const SLIP = /^(?:(?:awg|q?mm+|od|dia)[\d.,²^]*|[⌀øØ#²^].*)$/i
const number = (t: string) => Number(t.replace(',', '.'))

/** Reads what a person writes for a wire. What it does not say is left out, for the wire keeps that. A text that may mean two
 *  things is refused, with what to write. `more` are types that are known besides those of the list; `lone` is what a number
 *  alone is, where just that is asked for. */
export function readWire(text: string, more: Iterable<string> = [], lone?: 'od_mm'): { ok: true; said: Said } | { ok: false; why: string } {
  const said: Said = {}, no = (why: string) => ({ ok: false as const, why }), alone = lone && /^\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?\s*$/i.exec(text)
  if (alone && number(alone[1])) return { ok: true, said: { od_mm: number(alone[1]) } }
  let rest = text.normalize('NFC').replace(/[,;·](?=\s|$)/g, ' ').trim()          // 0,5 is a number, and 28, is one with a comma after it
  const take = (...ways: RegExp[]) => {
    const m = ways.map(way => way.exec(rest)).find(Boolean)
    if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`
    return m && { n: number(m[1]), as: m[0].trim() }
  }
  const area = take(AREA), awg = take(...AWG), width = take(...WIDTH)
  if (area && awg) return no(`${awg.as} and ${area.as} are two sizes, and a wire has one.`)
  const words = rest.split(/\s+/).filter(Boolean), last = words.at(-1) ?? '', before = words.slice(0, -1).join(' ')
  if (area) said.mm2 = area.n
  if (awg) said.awg = awg.n
  if (!area && !awg && /^\d+([.,]\d+)?$/.test(last)) {
    const n = number(last), type = knownWire(before && (typeCalled(before, more) ?? before))
    // a type that is made in this size says which it is; and a name of digits alone is no size where one is known by it
    if (type?.sizes.some(s => s.mm2 === n) && !type.sizes.some(s => s.awg === n)) said.mm2 = n
    else if (Number.isInteger(n) && n <= 50) said.awg = n
    else if (before || !typeCalled(last, more)) return no(Number.isInteger(n) ? `${last} is no size of a wire, and no type that is known here.` : `${last} may be a cross-section or a diameter. Write ${last} mm² or OD ${last} mm.`)
    if (sized(said)) words.pop()
  }
  if (width && !sized(said) && /^\d/.test(width.as)) return no(`${width.as} may be a cross-section or a diameter. Write ${width.n} mm² or OD ${width.n} mm.`)
  if (width) said.od_mm = width.n
  const named = words.join(' '), slip = typeCalled(named, more) ? undefined : words.find(w => SLIP.test(w))
  if (slip) return no(`${slip} is not understood. Write it as UL1061 28, 28 0.9 mm or 0.5 mm².`)
  if (named) said.type = typeCalled(named, more) ?? named
  if (/^\d+$/.test(said.type ?? '')) return no(`${said.type} is no type of wire that is known here.`)
  if (knownCoax(said.type)) return no(`${said.type} is a coaxial cable. Make the wire a coax, under Cable.`)
  if (said.awg != null && (said.awg > 50 || !Number.isInteger(said.awg))) return no(`AWG ${said.awg} is no size of a wire: AWG goes from 0 to 50.`)
  if ((said.mm2 != null && !said.mm2) || (said.od_mm != null && !said.od_mm)) return no('0 mm is no size of a wire.')
  return { ok: true, said }
}

type Given = Partial<Wire> & Record<string, unknown>
/** What a change of its type or size does to the figures of a wire: those of the new type come, and those of the old one go,
 *  as they are not true of it any more. A wire that names no type keeps the figures it has. What is given with it stands. */
export function withFigures(doc: Doc, w: Wire, p: Given): Given {
  const has = (k: string) => k in p && p[k] !== undefined && p[k] !== '', next: Said = { type: ('type' in p ? (p.type as string) : w.type) || undefined }
  if (has('awg')) next.awg = p.awg
  else if (has('mm2')) next.mm2 = p.mm2
  else Object.assign(next, 'awg' in p ? {} : { awg: w.awg }, 'mm2' in p ? {} : { mm2: w.mm2 })
  if (!w.type && !next.type) return p
  if (name(w.type) === name(next.type) && sameSize(w, next)) return p
  const known = figuresOf(doc, next), inCable = !!w.cable && !!doc.cables?.some(c => c.id === w.cable)
  const out: Given = { ...p }
  for (const k of OF_TYPE) {
    if (k in p) continue
    if (known?.[k] != null && (!inCable || k === 'od_mm' || k === 'ohm_per_m')) out[k] = known[k]        // the rest is of the cable it is in
    else if (w.type && w[k] != null) out[k] = undefined
  }
  return out
}
/** What a new wire takes over from one it goes on from, besides signal and colour: which wire it is. */
export const sameWire = (doc: Doc, w: Wire | undefined): Partial<Wire> =>
  !w || w.core === 's' || coaxOf(doc, w) ? {} : Object.fromEntries((['type', 'awg', 'mm2', ...(w.cable ? [] : OF_TYPE)] as const).flatMap(k => (w[k] == null || w[k] === '' ? [] : [[k, w[k]]])))
/** The wires with what is known of their type and size, where they do not say it themselves. */
export const withKnown = (doc: Doc, ids: string[], from: Doc = doc): Doc => ({ ...doc, wires: doc.wires.map(w => (ids.includes(w.id) && w.type && !w.cable ? { ...w, ...figuresOf(from, w), ...figures(w) } : w)) })
