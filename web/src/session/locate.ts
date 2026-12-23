import { endSel, looseEnd } from '../loose'
import { pinConnector, shieldEnds } from '../model/geometry'
import type { Doc, Sel } from '../model/types'

/** Map an issue's `where` (an id as the engine reports it) back to something selectable. A cable's
 *  shield (`W1.s`) is found on the pin or splice it is terminated on, else on a wire of its cable. */
export function locate(doc: Doc, where: string): Sel {
  if (where.endsWith('.s') && doc.cables?.some(c => `${c.id}.s` === where)) {
    const on = [...shieldEnds(doc)].find(([, refs]) => refs.includes(where))?.[0]
    if (on) return endSel(doc, on)
    const w = doc.wires.find(x => `${x.cable}.s` === where)
    return w ? { kind: 'wire', id: w.id } : null
  }
  if (doc.connectors.some(x => x.id === where)) return { kind: 'connector', id: where }
  if (doc.topology.nodes.some(x => x.id === where)) return { kind: 'node', id: where }
  if (doc.topology.segments.some(x => x.id === where)) return { kind: 'segment', id: where }
  if (doc.splices.some(x => x.id === where)) return { kind: 'splice', id: where }
  if (looseEnd(doc, where)) return { kind: 'loose', id: where }
  if (doc.wires.some(x => x.id === where)) return { kind: 'wire', id: where }
  if (pinConnector(where) && doc.connectors.some(x => x.id === pinConnector(where))) return { kind: 'pin', id: where }
  return null
}
