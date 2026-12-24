// Where what is drawn over the runs sits: the lines of mates, labels, and the pin tables.
import { type Doc, type Pos, type Report, bodyOf, housings, labelTarget, panelBox, panelPos, pinKey, pinWorld } from '../doc'
import { halfOf } from '../lanes'
import { distances } from '../routing'
import type { View } from './types'
import type { WirePath } from './wireLines'

/** A mate is no wire: a dashed line from pin to pin, or from housing to housing for connectors mated as a whole. */
export const mateLinesOf = (doc: Doc) => (doc.mates ?? []).flatMap((m, i) => {
  const a = doc.connectors.find(c => c.id === m.from), b = doc.connectors.find(c => c.id === m.to)
  if (!a || !b) return []
  const middle = (c: typeof a): Pos => { const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0]; return [x + w / 2, y + h / 2] }
  const pairs: [Pos | null, Pos | null, string][] = m.pins && Object.keys(m.pins).length
    ? Object.entries(m.pins).map(([p, q]) => [`${m.from}.${p}`, `${m.to}.${q}`]).map(([p, q]) => [pinWorld(doc, p), pinWorld(doc, q), `${pinKey(doc, p)}=${pinKey(doc, q)}`])
    : [[middle(a), middle(b), '']]
  return pairs.flatMap(([p, q, id], j) => p && q ? [{ key: `${i}:${j}`, id, mate: `${m.from}-${m.to}`, d: `M${p[0]},${p[1]} L${q[0]},${q[1]}`, whole: !m.pins }] : [])
})
export type MateLine = ReturnType<typeof mateLinesOf>[number]

export interface LabelMark { id: string; text: string; at: Pos; n: Pos; half: number; seg?: string; wire?: string; /** how far along its run, on a run */ mm?: number }
/** Where each label sits on the canvas: a point on its run, and the direction across the run there. */
export function labelMarksOf(doc: Doc, report: Report | null, curves: Map<string, Pos[] | null>, wirePaths: WirePath[], wide: Map<string, number>): LabelMark[] {
  const out: LabelMark[] = []
  const mark = (path: Pos[], t: number): [Pos, Pos] => {
    const len = distances(path), want = Math.max(0, Math.min(1, t)) * len[len.length - 1]
    const i = Math.max(1, len.findIndex(d => d >= want)), a = path[i - 1], b = path[i]
    const span = len[i] - len[i - 1] || 1, u = (want - len[i - 1]) / span
    let n: Pos = [-(b[1] - a[1]) / span, (b[0] - a[0]) / span]
    if (n[1] > 0 || (n[1] === 0 && n[0] > 0)) n = [-n[0], -n[1]]          // the text goes above the run
    return [[a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], n]
  }
  for (const l of doc.labels ?? []) {
    const row = report?.labels.find(r => r.label === l.id), target = labelTarget(doc, l)
    if (!target) continue
    if ('segment' in target) {
      const s = target.segment, path = curves.get(s.id)
      if (!path || path.length < 2) continue
      const at = l.at_mm ?? (s.length_mm ?? 0) / 2
      const [p, n] = mark(path, s.length_mm ? at / s.length_mm : 0.5)
      out.push({ id: l.id, text: row?.text ?? l.text, at: p, n, half: halfOf(wide.get(s.id)), seg: s.id, mm: at })
    } else {
      const path = wirePaths.find(x => x.w.id === target.wire.id)?.pts
      if (!path || path.length < 2 || row?.at_mm == null || !row.run_mm) continue
      const t = row.at_mm / row.run_mm
      const [p, n] = mark(path, target.end === 'from' ? t : 1 - t)
      out.push({ id: l.id, text: row.text, at: p, n, half: 0, wire: target.wire.id })
    }
  }
  return out
}

/** Where each pin table goes, on a canvas `w` by `h`. Those that open by themselves are placed only in
 *  clear, visible space. The inspector still lists every pin when the drawing takes up the whole view. */
export function placeTables(doc: Doc, curves: Map<string, Pos[] | null>, showPins: boolean, picked: (id: string) => boolean, view: View, w: number, h: number): Map<string, Pos> {
  const placed = new Map<string, Pos>()
  const occupied = [...housings(doc)]
  for (const c of doc.connectors) {
    const current = picked(c.id)
    if (!showPins && !current) continue
    const { w: pw, h: ph } = panelBox(doc, c), [x, y] = c.pos ?? [0, 0]
    const { w: cw, h: ch } = bodyOf(doc, c)
    const candidates: Pos[] = [
      panelPos(doc, c), [x + (cw - pw) / 2, y + ch + 24], [x + (cw - pw) / 2, y - ph - 36],
      [x - pw - 22, y + (ch - ph) / 2], [x + cw + 22, y + (ch - ph) / 2],
    ]
    const free = ([l, t]: Pos) => {
      const r = l + pw, b = t + ph
      if (l * view.k + view.tx < 6 || r * view.k + view.tx > w - 6 ||
          t * view.k + view.ty < 6 || b * view.k + view.ty > h - 48) return false
      if (occupied.some(([x0, y0, x1, y1]) => x0 < r + 8 && x1 > l - 8 && y0 < b + 8 && y1 > t - 8)) return false
      for (const path of curves.values()) {
        if (path?.some(([px, py]) => px > l - 14 && px < r + 14 && py > t - 14 && py < b + 14)) return false
      }
      return true
    }
    const pos = candidates.find(free) ?? (showPins ? candidates[0] : null)
    if (!pos) continue
    placed.set(c.id, pos)
    occupied.push([pos[0], pos[1], pos[0] + pw, pos[1] + ph])
  }
  return placed
}
