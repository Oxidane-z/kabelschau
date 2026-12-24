// The formboard: the layout at full size, in millimetres, to print and lay wires on. It is made
// from the true-length preview, whose routed centre lines are as long as their segments say, and
// is cut into sheets of paper that overlap and say how they join.
import { type Doc, type Pos, type Report, housings, pinWorld, pinsOf, segFold, segPath, styleOf } from './doc'
import { lengthPreview, measured } from './lengthPreview'
import { join } from './needs'
import { coaxWires, madeHere, pitchText, wireEnds } from './tables'
import { looseWords } from './loose'
import { draftWords } from './release'
import { distances, tightest } from './routing'

export type Paper = 'A4' | 'A3'
const SIZES: Record<Paper, [number, number]> = { A4: [210, 297], A3: [297, 420] }
/** Left blank at every edge of a sheet (printers cannot reach it), and how far neighbours overlap. */
export const MARGIN = 10, OVERLAP = 10
/** Above and below the part of the board a sheet shows: what the sheet is, and the scale with the map of
 *  the sheets. Beside the board and not on it, where they would cover a table or a run. */
const HEAD = 9, FOOT = 12
/** How much of the board a sheet shows, across and down. */
export const shown = (paper: Paper, landscape: boolean): Pos => {
  const [w, h] = landscape ? [SIZES[paper][1], SIZES[paper][0]] : SIZES[paper]
  return [w - 2 * MARGIN, h - 2 * MARGIN - HEAD - FOOT]
}
const PAD = 14                      // blank board around the outermost part
/** Nails along a straight stretch are no further apart than this. A choice of ours: no standard gives one. */
export const NAIL_PITCH = 60
/** What the board says a length may be off by. Plus only, as IPC/WHMA-A-620 has it, but tighter than
 *  its table, which allows 25 mm on the shortest lead. */
export const TOLERANCE = '+3 mm or +2 %, whichever is more, and -0'
/** Ties on a bare run are no further apart than this. Ours too: NASA-STD-8739.4A asks 19 mm of
 *  space-grade bundles this thin, which is more than a bench harness needs. */
export const TIE_PITCH = 40
const COVER = ['', '2.4 1.2', '0.7 1', '4 1 0.8 1']   // one line style per kind of covering, in order of appearance
const CHAR = 1.27, ROW = 3          // a letter and a row of a connector's table
const DEPTH = 8                     // how deep a connector's outline is drawn: nominal, not the housing's size

/** Where a table is tried, from where it would best be: nearest first, in smaller steps close by. */
const [NEAR, FAR] = [[40, 6, 3], [600, 15, 6]].map(([far, sx, sy]) => {
  const steps = (by: number) => Array.from({ length: 2 * Math.floor(far / by) + 1 }, (_, i) => (i - Math.floor(far / by)) * by)
  return steps(sx).flatMap(dx => steps(sy).map(dy => [dx, dy] as Pos)).sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]))
})

type Box = [number, number, number, number]
export interface Run { id: string; pts: Pos[]; length_mm: number | null; drawn_mm: number; nts: boolean; tight: boolean }
export interface Board {
  width: number; height: number
  /** SVG content in millimetres, origin at the board's top left */
  body: string
  runs: Run[]
  /** what a sheet edge should not cut: each connector with its table, and the notes */
  outlines: { id: string; box: Box }[]
  /** where nails go, each beside its run */
  nails: { run: string; at: Pos }[]
  /** what is written beside each connector: a header and one row per wire end or empty cavity */
  tables: { id: string; rows: string[][] }[]
  /** where a bare run is tied, in mm from its first end */
  ties: { run: string; at_mm: number }[]
  /** where each covering starts and stops, in mm from the first end of its run */
  covers: { run: string; covering: string; from_mm: number; to_mm: number }[]
  /** the marks A, B, C and D */
  marks: Pos[]
  /** from mark A to mark B, and from C to D */
  diagonal: number
}

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const n2 = (v: number) => (Math.round(v * 100) / 100).toString()
const d = (pts: Pos[]) => 'M' + pts.map(p => `${n2(p[0])},${n2(p[1])}`).join(' L')
const text = (x: number, y: number, s: unknown, size: number | string = 2.6, opts = '') =>
  `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" ${opts}>${esc(s)}</text>`
const cross = (p: Pos, r: number) =>
  `<path d="M${n2(p[0] - r)},${n2(p[1])} H${n2(p[0] + r)} M${n2(p[0])},${n2(p[1] - r)} V${n2(p[1] + r)}" stroke="#000" stroke-width="0.3" fill="none"/>`

/** A 100 mm scale with a tick every 10 mm, to check that the print came out at full size. */
function checkScale(x: number, y: number): string {
  const ticks = Array.from({ length: 11 }, (_, i) => `M${x + i * 10},${y} v${i % 5 ? -1.5 : -3}`).join(' ')
  return `<g><path d="M${x},${y} H${x + 100} ${ticks}" stroke="#000" stroke-width="0.25" fill="none"/>`
    + text(x + 50, y - 4, '100 mm: measure this before use', 2.4, 'text-anchor="middle"') + '</g>'
}

