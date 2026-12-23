// What the pointer does on the canvas: picks, drags, pans, zooms, and draws new wires and runs.
import { type RefObject, useRef, useState } from 'react'
import {
  type Doc, type Pos, addNode, addSegment, addWire, bodyOf, center, freeFold, housings, joinLooseParts, move, moveBy, patchLabel, pinConnector, pinWorld, pinsOf, segPath, setFold,
} from '../doc'
import { endSel, joinEnd, looseEnd, looseWire, placeOf } from '../loose'
import { type Bounds, distances } from '../routing'
import { adds, countOf, toggled, togetherOf } from '../session/selection'
import { framed } from './frame'
import { polyD } from './lines'
import { endPoint, looseAt, splicePos } from './places'
import type { CanvasProps, Drag, Target } from './types'
import type { WirePath } from './wireLines'

/** What a pointer event landed on, read from the data-* attributes the canvas writes. */
function hit(el: Element | null): Target {
  const t = el?.closest('[data-handle],[data-pin],[data-splice],[data-loose],[data-node],[data-wire],[data-seg]') as HTMLElement | null
  if (!t) return null
  const d = t.dataset
  if (d.handle) return { kind: 'handle', id: d.handle }
  if (d.pin) return { kind: 'pin', id: d.pin }
  if (d.splice) return { kind: 'splice', id: d.splice }
  if (d.loose) return { kind: 'loose', id: d.loose }
  if (d.node) return { kind: 'node', id: d.node }
  if (d.wire) return { kind: 'wire', id: d.wire }
  return { kind: 'seg', id: d.seg! }
}

type Uses = Pick<CanvasProps, 'unscaled' | 'doc' | 'report' | 'sel' | 'setSel' | 'multi' | 'wires' | 'setMulti' | 'tool' | 'panKey' | 'onMenu' | 'onOpen' | 'view' | 'setView' | 'commit' | 'live' | 'checkpoint' | 'say'> & {
  svg: RefObject<SVGSVGElement | null>
  bodies: readonly Bounds[]
  curves: Map<string, Pos[] | null>
  wirePaths: readonly WirePath[]
}

/** The drag going on, what it would join, and the listeners for the canvas. While `preview` is on the
 *  page, a drag draws there only what it moves, and the design is changed once, when it is let go. */
