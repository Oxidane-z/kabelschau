// Where the ends of wires that are no pins sit: splices and loose ends.
import { type Doc, type Pos, THROAT, bodyOf, center, exitDir, pinWorld, throat } from '../doc'
import { looseEnd, loosePos } from '../loose'

/** A splice sits just off the node (or the connector's throat) it belongs to. */
export const splicePos = (doc: Doc, id: string): Pos => {
  const sp = doc.splices.find(s => s.id === id)!
  const i = doc.splices.filter(s => s.at === sp.at).findIndex(s => s.id === id)
  const conn = doc.connectors.find(c => c.id === sp.at)
  if (conn && sp.shield) {
    // where a cable's shields are joined: beside the wires, just clear of the body, so the pins
    // tied to it can be drawn as a bar across the connector's mouth
    const e = exitDir(doc, conn), t = throat(doc, conn), { w, h } = bodyOf(doc, conn)
    const side = (Math.abs(e[1]) * w + Math.abs(e[0]) * h) / 2 + 14
    return [t[0] - e[0] * (THROAT - 12) - e[1] * side, t[1] - e[1] * (THROAT - 12) + e[0] * side]
  }
  const base = conn ? throat(doc, conn) : center(doc, sp.at) ?? [0, 0]
  return [base[0] + 22 + i * 22, base[1] - 22]
}
export const looseAt = (doc: Doc, id: string) => {
  const at = looseEnd(doc, id)!.at, conn = doc.connectors.find(c => c.id === at)
  return loosePos(doc, id, conn ? throat(doc, conn) : center(doc, at) ?? [0, 0])
}
export const endPoint = (doc: Doc, end: string): Pos | null =>
  doc.splices.some(s => s.id === end) ? splicePos(doc, end) : looseEnd(doc, end) ? looseAt(doc, end).at : pinWorld(doc, end)
