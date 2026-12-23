import type { Bounds } from '../routing'
import { moveBy } from './edit'
import { ORDER, bodyOf, exitOf, fixedModel, housings, pinGroupPort, undecided } from './geometry'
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

/** Pack independent diagrams by their actual extents, including tall headers and folds. */
export function packComponents(doc: Doc): Doc {
  const components = connectedGroups(doc)
  if (components.length < 2) return doc
  const rects = housings(doc)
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
    return { ids, x, y, w: Math.max(...boxes.map(b => b[2])) - x + 200,
      h: Math.max(...boxes.map(b => b[3])) - y + 144 }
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
  const DX = doc.styles.some(s => s.image) ? 550 : 380, DY = 330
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
