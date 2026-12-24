// The wires that are wound round each other, and the line of each of them along their common middle.
//
// Seen from the side, a wire wound round another swings from one edge of the two to the other and back: a wave.
// Each has the wave of the others, a part of a turn later. It begins in the lane the wire has at the one end of
// the way they go together, and ends in the lane it has at the other, so nothing before or after that is moved.
import { coaxOf } from './model/coax'
import { twistsOf } from './model/twist'
import type { Doc, Pos, Wire } from './model/types'
import { BEND, distances } from './routing'

/** Wires wound round each other, and what they go by: their twist, or the cable whose cores they are. */
export interface Winding { key: string; id: string; wires: string[] }

/** Every wire that is wound round another, with its group. A core that is in a twist of its own is not wound with
 *  the rest of its cable, and a shield lies round the cores and not among them. */
export function windingsOf(doc: Doc): Map<string, Winding> {
  const groups: Winding[] = [...twistsOf(doc)].map(([id, t]) => ({ key: `twist ${id}`, id, wires: t.wires.map(w => w.id) }))
  const taken = new Set(groups.flatMap(g => g.wires))
  for (const c of doc.cables ?? []) {
    if (c.twisted || c.pair) groups.push({ key: `cable ${c.id}`, id: c.id, wires: doc.wires.filter(w => w.cable === c.id && w.core !== 's' && !taken.has(w.id)).map(w => w.id) })
  }
  return new Map(groups.filter(g => g.wires.length > 1).flatMap(g => g.wires.map(w => [w, g] as const)))
}

const joined = (ids: string[]) => (ids.length > 3 ? `${ids.length} others` : ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : ids[0])
/** What a wire is besides a wire, in words: "coax RG316, 50 Ω", "twisted with W2 (T1)". '' for most. */
export function windingWords(doc: Doc, w: Wire, windings: Map<string, Winding>): string {
  const cable = coaxOf(doc, w), group = windings.get(w.id), said: string[] = []
  if (cable) said.push(`coax ${cable.type || cable.part || 'of no type'}`, cable.impedance_ohm == null ? 'impedance not given' : `${cable.impedance_ohm} Ω`)
  if (group) said.push(`twisted with ${joined(group.wires.filter(x => x !== w.id))} (${group.id})`)
  return said.join(', ')
}

/** One of the wires: how far beside the common middle it is a distance along it, and the stretches where it is in front. */
export interface Strand { across: (along: number) => number; front: [number, number][] }

const smooth = (t: number) => { const s = Math.min(1, Math.max(0, t)); return s * s * (3 - 2 * s) }
/** The least length of half a turn: wires that swing this far are then bent no tighter than any other wire. */
export const halfTurn = (reach: number) => Math.PI * Math.sqrt(reach * BEND)

/** Wires wound round each other along a middle of this length. `from` and `to` are where each lies beside it at its
 *  two ends, and `clear` how much of each end they go side by side. Null where there is no room for one whole turn. */
export function strandsOf(from: number[], to: number[], length: number, clear: [number, number] = [0, 0]): Strand[] | null {
  const k = from.length, reach = (Math.max(...from) - Math.min(...from)) / 2, room = length - clear[0] - clear[1]
  if (k < 2 || !(reach > 0) || !(room > 0)) return null
  // the parts of a turn they are apart, given out so that they begin in the order they lie in
  const parts = Array.from({ length: k }, (_, i) => (k === 2 ? 0 : Math.PI / (2 * k)) + 2 * Math.PI * i / k).sort((a, b) => Math.cos(a) - Math.cos(b))
  const phase: number[] = []
  from.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x).forEach(({ i }, nth) => { phase[i] = parts[nth] })
  // as many turns as there is room for, but such that they end in the order they lie in there, or as near as may be
  const step = k === 2 ? Math.PI : Math.PI / k, most = Math.floor(room / halfTurn(reach) * Math.PI / step + 1e-9)
  let turn = 0, least = Infinity
  for (let n = most; n > most - (k === 2 ? 2 : 2 * k) && n * step > 2 * Math.PI - 1e-9; n--) {
    const off = to.reduce((sum, x, i) => sum + (Math.cos(phase[i] + n * step) * reach - x) ** 2, 0)
    if (off < least - 1e-6) { least = off; turn = n * step }
  }
  if (!turn || (k === 2 && least > reach * reach)) return null
  // two of them are in their lanes at each end of the wave. Of more, some are not, and slide into the wave and out of it
  const slide = k === 2 ? 0 : Math.min(halfTurn(reach), room / 2), end = length - clear[1]
  return from.map((x, i) => ({
    across: s => {
      if (s <= clear[0]) return x
      if (s >= end) return to[i]
      const wave = Math.cos(phase[i] + turn * (s - clear[0]) / room) * reach
      if (!slide) return wave
      const into = smooth((s - clear[0]) / slide), out = smooth((end - s) / slide)
      return into < 1 ? x + (wave - x) * into : to[i] + (wave - to[i]) * out
    },
    front: Array.from({ length: Math.ceil(turn / (2 * Math.PI)) + 1 }, (_, n): [number, number] => {
      const at = (angle: number) => Math.min(end, Math.max(clear[0], clear[0] + (angle - phase[i]) / turn * room))
      return [at(2 * Math.PI * n), at(2 * Math.PI * n + Math.PI)]
    }).filter(([a, b]) => b - a > 1),
  }))
}

/** Points of a wave are this close: a turn of the tightest one is then as round as any bend. */
const FINE = 3

/** The line of each of these wires along their middle, and the parts of it that lie in front of the others. */
export function woundLines(middle: Pos[], strands: Strand[], clear: [number, number] = [0, 0]): { line: Pos[]; front: Pos[][] }[] {
  const lengths = distances(middle), total = lengths[lengths.length - 1]
  const heading = middle.map((_, i): Pos => {
    const p = middle[Math.max(0, i - 1)], q = middle[Math.min(middle.length - 1, i + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]
  })
  const at: { p: Pos; t: Pos; s: number }[] = middle.length ? [{ p: middle[0], t: heading[0], s: 0 }] : []
  for (let i = 1; i < middle.length; i++) {
    const span = lengths[i] - lengths[i - 1], waves = lengths[i] > clear[0] && lengths[i - 1] < total - clear[1], n = waves ? Math.max(1, Math.ceil(span / FINE)) : 1
    const a = middle[i - 1], b = middle[i], u = heading[i - 1], v = heading[i]
    for (let j = 1; j <= n; j++) {
      const f = j / n, t: Pos = [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f], l = Math.hypot(t[0], t[1]) || 1
      at.push({ p: j === n ? b : [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], t: [t[0] / l, t[1] / l], s: lengths[i - 1] + span * f })
    }
  }
  return strands.map(({ across, front }) => {
    const line: Pos[] = [], parts: Pos[][] = front.map(() => [])
    let k = 0
    at.forEach(({ p, t, s }, i) => {
      const off = across(s), q: Pos = [p[0] - t[1] * off, p[1] + t[0] * off], last = line[line.length - 1]
      // on the inside of a turn tighter than the lane is far out, a point would lie behind the one before it
      if (last && i < at.length - 1 && (q[0] - last[0]) * t[0] + (q[1] - last[1]) * t[1] <= 0) return
      line.push(q)
      while (k < front.length && s > front[k][1]) k++
      if (k < front.length && s >= front[k][0]) parts[k].push(q)
    })
    return { line, front: parts.filter(x => x.length > 1) }
  })
}