/** The whole board. Null when no segment has a length, so nothing can be drawn to size. */
export function board(source: Doc, report: Report | null): Board | null {
  if (!source.topology.segments.some(measured)) return null
  // every run bent no tighter than its bundle allows, in millimetres; a run that cannot then be
  // as long as it should (too short for its turn) keeps the editor's bend and says so
  const plain = lengthPreview(source, report?.segment_load)
  const bend: Record<string, number> = Object.fromEntries(Object.entries(report?.segments ?? {})
    // a run shorter than its radius has no room to turn at it: it is drawn as the editor has it, and says so if it bends
    .map(([id, v]) => [id, v.min_bend_mm ?? 0] as const)             // null where a coax gives none: as if nothing were known
    .filter(([id, least]) => least > 0 && least <= Number(source.topology.segments.find(s => s.id === id)?.length_mm ?? 0)))
  // the layout is found by trial, and may miss a length at one radius yet meet it a little wider
  const least = { ...bend }, wider = [1.1, 1.25], tried: Record<string, number> = {}
  let preview = plain
  for (let pass = 0; pass < 10 && Object.keys(bend).length; pass++) {
    preview = lengthPreview(source, report?.segment_load, bend)
    const worse = preview.approximate.filter(id => !plain.approximate.includes(id))
    if (!worse.length) break
    // the runs that fail, or a run next to them that still asks for its radius
    const failing = worse.filter(id => id in bend)
    for (const id of failing.length ? failing : Object.keys(bend).slice(0, 1)) {
      const next = wider[tried[id] ?? 0]
      tried[id] = (tried[id] ?? 0) + 1
      if (next) bend[id] = least[id] * next
      else delete bend[id]
    }
    if (!Object.keys(bend).length) preview = plain
  }
  const doc = preview.doc, k = 1 / preview.scale
  const coax = coaxWires(doc, report), twists = madeHere(report), twistOf = new Map(twists.flatMap(t => t.wires.map(w => [w, t.twist] as const)))
  const boxes = housings(doc), mm = (p: Pos): Pos => [p[0] * k, p[1] * k]
  const runs: Run[] = [], met = new Map<string, { at: Pos; dir: Pos }[]>()      // where the runs end at each part
  for (const s of doc.topology.segments) {
    const path = segPath(doc, s, report?.segment_load[s.id]?.length, boxes, (bend[s.id] ?? 0) * preview.scale)
    if (!path || path.length < 2) continue
    const pts = path.map(mm), len = distances(pts)
    const least = report?.segments?.[s.id]?.min_bend_mm ?? 0, legs = segFold(doc, s, report?.segment_load[s.id]?.length, boxes, (bend[s.id] ?? 0) * preview.scale)?.legs
    const drawn = Math.min(...(legs ?? [path]).map(tightest)) * k      // a fold is a crease, not a bend: each side of it by itself
    runs.push({ id: s.id, pts, length_mm: measured(s) ? Number(s.length_mm) : null, drawn_mm: len[len.length - 1],
      nts: !measured(s) || preview.approximate.includes(s.id), tight: least > 0 && Number.isFinite(drawn) && drawn < least * 0.98 })
    const heading = (a: Pos, b: Pos): Pos => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
    const meet = (id: string, end: { at: Pos; dir: Pos }) => met.set(id, [...(met.get(id) ?? []), end])
    meet(s.between[0], { at: pts[0], dir: heading(pts[1], pts[0]) })
    meet(s.between[1], { at: pts[pts.length - 1], dir: heading(pts[pts.length - 2], pts[pts.length - 1]) })
  }
  // a part that several runs reach: the middle of where they end, and the way they come in on the whole
  const ends = new Map([...met].map(([id, list]) => {
    const mean = (f: (e: { at: Pos; dir: Pos }) => number) => list.reduce((v, e) => v + f(e), 0) / list.length
    const dx = mean(e => e.dir[0]), dy = mean(e => e.dir[1]), l = Math.hypot(dx, dy)
    const dir: Pos = l > 0.2 ? [dx / l, dy / l] : list[0].dir
    const at: Pos = [mean(e => e.at[0]), mean(e => e.at[1])], n: Pos = [-dir[1], dir[0]]
    return [id, { at, dir, spread: Math.max(...list.map(e => Math.abs((e.at[0] - at[0]) * n[0] + (e.at[1] - at[1]) * n[1]))) }] as const
  }))

  // connectors first: how wide the row of pins is, where each pin lies on the edge the wires enter
  // by (the datum that lengths are measured to), and how far back the wires leave the bundle
  const plugs = new Map(doc.connectors.flatMap(c => {
    const end = ends.get(c.id)
    if (!end) return []
    const style = styleOf(doc, c) as (Record<string, unknown> | undefined), pins = pinsOf(doc, c)
    const pitch = Number(style?.pitch_mm) || 2.5, { at, dir } = end, n: Pos = [-dir[1], dir[0]]
    // the pins in columns across the outline, in the order the editor draws them
    const spots = pins.map(pin => pinWorld(doc, `${c.id}.${pin}`) ?? [0, 0] as Pos)
    const across = spots.map(w => Math.round((w[0] * n[0] + w[1] * n[1]) * 10) / 10)
    const cols = [...new Set(across)].sort((x, y) => x - y), col = across.map(x => cols.indexOf(x))
    // the pitch is from one pin to the next of its own row, and the pins of a staggered row stand between those
    const deep = spots.map(w => Math.round(w[0] * dir[0] + w[1] * dir[1]))
    const next = col.flatMap((x, i) => { const on = col.filter((y, j) => y > x && deep[j] === deep[i]); return on.length ? [Math.min(...on) - x] : [] })
    const step = pitch / (next.length ? Math.min(...next) : 1)
    const wide = Math.max((cols.length - 1) * step + pitch + 2, 2 * end.spread + 2)
    const pinAt = new Map(pins.map((pin, i) => {
      const off = (col[i] - (cols.length - 1) / 2) * step
      return [pin, [at[0] + n[0] * off, at[1] + n[1] * off] as Pos]
    }))
    return [[c.id, { c, pins, at, dir, n, wide, pinAt, fan: Math.min(14, Math.max(6, wide * 0.6)) }] as const]
  }))
  /** the point a distance along a run, and the way the run heads there */
  const spot = (pts: Pos[], len: number[], dist: number) => {
    const want = Math.min(len[len.length - 1], Math.max(0, dist)), j = Math.min(pts.length - 1, Math.max(1, len.findIndex(v => v >= want)))
    const a = pts[j - 1], b = pts[j], span = len[j] - len[j - 1] || 1, u = (want - len[j - 1]) / span
    return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] as Pos, t: [(b[0] - a[0]) / span, (b[1] - a[1]) / span] as Pos }
  }

  const out: string[] = [], outlines: Board['outlines'] = [], nails: Board['nails'] = [], tables: Board['tables'] = []
  const ties: Board['ties'] = [], covers: Board['covers'] = [], kinds: string[] = []
  const reach: Pos[] = runs.flatMap(r => r.pts)
  // where the housings with their names are, and then every text and table: nothing is put over another
  // where there is room beside it
  const taken: Box[] = [...plugs.values()].map(({ c, at, dir, n, wide }) => {
    const far = DEPTH + 6, long = (c.id + (c.label ? '  ' + c.label : '')).length * 1.85, flat = Math.abs(dir[0]) > 0.7
    const pts: Pos[] = [[-wide / 2, 0], [wide / 2, 0], [wide / 2, far], [-wide / 2, far]].map(([a, l]) => [at[0] + n[0] * a + dir[0] * l, at[1] + n[1] * a + dir[1] * l])
    const cx = at[0] + dir[0] * far, reachX = flat ? [cx, cx + (dir[0] > 0 ? long : -long)] : [cx - long / 2, cx + long / 2]
    return [Math.min(...pts.map(q => q[0]), ...reachX), Math.min(...pts.map(q => q[1])) - 1, Math.max(...pts.map(q => q[0]), ...reachX), Math.max(...pts.map(q => q[1])) + 1]
  })
  const over = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const dense = new Map(runs.map(r => {
    const len = distances(r.pts), total = len[len.length - 1], n = Math.ceil(total / 1.5)
    return [r.id, Array.from({ length: n + 1 }, (_, i) => spot(r.pts, len, total * i / n).p)] as const
  }))
  // runs: the bundle at its estimated width, its centre line to lay the wires along, its length as
  // a dimension from end to end, and where nails hold it
  for (const r of runs) {
    const s = doc.topology.segments.find(x => x.id === r.id)!, info = report?.segments?.[r.id]
    const dash = r.nts ? ' stroke-dasharray="3 2"' : '', thick = Math.max(1.2, info?.diameter_mm ?? 0)
    out.push(`<path d="${d(r.pts)}" stroke="#d3dbe0" stroke-width="${n2(thick)}" fill="none" stroke-linecap="butt"/>`)
    out.push(`<path d="${d(r.pts)}" stroke="#000" stroke-width="0.3" fill="none"${dash}/>`)
    const len = distances(r.pts), total = len[len.length - 1]
    // the dimension: a line beside the run from one end to the other, on the upper or right side
    const mid = spot(r.pts, len, total * (s.fold ? 0.25 : 0.5)), left: Pos = [-mid.t[1], mid.t[0]]
    const side = left[1] < -0.3 || (Math.abs(left[1]) <= 0.3 && left[0] > 0) ? 1 : -1, gap = thick / 2 + 4.5
    const beside = (dist: number, off: number): Pos => { const { p, t } = spot(r.pts, len, dist); return [p[0] - t[1] * side * off, p[1] + t[0] * side * off] }
    const steps = Math.max(2, Math.ceil(total / 2)), line = Array.from({ length: steps + 1 }, (_, i) => beside(total * i / steps, gap))
    out.push(`<path d="${d(line)}" stroke="#000" stroke-width="0.18" fill="none"${dash}/>`)
    for (const [dist, back] of [[0, 1], [total, -1]] as const) {
      const tip = beside(dist, gap), { t } = spot(r.pts, len, dist), nx = -t[1] * side, ny = t[0] * side
      const barb = (w: number): Pos => [tip[0] + t[0] * back * 2.2 + nx * w, tip[1] + t[1] * back * 2.2 + ny * w]
      out.push(`<path d="${d([beside(dist, thick / 2 + 0.8), beside(dist, gap + 1.5)])}" stroke="#000" stroke-width="0.18"/>`,
        `<path d="${d([tip, barb(0.6), barb(-0.6)])} Z"/>`)
    }
    // a covering: a line along each side of the bundle from where it starts to where it stops,
    // short of a fan-out and of a branch point; a bare run is tied instead
    const lead = (id: string) => plugs.get(id)?.fan ?? Math.min(8, total / 3)
    const bare0 = Math.min(lead(s.between[0]) + 2, total / 2), bare1 = Math.max(total - lead(s.between[1]) - 2, total / 2)
    const across = (dist: number, reach: number, width: number, fill = '#000') => {
      const { p, t } = spot(r.pts, len, dist), c = (u: number, v: number): Pos => [p[0] + t[0] * u - t[1] * v, p[1] + t[1] * u + t[0] * v]
      return `<path d="${d([c(-width / 2, -reach), c(width / 2, -reach), c(width / 2, reach), c(-width / 2, reach)])} Z" fill="${fill}" stroke="#000" stroke-width="0.2"/>`
    }
    let covered = ''
    if (s.covering && bare1 - bare0 > 4) {
      const kind = String(s.covering)
      if (!kinds.includes(kind)) kinds.push(kind)
      const n = Math.max(2, Math.ceil((bare1 - bare0) / 2)), edge = (w: number) => Array.from({ length: n + 1 }, (_, i) => {
        const { p, t } = spot(r.pts, len, bare0 + (bare1 - bare0) * i / n); return [p[0] - t[1] * w, p[1] + t[0] * w] as Pos })
      const style = COVER[kinds.indexOf(kind) % COVER.length]
      for (const w of [-1, 1]) out.push(`<path d="${d(edge(w * (thick / 2 + 0.55)))}" stroke="#000" stroke-width="0.45" fill="none"${style ? ` stroke-dasharray="${style}"` : ''}/>`)
      out.push(across(bare0, thick / 2 + 1.2, 0.5), across(bare1, thick / 2 + 1.2, 0.5))
      covers.push({ run: r.id, covering: kind, from_mm: bare0, to_mm: bare1 })
      covered = `${kind} ${n2(Math.round(bare0))} to ${n2(Math.round(bare1))}`
    } else if (bare1 - bare0 > 8) {
      const places = Math.max(1, Math.ceil((bare1 - bare0 - 2) / TIE_PITCH))
      for (let i = 0; i <= places; i++) {
        const at = bare0 + 1 + (bare1 - bare0 - 2) * i / places
        ties.push({ run: r.id, at_mm: at })
        out.push(across(at, thick / 2 + 1.3, 1.3, '#fff'))
      }
    }
    // how many wires, and how many of them are coax or twisted
    const load = report?.segment_load[r.id] ?? [], coaxes = load.filter(w => coax.has(w) && coax.get(w)![1] !== 'shield').length, turned = load.filter(w => twistOf.has(w)).length
    const some = [coaxes && `${coaxes} coax`, turned && `${turned} twisted`].filter(Boolean).join(', ')
    const wires = !info?.wires ? '' : coaxes === info.wires ? some : `${info.wires} wire${info.wires > 1 ? 's' : ''}${some && ` (${some})`}`
    const more = [wires, info?.diameter_mm ? `⌀${info.diameter_mm}` : '', covered || (s.covering ? String(s.covering) : ''),
      r.tight ? `bend drawn tighter than R${info?.min_bend_mm}` : ''].filter(Boolean).join(' · ')
    // its name and length, and under that what it is, by the middle of the dimension; or further along,
    // where another run or its text is in the way there
    const name = `${r.id}  ${r.length_mm == null ? 'no length' : n2(r.length_mm)}${r.nts ? '  NTS' : ''}`
    const places = [s.fold ? 0.25 : 0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].map(u => {
      const at = beside(total * u, gap + 1.5), { t } = spot(r.pts, len, total * u), nx = -t[1] * side, ny = t[0] * side
      const anchor = nx > 0.5 ? 'start' : nx < -0.5 ? 'end' : 'middle', lift = ny > 0.5 ? 3 : Math.abs(ny) <= 0.5 ? 1 : 0
      const y = at[1] + lift - (ny < -0.5 && more ? 3.2 : 0), wide = Math.max(name.length * 3, more.length * 2.3) * 0.56
      const x = at[0] - (anchor === 'middle' ? wide / 2 : anchor === 'end' ? wide : 0), box: Box = [x, y - 2.4, x + wide, y + (more ? 3.8 : 0.6)]
      const hit = taken.reduce((v, b) => v + over(box, b), 0)
        + runs.reduce((v, o) => v + (o.id === r.id ? 0 : 2 * dense.get(o.id)!.filter(q => q[0] > box[0] && q[0] < box[2] && q[1] > box[1] - 0.8 && q[1] < box[3] + 0.8).length), 0)
      return { at, anchor, y, box, hit }
    })
    const place = places.reduce((best, p) => (p.hit < best.hit - 0.01 ? p : best))
    taken.push(place.box)
    out.push(text(place.at[0], place.y, name, 3, `font-weight="700" text-anchor="${place.anchor}"`))
    if (more) out.push(text(place.at[0], place.y + 3.2, more, 2.3, `fill="#444" text-anchor="${place.anchor}"`))
    if (s.fold) { const f = mm(s.fold); out.push(cross(f, 4), text(f[0] + 2.5, f[1] + 4.5, 'fold', 2.3)) }
    // nails, a pair with the run between them: where the wires leave for a housing, a little way
    // from a branch point, in the middle of every bend, and along straight stretches
    const held = [Math.min(lead(s.between[0]), total / 2), Math.max(total - lead(s.between[1]), total / 2)]
    let from = -1
    for (let i = 1; i < r.pts.length; i++) {
      const turning = i < r.pts.length - 1 && Math.abs(Math.atan2(
        (r.pts[i][0] - r.pts[i - 1][0]) * (r.pts[i + 1][1] - r.pts[i][1]) - (r.pts[i][1] - r.pts[i - 1][1]) * (r.pts[i + 1][0] - r.pts[i][0]),
        (r.pts[i][0] - r.pts[i - 1][0]) * (r.pts[i + 1][0] - r.pts[i][0]) + (r.pts[i][1] - r.pts[i - 1][1]) * (r.pts[i + 1][1] - r.pts[i][1]))) > 0.02
      if (turning && from < 0) from = i
      if (!turning && from >= 0) { held.push((len[from] + len[i - 1]) / 2); from = -1 }
    }
    held.sort((x, y) => x - y)
    const kept = held.filter((v, i) => i === 0 || v - held[i - 1] >= 6)
    for (let i = kept.length - 1; i > 0; i--) {
      const more = Math.ceil((kept[i] - kept[i - 1]) / NAIL_PITCH) - 1
      for (let j = more; j >= 1; j--) kept.splice(i, 0, kept[i - 1] + (kept[i] - kept[i - 1]) * j / (more + 1))
    }
    for (const dist of kept) for (const w of [-1, 1]) {
      const { p, t } = spot(r.pts, len, dist), q: Pos = [p[0] - t[1] * w * (thick / 2 + 1.7), p[1] + t[0] * w * (thick / 2 + 1.7)]
      nails.push({ run: r.id, at: q })
      out.push(`<circle cx="${n2(q[0])}" cy="${n2(q[1])}" r="0.9" fill="#fff" stroke="#000" stroke-width="0.25"/><path d="M${n2(q[0] - 0.9)},${n2(q[1])} h1.8 M${n2(q[0])},${n2(q[1] - 0.9)} v1.8" stroke="#000" stroke-width="0.2"/>`)
    }
    // labels on this run, at their distance from its first end
    for (const l of report?.labels ?? []) {
      if (l.where !== r.id || l.at_mm == null || !l.run_mm) continue
      const { p, t } = spot(r.pts, len, Math.min(1, l.at_mm / l.run_mm) * total), words = `${l.label} “${l.text}” @ ${n2(l.at_mm)}`
      // away from the dimension, or on its side where that is free
      const [{ lx, ly, box }] = [1, -1].map(way => {
        const lx = t[1] * side * way, ly = -t[0] * side * way, x = p[0] + lx * 5 + 1, y = p[1] + ly * 5 + (ly > 0 ? 2 : 0)
        const box: Box = [x, y - 2, x + words.length * 1.3, y + 0.6]
        return { lx, ly, box, hit: taken.reduce((v, b) => v + over(box, b), 0) }
      }).sort((a, b) => a.hit - b.hit)
      taken.push(box)
      out.push(`<path d="M${n2(p[0] - lx * 3)},${n2(p[1] - ly * 3)} L${n2(p[0] + lx * 4)},${n2(p[1] + ly * 4)}" stroke="#000" stroke-width="0.8"/>`)
      out.push(text(p[0] + lx * 5 + 1, p[1] + ly * 5 + (ly > 0 ? 2 : 0), words, 2.3))
    }
  }
  // branch points, with the splices made there
  for (const node of doc.topology.nodes) {
    const p = ends.get(node.id)?.at ?? (node.pos ? mm(node.pos) : null)
    if (!p) continue
    reach.push(p)
    const spliced = doc.splices.filter(s => s.at === node.id).map(s => s.id), loose = (doc.loose_ends ?? []).filter(e => e.at === node.id)
    out.push(cross(p, 4), `<circle cx="${n2(p[0])}" cy="${n2(p[1])}" r="1.6" fill="none" stroke="#000" stroke-width="0.3"/>`,
      text(p[0] + 5, p[1] + 8, node.id + (spliced.length ? `  splice ${spliced.join(', ')}` : '')
        + (loose.length ? `  no connector: ${loose.map(e => `${e.id} ${looseWords(e)}`).join('; ')}` : ''), 2.6, 'font-weight="700"'))
  }
  // connectors: an outline behind the datum, the wires fanned out to their pins, and what goes in
  // every cavity
  const inside = [...runs.flatMap(r => r.pts), ...[...plugs.values()].map(p => p.at)]
  const across = [Math.min(...inside.map(p => p[0])), Math.max(...inside.map(p => p[0]))], down = [Math.min(...inside.map(p => p[1])), Math.max(...inside.map(p => p[1]))]
  for (const { c, pins, at, dir, n, wide, pinAt, fan } of plugs.values()) {
    const corner = (across: number, along: number): Pos => [at[0] + n[0] * across + dir[0] * along, at[1] + n[1] * across + dir[1] * along]
    const shape = [corner(-wide / 2, 0), corner(wide / 2, 0), corner(wide / 2, DEPTH), corner(-wide / 2, DEPTH)]
    const here = (report ? wireEnds(report) : []).filter(e => e.at.startsWith(c.id + '.'))
    // each wire from where it leaves its bundle to its pin
    for (const e of here) {
      const pin = pinAt.get(e.at.slice(c.id.length + 1)), route = report?.routes?.[e.wire] ?? []
      const run = runs.find(r => route.includes(r.id) && doc.topology.segments.find(s => s.id === r.id)!.between.includes(c.id))
        ?? runs.find(r => doc.topology.segments.find(s => s.id === r.id)!.between.includes(c.id))
      if (!pin || !run) continue
      const len = distances(run.pts), total = len[len.length - 1], first = doc.topology.segments.find(s => s.id === run.id)!.between[0] === c.id
      const leave = spot(run.pts, len, first ? Math.min(fan, total / 2) : Math.max(total - fan, total / 2)).p
      out.push(`<path d="${d([leave, pin])}" stroke="#000" stroke-width="0.22" fill="none"/>`)
    }
    out.push(`<path d="${d(shape)} Z" fill="#fff" stroke="#000" stroke-width="0.3"/>`,
      `<path d="${d([corner(-wide / 2 - 2.5, 0), corner(wide / 2 + 2.5, 0)])}" stroke="#000" stroke-width="0.7"/>`)
    const p1 = pinAt.get(pins[0])
    if (p1) out.push(`<circle cx="${n2(p1[0] + dir[0] * 1.6)}" cy="${n2(p1[1] + dir[1] * 1.6)}" r="0.8"/>`,
      text(p1[0] + dir[0] * 4.6 - 0.7, p1[1] + dir[1] * 4.6 + 0.9, '1', 2.2))
    // its name beyond the outline, written away from it so that the two never overlap
    const name = c.id + (c.label ? '  ' + c.label : ''), flat = Math.abs(dir[0]) > 0.7
    const t = flat ? corner(0, DEPTH + 2) : corner(0, DEPTH + (dir[1] > 0 ? 5 : 3))
    out.push(text(t[0], t[1] + (flat ? 1 : 0), name, 3, `font-weight="700" text-anchor="${flat ? (dir[0] > 0 ? 'start' : 'end') : 'middle'}"`))
    // the table: one row per wire end, and the empty cavities of a small housing
    const rows: string[][] = [['PIN', 'WIRE', 'COLOUR', 'SIZE', 'SIGNAL', 'TO', 'TERMINAL']]
    for (const pin of pins) {
      const mine = here.filter(e => e.at === `${c.id}.${pin}`)
      for (const e of mine) {
        const w = doc.wires.find(x => x.id === e.wire)
        rows.push([pin, e.wire, e.color, e.awg != null ? String(e.awg) : e.mm2 != null ? `${e.mm2} mm²` : coax.get(e.wire)?.join(': ') ?? '', e.signal, (e.end === 'from' ? w?.to : w?.from) ?? '', e.terminal || (e.finish ?? '')])
      }
      if (!mine.length && pins.length <= 16) rows.push([pin, '–', '', '', '', 'empty', ''])
    }
    if (here.some(e => twistOf.has(e.wire))) rows.forEach((r, i) => r.splice(2, 0, i ? twistOf.get(r[1]) ?? '' : 'TWIST'))
    const widths = rows[0].map((_, i) => (Math.max(...rows.map(r => r[i].length)) + 1.5) * CHAR), tw = widths.reduce((x, y) => x + y, 0), th = rows.length * ROW
    // beside the name where that is free; else as near as it can be without covering a run, a housing or another table
    const wantX = flat ? (dir[0] > 0 ? t[0] : t[0] - tw) : t[0] - tw / 2, wantY = !flat && dir[1] < 0 ? t[1] - 4 - th : t[1] + 3
    const free = (x: number, y: number) => !taken.some(b => x < b[2] + 2 && x + tw > b[0] - 2 && y < b[3] + 2 && y + th > b[1] - 2)
      && !runs.some(r => r.pts.some(q => q[0] > x - 4 && q[0] < x + tw + 4 && q[1] > y - 4 && q[1] < y + th + 4))
    // far from it, first where the board is anyway: a table beyond the last run is paper for nothing else
    const within = (x: number, y: number) => x >= across[0] && x + tw <= across[1] && y >= down[0] && y + th <= down[1]
    const [dx, dy] = NEAR.find(([dx, dy]) => free(wantX + dx, wantY + dy)) ?? FAR.find(([dx, dy]) => within(wantX + dx, wantY + dy) && free(wantX + dx, wantY + dy))
      ?? FAR.find(([dx, dy]) => free(wantX + dx, wantY + dy)) ?? [0, 0], tx = wantX + dx, ty = wantY + dy
    // a table that had to move says whose it is
    if (dx || dy) out.push(text(tx, ty - 0.8, c.id, 2.3, 'font-weight="700"'))
    taken.push([tx, ty, tx + tw, ty + th])
    out.push(`<rect x="${n2(tx)}" y="${n2(ty)}" width="${n2(tw)}" height="${n2(th)}" fill="#fff" stroke="#000" stroke-width="0.2"/>`,
      `<path d="M${n2(tx)},${n2(ty + ROW)} h${n2(tw)}" stroke="#000" stroke-width="0.2"/>`)
    rows.forEach((row, j) => { let x = tx + CHAR * 0.75; row.forEach((cell, i) => { if (cell) out.push(text(x, ty + j * ROW + ROW - 0.8, cell, 2.1, j ? '' : 'font-weight="700"')); x += widths[i] }) })
    tables.push({ id: c.id, rows })
    const xs = [...shape.map(p => p[0]), flat ? t[0] + (dir[0] > 0 ? 1 : -1) * name.length * 1.85 : t[0] - name.length * 0.93, flat ? t[0] : t[0] + name.length * 0.93], ys = [...shape.map(p => p[1]), t[1] - 3]
    // the housing and its table on one sheet, unless the table is too far away for that: then each on one
    const table: Box = [tx, dx || dy ? ty - 3 : ty, tx + tw, ty + th], housing: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    const both: Box = [Math.min(housing[0], table[0]), Math.min(housing[1], table[1]), Math.max(housing[2], table[2]), Math.max(housing[3], table[3])]
    outlines.push(...(Math.abs(dx) + Math.abs(dy) > 60 ? [{ id: c.id, box: housing }, { id: `the table of ${c.id}`, box: table }] : [{ id: c.id, box: both }]))
    reach.push([both[0], both[1]], [both[2], both[3]])
  }
  if (!reach.length) return null
  // move everything so the outermost part is PAD from the top left, with room for the texts beside runs
  const x0 = Math.min(...reach.map(p => p[0])) - PAD, y0 = Math.min(...reach.map(p => p[1])) - PAD
  const width = Math.max(Math.max(...reach.map(p => p[0])) - x0 + PAD + 30, 190), drawn = Math.max(...reach.map(p => p[1])) - y0 + PAD
  const shift = (p: Pos): Pos => [p[0] - x0, p[1] - y0]
  // four marks to check that joined sheets lie square, and how to read the board
  const right = Math.max(...reach.map(p => p[0])) - x0 + PAD - 5        // just beyond the outermost part, so no sheet is printed for a mark alone
  const corners: Pos[] = [[5, 16], [right, drawn - 5], [right, 16], [5, drawn - 5]], diagonal = Math.hypot(right - 5, drawn - 21)
  const frame = corners.map((p, i) => cross(p, 3) + `<circle cx="${n2(p[0])}" cy="${n2(p[1])}" r="1.8" fill="none" stroke="#000" stroke-width="0.25"/>`
    + text(p[0] + (p[0] < 20 ? 3 : -5.5), p[1] + (p[1] < 20 ? 5.5 : -3), 'ABCD'[i], 2.8, 'font-weight="700"')).join('')
  const notes = [
    'NOTES',
    '1. Lengths are in mm along the centre line, from the centre of a branch point (+) to the thick datum line of a housing: the face its wires enter by.',
    `2. Length tolerance${doc.meta?.length_tolerance ? '' : ' unless the design states another'}: ${String(doc.meta?.length_tolerance || TOLERANCE).replace(/\.$/, '')}.`,
    `3. ⊕ nails, in pairs with the bundle between them: at each fan-out, by each branch point, in each bend, and no further apart than ${NAIL_PITCH} mm.`,
    '4. Housings are outlines of nominal size, their pins spaced at the pitch. The wires fan out to their pins from the last pair of nails.',
    `5. ▯ a tie on a bare run: after each fan-out, by each branch point, and no further apart than ${TIE_PITCH} mm.`,
    '6. A covering is the line along each side of its bundle, between two bars; where it starts and stops is written in mm from the first end of the run' + (kinds.length ? ' (kinds below).' : '.'),
    '7. Bends are drawn at the least bend radius of the bundle, unless the run says otherwise.',
    '8. A dashed run or dimension is not to scale (NTS): cut to the length written, not to the drawing.',
    `9. After joining the sheets, measure A to B and C to D: both ${n2(Math.round(diagonal * 10) / 10)} mm when the board lies square and at full size.`,
  ]
  const byHand = twists.filter(t => !t.cable && t.wires.length > 1)       // the cores of a cable are bought twisted
  if (byHand.length) notes.push(`${notes.length}. Twist together before laying: ${byHand.map(t => `${join(t.wires)}, ${pitchText(t)}`).join('; ')}.`)
  // in lines short enough to stay on one sheet, the later lines of a note set in
  const lines = notes.flatMap(note => {
    const fit: string[] = []
    for (const word of note.split(' ')) {
      if (fit.length && (fit[fit.length - 1] + ' ' + word).length <= 96) fit[fit.length - 1] += ' ' + word
      else fit.push((fit.length ? '   ' : '') + word)
    }
    return fit
  })
  const legend = kinds.map((kind, i) => `<path d="M${8 + i * 48},${n2(drawn + 5 + lines.length * 3.4 + 1)} h14" stroke="#000" stroke-width="0.45"${COVER[i % COVER.length] ? ` stroke-dasharray="${COVER[i % COVER.length]}"` : ''}/>`
    + text(24 + i * 48, drawn + 5 + lines.length * 3.4 + 1.8, kind, 2.3)).join('')
  const block = legend + lines.map((line, i) => text(8, drawn + 5 + i * 3.4, line, 2.3, i ? '' : 'font-weight="700"')).join('')
  return {
    width, height: drawn + lines.length * 3.4 + 10, diagonal,
    body: `<g font-family="ui-monospace, Consolas, monospace"><g transform="translate(${n2(-x0)},${n2(-y0)})">${out.join('')}</g>${frame}${block}</g>`,
    runs: runs.map(r => ({ ...r, pts: r.pts.map(shift) })),
    outlines: [...outlines.map(o => ({ id: o.id, box: [o.box[0] - x0, o.box[1] - y0, o.box[2] - x0, o.box[3] - y0] as Box })),
      { id: 'notes', box: [6, drawn, 8 + 99 * CHAR, drawn + lines.length * 3.4 + 8] as Box }],
    nails: nails.map(v => ({ run: v.run, at: shift(v.at) })), tables, marks: corners, ties, covers,
  }
}

