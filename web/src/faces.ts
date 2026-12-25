// The two faces of a connector: the side its wires go in, and the side that meets the other half. Each is the mirror
// image of the other, and that is where a connector is wired wrongly. So a face is shown only where its maker's drawing was
// read (builtin/faces.json, held against tools/connectors/pinout-evidence.yaml by a test), and never for a model whose pins
// are not where that drawing has them. For all others there is the table of pins.
import known from './builtin/faces.json?raw'
import { cavityNames, pinConnector, pinKey, pinName } from './model/geometry'
import type { Connector, Doc, Pos, Style } from './model/types'
import { BUILTIN } from './shelf'

export type Side = 'wire' | 'mating'
type Edge = 'top' | 'bottom' | 'left' | 'right'
/** What tells which way up it is held, and at which edge, on the side that is shown. */
export interface Mark { what: 'key' | 'latch'; at: Edge }
interface Known { ids: string[]; /** the side its picture has */ shown: Side; /** the outline: the D of a D-Sub, its wide side up, or a box */ shape: 'd' | 'box'; marks?: Mark[]; /** the drawing that was read */ from: string; /** what that does not say */ unsure?: string }
const KNOWN = JSON.parse(known) as Known[]

export interface Face {
  side: Side; /** in units of 40 from pin to pin */ size: Pos; outline: Pos[]; marks: Mark[]; pins: { pin: string; at: Pos }[]
  /** the pins as they are seen, from above, each row from the left */ rows: string[][]; /** where the first one is, as "top right" */ first: string
}
export interface Faces { wire: Face; mating: Face; /** how it is held in both */ held: string; from: string; unsure?: string }

const STEP = 40, EDGE = 34, TAB = 12
const MIRROR: Record<Edge, Edge> = { left: 'right', right: 'left', top: 'top', bottom: 'bottom' }
const other = (side: Side): Side => (side === 'wire' ? 'mating' : 'wire')
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** The model of the catalogue that this one is a copy of, with every pin where it was checked. */
function checked(s: Style | undefined): Known | undefined {
  const b = s && (BUILTIN.find(x => x.id === s.id) ?? (s.part ? BUILTIN.find(x => x.part === s.part && x.maker === s.maker) : undefined))
  const same = b && b.pincount === Number(s.pincount ?? 1) && JSON.stringify(s.image_size) === JSON.stringify(b.image_size)
    && Object.keys(s.pin_at ?? {}).length === Object.keys(b.pin_at ?? {}).length && Object.entries(b.pin_at ?? {}).every(([pin, at]) => String(s.pin_at?.[pin]) === String(at))
  return same ? KNOWN.find(k => k.ids.includes(b.id)) : undefined
}

function heldBy({ shape, marks = [] }: Known): string {
  const latches = marks.filter(m => m.what === 'latch').length, key = marks.find(m => m.what === 'key')
  const said = [shape === 'd' && 'the wide side of the D up', key && `the key at the ${key.at}`, latches > 1 ? 'a latch at each end' : latches && `the latch at the ${marks.find(m => m.what === 'latch')!.at}`].filter(Boolean)
  return `Held with ${said.join(' and ')}.`
}

/** Both faces of a connector, or null where nobody has read how they look. */
export function facesOf(doc: Doc, c: Connector): Faces | null {
  const s = doc.styles.find(x => x.id === c.style), k = checked(s)
  if (!s || !k) return null
  const [w, h] = s.image_size!, names = cavityNames(doc, c)
  const raw = Object.entries(s.pin_at!).map(([n, [x, y]]) => ({ pin: names[Number(n) - 1] ?? n, n: Number(n), x: x * w, y: y * h })).sort((a, b) => a.n - b.n)
  const near = Math.min(...raw.flatMap((a, i) => raw.slice(i + 1).map(b => Math.hypot(a.x - b.x, a.y - b.y))))
  const left = Math.min(...raw.map(p => p.x)), top = Math.min(...raw.map(p => p.y)), unit = (v: number) => (v / near) * STEP
  const size: Pos = [unit(Math.max(...raw.map(p => p.x)) - left) + 2 * EDGE, unit(Math.max(...raw.map(p => p.y)) - top) + 2 * EDGE]
  const pins = raw.map(p => ({ pin: p.pin, at: [unit(p.x - left) + EDGE, unit(p.y - top) + EDGE] as Pos }))
  const face = (side: Side): Face => {
    const turn = side !== k.shown, put = pins.map(({ pin, at: [x, y] }) => ({ pin, at: [turn ? size[0] - x : x, y] as Pos }))
    const lines: typeof put[] = []
    for (const p of [...put].sort((a, b) => a.at[1] - b.at[1])) {
      const last = lines[lines.length - 1]
      if (last && p.at[1] - sum(last.map(q => q.at[1])) / last.length < STEP / 4) last.push(p); else lines.push([p])
    }
    for (const line of lines) line.sort((a, b) => a.at[0] - b.at[0])
    // a D is as wide above as its upper row, and below as its lower one
    const ends = (line: typeof put): [number, number] => k.shape === 'd' ? [line[0].at[0] - EDGE, line[line.length - 1].at[0] + EDGE] : [0, size[0]]
    const [a, b] = ends(lines[0]), [c1, d] = ends(lines[lines.length - 1]), row = lines.findIndex(line => line.includes(put[0])), line = lines[row]
    const across = line[0] === put[0] ? 'left' : line[line.length - 1] === put[0] ? 'right' : '', down = lines.length < 2 ? '' : row === 0 ? 'top' : row === lines.length - 1 ? 'bottom' : ''
    return { side, size, outline: [[a, 0], [b, 0], [d, size[1]], [c1, size[1]]], pins: put, rows: lines.map(l => l.map(p => p.pin)), first: [down, across].filter(Boolean).join(' '),
      marks: (k.marks ?? []).map(m => (turn ? { ...m, at: MIRROR[m.at] } : m)) }
  }
  const one = face(k.shown), two = face(other(k.shown))
  return { wire: k.shown === 'wire' ? one : two, mating: k.shown === 'wire' ? two : one, held: heldBy(k), from: k.from, ...(k.unsure && { unsure: k.unsure }) }
}

/** The room a tab needs outside the outline. */
export const AROUND = TAB + 4

/** Pins in a few words: "3 to 12, 16", those with names one by one. */
export function pinRuns(pins: string[]): string {
  const runs: string[][] = []
  for (const pin of pins) {
    const last = runs[runs.length - 1], before = last?.[last.length - 1]
    if (last && /^\d+$/.test(pin) && Number(pin) === Number(before) + 1) last.push(pin); else runs.push([pin])
  }
  return runs.map(r => (r.length > 2 ? `${r[0]} to ${r[r.length - 1]}` : r.join(', '))).join(', ')
}

/** What is on each pin that has a wire: its colour, its signal, and where it goes. */
export function onPins(doc: Doc, id: string): Map<string, { color?: string; signal: string; to: string[] }> {
  const out = new Map<string, { color?: string; signal: string; to: string[] }>()
  for (const w of doc.wires) for (const [end, far] of [[w.from, w.to], [w.to, w.from]]) {
    if (pinConnector(end) !== id) continue
    const pin = pinName(pinKey(doc, end)), at = out.get(pin)
    if (at) { at.to.push(far); at.signal ||= w.signal ?? ''; at.color ??= w.color } else out.set(pin, { color: w.color, signal: w.signal ?? '', to: [far] })
  }
  return out
}