export function usePointer({ svg, bodies, curves, wirePaths, unscaled, doc, report, sel, setSel, multi, wires = [], setMulti, tool, panKey, onMenu, onOpen, view, setView, commit, live, checkpoint, say }: Uses) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const preview = useRef<SVGPathElement>(null)
  const pending = useRef<Doc | null>(null)
  const together = togetherOf(sel, { ids: multi, wires }), some = countOf(together) > 0

  const world = (e: { clientX: number; clientY: number }): Pos => {
    const r = svg.current!.getBoundingClientRect()
    return [(e.clientX - r.left - view.tx) / view.k, (e.clientY - r.top - view.ty) / view.k]
  }

  const onDown = (e: React.PointerEvent) => {
    if (e.button === 2) return                           // the context menu's business
    pending.current = null
    svg.current!.setPointerCapture(e.pointerId)
    const h = hit(e.target as Element)
    const p = world(e)
    const foldId = e.button === 0 && tool !== 'hand' && !panKey ? ((e.target as Element).closest('[data-fold]') as HTMLElement | null)?.dataset.fold : undefined
    const labelEl = e.button === 0 && tool !== 'hand' && !panKey ? (e.target as Element).closest('[data-label]') as HTMLElement | null : null
    if (labelEl?.dataset.seg) {
      setSel({ kind: 'segment', id: labelEl.dataset.seg })
      setDrag({ type: 'label', id: labelEl.dataset.label!, seg: labelEl.dataset.seg, moved: false })
    } else if (foldId) {
      setSel({ kind: 'segment', id: foldId })
      const at = doc.topology.segments.find(s => s.id === foldId)?.fold ?? p
      setDrag({ type: 'fold', id: foldId, ox: p[0] - at[0], oy: p[1] - at[1], moved: false })
    } else if (e.button === 1 || tool === 'hand' || panKey) {
      setDrag({ type: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty, moved: false })
    } else if (e.button !== 0) {
      return
    } else if (!h) {
      setDrag({ type: 'marquee', start: p, at: p, add: adds(e) })
    } else if (h.kind === 'handle') {
      setDrag({ type: 'segment', from: h.id, start: center(doc, h.id) ?? p, at: p })
    } else if (h.kind === 'pin' || h.kind === 'splice') {
      setDrag({ type: 'wire', from: h.id, start: endPoint(doc, h.id) ?? p, at: p, moved: false })
    } else if (adds(e) && (h.kind === 'wire' || h.kind === 'node')) {
      const next = toggled(together, h.kind === 'wire' ? 'wire' : 'placed', h.id)
      setMulti(next.ids, next.wires)
    } else if (adds(e) && some) {
      return                                              // a run or a loose end, hit beside the wire that was meant: what is picked stays
    } else if (h.kind === 'seg') {
      setSel({ kind: 'segment', id: h.id })
    } else if (h.kind === 'wire') {
      setSel({ kind: 'wire', id: h.id })
    } else if (multi.length + wires.length > 1 && multi.includes(h.id)) {
      setDrag({ type: 'group', ids: multi, base: doc, start: p, moved: false })
    } else {
      // a loose end is moved with the branch point or connector it hangs at
      const id = h.kind === 'loose' ? looseEnd(doc, h.id)!.at : h.id, c = doc.connectors.find(c => c.id === id)
      setSel({ kind: h.kind === 'loose' ? 'loose' : c ? 'connector' : 'node', id: h.id })
      const pos = (c ? c.pos : doc.topology.nodes.find(n => n.id === id)?.pos) ?? [0, 0]
      setDrag({ type: 'move', id, ox: p[0] - pos[0], oy: p[1] - pos[1], moved: false })
    }
  }

  /** What a run dragged from `from` would join at the pointer: the connector or node under it, or
   *  failing that a branch node within a finger's width, so a small dot is easy to land on. */
  const joinAt = (e: React.PointerEvent, p: Pos, from: string): string | undefined => {
    const h = hit(document.elementFromPoint(e.clientX, e.clientY))
    if (h && (h.kind === 'node' || h.kind === 'handle')) return h.id === from ? undefined : h.id
    if (h?.kind === 'pin') {
      const id = pinConnector(h.id)
      return id && id !== from ? id : undefined
    }
    let best: string | undefined, reach = 22 / view.k
    for (const n of doc.topology.nodes) {
      const c = n.id !== from && center(doc, n.id)
      const d = c ? Math.hypot(c[0] - p[0], c[1] - p[1]) : Infinity
      if (d < reach) { reach = d; best = n.id }
    }
    return best
  }

  // Use the same screen-space hit test for the hover preview and the final drop.
  const wireAt = (e: React.PointerEvent, from: string) => {
    const h = hit(document.elementFromPoint(e.clientX, e.clientY))
    if (h?.kind === 'pin' || h?.kind === 'splice' || h?.kind === 'loose') return h.id === from ? undefined : h.id
    const p = world(e)
    let reach = 12 / view.k, best: string | undefined
    const consider = (id: string, q: Pos) => {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1])
      if (id !== from && d < reach) { best = id; reach = d }
    }
    for (const c of doc.connectors) {
      const [x, y] = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c)
      if (p[0] < x - reach || p[0] > x + w + reach || p[1] < y - reach || p[1] > y + h + reach) continue
      for (const pin of pinsOf(doc, c)) {
        const key = c.id + '.' + pin
        consider(key, pinWorld(doc, key)!)
      }
    }
    for (const s of doc.splices) consider(s.id, splicePos(doc, s.id))
    for (const s of doc.loose_ends ?? []) consider(s.id, looseAt(doc, s.id).at)
    return best
  }

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const p = world(e)
    // On large drawings preview only the moving parts and their routes. Rebuild
    // the full lane order and SVG once, when the pointer is released.
    if (preview.current && (drag.type === 'fold' || drag.type === 'move' || drag.type === 'group')) {
      const ids = new Set(drag.type === 'group' ? drag.ids : drag.type === 'move' ? [drag.id] : [])
      let next: Doc
      if (drag.type === 'group') next = moveBy(drag.base, drag.ids, p[0] - drag.start[0], p[1] - drag.start[1])
      else if (drag.type === 'move') next = move(doc, drag.id, [Math.round(p[0] - drag.ox), Math.round(p[1] - drag.oy)])
      else {
        const q: Pos = [p[0] - drag.ox, p[1] - drag.oy]
        next = setFold(doc, drag.id, e.altKey ? q : freeFold(q, bodies, report?.segment_load[drag.id]?.length ?? 0))
      }
      const boxes = housings(next), lines: string[] = []
      next.connectors.forEach((c, i) => {
        if (!ids.has(c.id)) return
        const [l, t, r, b] = boxes[i]
        lines.push(`M${l},${t}H${r}V${b}H${l}Z`)
      })
      for (const n of next.topology.nodes) if (ids.has(n.id) && n.pos) lines.push(`M${n.pos}m-8,0h16m-8,-8v16`)
      for (const s of next.topology.segments) {
        if (drag.type === 'fold' ? s.id !== drag.id : !s.between.some(id => ids.has(id))) continue
        const path = segPath(next, s, report?.segment_load[s.id]?.length, boxes)
        if (path) lines.push(polyD(path))
      }
      preview.current.setAttribute('d', lines.join(' '))
      pending.current = next
      return
    }
    if (drag.type === 'pan') {
      setView({ ...view, tx: drag.tx + e.clientX - drag.sx, ty: drag.ty + e.clientY - drag.sy })
      if (!drag.moved) setDrag({ ...drag, moved: true })
    } else if (drag.type === 'move') {
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }   // one undo step per drag
      live(move(doc, drag.id, [Math.round(p[0] - drag.ox), Math.round(p[1] - drag.oy)]))
    } else if (drag.type === 'label') {
      // along its run: the nearest place on the drawn line, as a share of the segment's length
      const s = doc.topology.segments.find(x => x.id === drag.seg), path = curves.get(drag.seg)
      if (!s || !path || !s.length_mm) return
      const len = distances(path)
      let best = Infinity, along = 0
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy || 1
        const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q))
        const d = Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dy * u)
        if (d < best) { best = d; along = len[i - 1] + (len[i] - len[i - 1]) * u }
      }
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }
      live(patchLabel(doc, drag.id, { at_mm: Math.round(along / len[len.length - 1] * s.length_mm) }))
    } else if (drag.type === 'fold') {
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }
      const target: Pos = [p[0] - drag.ox, p[1] - drag.oy]
      live(setFold(doc, drag.id, e.altKey ? target : freeFold(target, bodies, report?.segment_load[drag.id]?.length ?? 0)))
    } else if (drag.type === 'group') {
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }
      live(moveBy(drag.base, drag.ids, p[0] - drag.start[0], p[1] - drag.start[1]))
    } else if (drag.type === 'wire') {
      const over = wireAt(e, drag.from)
      setDrag({ ...drag, at: p, over, moved: drag.moved || !!over || Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) > 5 / view.k })
    } else if (drag.type === 'segment') {
      setDrag({ ...drag, at: p, over: joinAt(e, p, drag.from) })
    } else {
      setDrag({ ...drag, at: p })
    }
  }

  /** What a wire or a run being dragged would join. */
  const over = drag?.type === 'segment' || drag?.type === 'wire' ? drag.over : undefined

  const onUp = (e: React.PointerEvent) => {
    const d = drag
    setDrag(null)
    if (!d) return
    if (pending.current) {
      commit(pending.current)
      pending.current = null
      return
    }
    const h = hit(document.elementFromPoint(e.clientX, e.clientY))
    if (d.type === 'pan') {
      if (!d.moved && tool !== 'hand' && !panKey) setSel(null)
    } else if (d.type === 'marquee') {
      const at = world(e), tiny = Math.hypot(at[0] - d.start[0], at[1] - d.start[1]) < 4 / view.k      // to where it is let go: the last move may not be drawn yet
      const had = d.add ? together : { ids: [], wires: [] }, now = tiny ? { ids: [], wires: [] } : framed(doc, wirePaths, d.start, at)
      const ids = [...new Set([...had.ids, ...now.ids])], on = [...new Set([...had.wires, ...now.wires])]
      if (ids.length + on.length) setMulti(ids, on)
      else if (!d.add) setSel(null)
    } else if (d.type === 'wire') {
      const to = wireAt(e, d.from), here = placeOf(doc, d.from)
      const far = Math.hypot(d.at[0] - d.start[0], d.at[1] - d.start[1]) > 24
      // let go over open canvas, or on a branch point: the wire ends there, in no connector
      const node = (h?.kind === 'node' || h?.kind === 'handle') && doc.topology.nodes.some(n => n.id === h.id) ? h.id : null
      if (d.moved && !to && far && node !== here && (node || !h || h.kind === 'seg' || h.kind === 'wire')) {
        const [next, made] = looseWire(doc, d.from, node ?? d.at)
        commit(next)
        setSel({ kind: 'loose', id: made.loose })
        say(`${made.wire} ends loose at ${looseEnd(next, made.loose)!.at}, as ${made.loose}. Say on the right how it is finished${made.run ? ', and set the length of its new segment' : ''}.`)
      } else if (!d.moved || !to) {
        if (d.moved && h?.id !== d.from) say('Drop a wire on a pin or a splice, or on open canvas to leave its end loose.')
        if (!(adds(e) && some)) setSel(endSel(doc, d.from))
      } else if (looseEnd(doc, to) && doc.wires.some(w => w.from === to || w.to === to)) {
        // the wire that ended there now ends at this pin or splice
        const joined = joinEnd(doc, to, d.from)
        if (!joined) return say('That is the other end of the same wire.')
        commit(joined[0])
        setSel({ kind: 'wire', id: joined[1] })
        say(`${joined[1]} now ends at ${d.from}, and is loose there no more.`)
      } else if (doc.wires.some(w => (w.from === d.from && w.to === to) || (w.from === to && w.to === d.from))) {
        say('Those two ends are already joined by a wire.')
      } else {
        const base = joinLooseParts(doc, pinConnector(d.from) ?? '', pinConnector(to) ?? '')
        const [next, id] = addWire(base, d.from, to)
        if (base !== doc) say('Added a segment. Double-click its label to set the length.')
        commit(next)
        setSel({ kind: 'wire', id })
      }
    } else if (d.type === 'segment') {
      const far = Math.hypot(d.at[0] - d.start[0], d.at[1] - d.start[1]) > 24
      const onto = joinAt(e, world(e), d.from)
      const self = h && (h.kind === 'node' || h.kind === 'handle') && h.id === d.from
      if (onto) {
        const [next, id] = addSegment(doc, d.from, onto)
        commit(next)
        setSel({ kind: 'segment', id })
      } else if (!self && far && (!h || h.kind === 'seg' || h.kind === 'wire')) {
        // let go over open canvas: the run ends in a new branch node there
        const [withNode, nid] = addNode(doc, [Math.round(d.at[0]), Math.round(d.at[1])])
        const [next] = addSegment(withNode, d.from, nid)
        commit(next)
        setSel({ kind: 'node', id: nid })
      }
    }
  }

  const onWheel = (e: React.WheelEvent) => {
    const r = svg.current!.getBoundingClientRect()
    const k = Math.min(3, Math.max(unscaled ? 0.001 : 0.02, view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))
    const mx = e.clientX - r.left, my = e.clientY - r.top
    // keep the point under the cursor fixed while zooming
    setView({ k, tx: mx - ((mx - view.tx) / view.k) * k, ty: my - ((my - view.ty) / view.k) * k })
  }

  const onContextMenu = (e: React.MouseEvent) => { e.preventDefault(); if (!unscaled) onMenu(e.clientX, e.clientY, hit(e.target as Element)) }
  const onDoubleClick = (e: React.MouseEvent) => {
    const element = document.elementFromPoint(e.clientX, e.clientY)
    const fold = element?.closest('[data-fold]')?.getAttribute('data-fold')
    if (fold && !unscaled) { commit(setFold(doc, fold)); return }
    const h = hit(element)
    if (h?.kind === 'seg') onOpen({ kind: 'segment', id: h.id })
    else if (h?.kind === 'pin') onOpen({ kind: 'pin', id: h.id })
    else if (h?.kind === 'node') onOpen({ kind: doc.connectors.some(c => c.id === h.id) ? 'connector' : 'node', id: h.id })
  }

  return {
    drag, over, preview,
    on: { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: () => setDrag(null), onWheel, onContextMenu, onDoubleClick },
  }
}
