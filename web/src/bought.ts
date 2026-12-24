// What is bought and by which number, as edits (src/kabelschau/bought.py says what they mean): cables that
// come finished, wire, cable and covering by the length, and the one-pin connectors that are soldered wire
// ends. Each takes the design and plain values, and gives the design changed or says why it cannot be.
import { type BomRow, type Doc, type FinishedCable, type Pos, type Report, center, formatOf, patchCable, patchSegment, patchWire, pinConnector, pinCount } from './doc'
import { setStyle } from './model/edit'
import { nextId } from './ids'
import { placeOf } from './loose'

export type Edit = { ok: true; doc: Doc; id?: string } | { ok: false; code: string; message: string }
const no = (code: string, message: string): Edit => ({ ok: false, code, message })

// ---- finished cables ----
/** The finished cable a connector is on, or those that end in bare leads at a node. */
export const finishedAt = (doc: Doc, id: string): FinishedCable[] => (doc.finished_cables ?? []).filter(f => f.ends.includes(id))

/** Where the wires of a connector go that could be the other end of a finished cable with it: a connector
 *  on none yet, or a node where they end loose or in a splice. */
export function farEnds(doc: Doc, id: string): string[] {
  const on = new Set((doc.finished_cables ?? []).flatMap(f => f.ends).filter(e => doc.connectors.some(c => c.id === e)))
  const at = doc.wires.flatMap(w => { const [a, b] = [placeOf(doc, w.from), placeOf(doc, w.to)]; return a === id ? [b] : b === id ? [a] : [] })
  return [...new Set(at)].filter((p): p is string => !!p && p !== id && !on.has(p))
}

/** Why a finished cable cannot have these ends, as the engine would say (bought.py parse). */
function badEnds(doc: Doc, ends: string[], self?: string): Edit | null {
  const places = [...doc.connectors, ...doc.topology.nodes].map(x => x.id), unknown = ends.find(e => !places.includes(e))
  if (unknown != null) return no('unknown-node', `${unknown || 'An end'} is not a connector or a node of this design.`)
  if (new Set(ends).size < 2) return no('bad-finished-cable', 'A finished cable has two ends at least: the connectors on it, or the node where it ends in bare leads.')
  const taken = ends.find(e => doc.connectors.some(c => c.id === e) && finishedAt(doc, e).some(f => f.id !== self))
  return taken ? no('bad-finished-cable', `${taken} is on finished cable ${finishedAt(doc, taken)[0].id} already.`) : null
}
const badLength = (mm: number | undefined) => mm != null && !(mm > 0) ? no('bad-length', 'The length of a finished cable is a number of mm above 0.') : null
const withFinished = (doc: Doc, finished_cables: FinishedCable[]): Doc => {
  const { finished_cables: _, ...rest } = doc, next: Doc = finished_cables.length ? { ...rest, finished_cables } : rest
  return { ...next, kabelschau: formatOf(next) }
}
/** What is given of it, without what is blank. */
const given = <T extends object>(x: T): T => Object.fromEntries(Object.entries(x).filter(([, v]) => v != null && v !== '')) as T

/** A cable bought ready-made, with these connectors (or nodes, for bare leads) as its ends. */
export function addFinished(doc: Doc, p: { ends: string[]; maker?: string; part?: string; length_mm?: number }): Edit {
  const bad = badEnds(doc, p.ends) ?? badLength(p.length_mm)
  if (bad) return bad
  const id = nextId(doc, 'FC')
  return { ok: true, id, doc: withFinished(doc, [...doc.finished_cables ?? [], given({ id, ...p, ends: [...new Set(p.ends)] })]) }
}

/** Its maker, part number, length or ends, as given here; a blank takes one away. */
export function setFinished(doc: Doc, id: string, p: { ends?: string[]; maker?: string; part?: string; length_mm?: number }): Edit {
  const f = doc.finished_cables?.find(x => x.id === id)
  if (!f) return no('not-found', `There is no finished cable ${id}.`)
  const bad = (p.ends ? badEnds(doc, p.ends, id) : null) ?? badLength(p.length_mm)
  return bad ?? { ok: true, id, doc: withFinished(doc, doc.finished_cables!.map(x => (x === f ? given({ ...f, ...p, ends: [...new Set(p.ends ?? f.ends)] }) : x))) }
}

/** Made here after all: its connectors and wires stay, and are bought and cut each on its own. */
export function removeFinished(doc: Doc, id: string): Edit {
  if (!doc.finished_cables?.some(f => f.id === id)) return no('not-found', `There is no finished cable ${id}.`)
  return { ok: true, doc: withFinished(doc, doc.finished_cables.filter(f => f.id !== id)) }
}

// ---- part numbers ----
/** What a part number can be given to. A housing has that of its model; one of the design's own extra parts has no id
 *  and goes by its place in their list, `parts[0]`. */
export type Numbered = 'wire' | 'cable' | 'covering' | 'finished' | 'model' | 'part'

/** What a row of the bill of materials is given a part number on, all of it at once; null where that is not done from
 *  there: a connector without a model is to have one first, a finished cable is to be described, and the number of a
 *  terminal is the terminal. */
