import { rotate } from '../model/edit'
import { notFound } from './refuse'
import type { Edit } from './types'

const turn: Edit<{ id: string; back?: boolean }> = {
  id: 'connector.rotate', title: 'Rotate', kind: 'edit',
  args: {
    type: 'object', required: ['id'], additionalProperties: false,
    description: 'Turns a connector a quarter turn clockwise on the canvas, about its middle.',
    properties: {
      id: { type: 'string', description: 'the connector, as J1' },
      back: { type: 'boolean', description: 'anticlockwise' },
    },
  },
  run: ({ doc }, { id, back }) => doc.connectors.some(c => c.id === id) ? { ok: true, doc: rotate(doc, id, back) } : notFound('connector', id),
}

export const connector = { 'connector.rotate': turn }
