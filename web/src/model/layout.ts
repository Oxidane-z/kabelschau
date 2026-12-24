import type { Bounds } from '../routing'
import { addConnector, addNode, addSegment, moveBy, setFold } from './edit'
import { ORDER, PANEL_HEAD, PANEL_W, ROW, bodyOf, bodySize, exitOf, fixedModel, footprint, hasFace, housings, pinCount, pinGroupPort, undecided } from './geometry'
import { mapPins, mappingsFor } from './rewire'
import type { Doc, Exit, Pos } from './types'

/** Connected components of the physical topology, independent of signal names. */
export function connectedGroups(doc: Doc): string[][] {
  const nodes = new Set([...doc.connectors, ...doc.topology.nodes].map(c => c.id))
  const adj = new Map<string, string[]>()
  for (const { between: [a, b] } of doc.topology.segments) {
    adj.set(a, [...adj.get(a) ?? [], b])
    adj.set(b, [...adj.get(b) ?? [], a])
  }
  const groups: string[][] = []
  for (const id of nodes) {
    const ids = [id]
    nodes.delete(id)
    for (const key of ids) for (const to of adj.get(key) ?? []) {
      if (nodes.delete(to)) ids.push(to)
    }
    groups.push(ids)
  }
  return groups
}

/** Pack independent diagrams by their actual extents, including tall headers and folds. `tables`: with room for the pin
 *  table of each connector too, for many small harnesses side by side. */
export function packComponents(doc: Doc, tables = false): Doc {
  const components = connectedGroups(doc)
  if (components.length < 2) return doc
  const rects = tables ? doc.connectors.map(c => footprint(doc, c)) : housings(doc), [gapX, gapY] = tables ? [60, 60] : [200, 144]
  const bounds = new Map(doc.connectors.map((c, i): [string, [...Bounds]] => [c.id, [...rects[i]]]))      // its own copies: they are widened below
  for (const n of doc.topology.nodes) {
    const [x, y] = n.pos!
    bounds.set(n.id, [x - 20, y - 20, x + 20, y + 20])
  }
  for (const { between: [a], fold } of doc.topology.segments) {
    const box = bounds.get(a)
    if (box && fold) {
      box[0] = Math.min(box[0], fold[0] - 60); box[1] = Math.min(box[1], fold[1] - 60)
      box[2] = Math.max(box[2], fold[0] + 60); box[3] = Math.max(box[3], fold[1] + 60)
    }
  }
  const groups = components.map(ids => {
    const boxes = ids.map(key => bounds.get(key)!)
    const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]))
    return { ids, x, y, w: Math.max(...boxes.map(b => b[2])) - x + gapX,
      h: Math.max(...boxes.map(b => b[3])) - y + gapY }
  })
  const height = Math.max(...groups.map(g => g.h), Math.sqrt(groups.reduce((a, g) => a + g.w * g.h, 0) / 1.5))
  let x = 0, y = 0, width = 0
  for (const g of groups) {
    if (y + g.h > height) { x += width; y = width = 0 }
    doc = moveBy(doc, g.ids, x - g.x, y - g.y)
    width = Math.max(width, g.w)
    y += g.h
  }
  return doc
}

/** A plain left-to-right layout: each tree's first connector on the left, branches to the right,
 *  every connector turned so its wires leave towards the rest of the harness. */
export function autoLayout(doc: Doc): Doc {
  const DX = doc.styles.some(hasFace) ? 550 : 380, DY = 330
  const adj = new Map<string, string[]>()
  for (const s of doc.topology.segments) {
    const [a, b] = s.between
    adj.set(a, [...(adj.get(a) ?? []), b])
    adj.set(b, [...(adj.get(b) ?? []), a])
  }
  const at = new Map<string, Pos>(), depth = new Map<string, number>()
  let row = 0
  const place = (id: string, d: number, from: string | null): number => {
    at.set(id, [0, 0])                                  // mark visited before recursing
    depth.set(id, d)
    const ys: number[] = []
    for (const k of adj.get(id) ?? []) if (k !== from && !at.has(k)) ys.push(place(k, d + 1, id))
    const y = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : row++ * DY
    at.set(id, [d * DX, y])
    return y
  }
  for (const id of [...doc.connectors, ...doc.topology.nodes].map(x => x.id)) if (!at.has(id)) place(id, 0, null)
  const laid: Doc = {
    ...doc,
    connectors: doc.connectors.map(c => {
      const [x, y] = at.get(c.id)!
      const next = (adj.get(c.id) ?? [])[0]
      const exit: Exit = next && depth.get(next)! < depth.get(c.id)! ? 'left' : 'right'
      const turned = undecided(doc, c) ? { ...c, exit }
        : next && fixedModel(doc, c) && c.rot == null && !c.exit
          ? { ...c, rot: ((ORDER.indexOf(exit) - ORDER.indexOf(exitOf(doc, c)) + 4) % 4) * 90 } : c
      const { w, h } = bodyOf(doc, turned)
      return { ...turned, pos: [Math.round(x - w / 2), Math.round(y - h / 2)] as Pos }
    }),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(n => ({ ...n, pos: at.get(n.id)! })) },
  }
  // Only reorder independent leaves. Keep the order and positions of subtrees.
  for (const hub of laid.connectors) {
    if ((adj.get(hub.id)?.length ?? 0) < 2) continue
    const leaves = laid.topology.segments.flatMap(s => {
      if (!s.between.includes(hub.id)) return []
      const id = s.between.find(k => k !== hub.id)!
      const c = laid.connectors.find(item => item.id === id)
      if (!c || adj.get(id)?.length !== 1 || depth.get(id)! <= depth.get(hub.id)!) return []
      return [{ c, y: pinGroupPort(laid, hub, s)[1] }]
    })
    if (leaves.length < 2 || leaves.length !== adj.get(hub.id)?.length) continue
    leaves.sort((a, b) => a.y - b.y)
    const heights = leaves.map(({ c }) => bodyOf(laid, c).h)
    const spacing = Math.max(DY, ...heights) + 10
    leaves.forEach(({ c }, i) => {
      c.pos = [c.pos![0], Math.round(at.get(hub.id)![1] + (i - (leaves.length - 1) / 2) * spacing - heights[i] / 2)]
    })
  }
  return laid
}