export function numbered(doc: Doc, row: Pick<BomRow, 'kind' | 'finished' | 'refs'> & Partial<Pick<BomRow, 'item' | 'maker' | 'part' | 'unit'>>): { kind: Numbered; ids: string[] } | null {
  const some = (kind: Numbered, ids: string[]) => (ids.length ? { kind, ids } : null)
  if (row.finished) return some('finished', (doc.finished_cables ?? []).filter(f => f.ends.every(e => row.refs.includes(e))).map(f => f.id))
  if (row.kind === 'connector') {
    const models = row.refs.map(id => doc.connectors.find(c => c.id === id)?.style)
    return models.every(m => m && doc.styles.some(s => s.id === m)) ? some('model', [...new Set(models as string[])]) : null
  }
  if (row.kind === 'part') return some('part', (doc.parts ?? []).flatMap((p, i) => (
    [p.item || p.part, p.maker ?? '', p.part ?? '', p.unit || 'pcs'].map(x => String(x).trim()).join('|') === [row.item, row.maker, row.part, row.unit].join('|') ? [`parts[${i}]`] : [])))
  return row.kind === 'wire' || row.kind === 'cable' || row.kind === 'covering' ? { kind: row.kind, ids: row.refs } : null
}
/** What tells a row from the others while the design is edited: its number is another one when a row before it goes. */
export const rowKey = (r: BomRow) => [r.kind, r.item, r.maker, r.part, ...r.refs].join('|')

/** One maker and part number for these wires, cables, finished cables, connector models, extra parts, or coverings (by
 *  their segment). Of the two, one left out stays as it is, and a blank one is taken away. */
export function setPart(doc: Doc, p: { kind: Numbered; ids: string[]; maker?: string; part?: string }): Edit {
  const extra = (doc.parts ?? []).map((it, i) => ({ id: `parts[${i}]`, it }))
  const has: { id: string }[] = { wire: doc.wires, cable: doc.cables ?? [], covering: doc.topology.segments, finished: doc.finished_cables ?? [], model: doc.styles, part: extra }[p.kind]
  const unknown = p.ids.find(id => !has.some(x => x.id === id))
  if (!p.ids.length || unknown != null) return no('not-found', unknown == null ? 'Nothing is named to give a part number to.' : `There is no ${unknown} in this design any more.`)
  const said = Object.fromEntries((['maker', 'part'] as const).filter(k => p[k] != null).map(k => [k, p[k]!.trim()]))
  const named = p.kind === 'part' && said.part === '' && extra.find(x => p.ids.includes(x.id) && !x.it.item)
  if (named) return no('no-name', `${named.id} is called by its part number and by nothing else, so it cannot be taken away.`)
  if (p.kind === 'part') return { ok: true, doc: { ...doc, parts: extra.map(x => (p.ids.includes(x.id) ? Object.fromEntries(Object.entries({ ...x.it, ...said }).filter(([k, v]) => v !== '' || !(k in said))) : x.it)) } }
  const next = p.ids.reduce((d, id) => p.kind === 'wire' ? patchWire(d, id, said) : p.kind === 'cable' ? patchCable(d, id, said)
    : p.kind === 'model' ? setStyle(d, id, Object.fromEntries(Object.entries(said).map(([k, v]) => [k, v || undefined])))
    : p.kind === 'covering' ? patchSegment(d, id, Object.fromEntries(Object.entries(said).map(([k, v]) => [`covering_${k}`, v])))
    : withFinished(d, d.finished_cables!.map(f => (f.id === id ? given({ ...f, ...said }) : f))), doc)
  return { ok: true, doc: next }
}

/** What a row still lacks before it can be ordered, in words. */
export function lacking(row: Pick<BomRow, 'missing' | 'unknown'>): string {
  const of = row.missing.map(m => m === 'part' ? 'part number' : row.unknown > 1 ? `length (${row.unknown})` : 'length')
  return of.length ? `no ${of.join(', no ')}` : ''
}

/** What a wire is to whoever buys it, as the engine says; null while it has not said. */
export const wireClass = (report: Report | null, id: string) => report?.cut_list.find(r => r.wire === id)?.class ?? null

// ---- soldered wire ends (src/kabelschau/soldered.py) ----
/** A connector with one pin that may be a soldered wire end. `blocked` says why it cannot be made one. */
export interface Candidate { connector: string; label: string; model: string; wires: string[]; says_solder: boolean; blocked: string }
export interface Soldered { document: Doc | null; converted: { connector: string; loose_ends: string[] }[]
  issues: { level: string; code: string; where: string; message: string }[] }

/** Whether any connector could be one: it has one pin, and a wire on it. */
export const mayBeSoldered = (doc: Doc): boolean => {
  const wired = new Set(doc.wires.flatMap(w => [pinConnector(w.from), pinConnector(w.to)]))
  return doc.connectors.some(c => wired.has(c.id) && pinCount(doc, c) === 1)
}
/** Where each is drawn, by its middle: a connector is placed by its corner, and the node it becomes by its centre. */
export const middles = (doc: Doc, connectors: string[]): Record<string, Pos> =>
  Object.fromEntries(connectors.flatMap(id => { const at = center(doc, id); return at ? [[id, at.map(Math.round) as Pos]] : [] }))
