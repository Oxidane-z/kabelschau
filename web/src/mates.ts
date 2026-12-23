// Connectors mated with no wire (`mates`, format 4): which pin meets which, by cavity, and what the
// engine would refuse (Design._parse_mates). A mate adds no wire, length, cut or crimp.
import { type Doc, type Mate, cavityNames, formatOf, pinKey } from './doc'

/** The pins of `a` and the pins of `b` they meet: by cavity, 1 to 1, over the pins the smaller one has. */
export function directPins(doc: Doc, a: string, b: string): Record<string, string> {
  const [x, y] = [a, b].map(id => doc.connectors.find(c => c.id === id)).map(c => (c ? cavityNames(doc, c) : []))
  return Object.fromEntries(x.slice(0, y.length).map((p, i) => [p, y[i]]))
}

/** How the pins of a mate are given: `direct` as `directPins` has them, `map` otherwise, `whole` where
 *  which pin meets which is not given. */
export function mateKind(doc: Doc, m: Mate): 'direct' | 'map' | 'whole' {
  const said = (pins: Record<string, string | number>) =>
    Object.entries(pins).map(([a, b]) => `${pinKey(doc, `${m.from}.${a}`)}=${pinKey(doc, `${m.to}.${b}`)}`).sort().join()
  if (!m.pins || !Object.keys(m.pins).length) return 'whole'
  return said(m.pins) === said(directPins(doc, m.from, m.to)) ? 'direct' : 'map'
}

/** Why a mate cannot be made as it is, each as a sentence: a connector mated to itself, a pin mated
 *  twice (in it, or in another mate of the design than number `at`), or no pins where some should meet. */
export function mateProblems(doc: Doc, m: Mate, at = -1): string[] {
  if (m.from === m.to) return [`${m.from} is mated to itself.`]
  if (m.pins && !Object.keys(m.pins).length) return ['No pins meet: join at least one pair, or remove the mate.']
  const pairs = (x: Mate) => Object.entries(x.pins ?? {}).map(([a, b]) => [pinKey(doc, `${x.from}.${a}`), pinKey(doc, `${x.to}.${b}`)])
  const met = new Map<string, string[]>()
  for (const [a, b] of [...(doc.mates ?? []).filter((_, i) => i !== at).flatMap(pairs), ...pairs(m)]) {
    met.set(a, [...met.get(a) ?? [], b]); met.set(b, [...met.get(b) ?? [], a])
  }
  return [...new Set(pairs(m).flat())].filter(p => met.get(p)!.length > 1).map(p => `${p} is mated twice: with ${met.get(p)!.join(' and ')}.`)
}

/** The design with mate number `at` as `m`, or taken out (null); or with `m` added, for no number. */
export function setMate(doc: Doc, at: number | null, m: Mate | null): Doc {
  const list = doc.mates ?? []
  const mates = at == null ? (m ? [...list, m] : list) : list.flatMap((x, i) => (i !== at ? [x] : m ? [m] : []))
  const { mates: _, ...rest } = doc
  const next: Doc = mates.length ? { ...doc, mates } : rest
  return { ...next, kabelschau: formatOf(next) }
}

/** A mate with its pins as `pins` maps them, from connector `id` to the other: turned round for the
 *  connector the mate goes to. No `pins` is a mate as a whole. */
export function withPins(m: Mate, id: string, pins: Record<string, string> | null): Mate {
  const { pins: _, ...rest } = m
  if (!pins) return rest
  return { ...rest, pins: m.from === id ? pins : Object.fromEntries(Object.entries(pins).map(([a, b]) => [b, a])) }
}
