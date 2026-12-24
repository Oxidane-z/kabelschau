// What to offer a person who says what a wire is: the wires this design has, those they said before in this browser, and the
// sizes of the known types. Of all of them only what the terminals at its ends take. Whether a wire fits, the engine says.
import type { Doc, Style } from './doc'
import { type Change, type Said, WIRE_TYPES, figuresOf, readWire, typesOf, usedIn, wireText } from './model/wireTypes'
import { storage } from './persist'
import { gaugesFor, insulationFor } from './requests'

const KEY = 'kabelschau.wires.v1', MANY = 30
/** The wires of a type that were said before, the newest first. A browser that does not keep them only forgets them. */
function kept(): Said[] {
  try {
    const raw = JSON.parse(storage('localStorage')?.getItem(KEY) ?? '[]')
    return (Array.isArray(raw) ? raw : []).flatMap(text => { const r = readWire(String(text)); return r.ok && r.said.type ? [r.said] : [] })
  } catch { return [] }
}
/** Remembers a wire that was said, with the diameter this design knows of it. One without a type or size is no help the next time. */
export function remember(doc: Doc, said: Said): void {
  if (!said.type || (said.awg == null && said.mm2 == null)) return
  const text = wireText({ ...said, od_mm: said.od_mm ?? figuresOf(doc, said)?.od_mm })
  try { storage('localStorage')?.setItem(KEY, JSON.stringify([text, ...kept().map(wireText).filter(t => t !== text)].slice(0, MANY))) } catch { /* the next time without */ }
}
/** Remembers what a change made of a wire: its diameter only if that was given with it. */
export function rememberChange(doc: Doc, was: Said, c: Change): void {
  const now = { ...was, ...(c.awg != null && { mm2: null }), ...(c.mm2 != null && { awg: null }), ...c }
  remember(doc, Object.fromEntries(Object.entries(now).filter(([k, v]) => v != null && (k !== 'od_mm' || 'od_mm' in c))))
}
/** The types a person may mean by part of their name, besides those of the list. */
export const typesKnown = (doc: Doc): string[] => [...typesOf(doc), ...kept().flatMap(w => w.type ?? [])]

/** A size as AWG, between two whole ones where it is none: 0.35 mm² is 21.7. By the diameter of the conductor, as values.py has it. */
const awgOf = (w: Said): number => w.awg ?? 36 - 39 * Math.log(Math.sqrt(4 * w.mm2! / Math.PI) / 0.127) / Math.log(92)
export function offersOf(doc: Doc, styles: (Style | undefined)[]): string[] {
  const { sizes, limits } = gaugesFor(styles)
  const fits = (w: Said) => {
    const awg = awgOf(w), taken = () => insulationFor(styles, [{ gauge: String(Math.round(awg)), color: '' }]).taken
    return (!limits.length || (w.awg != null ? sizes.includes(awg) : sizes[0] <= awg && awg <= sizes[sizes.length - 1])) && (w.od_mm == null || taken().some(([from, to]) => from <= w.od_mm! && w.od_mm! <= to))
  }
  const listed = WIRE_TYPES.flatMap(t => t.sizes.map(({ awg, mm2, od_mm }) => ({ type: t.type, awg, mm2, od_mm })))
  return [...new Set([...usedIn(doc), ...kept(), ...(limits.length ? sizes.map(awg => ({ awg })) : []), ...listed].filter(fits).map(wireText))]
}
