// What a file has that the editor cannot use: a section that is not a list, a wire with no far end, a
// connector with no id. It is neither dropped nor given a value of our own. It is taken out before the
// design is drawn, kept with it, and put back where it was in whatever leaves the editor: the saved
// file, the browser's draft, and what the engine checks, which so reports the same errors in it.
import FIELDS from '../../src/kabelschau/fields.json'
import type { Doc } from './doc'

type Kind = string | Kind[] | { [k: string]: Kind }
type Fields = Record<string, unknown>
/** A whole section that cannot be used, or one item of a list (`index`, its place there). */
export interface Unread { at: string; index?: number; value: unknown }
/** On an item, or a section that is a mapping: its fields that cannot be used, by name. */
export const UNREAD = '$unread'

const DEFS = FIELDS.defs as Record<string, Kind>
const DESIGN = FIELDS.design as unknown as Record<string, Kind>
const SCALARS = ['text', 'number', 'flag', 'any']
/** The lists that may also be given as the one value in them: `cables` is what a connector model is made for, `RG178/RG196`. */
const LONE = ['via', 'notes', 'volts', 'wires', 'cables']
/** And the single values that may be given as a span: `awg: [28, 32]`. */
const SPAN = ['awg', 'mm2']
/** And the mappings that may be only `true`: a pull-up to nobody knows what. */
const JUST_TRUE = ['pull_up']
/** The fields without which there is nothing to draw or to name. */
const NEEDS: Record<string, string[]> = {
  styles: ['id'], connectors: ['id'], 'topology.nodes': ['id'], 'topology.segments': ['between'], splices: ['id', 'at'], loose_ends: ['id', 'at'], cables: ['id'], finished_cables: ['id', 'ends'], twists: ['id'],
  wires: ['from', 'to'], labels: ['where'], devices: ['id'], bindings: ['interface', 'connector'], mates: ['from', 'to'],
  interface: ['id'], board_pin: ['pin'], electrical_pin: ['pin'],
}

export const plain = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)
const blank = (v: unknown) => v == null || v === ''
const empty = (v: unknown) => v == null || (typeof v === 'object' && !Object.keys(v).length)

/** Whether a value has the shape its field is to have (src/kabelschau/fields.json). What it says is for the checks. */
function fits(v: unknown, kind: Kind, field = ''): boolean {
  if (v == null || kind === 'any' || (typeof v === 'boolean' && JUST_TRUE.includes(field))) return true
  if (kind === 'point') return Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && Number.isFinite(n))
  if (typeof kind === 'string' && !SCALARS.includes(kind)) return fits(v, DEFS[kind]) && (NEEDS[kind] ?? []).every(k => !blank((v as Fields)[k]))
  if (typeof kind === 'string') return typeof v !== 'object' || (SPAN.includes(field) && Array.isArray(v) && v.every(x => typeof x !== 'object' || !x))
  if (Array.isArray(kind)) {
    const single = typeof kind[0] === 'string' && (SCALARS.includes(kind[0]) || kind[0] === 'point')
    return Array.isArray(v) ? v.every(x => (x != null || field !== 'via') && fits(x, kind[0]) && (single || Array.isArray(kind[0]) || plain(x)))
      : LONE.includes(field) && typeof v !== 'object'
  }
  return plain(v) && Object.entries(v).every(([k, x]) => fits(x, kind[k] ?? kind['*'] ?? 'any', k))
}

/** An item with the fields that do not fit set aside, or null if one of them is needed. */
function item(v: unknown, kind: { [k: string]: Kind }, needs: string[]): Fields | null {
  if (!plain(v) || (v.id && typeof v.id === 'object')) return null
  const bad = Object.keys(v).filter(k => !fits(v[k], kind[k] ?? 'any', k))
  const usable = (k: string, x: unknown) => !blank(x) && !bad.includes(k)
    && (k === 'between' ? Array.isArray(x) && x.length === 2 && !x.some(blank) : k === 'ends' ? Array.isArray(x) && !x.some(blank) : typeof x !== 'object' && ((k !== 'from' && k !== 'to') || typeof x === 'string'))
  if (!needs.every(k => usable(k, v[k]))) return null
  if (!bad.length) return v
  return { ...Object.fromEntries(Object.entries(v).filter(([k]) => !bad.includes(k))), [UNREAD]: Object.fromEntries(bad.map(k => [k, v[k]])) }
}

