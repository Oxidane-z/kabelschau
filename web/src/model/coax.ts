import TABLE from '../../../src/kabelschau/coax.json'
import { nextId } from '../ids'
import { pinConnector } from './geometry'
import { pruneTwists } from './twist'
import { type Cable, type Doc, type Style, type Wire, formatOf } from './types'

// Coaxial cables, as src/kabelschau/coax.py has them: the engine judges, this side offers and fills in.

/** A type of coaxial cable as coax.json has it: what it is called, and its maker's figures. */
export interface CoaxType { type: string; also?: string[]; impedance_ohm?: number; od_mm?: number; min_bend_mm?: number; g_per_m?: number; source?: string }
export const COAX_TYPES: CoaxType[] = TABLE.cables

export const isCoax = (c: Cable | undefined): boolean => String(c?.kind ?? '').trim().toLowerCase() === 'coax'
/** Whether a cable has a shield: a coaxial one always has, without saying so. */
export const shielded = (c: Cable | undefined): boolean => isCoax(c) || !!c?.shield
/** Whether a connector model is one for coaxial cable: its shell is the outer conductor, and no pin. */
export const RF = 'RF coaxial'
export const isRf = (s: Style | undefined): boolean => s?.category === RF

/** The coaxial cable a wire is the centre conductor of. */
export function coaxOf(doc: Doc, w: Wire | undefined): Cable | undefined {
  const cable = w?.cable && w.core !== 's' ? doc.cables?.find(c => c.id === w.cable) : undefined
  return isCoax(cable) ? cable : undefined
}
/** Whether a wire can be twisted with another at all: not a shield, nor what is inside a coax. */
export const twistable = (doc: Doc, w: Wire): boolean => String(w.core) !== 's' && !coaxOf(doc, w)

// A name as it is compared: "rg-316 /u" is RG316/U, 0.085 in is .085", "1,13 mm" is 1.13MM.
const name = (text: unknown) => String(text ?? '').replace(/[\s_-]/g, '').toUpperCase()
  .replace(/(\d),(\d)/g, '$1.$2').replace(/^0?(\.\d+)(?:"|''|\u201d|\u2033|INCH|IN)$/, '$1"')
const BY_NAME = new Map(COAX_TYPES.flatMap(c => [c.type, ...c.also ?? []].map(n => [name(n), c] as const)))
const TYPES = new Set(COAX_TYPES.map(c => c.type))
const OR = /;|,(?!\d)|\/(?![A-Za-z]\b)/                    // RG174/RG316, but not RG174/U

export const knownCoax = (type: string | undefined): CoaxType | undefined => BY_NAME.get(name(type))

/** The type a name is of when it is held against what a connector takes: the letter of RG58A/U is the revision of its
 *  specification, and a connector for RG58 is for all of them. Their figures differ, so `knownCoax` does not say so. */
function standsFor(text: unknown): string {
  const n = name(text), rg = /^(RG\d+)[A-C]?(?:\/?U)?$/.exec(n)
  return (BY_NAME.get(n) ?? (rg ? BY_NAME.get(rg[1]) : undefined))?.type ?? n
}

/** The types a connector model lists: text with alternatives, as the catalogue has it, or several of them. What is in
 *  brackets is another name of the cable, as in RG405 (.085"), or belongs to its name, as in RG316 (double braid). */
function madeFor(s: Style | undefined): Set<string> {
  const texts = ([] as unknown[]).concat(s?.cables ?? []).map(t => String(t)
    .replace(/\(([^()]*)\)/g, (_, inner: string) => (inner.split(OR).every(n => knownCoax(n)) ? '/' : '') + inner))
  return new Set(texts.flatMap(t => t.split(OR)).filter(n => n.trim()).map(standsFor))
}

/** Whether a connector model is made for a type of cable, as takes() in coax.py says it. Undefined where that cannot be
 *  said: the model does not say which it takes, or a name on either side is not known. */
export function takesCoax(s: Style | undefined, type: string | undefined): boolean | undefined {
  const listed = madeFor(s), asked = standsFor(type)
  if (listed.has(asked)) return true
  return listed.size && [asked, ...listed].every(t => TYPES.has(t)) ? false : undefined
}

/** What a connector model says it is made for, each as it is written: `RG178/RG196` may be one of them. */
export const cablesOf = (s: Style | undefined): string[] => [s?.cables ?? []].flat().map(x => String(x).trim()).filter(Boolean)

/** The connectors for coaxial cable a wire ends at, with their models. */
export const rfEnds = (doc: Doc, w: Pick<Wire, 'from' | 'to'>): { id: string; style: Style }[] => [...new Set([w.from, w.to].map(pinConnector))].flatMap(id => {
  const style = doc.styles.find(s => s.id === doc.connectors.find(c => c.id === id)?.style)
  return id && style && isRf(style) ? [{ id, style }] : []
})

/** Whether every one of these models is made for a type: undefined where one does not say, or there is none. */
export function fitsAll(styles: Style[], type: string): boolean | undefined {
  const says = styles.map(s => takesCoax({ ...s, cables: cablesOf(s) }, type))
  return says.includes(false) ? false : says.length && !says.includes(undefined) ? true : undefined
}
/** The known types that all of these models are made for. */
const forAll = (styles: Style[]): string[] => COAX_TYPES.map(c => c.type).filter(t => fitsAll(styles, t))
/** The one type that all of these models are made for, if there is just one. */
export const onlyFor = (styles: Style[]): string | undefined => { const all = forAll(styles); return all.length === 1 ? all[0] : undefined }
/** The known types that all the connectors for coaxial cable at the ends of a wire are made for. */
export const fitting = (doc: Doc, w: Pick<Wire, 'from' | 'to'>): string[] => forAll(rfEnds(doc, w).map(e => e.style))
/** The type a wire drawn here is of: only where there is nothing to choose. */
export const onlyType = (doc: Doc, w: Pick<Wire, 'from' | 'to'>): string | undefined => onlyFor(rfEnds(doc, w).map(e => e.style))

/** What a type brings with it from its data sheet. */
export const FROM_TABLE = ['impedance_ohm', 'od_mm', 'min_bend_mm', 'g_per_m'] as const
type Figure = typeof FROM_TABLE[number]
/** The figures of a coax that a person gave: those that are not what the table has for its type. */
export const ownFigures = (c: Cable): Figure[] => { const row = knownCoax(c.type); return FROM_TABLE.filter(k => c[k] != null && c[k] !== row?.[k]) }
/** A coax of another type, or of none. The figures of the old type go with it and those of the new one come, each only
 *  where the table has it. What a person gave stays. */
export function ofType(c: Cable, type: string | undefined): Cable {
  const own = ownFigures(c), row = knownCoax(type), next: Cable = { ...c, type }
  for (const k of FROM_TABLE) if (!own.includes(k)) next[k] = row?.[k]
  return Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== '')) as unknown as Cable
}

