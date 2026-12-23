// What a person signs is not signed by a program: whatever it calls, and whatever it says of itself.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import { byPerson, entrance } from '../../src/commands/run'
import type { Context, Table } from '../../src/commands/types'
import { emptyDoc } from '../../src/model/types'

let signed = 0
const table: Table = {
  'x.sign': { id: 'x.sign', title: 'Sign', kind: 'edit', person: true, run: ({ doc }, { by }) => { signed++; return { ok: true, doc: { ...doc, name: by } } },
    args: { type: 'object', properties: { by: { type: 'string', description: 'who' } }, required: ['by'], additionalProperties: false } },
  'x.name': { id: 'x.name', title: 'Name', kind: 'edit', run: ({ doc }) => ({ ok: true, doc: { ...doc, name: 'named' } }),
    args: { type: 'object', properties: {}, additionalProperties: false } },
}
const doc = emptyDoc(), { COMMANDS, catalogue, execute, executeAll } = entrance(table)
const refused = { ok: false, code: 'needs-person' }
beforeEach(() => { signed = 0 })

describe('a statement signed by a person', () => {
  it('is in the catalogue, marked', () => {
    expect(catalogue().find(c => c.id === 'x.sign')).toMatchObject({ person: true, args: { required: ['by'] } })
    expect(catalogue().find(c => c.id === 'x.name')).not.toHaveProperty('person')
  })
  it('is refused to a program, also one that says it is the interface', async () => {
    const claims = [{ doc }, { doc, person: true }, { doc, caller: 'interface', byPerson: true, person: 'A. Person', interface: true }] as Context[]
    for (const ctx of claims) for (const args of [{ by: 'me' }, { by: 'me', person: true, interface: true }, {}, null, undefined])
      expect(await execute(ctx, 'x.sign', args)).toMatchObject(refused)
    expect(await execute({ doc, released: 'B' }, 'x.sign', { by: 'me' })).toMatchObject(refused)
    expect(signed).toBe(0)
  })
  it('is refused as one call of several, which then change nothing', async () => {
    const r = await executeAll({ doc }, [{ id: 'x.name', args: {} }, { id: 'x.sign', args: { by: 'me' } }])
    expect(r).toMatchObject({ ...refused, call: 1 })
    expect(r).not.toHaveProperty('doc')
    // nor by a call that becomes another one while the first is under way
    const calls = [{ id: 'x.name', args: {} as unknown }, { id: 'x.name', args: {} as unknown }], going = executeAll({ doc }, calls)
    calls[1] = { id: 'x.sign', args: { by: 'me' } }
    expect(await going).toMatchObject({ ok: true, doc: { name: 'named' } })
    expect(signed).toBe(0)
  })
  it('is refused by the command itself as others get it, with its mark or without', async () => {
    expect(await COMMANDS['x.sign'].run({ doc }, { by: 'me' })).toMatchObject(refused)
    delete COMMANDS['x.sign'].person
    expect(await execute({ doc }, 'x.sign', { by: 'me' })).toMatchObject(refused)
    expect(signed).toBe(0)
  })
  it('is made at the interface, on the same terms as any other call', () => {
    const call = byPerson(table)
    expect(call({ doc }, 'x.sign', { by: 'me' })).toMatchObject({ ok: true, doc: { name: 'me' } })
    expect(call({ doc }, 'x.sign', {})).toMatchObject({ ok: false, code: 'bad-arguments', where: 'by' })
    expect(signed).toBe(1)
  })
  it('has one way in, which only session/run.ts takes', () => {
    const src = fileURLToPath(new URL('../../src/', import.meta.url))
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).map(f => f.replace(/\\/g, '/')).filter(f => /\.tsx?$/.test(f))
    const using = (what: RegExp) => files.filter(f => what.test(readFileSync(src + f, 'utf8'))).sort()
    expect(using(/\bbyPerson\b/)).toEqual(['commands/run.ts', 'session/run.ts'])
    expect(using(/from '[./a-z]*\/table'/)).toEqual(['commands/index.ts', 'session/run.ts'])
  })
})
