import TABLE from '../../../src/kabelschau/coax.json'
import { nextId } from '../ids'
import { pinConnector } from './geometry'
import { type Cable, type Doc, type Style, type Wire, formatOf } from './types'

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

/** The one type of coaxial cable that every one of these connector models is made for, if there is just one. */
export function onlyCoax(styles: (Style | undefined)[]): CoaxType | undefined {
  const fit = COAX_TYPES.filter(t => styles.length > 0 && styles.every(s => takesCoax(s && { ...s, cables: [s.cables ?? []].flat() }, t.type)))
  return fit.length === 1 ? fit[0] : undefined
}
/** A wire in no cable between two connectors for coaxial cable, as the centre conductor of a coax of its own: that has no
 *  gauge and no colour. The type is given, with its figures, where only one fits both. Any other wire stays as it is. */
export function asCoax(doc: Doc, wire: string): Doc {
  const w = doc.wires.find(x => x.id === wire)
  const styles = [w?.from, w?.to].map(end => doc.styles.find(s => s.id === doc.connectors.find(c => c.id === pinConnector(end ?? ''))?.style))
  if (!w || w.cable || !styles.every(isRf)) return doc
  const { awg: _a, mm2: _m, color: _c, od_mm: _o, ...core } = w, id = nextId(doc, 'C'), { also: _n, source: _s, ...known } = onlyCoax(styles) ?? {} as Partial<CoaxType>
  const next: Doc = { ...doc, cables: [...doc.cables ?? [], { id, kind: 'coax', ...known }], wires: doc.wires.map(x => (x === w ? { ...core, cable: id } : x)) }
  return { ...next, kabelschau: formatOf(next) }
}
