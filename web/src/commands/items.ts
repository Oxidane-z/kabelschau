import { placeOf } from '../loose'
import { type Align, align, duplicate, moveBy, remove } from '../model/edit'
import { pinConnector, pinKey, shieldEnds } from '../model/geometry'
import { connectedGroups, tidy } from '../model/layout'
import type { Doc, Sel } from '../model/types'
import { id, ids, oneOf } from './args'
import { type Gone, type What, done, endOf, goneFrom, goneText, has, missing, noPlace, some } from './done'
import { refuse } from './refuse'
import type { Edit, Result } from './types'

// What is done to several items at once, whatever they are.

const KINDS: [What, NonNullable<Sel>['kind']][] = [['connector', 'connector'], ['node', 'node'], ['segment', 'segment'], ['splice', 'splice'], ['loose end', 'loose'], ['wire', 'wire']]

/** The wires with no run left from one end to the other. */
export function stranded(doc: Doc): string[] {
  const part = new Map(connectedGroups(doc).flatMap((ids, n) => ids.map(id => [id, n] as const))), at = (end: string) => part.get(placeOf(doc, end) ?? '')
  return doc.wires.filter(w => at(w.from) !== at(w.to)).map(w => w.id)
}

/** These taken away with all that cannot be without them, and what that was. A wire told to pass something
 *  that is gone still says so, as the checks then report: without it the wire would quietly be cut to another length. */
function take(doc: Doc, sels: NonNullable<Sel>[]): Result<{ gone: Gone }> {
  const after = sels.reduce(remove, doc), gone = goneFrom(doc, after), asked = sels.map(s => s.id), with_ = goneText(gone, asked)
  const lost = new Set([...gone.connectors ?? [], ...gone.nodes ?? [], ...gone.segments ?? []])
  const astray = after.wires.filter(w => w.via?.some(v => lost.has(v))).map(w => w.id)
  const before = new Set(stranded(doc)), cut = stranded(after).filter(w => !before.has(w))
  const bare = sels.filter(s => s.kind === 'pin').flatMap(s => (shieldEnds(doc).get(s.id) ?? []).map(of => `The shield of ${of.slice(0, -2)} is on ${s.id} no more: what it does at that end is not given now.`))
  return done(doc, after, { value: { gone }, select: null, notes: [with_ && `Also taken away: ${with_}.`, ...bare,
    astray.length > 0 && `${some(astray)} still ${astray.length > 1 ? 'have' : 'has'} to pass what is gone: change via.`,
    cut.length > 0 && `${some(cut)} ${cut.length > 1 ? 'have' : 'has'} no run from one end to the other any more.`] })
}

/** The command that deletes one item of a kind. */
export const deletes = (kind: Exclude<NonNullable<Sel>['kind'], 'pin'>, command: string, title: string, what: string, says: string): Edit<{ id: string }, { gone: Gone }> => ({
  id: command, title, kind: 'edit', destructive: true,
  args: { type: 'object', required: ['id'], additionalProperties: false, description: `${says} The answer lists all that went, by section, in value.gone.`, properties: { id: id(what) } },
  run: ({ doc }, a) => missing(doc, KINDS.find(k => k[1] === kind)![0], a.id) ?? take(doc, [{ kind, id: a.id }]),
})

/** One item: by its id, or by what it is as well, where a wire has the id of something else. */
type Named = string | { kind: NonNullable<Sel>['kind']; id: string }
const del: Edit<{ ids: Named[] }, { gone: Gone }> = {
  id: 'items.delete', title: 'Delete', kind: 'edit', destructive: true,
  args: {
    type: 'object', required: ['ids'], additionalProperties: false,
    description: 'Deletes items of any kind, with everything that cannot be without them: a connector takes its wires, runs, labels, mates and loads with it. The answer lists all that went, by section, in value.gone.',
    properties: { ids: { type: 'array', minItems: 1, description: 'connectors (J1), nodes (B1), segments (S1), splices (SP1), loose ends (LE1), wires (W1), or a pin (J1.3) for all the wires and shields on it. An id that two of them have means the first of these', items: { anyOf: [
      { type: 'string', minLength: 1 },
      { type: 'object', required: ['kind', 'id'], additionalProperties: false, properties: { kind: oneOf([...KINDS.map(k => k[1]), 'pin'], 'what it is'), id: id('its id') } },
    ] } } },
  },
  run: ({ doc }, a) => {
    const sels: NonNullable<Sel>[] = []
    for (const named of a.ids) {
      const one = typeof named === 'string' ? named : named.id, said = typeof named === 'string' ? undefined : named.kind
      const kind = said === 'pin' ? undefined : KINDS.find(([what, kind]) => (!said || said === kind) && has(doc, what, one))?.[1]
      if (kind) { sels.push({ kind, id: one }); continue }
      if (said && said !== 'pin') return missing(doc, KINDS.find(k => k[1] === said)![0], one)!
      if (!pinConnector(one)) return refuse('not-found', `There is no connector, node, segment, splice, loose end or wire ${one}.`, one)
      const pin = endOf(doc, one)
      if (!pin.ok) return pin
      if (!shieldEnds(doc).has(pin.end) && !doc.wires.some(w => [w.from, w.to].some(e => pinKey(doc, e) === pin.end))) return refuse('no-match', `There is no wire on ${pin.end}.`, one)
      sels.push({ kind: 'pin', id: pin.end })
    }
    return take(doc, sels)
  },
}