/** A design as read, without what cannot be used, and that. An id left out takes the default the engine
 *  gives it, by its place among all the items, those taken out included. */
export function takeOut(raw: Fields): { raw: Fields; unread: Unread[] } {
  const out = { ...raw }, unread: Unread[] = []
  const list = (at: string, value: unknown, [of]: Kind[]): unknown[] => {
    if (value == null) return []
    if (!Array.isArray(value)) { unread.push({ at, value }); return [] }
    const kind = (typeof of === 'string' ? DEFS[of] : of) as { [k: string]: Kind }
    const prefix = { 'topology.segments': 'S', wires: 'W', labels: 'L', loads: 'LD' }[at]
    let n = 0
    return value.flatMap((v, index) => {
      if (plain(v)) n++
      const kept = item(v, kind, NEEDS[at] ?? [])
      if (!kept) { unread.push({ at, index, value: v }); return [] }
      return [prefix && blank(kept.id) ? { ...kept, id: prefix + n } : kept]
    })
  }
  for (const [key, kind] of Object.entries(DESIGN)) {
    const v = raw[key]
    if (v == null) continue
    if (Array.isArray(kind)) out[key] = list(key, v, kind)
    else if (typeof kind === 'object' && !plain(v)) { unread.push({ at: key, value: v }); delete out[key] }
    else if (key === 'topology') {
      const { nodes, segments } = kind as Record<string, Kind[]>, topo = v as Fields
      out[key] = { ...topo, nodes: list('topology.nodes', topo.nodes, nodes), segments: list('topology.segments', topo.segments, segments) }
    } else if (key === 'connections') {                              // the list a system is made from: each row on its own
      const { rows } = kind as Record<string, Kind[]>, listed = v as Fields
      out[key] = item({ ...listed, ...(listed.rows != null && { rows: list('connections.rows', listed.rows, rows) }) }, kind as { [k: string]: Kind }, [])
    } else if (key === 'system_view') {                              // where boxes are drawn: each place on its own
      const bad: Fields = {}, good: Fields = {}
      for (const [k, m] of Object.entries(v as Fields)) {
        const places = k === 'devices' || k === 'connectors' ? m : undefined
        if (!plain(places)) { bad[k] = m; continue }
        const wrong = Object.entries(places).filter(([, p]) => p == null || !fits(p, 'point'))
        if (wrong.length) bad[k] = Object.fromEntries(wrong)
        good[k] = Object.fromEntries(Object.entries(places).filter(([id]) => !wrong.some(([w]) => w === id)))
      }
      if (Object.keys(bad).length) unread.push({ at: key, value: bad })
      out[key] = good
    } else if (key === 'assembly') {
      const a = v as Fields, nets = a.networks
      if (typeof a.id === 'string' && a.id && typeof a.name === 'string' && Array.isArray(nets) && nets.every(n => typeof n === 'string')
        && nets.includes(a.network as string)) continue
      unread.push({ at: key, value: v }); delete out[key]
    } else if (typeof kind === 'object') out[key] = item(v, kind as { [k: string]: Kind }, [])
  }
  return { raw: out, unread }
}

/** An item with the fields set aside back in it; those given a value since are kept in its `x-unread`. */
const whole = <T>(v: T): T => {
  if (!plain(v) || !(UNREAD in v)) return v
  const { [UNREAD]: kept, ...rest } = v as Fields, all = Object.entries(kept as Fields)
  const since = all.filter(([k]) => rest[k] != null)
  return { ...rest, ...Object.fromEntries(all.filter(([k]) => rest[k] == null)),
    ...(since.length ? { 'x-unread': { ...rest['x-unread'] as object, ...Object.fromEntries(since) } } : {}) } as T
}

/** A design's file (`asFile`) with all that was taken out where it was. A section that could not be used
 *  and has been given something since keeps both: what was there is its first item, or, where the
 *  section is no list, its field `x-unread`. */