export interface Tiling {
  paper: Paper; landscape: boolean; cols: number; rows: number
  /** how far the board is moved right and down on the sheets, to keep connectors whole */
  shift: Pos
  /** connectors that no single sheet holds whole */
  split: string[]
  /** the sheets that have something on them, as [column, row] */
  used: [number, number][]
}

/** How the board is cut into sheets: the way up and the shift that split the fewest connectors,
 *  and then use the fewest sheets. */
export function tiling(b: Board, paper: Paper): Tiling {
  let best: Tiling | null = null, score = [Infinity, Infinity, Infinity]
  for (const landscape of [false, true]) {
    const [pw, ph] = shown(paper, landscape)
    const sx = pw - OVERLAP, sy = ph - OVERLAP
    const count = (total: number, page: number, step: number) => (total <= page ? 1 : Math.ceil((total - page) / step) + 1)
    const whole = (lo: number, hi: number, page: number, step: number) => {       // some sheet holds lo..hi
      const i = Math.max(0, Math.floor(lo / step))
      return hi <= i * step + page || (i > 0 && lo >= (i - 1) * step && hi <= (i - 1) * step + page)
    }
    for (let dx = 0; dx < sx; dx += 5) for (let dy = 0; dy < sy; dy += 5) {
      const cols = count(b.width + dx, pw, sx), rows = count(b.height + dy, ph, sy)
      const split = b.outlines.filter(o => !whole(o.box[0] + dx, o.box[2] + dx, pw, sx) || !whole(o.box[1] + dy, o.box[3] + dy, ph, sy)).map(o => o.id)
      const s = [split.length, cols * rows, dx + dy]
      if (s[0] < score[0] || (s[0] === score[0] && (s[1] < score[1] || (s[1] === score[1] && s[2] < score[2])))) {
        score = s
        best = { paper, landscape, cols, rows, shift: [dx, dy], split, used: [] }
      }
      if (!split.length && cols * rows === 1) break
    }
  }
  const t = best!, [pw, ph] = shown(paper, t.landscape)
  const marks = [...b.marks, ...b.runs.flatMap(r => r.pts), ...b.outlines.flatMap(o => [[o.box[0], o.box[1]], [o.box[2], o.box[3]], [o.box[0], o.box[3]], [o.box[2], o.box[1]]] as Pos[])]
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    const x = i * (pw - OVERLAP) - t.shift[0], y = j * (ph - OVERLAP) - t.shift[1]
    if (marks.some(p => p[0] >= x && p[0] <= x + pw && p[1] >= y && p[1] <= y + ph)) t.used.push([i, j])
  }
  return t
}

