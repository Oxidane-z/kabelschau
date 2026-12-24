import TABLE from '../../../src/kabelschau/coax.json'
import type { Cable, Doc, Style, Wire } from './types'

// Coaxial cables, as src/kabelschau/coax.py has them: the engine judges, this side offers and fills in.

/** A type of coaxial cable as coax.json has it: what it is called, and its maker's figures. */
export interface CoaxType { type: string; also?: string[]; impedance_ohm?: number; od_mm?: number; min_bend_mm?: number; g_per_m?: number; source?: string }
export const COAX_TYPES: CoaxType[] = TABLE.cables

export const isCoax = (c: Cable | undefined): boolean => String(c?.kind ?? '').trim().toLowerCase() === 'coax'
/** Whether a cable has a shield: a coaxial one always has, without saying so. */
export const shielded = (c: Cable | undefined): boolean => isCoax(c) || !!c?.shield
/** Whether a connector model is one for coaxial cable: its shell is the outer conductor, and no pin. */
export const isRf = (s: Style | undefined): boolean => s?.category === 'RF coaxial'

/** The coaxial cable a wire is the centre conductor of. */
export function coaxOf(doc: Doc, w: Wire | undefined): Cable | undefined {
  const cable = w?.cable && w.core !== 's' ? doc.cables?.find(c => c.id === w.cable) : undefined
  return isCoax(cable) ? cable : undefined
}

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
