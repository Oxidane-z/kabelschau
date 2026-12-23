import { type Doc, mateOf } from '../model/types'
import { type Places, placeBoxes } from '../system'
import { done, missing, some } from './done'
import { notFound } from './refuse'
import type { Edit, Schema } from './types'

// Where the System view draws what is in it. Which boards and wires there are is said elsewhere.

const spots = (what: string): Schema => ({
  type: 'object', properties: {}, description: `${what}: {"x": 340, "y": 40} is the top left corner of its box, x to the right and y down`,
  additionalProperties: { type: 'object', required: ['x', 'y'], additionalProperties: false, properties: { x: { type: 'number', description: 'to the right' }, y: { type: 'number', description: 'down' } } },
})
const board = (doc: Doc, id: string) => (doc.devices ?? []).some(d => d.id === id)

const place: Edit<Partial<Places>> = {
  id: 'system.place', title: 'Place boxes in the System view', kind: 'edit',
  args: {
    type: 'object', minProperties: 1, additionalProperties: false,
    description: 'Says where the System view draws boards and connectors. It changes that drawing only, and nothing that is made. What is not given stays where it was put before; what was never put anywhere is laid out by the view, clear of the rest. A box is about 200 wide and 60 high.',
    properties: { boards: spots('boards, each by its id in the design (devices)'), connectors: spots('connectors that mate with no board, each by its id') },
  },
  run: ({ doc }, { boards = {}, connectors = {} }) => {
    const gone = Object.keys(boards).find(id => !board(doc, id)), none = gone === undefined ? missing(doc, 'connector', ...Object.keys(connectors)) : notFound('board', gone)
    if (none) return none
    const inside = Object.keys(connectors).filter(id => mateOf(doc, id))
    return done(doc, placeBoxes(doc, { boards, connectors }), { notes: [inside.length > 0 && `${some(inside)} ${inside.length > 1 ? 'have' : 'has'} no box of ${inside.length > 1 ? 'their' : 'its'} own: the board ${inside.length > 1 ? 'they plug' : 'it plugs'} into is drawn.`] })
  },
}

export const system = { 'system.place': place }
