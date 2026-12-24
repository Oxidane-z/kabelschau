import type { Pos, Style } from './types'

// The plain face of a connector that is in no catalogue, drawn from a few figures: how many pins, in how many rows, and
// how they are counted. It has no picture. A model with the places of its pins and a size, and no picture, is drawn as a
// housing of that size (geometry.ts), true to scale, as the pins are as far apart one way as the other.

/** How the pins of several rows are counted: row after row (1 2 3 over 4 5 6), or to and fro between them (1 3 5 over 2 4 6). */
export const COUNTED = ['along', 'across'] as const
export type Counted = typeof COUNTED[number]
/** Where pin 1 is, seen as it is drawn: at the top left, or at the top right as on the other half of the pair. */
export const STARTS = ['left', 'right'] as const
export type Start = typeof STARTS[number]
export interface Figures { pins: number; rows: number; counted: Counted; start: Start }
export const MOST_ROWS = 10, MOST_PINS = 200

const STEP = 40, EDGE = 28          // from pin to pin, and from the outer pins to the edge, in the units of image_size

/** The pins in each row, from above. Where they do not come out even, the first rows have one more, as a D-Sub has. */
const rowsOf = (pins: number, rows: number) => Array.from({ length: rows }, (_, i) => Math.floor(pins / rows) + (i < pins % rows ? 1 : 0))

/** Where each pin is, and the size of the face. Rows of different length are staggered; counted to and fro, the last
 *  column is not full. */
export function faceOf({ pins, rows, counted, start }: Figures): Required<Pick<Style, 'image_size' | 'pin_at'>> {
  const long = Math.ceil(pins / rows), w = (long - 1) * STEP + 2 * EDGE, h = (rows - 1) * STEP + 2 * EDGE
  const spots = counted === 'across' ? Array.from({ length: pins }, (_, i): Pos => [Math.floor(i / rows), i % rows])
    : rowsOf(pins, rows).flatMap((n, row) => Array.from({ length: n }, (_, i): Pos => [i + (long - n) / 2, row]))
  const share = (v: number, of: number) => Math.round((EDGE + v * STEP) / of * 1e4) / 1e4
  return { image_size: [w, h], pin_at: Object.fromEntries(spots.map(([x, y], i) => [String(i + 1), [share(start === 'right' ? long - 1 - x : x, w), share(y, h)]])) }
}

/** What a face was drawn from, or null for a model that has none, a picture, or pins somebody put elsewhere. */
export function drawnFrom(s: Style | undefined): Figures | null {
  if (!s || s.image || !s.image_size || !s.pin_at) return null
  const pins = Object.keys(s.pin_at).length, rows = Math.round((s.image_size[1] - 2 * EDGE) / STEP) + 1, now = JSON.stringify([s.image_size, Object.entries(s.pin_at).sort()])
  if (rows < 1 || rows > MOST_ROWS || pins !== Number(s.pincount ?? 1)) return null
  for (const counted of COUNTED) for (const start of STARTS) {
    const f = { pins, rows, counted, start }, { image_size, pin_at } = faceOf(f)
    if (JSON.stringify([image_size, Object.entries(pin_at).sort()]) === now) return f
  }
  return null
}

/** What a name says of its connector: "Micro-Fit 2x4 3.0 mm" has 2 rows of 4 pins, 3 mm apart. What it does not say is left out. */
export function readName(name: string): { pins?: number; rows?: number; pitch_mm?: number } {
  const text = name.replace(/(\d),(\d)/g, '$1.$2'), out: { pins?: number; rows?: number; pitch_mm?: number } = {}
  const by = /(?<![\d.])0*(\d{1,2})\s*[x×*]\s*0*(\d{1,3})(?![\d.]|\s*mm)/i.exec(text)
  if (by) {
    // the rows are the smaller number, whichever comes first: 2x04 as KiCad writes it, and 4x2
    const [a, b] = [Number(by[1]), Number(by[2])], rows = Math.min(a, b)
    if (rows >= 1 && rows <= MOST_ROWS && a * b <= MOST_PINS) Object.assign(out, { pins: a * b, rows })
  }
  const count = by ? null : /(?<![\d.])0*(\d{1,3})[\s-]*(?:pins?|ways?|circuits?|pos(?:itions?)?|contacts?|pol(?:ig)?|p)(?![a-z0-9])/i.exec(text)
  if (count && Number(count[1]) >= 1 && Number(count[1]) <= MOST_PINS) out.pins = Number(count[1])
  const pitch = /(?<![\d.x×*])(\d{1,2}(?:\.\d{1,3})?)\s*mm(?![a-z²2])/i.exec(text)
  if (pitch && Number(pitch[1]) >= 0.2 && Number(pitch[1]) <= 25) out.pitch_mm = Number(pitch[1])
  return out
}

/** Said of a model that was made so, where its data are shown. */
const NOTE = "Drawn from figures given by hand, not checked against its maker's drawing."
/** The model of a connector made from a few figures, as style.place takes it. One row has no face of its own: it is drawn as
 *  a plain connector is, and turns with its wires. `ids` are those that are taken. */
export function madeModel(name: string, f: Figures, pitch_mm: number | undefined, ids: Iterable<string>): Style {
  const model = name.trim().replace(/\s+/g, ' ') || `Connector, ${f.pins} pin${f.pins === 1 ? '' : 's'}`, used = new Set(ids)
  const stem = `own-${model.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `${f.pins}-pins`}`
  let id = stem
  for (let i = 2; used.has(id); i++) id = `${stem}-${i}`
  return { id, model, pincount: f.pins, ...(pitch_mm && { pitch_mm }), ...(f.rows > 1 && { rows: f.rows, ...faceOf(f) }), note: NOTE }
}
