import { matedPins, pinConnector, pinKey, pinName, pinsOf } from './geometry'
import type { Doc, Sel } from './types'

/** Where each kind of thing that can be selected is kept. A pin is kept with its connector. */
export const KINDS: Record<NonNullable<Sel>['kind'], (d: Doc) => readonly { id: string }[]> = {
  connector: d => d.connectors, node: d => d.topology.nodes, segment: d => d.topology.segments, wire: d => d.wires,
  splice: d => d.splices, loose: d => d.loose_ends ?? [], pin: d => d.connectors,
}
/** Whether this is in the design. */
export function isThere(doc: Doc, { kind, id }: NonNullable<Sel>): boolean {
  if (kind !== 'pin') return KINDS[kind](doc).some(x => x.id === id)
  const c = doc.connectors.find(x => x.id === pinConnector(id))
  return !!c && pinsOf(doc, c).includes(pinName(pinKey(doc, id)))
}
/** The pairs of pins that meet with no wire, as the engine names one (`P.1=S.2`), from either side. */
export const matedPairs = (doc: Doc): Set<string> => new Set([...matedPins(doc)].map(([a, b]) => `${a}=${b}`))