/** A sheet's name: its column as a spreadsheet names one (A to Z, then AA, AB and on), and its row
 *  from 1. The title, the neighbours' edges, the map of the sheets and the file names all use it. */
export function sheetName(col: number, row: number): string {
  let letters = ''
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + (n - 1) % 26) + letters
  return letters + (row + 1)
}

/** Across the whole board, where a design may not be made: what stands in the way, in short. */
function stamp(width: number, height: number, words: string): string {
  const out: string[] = []
  for (let y = 40; y < height; y += 90) for (let x = 60; x < width; x += 170) out.push(
    `<text x="${x}" y="${y}" font-size="9" font-weight="700" fill="#c8102e" fill-opacity="0.22" text-anchor="middle" transform="rotate(-18 ${x} ${y})">NOT FOR MANUFACTURE · ${words}</text>`)
  return `<g font-family="ui-monospace, Consolas, monospace">${out.join('')}</g>`
}

/** One sheet: its part of the board, where the neighbours' edges lie, its place among the others
 *  and the check scale. */
export function sheet(b: Board, t: Tiling, col: number, row: number, title: string): string {
  const [PW, PH] = t.landscape ? [SIZES[t.paper][1], SIZES[t.paper][0]] : SIZES[t.paper]
  const [pw, ph] = shown(t.paper, t.landscape), sx = pw - OVERLAP, sy = ph - OVERLAP, y0 = MARGIN + HEAD
  const has = (i: number, j: number) => t.used.some(([a, c]) => a === i && c === j)
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${PW}mm" height="${PH}mm" viewBox="0 0 ${PW} ${PH}" font-family="ui-monospace, Consolas, monospace">`)
  out.push(`<defs><clipPath id="page"><rect x="${MARGIN}" y="${y0}" width="${pw}" height="${ph}"/></clipPath></defs>`)
  out.push(`<g clip-path="url(#page)"><g transform="translate(${n2(MARGIN - col * sx + t.shift[0])},${n2(y0 - row * sy + t.shift[1])})">${b.body}</g></g>`)
  // the corners of what this sheet shows, and where the next sheet's edge is laid
  const x1 = MARGIN + pw, y1 = y0 + ph
  for (const [x, y] of [[MARGIN, y0], [x1, y0], [MARGIN, y1], [x1, y1]] as Pos[]) out.push(cross([x, y], 3))
  /** a neighbour's edge on this sheet: a dashed line down at x, or across at y, and its name where the line leaves the board */
  const down = (x: number, name: string, right: boolean) => [`<path d="M${x},${y0} V${y1}" stroke="#000" stroke-width="0.2" stroke-dasharray="1 2"/>`,
    text(x, right ? y0 - 1.2 : y1 + 3, `edge of ${name}`, 2.2, `text-anchor="${right ? 'end' : 'start'}"`)]
  const across = (y: number, name: string) => [`<path d="M${MARGIN},${y} H${x1}" stroke="#000" stroke-width="0.2" stroke-dasharray="1 2"/>`,
    text(x1 + 1.2, y, `edge of ${name}`, 2.2, `text-anchor="middle" transform="rotate(90 ${x1 + 1.2} ${y})"`)]
  if (has(col + 1, row)) out.push(...down(MARGIN + sx, sheetName(col + 1, row), true))
  if (has(col, row + 1)) out.push(...across(y0 + sy, sheetName(col, row + 1)))
  // and where the sheets to the left and above end, over this one
  if (has(col - 1, row)) out.push(...down(MARGIN + OVERLAP, sheetName(col - 1, row), false))
  if (has(col, row - 1)) out.push(...across(y0 + OVERLAP, sheetName(col, row - 1)))
  // what it is, above; a long name is set smaller, not cut
  const bx = col * sx - t.shift[0], by = row * sy - t.shift[1], fit = (s: string, size: number) => Math.min(size, (pw - 4) / (s.length * 0.56))
  const lines = [title, `FORMBOARD 1:1  ·  sheet ${sheetName(col, row)}, one of ${t.used.length}  ·  print at 100 %, not fitted to the page`,
    `shows x ${n2(Math.round(bx))} to ${n2(Math.round(bx + pw))}, y ${n2(Math.round(by))} to ${n2(Math.round(by + ph))} mm of the board  ·  trim to the corner marks and lay the next sheet's on the dashed line`]
  out.push(text(MARGIN + 3, MARGIN + 2.1, lines[0], n2(fit(lines[0], 2.8)), 'font-weight="700"'), text(MARGIN + 3, MARGIN + 5, lines[1], n2(fit(lines[1], 2.5))),
    text(MARGIN + 3, MARGIN + 7.5, lines[2], n2(fit(lines[2], 2)), 'fill="#444"'))
  out.push(checkScale(MARGIN + 6, y1 + 10))
  // the sheets as they lie together, this one filled; one left out because it would be blank is dotted
  const chh = Math.min(5, 10 / t.rows), cw = Math.min(pw > ph ? 7 : 3.6, (pw - 118) / t.cols), gx = x1 - t.cols * cw - 4, gy = y1 + 1.5, letters = Math.min(1.9, cw / 1.8, chh * 0.7)
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    out.push(`<rect x="${n2(gx + i * cw)}" y="${n2(gy + j * chh)}" width="${n2(cw)}" height="${n2(chh)}" fill="${i === col && j === row ? '#000' : '#fff'}" stroke="#000" stroke-width="0.2"${has(i, j) ? '' : ' stroke-dasharray="0.6 0.8"'}/>`)
    out.push(text(gx + i * cw + cw / 2, gy + j * chh + chh / 2 + letters * 0.4, sheetName(i, j), n2(letters), `text-anchor="middle" fill="${i === col && j === row ? '#fff' : '#000'}"`))
  }
  out.push('</svg>')
  return out.join('')
}