const placed = 'connectors and nodes, as J1 and B1'
const copy: Edit<{ ids: string[]; dx?: number; dy?: number }, { ids: string[]; segments: string[] }> = {
  id: 'items.duplicate', title: 'Duplicate', kind: 'edit',
  args: {
    type: 'object', required: ['ids'], additionalProperties: false,
    description: 'Copies connectors and nodes, with the segments between two of them. Wires are not copied: they belong to the pins they are on. value.ids are the copies, in the order given, and value.segments the new segments.',
    properties: { ids: ids(placed), dx: { type: 'number', description: 'how far to the right of the originals, in canvas units; 40 if not given' }, dy: { type: 'number', description: 'how far below them; 40 if not given' } },
  },
  run: ({ doc }, a) => {
    const from = [...new Set(a.ids)], none = noPlace(doc, ...from)
    if (none) return none
    const [next, made] = duplicate(doc, from, a.dx, a.dy), had = new Set(doc.topology.segments.map(s => s.id))
    return done(doc, next, { value: { ids: made, segments: next.topology.segments.map(s => s.id).filter(s => !had.has(s)) },
      ...(made.length === 1 && { select: { kind: has(next, 'connector', made[0]) ? 'connector' : 'node', id: made[0] } as const }) })
  },
}

const move: Edit<{ ids: string[]; dx: number; dy: number }> = {
  id: 'items.move', title: 'Move', kind: 'edit',
  args: {
    type: 'object', required: ['ids', 'dx', 'dy'], additionalProperties: false,
    description: 'Moves connectors and nodes on the canvas, all by the same amount. It changes the drawing only: no length and no wire.',
    properties: { ids: ids(placed), dx: { type: 'number', description: 'to the right, in canvas units; negative to the left' }, dy: { type: 'number', description: 'down; negative up' } },
  },
  run: ({ doc }, a) => noPlace(doc, ...a.ids) ?? done(doc, moveBy(doc, a.ids, a.dx, a.dy)),
}

const HOW: readonly Align[] = ['left', 'center', 'right', 'top', 'middle', 'bottom', 'across', 'down']
const line: Edit<{ ids: string[]; how: Align }> = {
  id: 'items.align', title: 'Line up', kind: 'edit',
  args: {
    type: 'object', required: ['ids', 'how'], additionalProperties: false,
    description: 'Lines up connectors and nodes by their middles, or spaces them evenly. It changes the drawing only.',
    properties: { ids: ids(`two or more ${placed}`), how: oneOf(HOW, 'left, center, right: one above the other; top, middle, bottom: side by side; across, down: evenly spaced between the outermost two, of three or more') },
  },
  run: ({ doc }, a) => {
    const all = [...new Set(a.ids)], none = noPlace(doc, ...all), least = a.how === 'across' || a.how === 'down' ? 3 : 2
    if (none) return none
    return all.length < least ? refuse('too-few', `${a.how} needs ${least} or more connectors or nodes.`, 'ids') : done(doc, align(doc, all, a.how))
  },
}

const clean: Edit<Record<string, never>> = {
  id: 'layout.tidy', title: 'Tidy up the layout', kind: 'edit', destructive: true,
  args: { type: 'object', additionalProperties: false, properties: {},
    description: 'Places every connector and node anew, each connected part from left to right. Where they were put by hand is lost. It changes the drawing only: no length and no wire.' },
  run: ({ doc }) => doc.connectors.length + doc.topology.nodes.length ? done(doc, tidy(doc)) : refuse('empty', 'There is nothing on the canvas yet.'),
}

export const items = { 'items.delete': del, 'items.duplicate': copy, 'items.move': move, 'items.align': line, 'layout.tidy': clean }
