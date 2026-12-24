// The ends of a cable's shield (`cables[].shield_ends`, format 4), one for each place its wires end:
// terminated on a pin or a splice, insulated, or not given. A shield terminated at both ends is a wire
// of its cable, core s (Design._parse_shields), so giving the second end makes that wire.
import { type Cable, type Doc, type ShieldEnd, type Wire, addWire, formatOf, patchWire } from './doc'
import { placeOf as nodeOfEnd } from './loose'
import { isCoax, isRf } from './model/coax'

/** An end of a cable as its shield has it: `at` the node it is at, `on` what it is terminated on. */
export interface EndOf { at: string; how: 'none' | 'pin' | 'insulated'; on?: string; terminal?: string; /** none of the cable's wires ends there */ off?: boolean }

const listed = (c: Cable | undefined): ShieldEnd[] => (Array.isArray(c?.shield_ends) ? c.shield_ends : []).filter(e => e && typeof e === 'object')
const nodeOf = (doc: Doc, end: string): string => nodeOfEnd(doc, end) ?? end
/** The node an entry of `shield_ends` is at: its `at`, else that of the pin, splice or loose end it is on. */
const placeOf = (doc: Doc, e: ShieldEnd): string => (e.at != null && e.at !== '' ? String(e.at) : e.to != null && e.to !== '' ? nodeOf(doc, String(e.to)) : '')

/** The wire that is the shield of a cable, joined at both ends, if it has one. */
export const shieldWire = (doc: Doc, cable: string): Wire | undefined => doc.wires.find(w => w.cable === cable && String(w.core) === 's')

/** Where a cable ends, and what its shield does there: a row for each node its wires end at, in the
 *  order the wires name them, then one for each end it lists elsewhere. */
export function shieldEndsOf(doc: Doc, cable: string): EndOf[] {
  const own = doc.wires.filter(w => w.cable === cable).flatMap(w => [nodeOf(doc, w.from), nodeOf(doc, w.to)])
  const ends = listed(doc.cables?.find(c => c.id === cable))
  return [...new Set([...own, ...ends.map(e => placeOf(doc, e))])].map(at => {
    const e = ends.find(x => placeOf(doc, x) === at), off = !own.includes(at)
    return { at, ...(!e ? { how: 'none' as const } : e.insulated === true ? { how: 'insulated' as const }
      : { how: 'pin' as const, on: String(e.to ?? ''), ...(e.terminal ? { terminal: String(e.terminal) } : {}) }), ...(off ? { off } : {}) }
  })
}

/** Whether the shield of a cable is on the shell of the connector at this end by itself, as that of a coax is at a connector
 *  made for one: nothing is said of it there. */
export const onShell = (doc: Doc, cable: string, at: string): boolean => isCoax(doc.cables?.find(c => c.id === cable))
  && isRf(doc.styles.find(s => s.id === doc.connectors.find(c => c.id === at)?.style))

/** The design with a cable changed where it stands in the list; a cable with nothing left to say is
 *  not listed, and `cables` not there when none is. */
function patch(doc: Doc, id: string, change: (c: Cable) => Cable): Doc {
  const list = doc.cables ?? [], had = list.some(c => c.id === id)
  const cables = (had ? list.map(c => (c.id === id ? change(c) : c)) : [...list, change({ id })]).filter(c => c.id !== id || Object.keys(c).length > 1)
  const { cables: _, ...rest } = doc
  const next: Doc = cables.length ? { ...doc, cables } : rest
  return { ...next, kabelschau: formatOf(next) }
}
const withEnds = (c: Cable, ends: ShieldEnd[]): Cable => {
  const { shield_ends: _, ...rest } = c
  return ends.length ? { ...rest, shield_ends: ends } : rest
}

/** What the shield of a cable does at one end: terminated `on` a pin or splice (with the terminal
 *  crimped on it, if one is named), insulated, or null for not given, which leaves nothing of the end
 *  in the design. Only that end changes. */
export function setShieldEnd(doc: Doc, cable: string, at: string, end: { on: string; terminal?: string } | 'insulated' | null): Doc {
  return patch(doc, cable, c => {
    const ends = listed(c), i = ends.findIndex(e => placeOf(doc, e) === at)
    const { to: _t, at: _a, insulated: _i, terminal: _n, ...kept } = ends[i] ?? {}
    const made: ShieldEnd | null = end == null ? null : end === 'insulated' ? { at, insulated: true, ...kept }
      : { to: end.on, ...(nodeOf(doc, end.on) === at ? {} : { at }), ...(end.terminal ? { terminal: end.terminal } : {}), ...kept }
    const rest = ends.flatMap((e, k) => (k === i && made ? [made] : placeOf(doc, e) === at ? [] : [e]))
    return withEnds(c, i < 0 && made ? [...rest, made] : rest)
  })
}

/** The shield of a cable terminated at both ends: the end it lists already and `on` at `at`, as the
 *  wire of the cable it then is (core s), along the way of the cable's other wires. Its id, or null if
 *  no other end is terminated. */
export function joinShield(doc: Doc, cable: string, at: string, on: string): [Doc, string] | null {
  const far = shieldEndsOf(doc, cable).find(e => e.at !== at && e.how === 'pin')
  if (!far?.on) return null
  const ends = [far.at, at], core = doc.wires.find(w => w.cable === cable && ends.includes(nodeOf(doc, w.from)) && ends.includes(nodeOf(doc, w.to)))
  const first = core && nodeOf(doc, core.from) === at ? at : far.at          // as the cable's other wires run
  const [d, id] = addWire(patch(doc, cable, c => withEnds(c, [])), first === at ? on : far.on, first === at ? far.on : on, true)
  const side = first === at ? 'to_terminal' : 'from_terminal'
  const next = patchWire(d, id, { color: undefined, awg: undefined, cable, core: 's',
    ...(core?.via?.length ? { via: core.via } : {}), ...(far.terminal ? { [side]: far.terminal } : {}) })
  return [{ ...next, kabelschau: formatOf(next) }, id]
}

/** The design with a cable not shielded, and the ends its shield had gone with it. */
export const dropShield = (doc: Doc, cable: string): Doc => patch(doc, cable, c => {
  const { shield: _, ...rest } = withEnds(c, [])
  return rest
})

/** The ends of a shield in a few words: "terminated on A.3 (T-1) and insulated at B". */
/** What a shield does at each end, in a few words: "on the shell at both ends", "on J1.5 at J1, not given at J2". */
export function shieldText(doc: Doc, cable: string): string {
  const wire = shieldWire(doc, cable)
  const all = shieldEndsOf(doc, cable).map(e => [e.at, e.how === 'pin' ? `on ${e.on}` : e.how === 'insulated' ? 'insulated' : onShell(doc, cable, e.at) ? 'on the shell' : 'not given'])
  if (wire) return `wire ${wire.id}, from ${wire.from} to ${wire.to}`
  return all.length === 2 && all[0][1] === all[1][1] ? `${all[0][1]} at both ends` : all.map(([at, how]) => `${how} at ${at}`).join(', ')
}

export const endsText = (ends: EndOf[]): string => ends.filter(e => e.how !== 'none').map(e =>
  e.how === 'insulated' ? `insulated at ${e.at}` : `terminated on ${e.on}${e.terminal ? ` (${e.terminal})` : ''}`).join(' and ')
