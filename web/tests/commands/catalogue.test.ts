// Every command there is, whatever is in the table: a call with bad arguments is refused with a code and leaves
// the design alone, and no edit changes the design it was given. A command added needs no word here.
import { describe, expect, it } from 'vitest'
import { type Schema, catalogue, execute, executeAll } from '../../src/commands'
import { byPerson } from '../../src/commands/run'
import { TABLE } from '../../src/commands/table'
import type { Context, Result } from '../../src/commands/types'
import { fromYaml } from '../../src/files'
import type { Doc } from '../../src/model/types'
import { projectOf } from '../../src/project'
import { text } from './engine'

const freeze = <T>(x: T): T => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze) } return x }
/** Designs with something of everything in them, which nothing can write to. */
const DOCS = ['editor/package-fc', 'editor/joints', 'editor/finished-cable', 'editor/board-review', 'editor/shield-follow', 'editor/mate-finding', 'confirmed'].map(f => freeze({ ...fromYaml(text(`tests/fixtures/${f}.yaml`)), review: { by: 'A. Person', why: 'right', fingerprint: 'f', rules: 'r' } }))
const COMMANDS = catalogue()
const interfaceCall = byPerson(TABLE)

// ---- arguments that are wrong -----
const WRONG: unknown[] = [null, true, 'text', -1.5, [], [{}], { 'no such key': 1 }]
/** The arguments of a command, each in turn missing or of a type it is not. (`null` is none given.) */
function bad(s: Schema): unknown[] {
  const good = Object.fromEntries(Object.entries(s.properties ?? {}).filter(([k]) => s.required?.includes(k)).map(([k, v]) => [k, sample(v, () => 0, ['x'])]))
  const fits = (v: unknown, x: Schema): boolean => {
    if (x.anyOf) return x.anyOf.some(y => fits(v, y))
    if (x.enum) return x.enum.includes(v as string)
    const type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
    return x.type === undefined || [x.type].flat().some(t => t === type || (t === 'integer' && type === 'number'))
  }
  return ['a text', 7, [], true, { ...good, 'no such argument': 1 },
    ...(s.required ?? []).map(k => { const { [k]: _, ...rest } = good; return rest }),
    ...Object.entries(s.properties ?? {}).flatMap(([k, v]) => WRONG.filter(w => !fits(w, v)).map(w => ({ ...good, [k]: w })))]
}
/** Something the schema allows, chosen by `pick`; a text is one of `words`. */
function sample(s: Schema, pick: (n: number) => number, words: string[]): unknown {
  const of = <T>(xs: T[]) => xs[pick(xs.length)]
  if (s.enum) return of(s.enum)
  if (s.anyOf) return sample(of(s.anyOf), pick, words)
  switch (of([s.type ?? 'string'].flat())) {
    case 'string': return of(words)
    case 'number': return of([1.5, 24, 100].filter(n => n > (s.exclusiveMinimum ?? -1)))
    case 'integer': return of([0, 1, 2, 24].filter(n => n >= (s.minimum ?? 0) && n > (s.exclusiveMinimum ?? -1)))
    case 'boolean': return of([true, false])
    case 'null': return null
    case 'array': return Array.from({ length: Math.max(s.minItems ?? 0, 1 + pick(2)) }, () => sample(s.items ?? {}, pick, words))
    default: {
      const given = Object.entries(s.properties ?? {}).filter(([k]) => s.required?.includes(k) || pick(2)).map(([k, v]) => [k, sample(v, pick, words)] as const)
      const other = typeof s.additionalProperties === 'object' ? [[of(words), sample(s.additionalProperties, pick, words)] as const] : []
      return Object.fromEntries([...given, ...other])
    }
  }
}
/** Texts that mean something in this design: its ids and pins, and a few that do not. */
const wordsOf = (d: Doc) => [...new Set([...d.connectors, ...d.wires, ...d.topology.nodes, ...d.topology.segments, ...d.splices, ...d.cables ?? [], ...d.loose_ends ?? [], ...d.styles, ...d.devices ?? [], ...d.labels ?? [], ...d.finished_cables ?? []].map(x => x.id)
  .concat(d.wires.flatMap(w => [w.from, w.to]), (d.confirmations ?? []).map(c => c.fingerprint), ['NEW', 'RD', '1']))]
