// What a person has to look at before wires are made between boards, and what is certain. The dialogs for it
// (BoardHarness.tsx, AddBoard.tsx) keep the first in sight and fold the second to a line. Nothing is chosen here, and
// nothing here talks to the engine.
import { type BoardPart, type BoardPinState, type BoardPlan, issueText } from './model/answers'
import type { EngineIssue } from './model/operations.generated'
import { fitting } from './model/types'
import { baseName } from './boards'
import type { Wires } from './requests'

/** What the engine says of a part of a board: how many pins a housing for it has, and those known to mate it, best first. */
export type Fits = BoardPlan['parts'][number][number]

/** Where the files of a board disagree about this part. An issue names the part and not its board: of two boards with
 *  a J1 each, both show it, rather than none. */
export const issuesOf = (p: BoardPart, issues: EngineIssue[]) => issues.filter(i => i.refs.includes(p.ref))

/** What is not certain about a board connector itself, in sentences. */
export function partDoubts(p: BoardPart, issues: EngineIssue[]): string[] {
  const own = issuesOf(p, issues).map(issueText)
  return [...(p.connector ? [] : [`Nothing says that ${p.ref} is a connector: it was chosen by hand.`]),
    ...(p.dnp ? [`${p.ref} is not fitted on the board.`] : !own.length && fitting({ dnp: p.dnp_by }) === 'conflict' ? [`The board and its netlist disagree on whether ${p.ref} is fitted.`] : []), ...own]
}

/** What is not certain about the housing chosen for it, or that none is. '' where the engine knows that it mates. */
export const housingDoubt = (p: BoardPart, fits: Fits, housing: string): string => (fits.housings.some(h => h.style === housing) ? ''
  : housing ? `Chosen by hand: nothing says it mates ${p.ref}.` : fits.housings.length ? 'No housing chosen.' : `Nothing in the library is known to mate ${p.ref}.`)

/** Nothing about this end is left for a person to say: its housing is the only one known to mate it, and nothing speaks against it. */
export const certainEnd = (p: BoardPart, fits: Fits, housing: string, issues: EngineIssue[]) =>
  fits.housings.length === 1 && !housingDoubt(p, fits, housing) && !partDoubts(p, issues).length

/** Something is on this pin of a board that a wire could carry on. */
export const carries = (p: BoardPinState) => p.state !== 'nc' && p.state !== 'none'
const nameOf = (p: BoardPinState | undefined) => (p?.state === 'net' ? baseName(p.net).toUpperCase() : '')
export const sameNet = (a: BoardPinState | undefined, b: BoardPinState | undefined) => !!nameOf(a) && nameOf(a) === nameOf(b)

/** Why a wire may be wrong: the board marks a pin not connected, or the two nets are named differently. */
export function wireDoubt(a: BoardPinState, b: BoardPinState | undefined): string {
  if (!b) return ''
  if (a.state === 'nc' || b.state === 'nc') return 'a pin the board marks not connected'
  if (a.state === 'conflict' || b.state === 'conflict') return 'the board files disagree about this pin'
  return nameOf(a) && nameOf(b) && !sameNet(a, b) ? 'the nets are named differently' : ''
}

/** Whether a pin has to stay in sight. What may be folded is a wire between two nets of one name that nobody has touched,
 *  and a pin that stays without a wire because nothing is on it, or nothing is left that it could go to. */
export function wantsLook(w: Wires[string] | undefined, pin: { doubt: string; /** both nets have one name */ same: boolean; /** it has a gauge or a colour of its own */ own: boolean
  /** something is on it */ carries: boolean; /** a pin at the other end has something on it, and no wire */ free: boolean }): boolean {
  if (w?.basis === 'chosen' || pin.own) return true
  return w?.to ? !!w.rule || !!pin.doubt || !pin.same : pin.carries && pin.free
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** What is folded, as a line: `6 wires by the same net name, 2 pins without a wire`. */
export const foldedText = (wires: number, open: number) =>
  [...(wires ? [`${count(wires, 'wire')} by the same net name`] : []), ...(open ? [`${count(open, 'pin')} without a wire`] : [])].join(', ')
/** Pins that stay without a wire, those with something on them by name: `5 (VBAT) and 2 with nothing on them`. */
export function openText(pins: { pin: string; name: string }[]): string {
  const named = pins.filter(p => p.name).map(p => `${p.pin} (${p.name})`), bare = pins.length - named.length
  return [...(named.length ? [named.join(', ')] : []), ...(bare ? [`${bare} with nothing on ${bare === 1 ? 'it' : 'them'}`] : [])].join(' and ')
}