export function putBack(file: Fields, unread: Unread[] = []): Fields {
  const out = Object.fromEntries(Object.entries(file).map(([k, v]) => [k, Array.isArray(v) ? v.map(whole) : whole(v)]))
  for (const at of ['topology', 'connections'])
    if (plain(out[at])) out[at] = Object.fromEntries(Object.entries(out[at] as Fields).map(([k, v]) => [k, Array.isArray(v) ? v.map(whole) : v]))
  for (const { at, index, value } of unread) {
    const key = at.slice(at.indexOf('.') + 1), holder = (at === key ? out : out[at.slice(0, at.indexOf('.'))] ?? {}) as Fields, now = holder[key]
    if (index != null) holder[key] = [...(now as unknown[] ?? []).slice(0, index), value, ...(now as unknown[] ?? []).slice(index)]
    else if (empty(now) || (key === 'topology' && Object.values(now as Fields).every(empty))) holder[key] = value
    else if (Array.isArray(now)) holder[key] = [value, ...now]
    else holder[key] = plain(value) ? under(value, now as Fields) : { ...now as Fields, 'x-unread': value }
  }
  return out
}
/** `over` with what only `base` has added, in it and in the mappings both have. */
const under = (base: Fields, over: Fields): Fields => ({ ...base, ...over,
  ...Object.fromEntries(Object.keys(base).filter(k => plain(base[k]) && plain(over[k])).map(k => [k, { ...base[k] as Fields, ...over[k] as Fields }])) })

/** What is kept and not shown: where it is, what it says (`whole`, and `says` as much of it as is shown), and the design
 *  without it. Two items with one id can hold the very same: `nth` is which of those this one is, from 1. */
export function setAside(doc: Doc): { where: string; says: string; whole: string; nth: number; without: (d: Doc) => Doc }[] {
  const says = (v: unknown) => { const whole = JSON.stringify(v); return { whole, says: whole.length > 160 ? `${whole.slice(0, 160)}…` : whole } }
  const out = (doc.unread ?? []).map(u => ({ where: u.index == null ? u.at : `${u.at}[${u.index}]`, ...says(u.value),
    without: (d: Doc): Doc => { const { unread, ...rest } = d, left = unread?.filter(x => x !== u); return left?.length ? { ...rest, unread: left } : rest } }))
  const fields = (where: string, held: unknown, put: (d: Doc, next: (v: Fields) => Fields) => Doc) => {
    if (!plain(held) || !plain(held[UNREAD])) return
    for (const [k, v] of Object.entries(held[UNREAD] as Fields)) out.push({ where: `${where}: ${k}`, ...says(v), without: d => put(d, x => {
      const { [UNREAD]: all, ...rest } = x, { [k]: _, ...left } = all as Fields
      return Object.keys(left).length ? { ...rest, [UNREAD]: left } : rest
    }) })
  }
  for (const key of ['meta', 'allowance'] as const) fields(key, doc[key], (d, next) => ({ ...d, [key]: next(d[key] as Fields) }))
  const items = (at: string, list: unknown, put: (d: Doc, change: (l: Fields[]) => Fields[]) => Doc) => (Array.isArray(list) ? list as Fields[] : [])
    .forEach((x, i) => fields(String(x.id ?? `${at}[${i}]`), x, (d, next) => put(d, l => l.map((y, j) => (j === i ? next(y) : y)))))
  for (const [key, kind] of Object.entries(DESIGN)) if (Array.isArray(kind))
    items(key, doc[key as keyof Doc], (d, change) => ({ ...d, [key]: change(d[key as keyof Doc] as unknown as Fields[]) }))
  for (const key of ['nodes', 'segments'] as const)
    items(key, doc.topology[key], (d, change) => ({ ...d, topology: { ...d.topology, [key]: change(d.topology[key] as unknown as Fields[]) } as Doc['topology'] }))
  fields('connections', doc.connections, (d, next) => ({ ...d, connections: next(d.connections as Fields) }))
  items('connections.rows', doc.connections?.rows, (d, change) => ({ ...d, connections: { ...d.connections, rows: change(d.connections?.rows as Fields[]) } }))
  const met = new Map<string, number>()
  return out.map(x => { const key = `${x.where} ${x.whole}`, nth = (met.get(key) ?? 0) + 1; met.set(key, nth); return { ...x, nth } })
}
