import type { Style } from '../model/types'
import { ACCEPT, type Point, flag, id, point } from './args'
import { connector } from './connector'
import { refuse } from './refuse'
import { style } from './style'
import type { Edit } from './types'

// A model from outside the design and a connector of it, as one step: what the parts do when one is put on the canvas.

type Given = { catalogue?: string; style?: Style; keep_names?: boolean; accept_loss?: boolean; at?: Point; near?: Point }
type Made = { style: string; connector: string; far?: string; segment?: string; wires?: string[] }

const place: Edit<Given, Made> = {
  id: 'style.place', title: 'Take a model and add a connector', kind: 'edit',
  args: {
    type: 'object', additionalProperties: false,
    description: 'Puts a connector model into the design and adds a connector of it, as one step: style.take and connector.add in one. A model of the catalogue that is in the design already is used as it is there. One that is bought as a finished cable comes with both its ends, the segment between them and its wires. value.style and value.connector are their ids, value.far that of the other end.',
    properties: {
      catalogue: id('a model of the catalogue, by its part number (503764-0401) or its id'),
      style: { type: 'object', required: ['id'], description: 'instead: a whole model, as another design or a library file has it under styles', properties: { id: id('its id; a model of the design with the same id is replaced') } },
      keep_names: flag('true to keep the names the design gives its pins, where the new one names none'), accept_loss: ACCEPT,
      at: point('where the middle of the connector goes, whatever is there'), near: point('it goes to the free place nearest to this; to the middle of the drawing if neither is given'),
    },
  },
  run: ({ doc }, { at, near, ...model }) => {
    if (at && near) return refuse('bad-arguments', 'Give either at or near.', 'near')
    const taken = style['style.take'].run({ doc }, model)
    if (!taken.ok) return taken
    const own = taken.value!.style, was = model.style && doc.styles.find(s => s.id === own)
    const made = connector['connector.add'].run({ doc: taken.doc ?? doc }, { style: own, ...(at && { at }), ...(near && { near }) })
    if (!made.ok) return made
    const replaced = was && taken.doc ? [`${was.model ?? own} of the design was replaced by the one put in now.`] : []
    const notes = [...replaced, ...made.notes ?? []]
    return { ok: true, doc: made.doc, value: { style: own, ...made.value! }, select: made.select, ...(notes.length && { notes }) }
  },
}

export const placing = { 'style.place': place }