/** What a wire no longer says once it is the centre conductor of a coax: the cable is what is bought, bent and weighed. */
export const NOT_OF_CORE = ['type', 'awg', 'mm2', 'color', 'maker', 'part', 'od_mm', 'ohm_per_m', 'g_per_m', 'min_bend_mm', 'twist', 'core'] as const
/** What a cable no longer says once it is a coax: its shield goes without saying, and it has one conductor. */
export const NOT_OF_COAX = ['shield', 'twisted', 'pair', 'cores'] as const
const without = <T extends object>(x: T, keys: readonly string[]): T => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k))) as T

/** The design with a wire as the centre conductor of the coax `cable`, which is new or has this wire alone. Without a type
 *  it has the one its cable says, or that both its ends leave no choice about. */
export function toCoax(doc: Doc, wire: string, cable = doc.wires.find(w => w.id === wire)?.cable || nextId(doc, 'C'), type?: string): Doc {
  const w = doc.wires.find(x => x.id === wire)!, was = doc.cables?.find(c => c.id === cable), { id, ...said } = without(was ?? { id: cable }, NOT_OF_COAX)
  const made = ofType({ id, kind: 'coax', ...without(said, ['kind']) }, type || was?.type || onlyType(doc, w))
  const next: Doc = { ...doc, wires: doc.wires.map(x => (x === w ? { ...without(x, NOT_OF_CORE), cable } : x)),
    cables: was ? doc.cables!.map(c => (c === was ? made : c)) : [...doc.cables ?? [], made] }
  return pruneTwists(doc, { ...next, kabelschau: formatOf(next) })
}
/** The design with the centre conductor of a coax as a wire of its own, and the coax gone. */
export function toLoose(doc: Doc, wire: string): Doc {
  const cable = doc.wires.find(w => w.id === wire)?.cable, left = doc.cables?.filter(c => c.id !== cable), { cables: _, ...rest } = doc
  const next: Doc = { ...rest, ...(left?.length ? { cables: left } : {}), wires: doc.wires.map(w => (w.id === wire ? without(w, ['cable', 'core']) : w)) }
  return { ...next, kabelschau: formatOf(next) }
}
