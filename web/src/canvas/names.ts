// The name beside each connector: where it sits, and how far it may go on there.
import { type Connector, type Doc, type Pos, bodyOf, exitOf, styleOf } from '../doc'
import type { Bounds } from '../routing'
import { mono, sans } from './cut'

export const NAME = 13                    // the size of its letters and, next, of those of the id before it (.conn-tag in styles.css)
const ID = 12
const LEAST = 22                          // how many letters are shown whatever is near
const SMALL = 480                         // a drawing narrower than this leaves the canvas empty beside it, since a view of all of it is at 135 % at most

/** A connector's name and its anchor: above the body, or to the left of one whose wires leave up or down. */
export function tagOf(doc: Doc, c: Connector) {
  const [x, y] = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c), side = ['up', 'down'].includes(exitOf(doc, c))
  return { name: c.label || styleOf(doc, c)?.model || '', side, x: side ? x - 12 : x + w / 2, y: side ? y + h / 2 + 4 : y - 12 }
}

/** The room for each connector's name after its id. A long one may go on to the next housing or run, and
 *  half way to the name beside it, but not out of the drawing: a view of all of it ends there. */
export function nameRooms(doc: Doc, bodies: readonly Bounds[], curves: Map<string, Pos[] | null>): Map<string, number> {
  const tags = doc.connectors.map(c => {
    const { name, side, x, y } = tagOf(doc, c), long = name.length > LEAST
    const least = sans(long ? name.slice(0, LEAST) + ' …' : name) * NAME, id = mono(c.id) * ID + 6, wide = id + least
    const left = side ? x - wide : x - wide / 2
    return { long, side, x, least, id, box: [left, y - 11, left + wide, y + 4] as Bounds }
  })
  const first = Math.min(...bodies.map(b => b[0])), last = Math.max(...bodies.map(b => b[2])), mid = (first + last) / 2
  const start = Math.min(first - 34, mid - SMALL / 2), end = Math.max(last + 34, mid + SMALL / 2)
  return new Map(tags.map(({ long, side, x, least, id, box: [l, t, r, b] }, i) => {
    if (!long) return [doc.connectors[i].id, least]
    let left = start, right = end
    const upTo = (from: number, to: number) => { if (from + to < 2 * x) left = Math.max(left, to); else right = Math.min(right, from) }
    bodies.forEach((o, j) => { if (j !== i && o[1] - 7 < b && o[3] + 7 > t) upTo(o[0] - 11, o[2] + 11) })
    tags.forEach(({ box: o }, j) => { if (j !== i && o[1] < b && o[3] > t) upTo((r + o[0]) / 2 - 4, (l + o[2]) / 2 + 4) })
    for (const path of curves.values()) for (const [px, py] of path ?? []) if (py > t - 10 && py < b + 10) upTo(px - 14, px + 14)
    return [doc.connectors[i].id, Math.max(least, (side ? x - left : 2 * Math.min(x - left, right - x)) - id)]
  }))
}
