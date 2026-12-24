import FIELDS from '../../../src/kabelschau/fields.json'
import type { Load } from '../calc'
import { readView } from '../system'
import { UNREAD, plain, putBack, takeOut } from '../unread'
import { type FoldHint, setFold } from './edit'
import { facing, undecided } from './geometry'
import { autoLayout, packComponents } from './layout'
import {
  type Binding, type Cable, type Confirmation, type Connector, type Device, type Doc, type FinishedCable, type Label, type LooseEnd, type Mate, type ParentRecord,
  type ReviewRecord, type Segment, type Splice, type Style, type TNode, type Twist, type Wire, formatOf,
} from './types'

/** The design as its file has it: the sections this editor does not know back at the top, beside
 *  the known ones, where the file had them, and what it could not use back in its place. Kept as the
 *  browser's draft, and handed to the engine. */
export function asFile({ extra, last: _, unread, ...doc }: Doc): Record<string, unknown> {
  const file = putBack({ ...extra, ...doc }, unread)
  return { ...file, kabelschau: formatOf(file) }
}

// ---- import: tolerate hand-written files -------------------------------------------------------
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[] : []

/** Turn parsed YAML into a Doc: set aside what cannot be used, fill in the implicit segment/wire ids and
 *  lay out anything unplaced. */