export interface Formboard {
  files: { name: string; text: string }[]
  tiling: Tiling
  /** runs drawn dashed: without a length, or unable to be true to length in the plane */
  nts: string[]
  /** runs whose drawn bend is tighter than the bundle's least bend radius */
  tight: string[]
}

/** The formboard as files: one SVG per sheet that has something on it, and the whole board as one. */
export function formboard(doc: Doc, report: Report | null, paper: Paper, stem: string): Formboard | null {
  const made = board(doc, report)
  if (!made) return null
  // a design that may not be made still gives a board, to look at, but one that says it is not to build from
  const words = draftWords(report)
  const b: Board = words ? { ...made, body: made.body + stamp(made.width, made.height, words) } : made
  const t = tiling(b, paper)
  const title = [doc.name, doc.meta?.part_number, doc.meta?.revision ? 'rev ' + doc.meta.revision : ''].filter(Boolean).join('  ·  ')
  const whole = `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(b.width)}mm" height="${n2(b.height + 14)}mm" viewBox="0 0 ${n2(b.width)} ${n2(b.height + 14)}" font-family="ui-monospace, Consolas, monospace">`
    + b.body + checkScale(6, b.height + 10) + text(116, b.height + 9, `${title}  ·  FORMBOARD 1:1`, 2.6) + '</svg>'
  return {
    files: [...t.used.map(([i, j]) => ({ name: `${stem}-formboard-${paper}-${sheetName(i, j)}.svg`, text: sheet(b, t, i, j, title) })),
      { name: `${stem}-formboard-whole.svg`, text: whole }],
    tiling: t, nts: b.runs.filter(r => r.nts).map(r => r.id), tight: b.runs.filter(r => r.tight).map(r => r.id),
  }
}
