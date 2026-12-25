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
/** What tells which way up it is held, and at which edge: a key notch, a latch, the two ribs of a lock, a slot for each pin,
 *  or the triangle beside the first pin. */
export interface Mark { what: 'key' | 'latch' | 'ribs' | 'slots' | 'triangle'; at: Edge }
/** What a picture shows: one of the two faces, or, for a single row, a broad side with the wires down. That one is held up
 *  ("top"), or it is the one underneath ("underside"). */
type Shown = Side | 'top' | 'underside'
/** The face on which the pins go from left to right as they do in the picture. Tilt a broad side up, wires towards you, and
 *  the wire side has its order. Seen from below it is the mating side. */
const SAME: Record<Shown, Side> = { wire: 'wire', mating: 'mating', top: 'wire', underside: 'mating' }
interface Known { ids: string[]; shown: Shown; /** the outline: the D of a D-Sub, its wide side up, or a box */ shape: 'd' | 'box'; /** on the face with the order of the picture */ marks?: Mark[]; /** the drawing that was read */ from: string; /** what that does not say */ unsure?: string }
const KNOWN = JSON.parse(known) as Known[]

export interface Face {
  side: Side; /** in units of 40 from pin to pin */ size: Pos; outline: Pos[]; marks: Mark[]; pins: { pin: string; at: Pos }[]
  /** the pins as they are seen, from above, each row from the left */ rows: string[][]; /** where the first one is, as "top right" */ first: string
}
export interface Faces { wire: Face; mating: Face; /** how it is held in both */ held: string; from: string; unsure?: string }

const STEP = 40, EDGE = 34, TAB = 12
const MIRROR: Record<Edge, Edge> = { left: 'right', right: 'left', top: 'top', bottom: 'bottom' }
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** The model of the catalogue that this one is a copy of, with every pin where it was checked. */
function checked(s: Style | undefined): Known | undefined {
  const b = s && (BUILTIN.find(x => x.id === s.id) ?? (s.part ? BUILTIN.find(x => x.part === s.part && x.maker === s.maker) : undefined))
  const same = b && b.pincount === Number(s.pincount ?? 1) && JSON.stringify(s.image_size) === JSON.stringify(b.image_size)
    && Object.keys(s.pin_at ?? {}).length === Object.keys(b.pin_at ?? {}).length && Object.entries(b.pin_at ?? {}).every(([pin, at]) => String(s.pin_at?.[pin]) === String(at))
  return same ? KNOWN.find(k => k.ids.includes(b.id)) : undefined
}

const CALLED: Record<Mark['what'], string> = { key: 'the key', latch: 'the latch', ribs: 'the two ribs', slots: 'the slots', triangle: 'the triangle' }

function heldBy({ shape, marks = [] }: Known): string {
  const latches = marks.filter(m => m.what === 'latch'), triangle = marks.find(m => m.what === 'triangle'), rest = marks.filter(m => m !== triangle && (latches.length < 2 || m.what !== 'latch'))
  const said = [...(shape === 'd' ? ['the wide side of the D up'] : []), ...rest.map(m => `${CALLED[m.what]} at the ${m.at}`), ...(latches.length > 1 ? ['a latch at each end'] : [])]
  if (triangle && !said.length) return `Held with the triangle at the ${triangle.at}. It marks the first pin.`
  return `Held with ${said.join(' and ')}.${triangle ? ' The triangle marks the first pin.' : ''}`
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
  const same = SAME[k.shown]
  const face = (side: Side): Face => {
    const turn = side !== same, put = pins.map(({ pin, at: [x, y] }) => ({ pin, at: [turn ? size[0] - x : x, y] as Pos }))
    const lines: typeof put[] = []
    for (const p of [...put].sort((a, b) => a.at[1] - b.at[1])) {
      const last = lines[lines.length - 1]
      if (last && p.at[1] - sum(last.map(q => q.at[1])) / last.length < STEP / 4) last.push(p); else lines.push([p])
    }
    for (const line of lines) line.sort((a, b) => a.at[0] - b.at[0])
    // a D is as wide above as its upper row, and below as its lower one
    const ends = (line: typeof put): [number, number] => k.shape === 'd' ? [line[0].at[0] - EDGE, line[line.length - 1].at[0] + EDGE] : [0, size[0]]
    const [a, b] = ends(lines[0]), [c1, d] = ends(lines[lines.length - 1]), row = lines.findIndex(line => line.includes(put[0])), line = lines[row]
    const across = line.length < 2 ? '' : line[0] === put[0] ? 'left' : line[line.length - 1] === put[0] ? 'right' : '', down = lines.length < 2 ? '' : row === 0 ? 'top' : row === lines.length - 1 ? 'bottom' : ''
    return { side, size, outline: [[a, 0], [b, 0], [d, size[1]], [c1, size[1]]], pins: put, rows: lines.map(l => l.map(p => p.pin)), first: [down, across].filter(Boolean).join(' '),
      marks: (k.marks ?? []).map(m => (turn ? { ...m, at: MIRROR[m.at] } : m)) }
  }
  return { wire: face('wire'), mating: face('mating'), held: heldBy(k), from: k.from, ...(k.unsure && { unsure: k.unsure }) }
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
