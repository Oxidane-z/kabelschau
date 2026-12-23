import type { Schema } from './types'

// The arguments several commands take, each described for who has never seen the editor. Where null is
// allowed it takes the value away.

type Limits = Pick<Schema, 'minimum' | 'exclusiveMinimum'>
export const id = (description: string): Schema => ({ type: 'string', minLength: 1, description })
export const ids = (description: string): Schema => ({ type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, description })
export const text = (description: string): Schema => ({ type: ['string', 'null'], description })
export const number = (description: string, limits: Limits = {}): Schema => ({ type: ['number', 'null'], ...limits, description })
export const flag = (description: string): Schema => ({ type: 'boolean', description })
export const oneOf = (values: readonly (string | null)[], description: string): Schema => ({ enum: [...values], description })

/** A point of the canvas. An object, and no list of two, so that a third number is no silent mistake. */
export interface Point { x: number; y: number }
export const point = (description: string): Schema => ({
  type: 'object', required: ['x', 'y'], additionalProperties: false, description: `${description}. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide`,
  properties: { x: { type: 'number', description: 'to the right' }, y: { type: 'number', description: 'down' } },
})
export const posOf = ({ x, y }: Point): [number, number] => [Math.round(x), Math.round(y)]

export const ACCEPT = flag('true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what')

/** What was given, as the edits take it: null, an empty text and an empty list take a value away. */
export const values = (given: object): Record<string, any> => Object.fromEntries(Object.entries(given).map(([k, v]) =>
  [k, v === null || v === '' || (Array.isArray(v) && !v.length) ? undefined : v]))
