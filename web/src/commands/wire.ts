import { patchWire } from '../model/edit'
import { notFound } from './refuse'
import type { Edit, Schema } from './types'

interface WireSet {
  id: string; signal?: string | null; color?: string | null; awg?: number | null; mm2?: number | null; cable?: string | null
  via?: string[] | null; extra_mm?: number | null; from_terminal?: string | null; to_terminal?: string | null
}
const text = (description: string): Schema => ({ type: ['string', 'null'], description })
const number = (description: string): Schema => ({ type: ['number', 'null'], description })

const set: Edit<WireSet> = {
  id: 'wire.set', title: 'Change a wire', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false,
    description: 'Changes what is given of one wire and leaves the rest. null, or an empty text, takes a value away.',
    properties: {
      id: { type: 'string', description: 'the wire, as W1' },
      signal: text('the name of its signal'),
      color: text('a colour code, as RD or GNYE'),
      awg: number('its size as AWG; a wire has this or mm2, not both'),
      mm2: number('its size as a cross-section in mm²'),
      cable: text('the id of the cable it is a core of'),
      via: { type: ['array', 'null'], items: { type: 'string' }, description: 'ids of the nodes and segments it has to pass, in order; none for the shortest way' },
      extra_mm: number('length added to the way it takes, in mm'),
      from_terminal: text('part number of the terminal at its first end, in place of the one chosen by size'),
      to_terminal: text('the same at its other end'),
    },
  },
  run: ({ doc }, { id, ...given }) => {
    if (!doc.wires.some(w => w.id === id)) return notFound('wire', id)
    const none = (v: unknown) => v === null || (Array.isArray(v) && !v.length)
    return { ok: true, doc: patchWire(doc, id, Object.fromEntries(Object.entries(given).map(([k, v]) => [k, none(v) ? undefined : v]))) }
  },
}

export const wire = { 'wire.set': set }
