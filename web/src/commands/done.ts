import { retire } from '../ids'
import type { Doc, Sel } from '../model/types'
import { cavityNames, pinConnector, pinKey, pinName, pinsOf } from '../model/geometry'
import { asFile } from '../model/normalize'
import { listed } from '../model/rewire'
import { twistsOf } from '../model/twist'
import { notFound, refuse } from './refuse'
import type { Refusal, Result } from './types'

// What the edits share: how one that was done answers, and how what a call names is found.

/** The answer of an edit that was done. The number of what it took away is not given again, whoever calls;
 *  `false` among the notes is none. */
export function done<R = void>(before: Doc, after: Doc, more: { value?: R; select?: Sel; notes?: (string | false | undefined)[] } = {}): Result<R> {
  const { notes, ...rest } = more, said = (notes ?? []).filter((n): n is string => !!n)
  return { ok: true, doc: retire(before, after), ...rest, ...(said.length && { notes: said }) }
}
/** The answer where the design is already as it was to be. */
export const already = <R = void>(note: string, value?: R): Result<R> => ({ ok: true, ...(value !== undefined && { value }), notes: [note] })

/** `3 wires`, `1 wire`. */
export const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
/** The first of a list in words, and how many more there are. */
export const some = (list: string[], most = 12) => (list.length > most ? `${list.slice(0, most).join(', ')} and ${list.length - most} more` : listed(list))

/** The groups of twisted wires, those too that nothing more is said of, and those a file says something of and no wire is in. */
const groups = (d: Doc): { id: string }[] => { const all = [...twistsOf(d).values()].map(t => t.said); return [...all, ...(d.twists ?? []).filter(t => !all.includes(t))] }
const LISTS = {
  connector: (d: Doc) => d.connectors, node: (d: Doc) => d.topology.nodes, segment: (d: Doc) => d.topology.segments,
  splice: (d: Doc) => d.splices, 'loose end': (d: Doc) => d.loose_ends ?? [], wire: (d: Doc) => d.wires, cable: (d: Doc) => d.cables ?? [],
  label: (d: Doc) => d.labels ?? [], load: (d: Doc) => d.loads ?? [], 'finished cable': (d: Doc) => d.finished_cables ?? [], twist: groups, model: (d: Doc) => d.styles,
} satisfies Record<string, (d: Doc) => { id: string }[]>
export type What = keyof typeof LISTS

export const has = (doc: Doc, what: What, id: string): boolean => (LISTS[what](doc) as { id: string }[]).some(x => x.id === id)
/** A refusal if one of these is not there, else null. */
export function missing(doc: Doc, what: What, ...ids: string[]): Refusal | null {
  const id = ids.find(x => !has(doc, what, x))
  return id === undefined ? null : notFound(what, id)
}
/** A refusal if one of these is neither a connector nor a node, else null: what stands on the canvas and has runs. */
export function noPlace(doc: Doc, ...ids: string[]): Refusal | null {
  const id = ids.find(x => !has(doc, 'connector', x) && !has(doc, 'node', x))
  return id === undefined ? null : refuse('not-found', `There is no connector or node ${id}.`, id)
}

/** A wire end as the design keeps it: a pin (`J1.03` is `J1.3`, and `J1.C` where the model names pin 3 so),
 *  a splice or a loose end. */
export function endOf(doc: Doc, end: string): { ok: true; end: string } | Refusal {
  if (has(doc, 'splice', end) || has(doc, 'loose end', end)) return { ok: true, end }
  const c = doc.connectors.find(k => k.id === pinConnector(end))
  if (!c) return refuse('not-found', `There is no pin, splice or loose end ${end}. A pin is written with its connector, as J1.3.`, end)
  const key = pinKey(doc, end)
  return pinsOf(doc, c).includes(pinName(key)) ? { ok: true, end: key } : refuse('not-found', `${c.id} has no pin ${pinName(end)}. Its pins are ${some(cavityNames(doc, c), 24)}.`, end)
}
/** The same for several, in order. */
export function endsOf(doc: Doc, ends: string[]): { ok: true; ends: string[] } | Refusal {
  const out: string[] = []
  for (const e of ends) { const r = endOf(doc, e); if (!r.ok) return r; out.push(r.end) }
  return { ok: true, ends: out }
}

