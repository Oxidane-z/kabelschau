// One file of each format opened, saved and opened again by the editor, as a file and as the browser's draft: nothing
// it says is lost, it keeps its format, and the engine makes the same of it. (The command line: tests/test_file_format.py.)
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { detectText } from '../src/fileFormat'
import { draftOf, fromDraft, fromYaml, toYaml } from '../src/store'
import { load } from '../src/yamlRead'
import { type TestEngine, startEngine } from './engine'

const text = (name: string) => readFileSync(new URL(`../../tests/fixtures/formats/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
/** What `was` says and `now` does not, or otherwise: `wires.0.color`. More in `now` is no loss: places are given to what had none. */
function lost(was: unknown, now: unknown, at = ''): string[] {
  if (was === null || typeof was !== 'object') return Object.is(was, now) ? [] : [at]
  if (now === null || typeof now !== 'object' || Array.isArray(was) !== Array.isArray(now) || (Array.isArray(was) && was.length !== (now as unknown[]).length)) return [at]
  return Object.entries(was).flatMap(([k, v]) => lost(v, (now as Record<string, unknown>)[k], at ? `${at}.${k}` : k))
}
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60_000)

describe.each([['v2.yaml', 2], ['v3-boards.yaml', 3], ['v4.yaml', 4], ['v5.yaml', 5], ['v5-coax-twist.yaml', 5]] as const)('%s, of format %d', (name, format) => {
  const was = load(text(name)), doc = fromYaml(text(name)), saved = toYaml(doc)
  it('is saved with all it says, in the format it had', () => {
    expect(saved.split('\n')[0]).toBe(`kabelschau: ${format}`)
    expect(detectText(saved)).toMatchObject({ format: `kabelschau-${format}`, status: 'supported', issues: [] })
    expect(lost(was, load(saved))).toEqual([])
  })
  it('is the same when it is opened again, from the file or from the browser', () => {
    expect(toYaml(fromYaml(saved))).toBe(saved)
    const draft = draftOf(doc), again = fromDraft(draft)
    expect(JSON.parse(draft)).toMatchObject({ kabelschau: format })
    expect(lost(was, JSON.parse(draft))).toEqual([])
    expect(toYaml(again)).toBe(saved)
    expect(draftOf(again)).toBe(draft)
  })
  // an earlier build put up again writes the number it knows, and keeps the sections it does not know (docs/publishing.md)
  it('has its format again when it comes back from an earlier build', () => {
    expect(toYaml(fromDraft(JSON.stringify({ ...JSON.parse(draftOf(doc)), kabelschau: 2 })))).toBe(saved)
    expect(toYaml(fromYaml(saved.replace(/^kabelschau: \d/, 'kabelschau: 2')))).toBe(saved)
  })
  it('is the same harness to the engine', () => {
    const report = engine.report(fromYaml(saved))
    expect(report).toEqual(engine.report(doc))
    // and as the file has it, before the editor gave anything a place
    const file = engine.ask<typeof report>('report', was)
    for (const key of ['cut_list', 'bom', 'test_table', 'nets', 'issues', 'release'] as const) expect(report[key], key).toEqual(file[key])
  })
})

it('the comparison finds what is lost', () => {
  const was = load(text('v5-coax-twist.yaml')) as { twists: object[]; wires: { twist?: string }[] }
  expect(lost(was, { ...was, twists: undefined, wires: was.wires.map(({ twist: _, ...w }) => w) })).toEqual(['twists', 'wires.1.twist', 'wires.2.twist'])
})
