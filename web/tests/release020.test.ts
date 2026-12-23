import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { detectText } from '../src/fileFormat'
import { fromDraft, fromYaml, toYaml } from '../src/store'
import { load } from '../src/yamlRead'

// What the editor of 0.2.0 saved to a file, and kept in the browser, of its demo (without the pictures of the parts).
const of = (name: string) => readFileSync(new URL(`../../tests/fixtures/release-0.2.0/${name}`, import.meta.url), 'utf8')

it('opens a design saved by 0.2.0 and saves everything it says', () => {
  const text = of('demo.yaml')
  expect(detectText(text)).toMatchObject({ format: 'kabelschau-2', status: 'supported' })
  expect(load(toYaml(fromYaml(text)))).toEqual(load(text))
})

it('takes up the harness 0.2.0 kept in the browser as the same design', () => {
  expect(toYaml(fromDraft(of('draft.json')))).toBe(toYaml(fromYaml(of('demo.yaml'))))
})
