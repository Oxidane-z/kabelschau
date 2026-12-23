import { STATUSES, setStatus } from '../build'
import { addNode, addSegment, patchSegment, setFold } from '../model/edit'
import { middle, placeNode } from '../model/layout'
import type { Doc, Segment } from '../model/types'
import { type Point, id, ids, number, oneOf, point, posOf, text, values } from './args'
import { already, done, missing, noPlace, some } from './done'
import { deletes } from './items'
import { refuse } from './refuse'
import type { Edit } from './types'

// The branch nodes, and the segments (runs) between them and the connectors.

const add: Edit<{ at?: Point; near?: Point }, { node: string }> = {
  id: 'node.add', title: 'Add a branch node', kind: 'edit',
  args: {
    type: 'object', additionalProperties: false, description: 'Adds a branch node: a point where runs of the harness meet, or one ends with no connector. It joins no wires; a splice does. value.node is its id.',
    properties: { at: point('where it goes, whatever is there'), near: point('it goes to the free place nearest to this; to the middle of the drawing if neither is given') },
  },
  run: ({ doc }, a) => {
    if (a.at && a.near) return refuse('bad-arguments', 'Give either at or near.', 'near')
    const [next, node] = placeNode(doc, a.at ? { at: posOf(a.at) } : { near: a.near ? posOf(a.near) : middle(doc) })
    return done(doc, next, { value: { node }, select: { kind: 'node', id: node } })
  },
}

const length = number('its length in mm; null for not known', { minimum: 0 })
const run: Edit<{ from: string; to?: string; at?: Point; length_mm?: number | null }, { segment: string; node?: string }> = {
  id: 'segment.add', title: 'Add a segment', kind: 'edit',
  args: {
    type: 'object', required: ['from'], additionalProperties: false,
    description: 'Adds a segment: a run of the harness that wires can take, from a connector or node to another, or to a new node. It adds no wire. value.segment is its id, value.node that of the new node.',
    properties: { from: id('the connector or node it starts at, as J1 or B1'), to: id('the one it ends at'), at: point('instead of to: a new node is put here for it to end at'), length_mm: length },
  },
  run: ({ doc }, a) => {
    if ((a.to === undefined) === (a.at === undefined)) return refuse('bad-arguments', 'Give either to or at.', a.to === undefined ? 'to' : 'at')
    const none = noPlace(doc, a.from, ...(a.to === undefined ? [] : [a.to]))
    if (none) return none
    if (a.from === a.to) return refuse('same-place', 'A segment cannot join a place to itself.', a.to)
    const [base, node] = a.at ? addNode(doc, posOf(a.at)) : [doc, undefined], to = node ?? a.to!
    const beside = doc.topology.segments.filter(s => s.between.includes(a.from) && s.between.includes(to)).map(s => s.id)
    const [made, segment] = addSegment(base, a.from, to), next = a.length_mm == null ? made : patchSegment(made, segment, { length_mm: a.length_mm })
    return done(doc, next, { value: { segment, ...(node && { node }) }, select: node ? { kind: 'node', id: node } : { kind: 'segment', id: segment },
      notes: [beside.length > 0 && `${some(beside)} ${beside.length > 1 ? 'run' : 'runs'} between ${a.from} and ${to} too: a wire takes the shorter way.`] })
  },
}

interface SegmentSet { id: string; length_mm?: number | null; covering?: string | null; covering_maker?: string | null; covering_part?: string | null; bend_radius_mm?: number | null; status?: string | null }
const STATUS = `how far building it is: ${STATUSES.join(', ')}, or a word of your own; null for not given`
const set: Edit<SegmentSet> = {
  id: 'segment.set', title: 'Change a segment', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false,
    description: 'Changes what is given of one segment and leaves the rest. null, or an empty text, takes a value away. The length of a wire is that of the segments it runs through.',
    properties: { id: id('the segment, as S1'), length_mm: length, covering: text('what is around it, as braid or heat-shrink 6 mm'), covering_maker: text('who makes the covering'), covering_part: text('its part number, to order it by'),
      bend_radius_mm: number('the radius it is bent to where it is installed, in mm: checked against the least its wires allow', { minimum: 0 }), status: text(STATUS) },
  },
  run: ({ doc }, { id: seg, status, ...given }) => {
    const none = missing(doc, 'segment', seg)
    if (none) return none
    // a length that is not known is said so (null) and is not left out
    const next = patchSegment(doc, seg, { ...values(given), ...('length_mm' in given && { length_mm: given.length_mm ?? null }) } as Partial<Segment>)
    return done(doc, status === undefined ? next : setStatus(next, { segments: [seg], status: status?.trim() ?? '' }))
  },
}
const status: Edit<{ ids: string[]; status: string | null }> = {
  id: 'segments.status', title: 'Say how far building is', kind: 'edit',
  args: { type: 'object', required: ['ids', 'status'], additionalProperties: false, description: 'Gives several segments one build status.', properties: { ids: ids('the segments, as S1'), status: text(STATUS) } },
  run: ({ doc }, a) => missing(doc, 'segment', ...a.ids) ?? done(doc, setStatus(doc, { segments: a.ids, status: a.status?.trim() ?? '' })),
}

const folded = (doc: Doc, seg: string) => doc.topology.segments.find(s => s.id === seg)?.fold
const fold: Edit<{ id: string; side?: 'up' | 'down'; at?: Point }, { x: number; y: number }> = {
  id: 'segment.fold', title: 'Fold this run', kind: 'edit',
  args: {
    type: 'object', required: ['id'], additionalProperties: false,
    description: 'Folds a run over, as a flat cable is: it turns a right angle there, and its wires come out in the opposite order. A run that is folded already is folded anew. value is where the fold is.',
    properties: { id: id('the segment, as S1'), side: oneOf(['up', 'down'], 'which way the fold goes on the canvas; the freer one if not given'), at: point('instead of side: where the fold is') },
  },
  run: ({ doc }, a) => {
    if (a.side && a.at) return refuse('bad-arguments', 'Give either side or at.', 'at')
    const none = missing(doc, 'segment', a.id)
    if (none) return none
    const next = setFold(doc, a.id, a.at ? posOf(a.at) : a.side ?? 'auto'), at = folded(next, a.id)
    return at ? done(doc, next, { value: { x: at[0], y: at[1] } }) : refuse('no-place', `${a.id} is not drawn: one of its ends is not there.`, a.id)
  },
}
const unfold: Edit<{ id: string }> = {
  id: 'segment.unfold', title: 'Remove the fold', kind: 'edit',
  args: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: id('the segment, as S1') } },
  run: ({ doc }, a) => missing(doc, 'segment', a.id) ?? (folded(doc, a.id) ? done(doc, setFold(doc, a.id, null)) : already(`${a.id} is not folded.`)),
}

export const node = {
  'node.add': add, 'node.delete': deletes('node', 'node.delete', 'Delete node', 'the node, as B1', 'Deletes a branch node, with the runs that end there and the splices and loose ends on it, and their wires.'),
  'segment.add': run, 'segment.set': set, 'segments.status': status, 'segment.fold': fold, 'segment.unfold': unfold,
  'segment.delete': deletes('segment', 'segment.delete', 'Delete segment', 'the segment, as S1', 'Deletes a run and the labels on it. Its wires stay, and take another way if there is one.'),
}
