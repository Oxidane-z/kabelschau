import { type Edit as Bought, type Numbered, addFinished, removeFinished, setFinished, setPart } from '../bought'
import type { Doc } from '../model/types'
import { id, ids, number, oneOf, text, values } from './args'
import { done } from './done'
import { refuse } from './refuse'
import type { Edit, Result } from './types'

// What is bought, and by which number. The rules are in bought.ts.

/** The answer of bought.ts, as a command gives it. */
const answer = <R = void>(doc: Doc, r: Bought, value?: R): Result<R> => (r.ok ? done(doc, r.doc, value === undefined ? {} : { value }) : refuse(r.code, r.message))

const KINDS = ['wire', 'cable', 'covering', 'finished', 'model', 'part'] as const satisfies readonly Numbered[]
const give: Edit<{ kind: typeof KINDS[number]; ids: string[]; maker?: string | null; part?: string | null }> = {
  id: 'part.give', title: 'Give a part number', kind: 'edit',
  args: {
    type: 'object', required: ['kind', 'ids'], minProperties: 3, additionalProperties: false, description: 'Gives one maker and part number to several things that are bought: wires, cables, coverings, finished cables, connector models or extra parts. Of the two, one left out stays as it is. design.readiness lists what has no number yet, with the ids to give here: a row of the bill of materials goes off that list once all that it is made of has one. The number of a housing is that of its model, for every connector that has it, and that of a terminal is the terminal itself.',
    properties: { kind: oneOf(KINDS, 'what the ids are: covering is what is around a segment, model a connector model, part an extra part of the design'),
      ids: ids('wires (W1), cables (C1), segments for their covering (S1), finished cables (FC1), connector models by their id in the design, or extra parts by their place in the list, from 0 (parts[0])'), maker: text('who makes it; null for none'), part: text('its part number; null for none') },
  },
  run: ({ doc }, { maker, part, ...of }) => answer(doc, setPart(doc, { ...of, ...(maker !== undefined && { maker: maker ?? '' }), ...(part !== undefined && { part: part ?? '' }) })),
}

const ENDS = ids('two or more places: connectors on it (J1), or nodes where it ends in bare leads (B1)')
interface Said { maker?: string | null; part?: string | null; length_mm?: number | null }
const SAID = { maker: text('who makes it'), part: text('its part number'), length_mm: number('the length it is ordered in, in mm', { exclusiveMinimum: 0 }) }
const add: Edit<{ ends: string[] } & Said, { finished_cable: string }> = {
  id: 'finished.add', title: 'Say that a cable is bought finished', kind: 'edit',
  args: { type: 'object', required: ['ends'], additionalProperties: false, description: 'Says that connectors and what is between them come as one cable, bought ready-made: they are one thing to order, and nothing of it is cut or crimped here. value.finished_cable is its id.', properties: { ends: ENDS, ...SAID } },
  run: ({ doc }, { ends, ...given }) => { const r = addFinished(doc, { ends, ...values(given) }); return answer(doc, r, r.ok ? { finished_cable: r.id! } : undefined) },
}
const set: Edit<{ id: string; ends?: string[] } & Said> = {
  id: 'finished.set', title: 'Change a finished cable', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: 'Changes what is given of one finished cable and leaves the rest. null takes a value away.', properties: { id: id('the finished cable, as FC1'), ends: ENDS, ...SAID } },
  run: ({ doc }, { id: cable, ...given }) => answer(doc, setFinished(doc, cable, values(given))),
}
const del: Edit<{ id: string }> = {
  id: 'finished.delete', title: 'Made here, not bought finished', kind: 'edit', destructive: true,
  args: { type: 'object', required: ['id'], additionalProperties: false, description: 'Says that a cable is made here after all. Its connectors and wires stay, and each is bought and cut on its own. Its maker, part number and length go.', properties: { id: id('the finished cable, as FC1') } },
  run: ({ doc }, a) => answer(doc, removeFinished(doc, a.id)),
}

export const buying = { 'part.give': give, 'finished.add': add, 'finished.set': set, 'finished.delete': del }
