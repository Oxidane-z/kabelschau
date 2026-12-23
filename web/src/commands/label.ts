import { addLabel, labelTarget, labelWireEnds, patchLabel, removeLabel } from '../model/edit'
import { type Label, LABEL_KINDS } from '../model/types'
import { id, ids, number, oneOf, text, values } from './args'
import { already, count, done, missing } from './done'
import { refuse } from './refuse'
import type { Edit, Schema } from './types'

// The printed labels, on a segment or on one end of a wire.

interface Said { at_mm?: number | null; kind?: Label['kind']; part?: string | null; maker?: string | null }
const WORDS = 'what is printed. Words in braces are filled in: {part_number} {revision} {name}, on a segment {segment} {from} {to}, on a wire end {wire} {signal} {color} {here} {there} {from} {to}'
const SAID: { [K in keyof Said]-?: Schema } = {
  at_mm: number('how far along it sits, in mm: from the first end of the segment, or from that end of the wire; null for the usual place', { minimum: 0 }),
  kind: oneOf(LABEL_KINDS, 'flag, sleeve or wrap; a flag if not given'), part: text('its part number, if it is bought'), maker: text('who makes it'),
}
/** A flag is what a label is if nothing is said, so it is not written. */
const kept = (given: Said & { text?: string }) => { const v = values(given); return v.kind === 'flag' ? { ...v, kind: undefined } : v }

const add: Edit<{ where: string; text?: string } & Said, { label: string }> = {
  id: 'label.add', title: 'Add a label', kind: 'edit',
  args: {
    type: 'object', required: ['where'], additionalProperties: false, description: 'Adds a printed label. value.label is its id.',
    properties: { where: id('what it is on: a segment (S1), or one end of a wire (W1.from or W1.to)'), text: { type: 'string', minLength: 1, description: `${WORDS}. If not given: {part_number} on a segment, {wire} {here} on a wire end` }, ...SAID },
  },
  run: ({ doc }, { where, ...given }) => {
    if (!labelTarget(doc, { id: '', text: '', where })) return refuse('not-found', `There is no segment or wire end ${where}. A label is on a segment, as S1, or on an end of a wire, as W1.from.`, where)
    const [next, label] = addLabel(doc, where, Object.fromEntries(Object.entries(kept(given)).filter(([, v]) => v !== undefined)))
    return done(doc, next, { value: { label } })
  },
}
const set: Edit<{ id: string; text?: string } & Said> = {
  id: 'label.set', title: 'Change a label', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: 'Changes what is given of one label and leaves the rest. null takes a value away.', properties: { id: id('the label, as L1'), text: { type: 'string', minLength: 1, description: WORDS }, ...SAID } },
  run: ({ doc }, { id: label, ...given }) => missing(doc, 'label', label) ?? done(doc, patchLabel(doc, label, kept(given))),
}
const all: Edit<{ wires?: string[] }, { labels: string[] }> = {
  id: 'label.wire_ends', title: 'Label the wire ends', kind: 'edit',
  args: { type: 'object', additionalProperties: false, description: 'Adds a label to each end of the wires that has none yet, with the wire and the pin it goes to. value.labels are those added.', properties: { wires: ids('the wires, as W1; all of the design if not given') } },
  run: ({ doc }, a) => {
    const none = missing(doc, 'wire', ...a.wires ?? [])
    if (none) return none
    if (!doc.wires.length) return refuse('no-match', 'The design has no wires yet.')
    const [next, n] = labelWireEnds(doc, a.wires)
    return n ? done(doc, next, { value: { labels: next.labels!.slice(-n).map(l => l.id) }, notes: [`Added ${count(n, 'label')}: one on each wire end that had none.`] })
      : already(a.wires ? 'Those wire ends have a label already.' : 'Every wire end already has a label.', { labels: [] })
  },
}
const del: Edit<{ id: string }> = {
  id: 'label.delete', title: 'Remove a label', kind: 'edit', destructive: true,
  args: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: id('the label, as L1') } },
  run: ({ doc }, a) => missing(doc, 'label', a.id) ?? done(doc, removeLabel(doc, a.id)),
}

export const label = { 'label.add': add, 'label.set': set, 'label.wire_ends': all, 'label.delete': del }
