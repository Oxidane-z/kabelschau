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

const name = (text: unknown) => String(text ?? '').replace(/\s+/g, '').toUpperCase()
const namesOf = (c: CoaxType) => [c.type, ...c.also ?? []].map(name)

export const knownCoax = (type: string | undefined): CoaxType | undefined => COAX_TYPES.find(c => namesOf(c).includes(name(type)))

/** Whether a connector model is made for a type of cable; undefined where the model does not say, or the type is not known. */
export function takesCoax(s: Style | undefined, type: string | undefined): boolean | undefined {
  const row = knownCoax(type), listed = (s?.cables ?? []).flatMap(x => String(x).split('/')).map(name)
  return row && listed.length ? namesOf(row).some(n => listed.includes(n)) : undefined
}
