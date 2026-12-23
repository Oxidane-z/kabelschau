import type { ArgSchema, Schema } from './types'

// Whether the arguments of a call are what its command takes: the part of JSON Schema in types.ts.

/** The arguments of a command: what it does, for one who has never seen the editor, and each argument by its name. */
export const args = <A>(description: string, properties: ArgSchema<A>['properties'], required: (keyof A & string)[] = []): ArgSchema<A> =>
  ({ type: 'object', additionalProperties: false, description, properties, ...(required.length && { required }) })

const WORDS = { string: 'a text', number: 'a number', integer: 'a whole number', boolean: 'true or false', array: 'a list', object: 'an object', null: 'null' }
const is: Record<keyof typeof WORDS, (v: unknown) => boolean> = {
  string: v => typeof v === 'string', number: v => Number.isFinite(v), integer: v => Number.isInteger(v), boolean: v => typeof v === 'boolean',
  array: v => Array.isArray(v), object: v => Object.prototype.toString.call(v) === '[object Object]', null: v => v === null,
}
const types = (s: Schema) => (s.type === undefined ? [] : [s.type].flat())
const words = (s: Schema): string => s.enum ? `one of ${s.enum.join(', ')}` : s.anyOf ? s.anyOf.map(words).join(' or ') : types(s).map(t => WORDS[t]).join(' or ')
const shown = (v: unknown) => { const text = JSON.stringify(v) ?? String(v); return text.length > 60 ? text.slice(0, 60) + '…' : text }

/** What is wrong with `value`, and at which argument (`ids[2]`); null if it is right. */
export function check(schema: Schema, value: unknown, where = ''): { where: string; message: string } | null {
  const wrong = (says: string) => ({ where, message: `${where || 'What is given'} ${says}.` })
  const allowed = types(schema)
  if (allowed.length && !allowed.some(t => is[t](value))) return wrong(`has to be ${words(schema)}, not ${shown(value)}`)
  if (schema.enum && !schema.enum.includes(value as string)) return wrong(`has to be ${words(schema)}, not ${shown(value)}`)
  if (schema.anyOf?.every(s => check(s, value, where))) return wrong(`has to be ${words(schema)}, not ${shown(value)}`)
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) return wrong(`has to be ${schema.minimum} or more, not ${value}`)
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return wrong(`has to be more than ${schema.exclusiveMinimum}, not ${value}`)
  }
  if (typeof value === 'string' && value.length < (schema.minLength ?? 0)) return wrong('is empty')
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0)) return wrong(`needs ${schema.minItems} or more`)
    for (const [i, x] of value.entries()) { const w = schema.items && check(schema.items, x, `${where}[${i}]`); if (w) return w }
  } else if (is.object(value)) {
    const given = value as Record<string, unknown>, known = schema.properties ?? {}, more = schema.additionalProperties ?? true
    const at = (key: string) => (where ? `${where}.${key}` : key)
    for (const key of schema.required ?? []) if (!Object.hasOwn(given, key)) return { where: at(key), message: `${at(key)} is missing.` }
    for (const [key, x] of Object.entries(given)) {
      const own = Object.hasOwn(known, key)
      if (!own && more === false) return { where: at(key), message: `There is no argument ${at(key)}: it takes ${Object.keys(known).join(', ')}.` }
      const w = own ? check(known[key], x, at(key)) : typeof more === 'object' ? check(more, x, at(key)) : null
      if (w) return w
    }
    if (Object.keys(given).length < (schema.minProperties ?? 0))
      return wrong(`needs one or more of ${Object.keys(known).filter(k => !Object.hasOwn(given, k)).join(', ')}`)
  }
  return null
}