/** Everything drawn anew, as a design that says no places is when it is opened: each connected part from left
 *  to right, the parts side by side, and each fold in the way of its run. */
export function tidy(doc: Doc): Doc {
  return packComponents(doc.topology.segments.filter(s => s.fold).reduce((d, s) => setFold(d, s.id), autoLayout(doc)))
}

// ---- a place for something new ----
/** What is drawn, each with the room it takes: a connector with its pin table, a node with its name. */
const rooms = (doc: Doc): Bounds[] => [
  ...doc.connectors.map(c => footprint(doc, c)),
  ...doc.topology.nodes.map((n): Bounds => { const [x, y] = n.pos ?? [0, 0]; return [x - 30, y - 45, x + 60, y + 35] }),
]
/** The middle of all that is drawn. */
export function middle(doc: Doc): Pos {
  const all = rooms(doc)
  return all.length ? [(Math.min(...all.map(b => b[0])) + Math.max(...all.map(b => b[2]))) / 2, (Math.min(...all.map(b => b[1])) + Math.max(...all.map(b => b[3]))) / 2] : [0, 0]
}
/** The free spot for something `w` by `h` that is nearest to `near`, so that it never hides under (or on
 *  top of) something already placed: its top-left corner. */
export function freeSpot(doc: Doc, near: Pos, w: number, h: number): Pos {
  const cx = near[0] - w / 2, cy = near[1] - h / 2, taken = rooms(doc), gap = 24
  const free = (x: number, y: number) =>
    taken.every(b => x + w + gap <= b[0] || x >= b[2] + gap || y + h + gap <= b[1] || y >= b[3] + gap)
  for (let ring = 0; ring < 40; ring++) {
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue
      const x = cx + i * 60, y = cy + j * 60
      if (free(x, y)) return [Math.round(x), Math.round(y)]
    }
  }
  return [Math.round(cx), Math.round(cy)]
}

/** Where something new goes: with its middle `at` a point, or at the free spot nearest to one. */
export type Place = { at: Pos } | { near: Pos }

export function placeNode(doc: Doc, to: Place): [Doc, string] {
  if ('at' in to) return addNode(doc, [Math.round(to.at[0]), Math.round(to.at[1])])
  const [x, y] = freeSpot(doc, to.near, 60, 60)
  return addNode(doc, [x + 30, y + 30])
}

/** A connector of a model of the design, or a plain one, put on the canvas. A model that is bought as a
 *  finished cable has two ends: the other one is put facing it, with the cable between them, wired the
 *  first way its maker offers. */
export function placeConnector(doc: Doc, spec: { style: string } | { pincount: number }, to: Place): { doc: Doc; id: string; far?: string; segment?: string } {
  const style = 'style' in spec ? doc.styles.find(s => s.id === spec.style) : undefined
  const n = 'style' in spec ? pinCount(doc, { id: '', style: spec.style }) : spec.pincount, body = bodySize(style, n, style?.exit ?? 'up')
  let pos: Pos
  if ('at' in to) pos = [Math.round(to.at[0] - body.w / 2), Math.round(to.at[1] - body.h / 2)]
  else {
    // room for the body, the wires leaving its top, and its pin table underneath
    const w = Math.max(body.w, PANEL_W), top = 56
    const [x, y] = freeSpot(doc, to.near, w, top + body.h + 18 + PANEL_HEAD + n * ROW + 6)
    pos = [Math.round(x + (w - body.w) / 2), y + top]
  }
  const [one, id] = addConnector(doc, pos, spec)
  if (!style?.prebuilt) return { doc: one, id }
  const gap = 200, down = (style.exit ?? 'up') !== 'up'
  const [two, far] = addConnector(one, [pos[0], pos[1] + (down ? 1 : -1) * (body.h + gap)], spec)
  const [run, segment] = addSegment({ ...two, connectors: two.connectors.map(c => c.id === far ? { ...c, rot: 180 } : c) }, id, far)
  return { doc: style.wirings?.length ? mapPins(run, id, far, mappingsFor(run, id, far)[0])[0] : run, id, far, segment }
}
