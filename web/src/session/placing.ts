import { addConnector, addNode, addSegment } from '../model/edit'
import { PANEL_HEAD, PANEL_W, ROW, bodySize } from '../model/geometry'
import { mapPins, mappingsFor } from '../model/rewire'
import type { Doc, Pos, Sel, Style } from '../model/types'
import { styleCount } from '../pins'
import { BUILTIN, fromBuiltin, withStyle } from '../shelf'

/** A part of the parts panel (Parts.tsx). */
export type Placed = { kind: 'node' } | { kind: 'plain'; pins: number } | { kind: 'design' | 'mine' | 'builtin'; id: string }

/** The design with a part more: with its middle at `at`, or in the free place that `spot` finds for something its
 *  size. Null if its model could not be loaded. `now` is the design once it is. */
export async function withPart(now: () => Doc, part: Placed, mine: Style[], at: Pos | undefined, spot: (w: number, h: number) => Pos):
  Promise<{ doc: Doc; sel: NonNullable<Sel>; pair: boolean } | null> {
  if (part.kind === 'node') {
    const free = at ? null : spot(60, 60), [x, y] = at ?? [free![0] + 30, free![1] + 30]
    const [doc, id] = addNode(now(), [Math.round(x), Math.round(y)])
    return { doc, sel: { kind: 'node', id }, pair: false }
  }
  let base = now()
  if (part.kind === 'mine') { const s = mine.find(x => x.id === part.id); if (s) base = withStyle(base, s, true) }
  if (part.kind === 'builtin') { const b = BUILTIN.find(x => x.id === part.id); if (b) { const built = await fromBuiltin(b); base = withStyle(now(), built, true) } }
  const style = part.kind === 'plain' ? undefined : base.styles.find(s => s.id === part.id)
  if (part.kind !== 'plain' && !style) return null
  const n = part.kind === 'plain' ? part.pins : styleCount(style), body = bodySize(style, n, style?.exit ?? 'up')
  let pos: Pos
  if (at) pos = [Math.round(at[0] - body.w / 2), Math.round(at[1] - body.h / 2)]
  else {
    // room for the body, the wires leaving its top, and its pin table underneath
    const w = Math.max(body.w, PANEL_W), top = 56, [x, y] = spot(w, top + body.h + 18 + PANEL_HEAD + n * ROW + 6)
    pos = [Math.round(x + (w - body.w) / 2), y + top]
  }
  let [doc, id] = addConnector(base, pos, style ? { style: style.id } : { pincount: n })
  if (style?.prebuilt) {
    // a bought cable assembly has two ends: put the other one facing this one, with the cable between
    const gap = 200, down = (style.exit ?? 'up') !== 'up'
    const [both, far] = addConnector(doc, [pos[0], pos[1] + (down ? 1 : -1) * (body.h + gap)], { style: style.id })
    doc = { ...both, connectors: both.connectors.map(c => (c.id === far ? { ...c, rot: 180 } : c)) }
    doc = addSegment(doc, id, far)[0]
    if (style.wirings?.length) doc = mapPins(doc, id, far, mappingsFor(doc, id, far)[0])[0]
  }
  return { doc, sel: { kind: 'connector', id }, pair: !!style?.prebuilt }
}
