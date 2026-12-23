import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'
import { fromYaml, toYaml } from '../src/store'
import { dump } from '../src/yamlWrite'

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/yaml/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const texts = JSON.parse(fixture('awkward.json')) as string[]
const doc = { x_block: texts, x_inline: { deep: { each: texts, keys: Object.fromEntries(texts.map(t => [t, t])) } },
              x_keys: Object.fromEntries(texts.map((t, i) => [t, i])) }

it('writes awkward text as the command line does, and js-yaml reads every one back as the text it is', () => {
  // tests/test_cli_yaml.py holds the command line to the same file, and reads it with PyYAML
  const text = fixture('awkward.yaml')
  const saved = toYaml(fromYaml(text))
  expect(saved.slice(saved.indexOf('x_block:'))).toBe(text)
  expect(yaml.load(text)).toEqual(doc)
  expect(fromYaml(saved).extra).toEqual(doc)
})

it('quotes what the other reader needs in the sections it knows too: a note with ? on a wire, which js-yaml leaves plain', () => {
  const saved = toYaml({ ...fromYaml('kabelschau: 2\nname: what? yes\n'), wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', label: 'a?b' }] })
  expect(saved).toContain('name: what? yes\n')
  expect(saved).toContain("{id: W1, from: J1.1, to: J2.1, label: 'a?b'}")
})

it('lays out a value as js-yaml does, where no text needs quotes', () => {
  const value = { a: { b: [], c: {}, d: [[1, 2], [], [{ e: 1.5, f: [true, null] }]], g: { h: { i: 'j', k: [-0.25, 1e21] } } }, l: [{ id: 'S1', between: ['J1', 'J2'], n: 2 }, { id: 'S2' }] }
  for (const level of [-1, 0, 1, 2, 3, 6]) expect(dump(value, level)).toBe(yaml.dump(value, { flowLevel: level, lineWidth: -1, noRefs: true }))
})