/** The same numbers each time, so that a failure can be looked at again. */
const dice = (seed: number) => (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }

describe.each(COMMANDS.map(c => [c.id, c] as const))('%s', (id, c) => {
  it('is described for one who has never seen the editor', () => {
    expect(id).toMatch(/^[a-z]+(\.[a-z]+(-[a-z]+)*)?$/)
    expect(c.title).not.toBe('')
    const each = (s: Schema, at: string) => { for (const [k, x] of Object.entries(s.properties ?? {})) { expect(x.description, `${at}.${k}`).toEqual(expect.any(String)); each(x, `${at}.${k}`) } if (s.items) each(s.items, `${at}[]`); s.anyOf?.forEach(x => each(x, at)) }
    each(c.args, id)
    expect(JSON.parse(JSON.stringify(c))).toEqual(c)
  })

  it('refuses bad arguments with a code, and the design stays as it is', async () => {
    const doc = DOCS[0], p = projectOf([['a', doc]]), asked: string[] = []
    const ctx: Context = { doc, engine: { task: async op => { asked.push(op); throw new Error('asked') } }, view: { reveal: () => { asked.push('view') } }, project: { now: () => p, update: () => { asked.push('project'); return p } } }
    const wrong = bad(c.args)
    expect(wrong.length).toBeGreaterThan(4)
    for (const args of wrong) {
      const shown = JSON.stringify(args)
      expect(await execute(ctx, id, args), shown).toMatchObject({ ok: false, code: c.person ? 'needs-person' : 'bad-arguments', message: expect.stringMatching(/\w/) })
      expect(await interfaceCall(ctx, id, args), shown).toMatchObject({ ok: false, code: 'bad-arguments' })
      expect(await executeAll(ctx, [{ id, args }]), shown).toMatchObject({ ok: false, call: 0, code: expect.stringMatching(/./) })
    }
    expect(ctx.doc).toBe(doc)
    expect(asked).toEqual([])
  })
})

describe('an edit', () => {
  const edits = COMMANDS.filter(c => c.kind === 'edit'), WROTE = /read.only|not extensible|Cannot (add|assign|delete|define|redefine)/i
  // each with 300 calls made up from its arguments and the ids of a design that cannot be written to
  const tried = edits.map(c => {
    const said: { r: Result<unknown>; args: unknown; doc: Doc }[] = []
    for (const [n, doc] of DOCS.entries()) for (let i = 0; i < 300; i++) {
      const args = sample(c.args, dice(1000 * n + i + 1), wordsOf(doc))
      said.push({ r: interfaceCall({ doc }, c.id, args) as Result<unknown>, args, doc })
    }
    return { c, said, done: said.filter(x => x.r.ok && x.r.doc && x.r.doc !== x.doc) }
  })
  it.each(tried.map(t => [t.c.id, t] as const))('%s never writes to the design it was given', (_id, { said }) => {
    for (const { r, args } of said) if (!r.ok) {
      expect(r.message, JSON.stringify(args)).not.toMatch(WROTE)
      expect(r.code, `${r.message} ${JSON.stringify(args)}`).not.toBe('failed')
    }
  })
  for (const { c, done } of tried) if (!done.length) it.todo(`${c.id} was never called here with arguments it takes: test in its own file that it leaves the design alone`)
  it('is noticed when it does: this test can fail', () => {
    const doc = DOCS[0], bad = byPerson({ 'x.bad': { id: 'x.bad', title: 'Bad', kind: 'edit', args: { type: 'object', properties: {}, additionalProperties: false }, run: ({ doc }) => { doc.wires[0].signal = 'X'; return { ok: true, doc } } } })
    expect(bad({ doc }, 'x.bad', {})).toMatchObject({ code: 'failed', message: expect.stringMatching(WROTE) })
    expect(tried.filter(t => t.done.length).length).toBeGreaterThan(edits.length / 2)
  })
})
