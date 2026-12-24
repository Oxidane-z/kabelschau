import { type Face, type Faces, facesOf } from '../faces'
import { id } from './args'
import { has } from './done'
import { notFound } from './refuse'
import type { Read } from './types'

const seen = ({ first, rows }: Face) => ({ pin_1: first, rows })
type Seen = ReturnType<typeof seen>

const faces: Read<{ id: string }, { connector: string; known: boolean; wire?: Seen; mating?: Seen } & Partial<Pick<Faces, 'held' | 'from' | 'unsure'>>> = {
  id: 'connector.faces', title: 'Both faces of a connector', kind: 'read',
  args: {
    type: 'object', required: ['id'], additionalProperties: false,
    description: 'Says where the pins of a connector are seen from the side its wires go in (value.wire) and from the side that meets the other half (value.mating), one the mirror image of the other: where the first pin is, and the rows from above, each from the left. '
      + 'value.held is which way up it is held in both, value.from the drawing of its maker that was read, value.unsure what that drawing does not say. value.known is false where no drawing was read: do not work out one face from the other or from the picture then, go by the numbers on the housing.',
    properties: { id: id('the connector, as J1') },
  },
  run: ({ doc }, a) => {
    if (!has(doc, 'connector', a.id)) return notFound('connector', a.id)
    const f = facesOf(doc, doc.connectors.find(c => c.id === a.id)!)
    return { ok: true, value: f ? { connector: a.id, known: true, wire: seen(f.wire), mating: seen(f.mating), held: f.held, from: f.from, ...(f.unsure && { unsure: f.unsure }) } : { connector: a.id, known: false } }
  },
}

export const facing = { 'connector.faces': faces }