/** What a design has that another does not, by the section of the file it is in. */
export type Gone = Partial<Record<'connectors' | 'nodes' | 'segments' | 'splices' | 'loose_ends' | 'wires' | 'cables' | 'labels' | 'loads' | 'finished_cables' | 'twists' | 'mates' | 'boards', string[]>>
const SECTION: Record<keyof Gone, (d: Doc) => [id: string, item: object][]> = (() => {
  const by = (list: (d: Doc) => { id: string }[]) => (d: Doc) => list(d).map((x): [string, object] => [x.id, x])
  return { connectors: by(LISTS.connector), nodes: by(LISTS.node), segments: by(LISTS.segment), splices: by(LISTS.splice), loose_ends: by(LISTS['loose end']), wires: by(LISTS.wire), cables: by(LISTS.cable),
    labels: by(LISTS.label), loads: by(LISTS.load), finished_cables: by(LISTS['finished cable']), twists: by(LISTS.twist), mates: d => (d.mates ?? []).map(m => [`${m.from}-${m.to}`, m]), boards: by(d => d.devices ?? []) }
})()
const bySection = (of: (key: keyof Gone) => string[]): Gone =>
  Object.fromEntries((Object.keys(SECTION) as (keyof Gone)[]).map(key => [key, of(key)] as const).filter(([, list]) => list.length))
export const goneFrom = (before: Doc, after: Doc): Gone => bySection(key => {
  const here = new Set(SECTION[key](after).map(([id]) => id))
  return SECTION[key](before).map(([id]) => id).filter(id => !here.has(id))
})
/** What a step made different: the ids that came, went and changed, by their section, and what else of the design
 *  is another now, by its name in the file. What is not there did not happen. */
export interface Changes { came?: Gone; went?: Gone; changed?: Gone; other?: string[] }
export function changesOf(before: Doc, after: Doc): Changes {
  const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
  const changed = bySection(key => {
    const was = new Map(SECTION[key](before))
    return SECTION[key](after).filter(([id, item]) => was.has(id) && !same(was.get(id), item)).map(([id]) => id)
  })
  /** The file without what is said by id. */
  const rest = (d: Doc): Record<string, unknown> => {
    const { topology: { nodes: _n, segments: _s, ...topology }, devices: _d, ...file } = asFile(d) as Record<string, unknown> & { topology: Record<string, unknown> }
    return { ...Object.fromEntries(Object.entries(file).filter(([k]) => !Object.hasOwn(SECTION, k))), topology }
  }
  const a = rest(before), b = rest(after), other = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(a[k], b[k]))
  const came = goneFrom(after, before), went = goneFrom(before, after), any = (x: Gone) => Object.keys(x).length > 0
  return { ...(any(came) && { came }), ...(any(went) && { went }), ...(any(changed) && { changed }), ...(other.length && { other }) }
}
const NAMES: Record<keyof Gone, string> = { connectors: 'connector', nodes: 'node', segments: 'segment', splices: 'splice', loose_ends: 'loose end', wires: 'wire', cables: 'cable', labels: 'label',
  loads: 'load', finished_cables: 'finished cable', twists: 'twist', mates: 'mate', boards: 'board' }
/** That in words: `wires W1 and W2, label L1`. `but` is what was asked for, and is not said. */
export const goneText = (gone: Gone, but: string[] = []): string => (Object.entries(gone) as [keyof Gone, string[]][]).flatMap(([key, list]) => {
  const more = list.filter(x => !but.includes(x))
  return more.length ? [`${NAMES[key]}${more.length > 1 ? 's' : ''} ${some(more)}`] : []
}).join(', ')
