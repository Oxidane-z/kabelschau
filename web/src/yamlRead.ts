// Read a Kabelschau YAML file exactly as the engine does (src/kabelschau/reader.py): every value is
// read as the text it is written as, then typed by what its field holds (src/kabelschau/fields.json).
// So `0050579404` keeps its zeros, `J1.10` stays pin 10 and `ON` stays ON, in the editor and on the
// command line alike. Both read tests/fixtures/formats/yaml-cases.yaml to the same JSON.
import yaml from 'js-yaml'
import FIELDS from '../../src/kabelschau/fields.json'

type Kind = string | Kind[] | { [k: string]: Kind }

/** A value written without quotes. */
class Plain {
  constructor(readonly text: string) {}
  toString() { return this.text }
  // js-yaml turns a key that is an object into '[object Object]' unless it says what it is.
  get [Symbol.toStringTag]() { return 'Plain' }
}

// Only plain values are resolved implicitly, so this marks exactly those; quoted ones stay strings.
const plainType = new yaml.Type('tag:kabelschau,2026:plain', {
  kind: 'scalar', resolve: () => true, construct: (data: string | null) => new Plain(data ?? ''),
})
// `<<: *anchor` merges a mapping in, as YAML (and PyYAML) has it.
const mergeType = new yaml.Type('tag:yaml.org,2002:merge', { kind: 'scalar', resolve: (data: string | null) => data === '<<' })
const SCHEMA = yaml.FAILSAFE_SCHEMA.extend({ implicit: [mergeType, plainType] })

const NULL = new Set(['', '~', 'null', 'Null', 'NULL'])
const FLAGS: Record<string, boolean> = { true: true, yes: true, on: true, false: false, no: false, off: false }
const CANON_INT = /^(?:0|-?[1-9][0-9]*)$/
const CANON_FLOAT = /^-?(?:0|[1-9][0-9]*)\.[0-9]*[1-9]$/
const NUMBER = /^[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/

/** The text as a tree of mappings, lists and text, before any value is typed. Throws a YAMLException. */
export function parse(text: string): unknown {
  return yaml.load(text, { schema: SCHEMA })
}

function generic(s: string): unknown {
  if (NULL.has(s)) return null
  if (s === 'true' || s === 'True' || s === 'TRUE') return true
  if (s === 'false' || s === 'False' || s === 'FALSE') return false
  if (CANON_INT.test(s) || CANON_FLOAT.test(s)) return Number(s)
  return s
}

function scalar(v: unknown, kind: string): unknown {
  if (v === null || v === undefined) return null
  const plain = v instanceof Plain
  if (!plain && typeof v !== 'string') return v          // already typed: data handed over as JSON
  const s = String(v)
  if (plain && NULL.has(s)) return null
  const t = s.trim()
  if (kind === 'number' && NUMBER.test(t)) return Number(t)
  if (kind === 'flag' && t.toLowerCase() in FLAGS) return FLAGS[t.toLowerCase()]
  if (kind === 'text' || !plain) return s
  return generic(s)
}

const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Plain)

/** `value` (from `parse`) with each value typed by its field; `kind` is a root of fields.json
 *  ('design', 'library', 'cables-v1') or a type as written there. */
export function typed(value: unknown, kind: Kind = 'any'): unknown {
  if (typeof kind === 'string' && !['text', 'number', 'flag', 'any'].includes(kind)) {
    const defs = FIELDS.defs as Record<string, Kind>, roots = FIELDS as unknown as Record<string, Kind>
    kind = defs[kind] ?? roots[kind] ?? 'any'
  }
  if (isMap(value)) {
    const fields = isMap(kind) ? kind as Record<string, Kind> : {}
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typed(v, fields[k] ?? fields['*'] ?? 'any')]))
  }
  if (Array.isArray(value)) {
    const item = Array.isArray(kind) ? kind[0] : typeof kind === 'string' ? kind : 'any'
    return value.map(v => typed(v, item))
  }
  if (Array.isArray(kind)) return typed(value, kind[0])
  return scalar(value, typeof kind === 'string' ? kind : 'any')
}

/** A Kabelschau file's text, typed as `root`. Throws a YAMLException if it is not YAML. */
export const load = (text: string, root: 'design' | 'library' | 'cables-v1' = 'design'): unknown => typed(parse(text), root)
