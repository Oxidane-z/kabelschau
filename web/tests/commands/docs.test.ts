import { describe, expect, it } from 'vitest'
import { commandsText, typeText } from '../../scripts/commandsText'
import { type Schema, catalogue } from '../../src/commands'
import { text } from './engine'

describe('docs/commands.md', () => {
  const page = text('docs/commands.md')
  it('is what the catalogue says: run "node scripts/commands.mts" in web/ after a change to a command', () => { expect(page).toBe(commandsText(catalogue())) })
  it('would not be, were a command, an argument or a word of one changed', () => {
    const with_ = (change: (c: ReturnType<typeof catalogue>) => void) => { const c = catalogue(); change(c); return commandsText(c) }
    expect(with_(c => { c.push({ id: 'x.y', title: 'X', kind: 'edit', args: { type: 'object', properties: {}, additionalProperties: false } }) })).not.toBe(page)
    expect(with_(c => { c.pop() })).not.toBe(page)
    expect(with_(c => { delete c.find(x => x.id === 'release.make')!.person })).not.toBe(page)
    expect(with_(c => { c.find(x => x.id === 'find')!.args.properties.text.description = 'another' })).not.toBe(page)
  })
  it('has every command and argument, those inside another one too', () => {
    const names = (s: Schema): string[] => [...Object.entries(s.properties ?? {}).flatMap(([k, v]) => [k, ...names(v)]), ...(s.items ? names(s.items) : []), ...(s.anyOf ?? []).flatMap(names)]
    for (const c of catalogue()) {
      const own = page.slice(page.indexOf(`\n### ${c.id}\n`)).slice(1).split('\n### ')[0]
      expect(own.startsWith(`### ${c.id}\n`), c.id).toBe(true)
      for (const k of names(c.args)) expect(own, `${c.id} ${k}`).toContain(`- \`${k}\` (`)
    }
  })
  it('says what a value has to be', () => {
    expect(typeText({ enum: ['a', null] })).toBe('`"a"`, `null`')
    expect(typeText({ type: ['string', 'null'] })).toBe('text or null')
    expect(typeText({ type: 'array', items: { type: 'number', exclusiveMinimum: 0 } })).toBe('list of number, more than 0')
    expect(typeText({ anyOf: [{ type: 'string' }, { type: 'integer', minimum: 1 }] })).toBe('text or whole number, 1 or more')
  })
})
