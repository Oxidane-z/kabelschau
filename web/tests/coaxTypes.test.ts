import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { COAX_TYPES, knownCoax, takesCoax } from '../src/model/coax'
import { BUILTIN } from '../src/shelf'
import { normalize } from '../src/model/normalize'
import type { Style } from '../src/model/types'
import { setAside } from '../src/unread'

// The same cases as tests/test_coax_table.py: the editor offers what the engine will not find fault with.
interface Case { cables: unknown; yes: string[]; no: string[]; unknown: string[] }
const answers = JSON.parse(readFileSync(new URL('../../tests/fixtures/coax-takes.json', import.meta.url), 'utf8')) as { catalogue: Case[]; own: Case[]; known: Record<string, string | null> }

describe('types of coaxial cable', () => {
  it.each([...answers.catalogue, ...answers.own].map(c => [JSON.stringify(c.cables), c] as const))('a model for %s takes what it says', (_, c) => {
    const model = { id: 'X', cables: c.cables } as unknown as Style
    const said = (types: string[]) => types.map(t => [t, takesCoax(model, t)])
    expect(said(c.yes)).toEqual(c.yes.map(t => [t, true]))
    expect(said(c.no)).toEqual(c.no.map(t => [t, false]))
    expect(said(c.unknown)).toEqual(c.unknown.map(t => [t, undefined]))
  })

  it('knows a cable by any of its names, and no other by them', () => {
    for (const [name, type] of Object.entries(answers.known)) expect([name, knownCoax(name)?.type ?? null]).toEqual([name, type])
    expect(knownCoax(undefined)).toBeUndefined()
    for (const c of COAX_TYPES) for (const n of [c.type, ...c.also ?? []]) expect(knownCoax(n)).toBe(c)
  })

  it('has an answer for every RF connector of the catalogue that says what it takes', () => {
    const rf = BUILTIN.filter(b => b.cables)
    expect(rf.length).toBeGreaterThan(150)
    for (const b of rf) {
      const c = answers.catalogue.find(x => x.cables === b.cables)
      expect(c, String(b.cables)).toBeDefined()
      expect(takesCoax(b, c!.yes[0])).toBe(true)
    }
  })

  it('stays readable when a design with a model of the catalogue is opened again', () => {
    const d = normalize({ kabelschau: 5, name: 'x', styles: [{ id: 'A', cables: 'RG174/RG316/RG188' }, { id: 'B', cables: ['RG58'] }],
      connectors: [], topology: { nodes: [], segments: [] }, splices: [], wires: [] })
    expect(setAside(d)).toEqual([])
    expect(d.styles.map(s => takesCoax(s, 'RG316'))).toEqual([true, false])
  })
})
