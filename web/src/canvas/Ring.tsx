// What the keyboard is at on the canvas: a ring round it, and what a screen reader hears of it. It is the one part of
// the drawing that has a name, so nothing is added to each wire and connector.
import { memo } from 'react'
import { type Doc, type Pos, bodyOf } from '../doc'
import { LANE, offsetPath } from '../routing'
import { type Spot, type Thing, among, thingsAt } from './Keyboard'
import { inkOf, polyD } from './lines'
import { NAME, tagOf } from './names'
import { endPoint } from './places'
import type { useDrawing } from './useDrawing'
import { Strokes, linesD } from './Wires'

export const AT = 'canvas-at', KEYS = 'canvas-keys'
type Drawn = Pick<ReturnType<typeof useDrawing>, 'curves' | 'lengths' | 'wirePaths' | 'ways'>

const round = ([x, y]: Pos, r: number) => `M${x - r},${y} a${r},${r} 0 1 0 ${2 * r},0 a${r},${r} 0 1 0 ${-2 * r},0 Z`
/** The line round a thing, or along a wire; null for one that is not drawn. */
function outline(doc: Doc, { kind, id }: Thing, carries: number, { curves, lengths, wirePaths, ways }: Drawn): string | null {
  if (kind === 'connector') {
    const c = doc.connectors.find(x => x.id === id)!, [x, y] = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c), tag = tagOf(doc, c)
    // its name is above it, and in the ring; one to the left of it begins where the ring ends
    const left = tag.side ? 5 : 11, top = tag.side ? 11 : y - tag.y + NAME + 6
    return `M${x - left},${y - top} h${w + left + 11} v${h + top + 11} h${-w - left - 11} Z`
  }
  if (kind === 'node') return round(doc.topology.nodes.find(n => n.id === id)?.pos ?? [0, 0], 14)
  if (kind === 'wire') return wirePaths.find(p => p.w.id === id)?.d ?? null
  if (kind === 'segment') {
    const line = curves.get(id), along = lengths.get(id), half = Math.max(9, carries * LANE + 9) / 2 + 3
    return line && along ? `${polyD([...offsetPath(line, along, half), ...offsetPath(line, along, -half).reverse()])} Z` : null
  }
  const at = endPoint(doc, id)
  return at && round(at, kind === 'pin' ? (ways.radius.get(id.slice(0, id.lastIndexOf('.'))) ?? 6.6) + 4 : kind === 'splice' ? 14 : 10)
}

export const Ring = memo(function Ring({ doc, at, label, carries, zoom, ...drawn }: Drawn & {
  doc: Doc; at: Spot; label: string; /** how many lanes wide it is, if it is a run */ carries: number; /** for a wire */ zoom?: number
}) {
  const { thing, of } = at, d = outline(doc, thing, carries, drawn), { list, nth } = among(doc, at)
  const wire = thing.kind === 'wire' ? doc.wires.find(w => w.id === thing.id) : undefined
  const sheath = wire && linesD(drawn.wirePaths.find(p => p.w.id === wire.id)?.sheath)
  // a wire is drawn once more on top of its ring, which is as wide on the screen at every zoom
  const wide = (px: number) => (wire ? { strokeWidth: (sheath ? 6.8 : 3.4) + px / (zoom ?? 1) } : undefined)
  return (
    <g id={AT} className={wire ? 'ring along' : 'ring'} role="treeitem" aria-label={label} aria-level={of === null ? 1 : 2} aria-posinset={nth + 1} aria-setsize={list.length}
       aria-expanded={of === null && thingsAt(doc, thing.id).length > 0 ? true : undefined}>
      {d && <><path d={d} className="ring-bed" style={wide(10)} /><path d={d} className="ring-line" style={wide(5)} /></>}
      {d && wire && (sheath ? <g className="wire coax"><Strokes d={d} sheath={sheath} ink={inkOf(wire, doc.cables)} /></g> : <Strokes d={d} ink={inkOf(wire, doc.cables)} />)}
    </g>
  )
})