export function normalize(raw: unknown): Doc {
  const { raw: r, unread } = takeOut(plain(raw) ? raw : {})
  const topo = (r.topology && typeof r.topology === 'object' ? r.topology : {}) as Record<string, unknown>
  const pendingFolds = new Map<string, FoldHint>()
  const { nodes: _n, segments: _s, ...topoExtra } = topo
  const extra = Object.fromEntries(Object.entries(r).filter(([k]) => !Object.hasOwn(FIELDS.design, k)))
  const assembly = r.assembly as Doc['assembly']
  const devices = list(r.devices).map(d => ({ ...d, id: String(d.id ?? ''),
    ...(d.interfaces != null ? { interfaces: list(d.interfaces).map(i => ({ ...i, id: String(i.id ?? ''),
      ...(i.pins != null ? { pins: list(i.pins).map(p => ({ ...p, pin: String(p.pin ?? '') })) } : {}) })) } : {}) })) as Device[]
  const bindings = list(r.bindings).map(b => ({ ...b, interface: String(b.interface ?? ''), connector: String(b.connector ?? '') })) as Binding[]
  const confirmations = list(r.confirmations).map(c => ({ ...c,
    wires: (Array.isArray(c.wires) ? c.wires : c.wires != null ? [c.wires] : []).map(String) })) as Confirmation[]
  const doc: Doc = {
    kabelschau: formatOf({ devices, bindings, cables: list(r.cables) as Cable[], styles: list(r.styles) as Style[], mates: list(r.mates) as Mate[], finished_cables: list(r.finished_cables), wires: list(r.wires) as Wire[], twists: list(r.twists) }),
    name: r.name == null ? 'Untitled harness' : typeof r.name === 'object' ? JSON.stringify(r.name) : String(r.name),
    ...(assembly ? { assembly } : {}),
    styles: list(r.styles) as Style[],
    connectors: list(r.connectors).map(c => ({ ...c, id: String(c.id) })) as Connector[],
    topology: {
      ...topoExtra,
      nodes: list(topo.nodes).map(n => ({ ...n, id: String(n.id) })) as TNode[],
      segments: list(topo.segments).map(({ fold, fold_hint, ...s }) => {
        const id = String(s.id)
        if (Array.isArray(fold) && fold.length === 2 && fold.every(Number.isFinite)) return { ...s, id, fold }
        // Earlier converters put the v1 flag directly in fold. Consume it once, after layout.
        const hint = fold ?? fold_hint
        const direction = typeof hint === 'string' ? hint.trim().toLowerCase() : ''
        if (hint === true || direction === 'auto') pendingFolds.set(id, 'auto')
        else if (['up', 'above', 'top'].includes(direction)) pendingFolds.set(id, 'up')
        else if (['down', 'below', 'bottom'].includes(direction)) pendingFolds.set(id, 'down')
        else if (hint) return { ...s, id, [UNREAD]: { ...s[UNREAD] as object, ...(fold ? { fold } : {}), ...(fold_hint ? { fold_hint } : {}) } }
        return { ...s, id }
      }) as Segment[],
    },
    splices: list(r.splices).map(s => ({ ...s, id: String(s.id), at: String(s.at) })) as Splice[],
    ...(list(r.loose_ends).length ? { loose_ends: list(r.loose_ends).map(e => ({ ...e, id: String(e.id), at: String(e.at) })) as LooseEnd[] } : {}),
    wires: list(r.wires).map(w => ({ ...w, id: String(w.id), from: String(w.from), to: String(w.to),
      ...(w.via != null ? { via: (Array.isArray(w.via) ? w.via : [w.via]).map(String).filter(Boolean) } : {}) })) as Wire[],
    ...(list(r.cables).length ? { cables: list(r.cables).map(c => ({ ...c, id: String(c.id) })) as Cable[] } : {}),
    ...(list(r.finished_cables).length ? { finished_cables: list(r.finished_cables).map(f => ({ ...f, id: String(f.id), ends: (f.ends as unknown[]).map(String) })) as FinishedCable[] } : {}),
    ...(list(r.twists).length ? { twists: list(r.twists).map(t => ({ ...t, id: String(t.id) })) as Twist[] } : {}),
    ...(r.allowance && typeof r.allowance === 'object' ? { allowance: r.allowance as Doc['allowance'] } : {}),
    ...(r.meta && typeof r.meta === 'object' && !Array.isArray(r.meta) ? { meta: r.meta as Doc['meta'] } : {}),
    ...(list(r.parts).length ? { parts: list(r.parts) as Doc['parts'] } : {}),
    ...(list(r.labels).length ? { labels: list(r.labels).map(l => ({ ...l, id: String(l.id), text: String(l.text ?? ''), where: String(l.where ?? '') })) as Label[] } : {}),
    ...(r.connections != null ? { connections: r.connections as Doc['connections'] } : {}),
    ...(devices.length ? { devices } : {}),
    ...(bindings.length ? { bindings } : {}),
    ...(readView(r.system_view) ? { system_view: readView(r.system_view) } : {}),
    ...(confirmations.length ? { confirmations } : {}),
    // as written, whatever that is: the engine says what is wrong with one it cannot read
    ...(r.review != null && r.review !== '' ? { review: r.review as ReviewRecord } : {}),
    ...(r.parent != null && r.parent !== '' ? { parent: r.parent as ParentRecord } : {}),
    ...(list(r.mates).length ? { mates: list(r.mates).map(m => ({ ...m, from: String(m.from ?? ''), to: String(m.to ?? '') })) as Mate[] } : {}),
    ...(list(r.loads).length ? { loads: list(r.loads).map((l, i) => ({ ...l, id: String(l.id ?? `LD${i + 1}`) })) as Load[] } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
    ...(unread.length ? { unread } : {}),
  }
  const placed = [...doc.connectors, ...doc.topology.nodes].every(x => Array.isArray(x.pos) && x.pos.length === 2)
  // files from before connectors had an exit direction: turn each towards its first run
  const next = (id: string) => doc.topology.segments.find(s => s.between.includes(id))?.between.find(x => x !== id)
  let ready = placed
    ? { ...doc, connectors: doc.connectors.map(c => (!undecided(doc, c) || !next(c.id) ? c : { ...c, exit: facing(doc, c.id, next(c.id)!) })) }
    : autoLayout(doc)
  for (const [id, hint] of pendingFolds) ready = setFold(ready, id, hint)
  return placed ? ready : packComponents(ready)
}
